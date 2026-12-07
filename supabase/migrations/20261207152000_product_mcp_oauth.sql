begin;

-- OAuth nativo identifica al usuario y al cliente; los permisos de dominio son propios.
-- No dar este rol a authenticator: impedir SET ROLE también bloquea RPC legacy con EXECUTE público.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'dropflex_mcp') then
    create role dropflex_mcp nologin noinherit;
  end if;
  if pg_has_role('authenticator', 'dropflex_mcp', 'MEMBER') then
    raise exception 'dropflex_mcp must not be available to PostgREST';
  end if;
  if exists(select 1 from pg_roles where rolname = 'dropflex_mcp' and (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)) then
    raise exception 'dropflex_mcp must be an unprivileged NOLOGIN role';
  end if;
end $$;

create table public.mcp_access_grants (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references auth.oauth_clients(id) on delete cascade,
  -- No existe en auth.sessions: evita reutilizar el bearer contra las APIs de cuenta de GoTrue.
  token_session_id uuid not null default gen_random_uuid() unique,
  resource_url text not null check (length(resource_url) between 1 and 2048),
  scopes text[] not null check (
    cardinality(scopes) between 1 and 2 and
    scopes <@ array['products:read','products:write']::text[] and
    'products:read' = any(scopes)
  ),
  authorization_id text not null,
  version integer not null default 1 check (version > 0),
  active boolean not null default false,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
-- Grant sobre el catálogo del comerciante, sin datos ligados a un producto individual.
alter table public.mcp_access_grants enable row level security;
revoke all on public.mcp_access_grants from public, anon, authenticated;
grant all on public.mcp_access_grants to service_role;

create function public.mcp_prepare_oauth_grant(p_user_id uuid, p_client_id uuid, p_authorization_id text, p_resource_url text, p_scopes text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- resource viene del authorize request y debe coincidir con la configuración del servidor.
  if not exists (
    select 1 from auth.oauth_authorizations a join auth.oauth_clients c on c.id = a.client_id
    where a.authorization_id = p_authorization_id and a.client_id = p_client_id
      and a.user_id = p_user_id and a.status = 'pending' and a.expires_at > now()
      and a.resource = p_resource_url and c.deleted_at is null
  ) then raise exception 'Invalid OAuth authorization' using errcode = '42501'; end if;
  insert into public.mcp_access_grants(user_id,client_id,resource_url,scopes,authorization_id,expires_at)
    values(p_user_id,p_client_id,p_resource_url,p_scopes,p_authorization_id,now() + interval '30 days')
  on conflict(user_id,client_id) do update set
    token_session_id = excluded.token_session_id,
    resource_url = excluded.resource_url, scopes = excluded.scopes, authorization_id = excluded.authorization_id,
    version = public.mcp_access_grants.version + 1, active = false, revoked_at = null,
    expires_at = excluded.expires_at, updated_at = now()
  where public.mcp_access_grants.authorization_id <> excluded.authorization_id
    and not exists (
      select 1 from auth.oauth_authorizations previous
      where previous.authorization_id = public.mcp_access_grants.authorization_id
        and previous.status = 'pending' and previous.expires_at > now()
    );
  if not found then raise exception 'OAuth authorization already being processed' using errcode = '42501'; end if;
end $$;

create function public.mcp_activate_oauth_grant(p_user_id uuid, p_client_id uuid, p_authorization_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.mcp_access_grants g set active = true, updated_at = now()
  where g.user_id = p_user_id and g.client_id = p_client_id and g.authorization_id = p_authorization_id
    and g.revoked_at is null and g.expires_at > now() and exists (
      select 1 from auth.oauth_authorizations a where a.authorization_id = p_authorization_id
        and a.client_id = g.client_id and a.user_id = g.user_id and a.resource = g.resource_url and a.status = 'approved'
    );
  if not found then raise exception 'Invalid OAuth authorization' using errcode = '42501'; end if;
end $$;

create function public.mcp_revoke_oauth_grant(p_user_id uuid, p_client_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.mcp_access_grants set active = false, revoked_at = now(), version = version + 1, updated_at = now()
  where user_id = p_user_id and client_id = p_client_id;
$$;

create function public.mcp_check_oauth_grant(p_user_id uuid, p_client_id uuid, p_session_id uuid, p_token_session_id uuid, p_version integer, p_resource_url text, p_token_exp bigint)
returns text[] language sql security definer set search_path = '' as $$
  select g.scopes
  from public.mcp_access_grants g
  join auth.users u on u.id = g.user_id
  join auth.oauth_clients c on c.id = g.client_id
  join auth.sessions s on s.id = p_session_id and s.user_id = g.user_id and s.oauth_client_id = g.client_id
  where g.user_id = p_user_id and g.client_id = p_client_id and g.version = p_version
    and g.token_session_id = p_token_session_id
    and not exists(select 1 from auth.sessions other_session where other_session.id = g.token_session_id)
    and g.resource_url = p_resource_url and g.active and g.revoked_at is null and g.expires_at > clock_timestamp()
    and u.deleted_at is null and coalesce(u.banned_until <= now(),true) and not coalesce(u.is_anonymous,false)
    and c.deleted_at is null and coalesce(s.not_after > now(),true)
    and exists (select 1 from auth.oauth_consents o where o.user_id = g.user_id and o.client_id = g.client_id and o.revoked_at is null)
    and to_timestamp(p_token_exp) > clock_timestamp()
  for share of g;
$$;

create function public.mcp_list_oauth_grants(p_user_id uuid, p_resource_url text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
    select c.id as client_id, c.client_name, coalesce(g.scopes, '{}'::text[]) as scopes, g.expires_at,
      coalesce(g.active and g.revoked_at is null and g.expires_at > now() and native.client_id is not null, false) as active,
      native.client_id is not null as native_consent
    from auth.oauth_clients c
    left join public.mcp_access_grants g on g.client_id = c.id and g.user_id = p_user_id and g.resource_url = p_resource_url
    left join auth.oauth_consents native on native.client_id = c.id and native.user_id = p_user_id and native.revoked_at is null
    where c.deleted_at is null and (g.client_id is not null or native.client_id is not null)
    order by (native.client_id is not null) desc, g.updated_at desc nulls last, c.id limit 100
  ) t;
$$;

create function public.mcp_oauth_authorization_context(p_user_id uuid, p_authorization_id text, p_resource_url text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('client_id',a.client_id,'redirect_uri',a.redirect_uri,'status',a.status,
    'has_active_grant',exists(select 1 from public.mcp_access_grants g where g.user_id = p_user_id
      and g.client_id = a.client_id and g.resource_url = p_resource_url and g.active
      and g.revoked_at is null and g.expires_at > now()))
  from auth.oauth_authorizations a join auth.oauth_clients c on c.id = a.client_id
  where a.authorization_id = p_authorization_id and a.user_id = p_user_id
    and a.resource = p_resource_url and a.expires_at > now() and c.deleted_at is null;
$$;

create function public.mcp_custom_access_token_hook(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := event->'claims';
  client_text text := coalesce(event->>'client_id',event->'claims'->>'client_id',
    (select oauth_client_id::text from auth.sessions where id = (event->'claims'->>'session_id')::uuid));
  g public.mcp_access_grants;
begin
  -- El login y refresh propios del SaaS conservan sus claims originales.
  if client_text is null then return event; end if;
  select * into g from public.mcp_access_grants
    where user_id = (event->>'user_id')::uuid and client_id = client_text::uuid
      and active and revoked_at is null and expires_at > now()
      and exists(select 1 from auth.oauth_consents o where o.user_id = (event->>'user_id')::uuid and o.client_id = client_text::uuid and o.revoked_at is null);
  if not found then raise exception 'MCP consent is required' using errcode = '42501'; end if;
  if claims->>'sub' <> g.user_id::text or not exists (
    select 1 from auth.sessions where id = (claims->>'session_id')::uuid and user_id = g.user_id and oauth_client_id = g.client_id
  ) then raise exception 'Invalid MCP session binding' using errcode = '42501'; end if;
  if exists(select 1 from auth.sessions where id = g.token_session_id) then
    raise exception 'Invalid MCP session binding' using errcode = '42501';
  end if;
  claims := (claims - 'user_metadata' - 'app_metadata') || jsonb_build_object(
    'aud',g.resource_url,'role','dropflex_mcp','client_id',g.client_id,
    'phone','',
    'session_id',g.token_session_id,'mcp_auth_session_id',claims->'session_id',
    'mcp_scopes',g.scopes,'mcp_grant_version',g.version,
    'exp',least((claims->>'exp')::bigint,extract(epoch from g.expires_at)::bigint)
  );
  return jsonb_set(event,'{claims}',claims);
end $$;

revoke all on function public.mcp_prepare_oauth_grant(uuid,uuid,text,text,text[]) from public, anon, authenticated;
revoke all on function public.mcp_activate_oauth_grant(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.mcp_revoke_oauth_grant(uuid,uuid) from public, anon, authenticated;
revoke all on function public.mcp_check_oauth_grant(uuid,uuid,uuid,uuid,integer,text,bigint) from public, anon, authenticated;
revoke all on function public.mcp_list_oauth_grants(uuid,text) from public, anon, authenticated;
revoke all on function public.mcp_oauth_authorization_context(uuid,text,text) from public, anon, authenticated;
revoke all on function public.mcp_custom_access_token_hook(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mcp_prepare_oauth_grant(uuid,uuid,text,text,text[]) to service_role;
grant execute on function public.mcp_activate_oauth_grant(uuid,uuid,text) to service_role;
grant execute on function public.mcp_revoke_oauth_grant(uuid,uuid) to service_role;
grant execute on function public.mcp_check_oauth_grant(uuid,uuid,uuid,uuid,integer,text,bigint) to service_role;
grant execute on function public.mcp_list_oauth_grants(uuid,text) to service_role;
grant execute on function public.mcp_oauth_authorization_context(uuid,text,text) to service_role;
grant execute on function public.mcp_custom_access_token_hook(jsonb) to supabase_auth_admin;

-- Las operaciones reutilizan las funciones de producto bajo las políticas RLS del dueño.
-- Este rol interno no puede iniciar sesión ni ser asumido desde PostgREST.
create role dropflex_mcp_executor nologin inherit;
grant authenticated to dropflex_mcp_executor;
grant dropflex_mcp_executor to postgres;
grant create on schema public to dropflex_mcp_executor;
grant execute on function public.mcp_check_oauth_grant(uuid,uuid,uuid,uuid,integer,text,bigint)
  to dropflex_mcp_executor;

create function public.mcp_product_operation(
  p_user_id uuid, p_client_id uuid, p_session_id uuid, p_token_session_id uuid,
  p_version integer, p_resource_url text, p_token_exp bigint,
  p_product_id uuid default null, p_document jsonb default null, p_expected_updated_at timestamptz default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scopes text[];
  result jsonb;
  previous_claims text := current_setting('request.jwt.claims', true);
  previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
  -- El lock del grant dura hasta el commit y serializa esta operación con la revocación local.
  scopes := public.mcp_check_oauth_grant(p_user_id, p_client_id, p_session_id, p_token_session_id,
    p_version, p_resource_url, p_token_exp);
  if scopes is null or not ('products:read' = any(scopes))
      or (p_document is not null and not ('products:write' = any(scopes))) then
    raise exception using errcode = '42501', message = 'MCP permission required';
  end if;

  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  if p_document is null then
    result := public.get_product_document(p_product_id);
  else
    result := public.save_product_document(p_document, p_expected_updated_at);
  end if;
  if to_timestamp(p_token_exp) <= clock_timestamp() then
    raise exception using errcode = '42501', message = 'MCP authorization expired';
  end if;
  perform set_config('request.jwt.claim.sub', coalesce(previous_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(previous_claims, ''), true);
  return result;
end $$;

alter function public.mcp_product_operation(uuid,uuid,uuid,uuid,integer,text,bigint,uuid,jsonb,timestamptz)
  owner to dropflex_mcp_executor;
revoke create on schema public from dropflex_mcp_executor;
revoke all on function public.mcp_product_operation(uuid,uuid,uuid,uuid,integer,text,bigint,uuid,jsonb,timestamptz)
  from public, anon, authenticated;
grant execute on function public.mcp_product_operation(uuid,uuid,uuid,uuid,integer,text,bigint,uuid,jsonb,timestamptz)
  to service_role;

commit;
