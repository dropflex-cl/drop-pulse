create extension if not exists supabase_vault with schema vault;

create type public.connection_status as enum ('action', 'connected', 'revoked');

create table public.shopify_connections (
  user_id uuid primary key references auth.users on delete cascade,
  shop_domain text not null check (shop_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$'),
  shop_gid text not null,
  shop_name text not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  scopes text[] not null,
  status public.connection_status not null default 'connected' check (status <> 'action'),
  token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'connected' or (token_expires_at is not null and refresh_token_expires_at is not null))
);
create unique index shopify_connections_active_shop
  on public.shopify_connections (shop_domain) where status = 'connected';

create table public.meta_connections (
  user_id uuid primary key references auth.users on delete cascade,
  authorization_id uuid not null default gen_random_uuid(),
  fb_user_id text not null,
  status public.connection_status not null default 'action' check (status <> 'revoked'),
  scopes text[] not null,
  token_expires_at timestamptz,
  data_access_expires_at timestamptz,
  ad_account_id text,
  ad_account_name text,
  ad_account_currency char(3),
  page_id text,
  page_name text,
  pixel_id text,
  pixel_name text,
  authorized_at timestamptz not null default now(),
  connected_at timestamptz,
  updated_at timestamptz not null default now(),
  check (status <> 'connected' or (
    connected_at is not null and ad_account_id is not null and page_id is not null and pixel_id is not null
  ))
);
create index meta_connections_fb_user on public.meta_connections (fb_user_id);

-- Serializa el canje y la renovación rotativa, incluso entre distintos usuarios de la misma tienda.
create table public.shopify_token_leases (
  user_id uuid primary key references auth.users on delete cascade,
  lease_id uuid not null,
  shop_domain text not null unique,
  expires_at timestamptz not null default (now() + interval '90 seconds')
);

create table public.data_deletion_requests (
  confirmation_code uuid primary key default gen_random_uuid(),
  request_key text not null unique,
  completed_at timestamptz not null default now()
);

alter table public.shopify_connections enable row level security;
alter table public.meta_connections enable row level security;
alter table public.shopify_token_leases enable row level security;
alter table public.data_deletion_requests enable row level security;

revoke all on public.shopify_connections, public.meta_connections,
  public.shopify_token_leases, public.data_deletion_requests from public, anon, authenticated;
grant select on public.shopify_connections, public.meta_connections to authenticated;
grant all on public.shopify_connections, public.meta_connections,
  public.shopify_token_leases, public.data_deletion_requests to service_role;
create policy "dueño lee" on public.shopify_connections for select to authenticated using (user_id = (select auth.uid()));
create policy "dueño lee" on public.meta_connections for select to authenticated using (user_id = (select auth.uid()));

-- Las mutaciones de una conexión y sus secretos se confirman en una sola transacción.
create function public.set_integration_token(p_kind text, p_user_id uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_name text := p_kind || '_token_' || p_user_id::text;
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('shopify', 'shopify_refresh', 'meta') then
    raise exception 'Tipo de secreto inválido';
  end if;
  select id into v_id from vault.secrets where name = v_name;
  if v_id is null then
    perform vault.create_secret(p_token, v_name);
  else
    perform vault.update_secret(v_id, p_token);
  end if;
end $$;

create function public.get_integration_token(p_kind text, p_user_id uuid)
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets
  where p_kind in ('shopify', 'shopify_refresh', 'meta')
    and name = p_kind || '_token_' || p_user_id::text
$$;

create function public.acquire_shopify_lease(p_user_id uuid, p_shop text, p_lease uuid)
returns text language plpgsql set search_path = '' as $$
begin
  delete from public.shopify_token_leases where expires_at <= now()
    and (user_id = p_user_id or shop_domain = p_shop);
  insert into public.shopify_token_leases (user_id, lease_id, shop_domain)
    values (p_user_id, p_lease, p_shop)
    on conflict do nothing;
  if not found then
    return 'busy';
  end if;
  if exists (
    select 1 from public.shopify_connections
    where shop_domain = p_shop and status = 'connected' and user_id <> p_user_id
  ) then
    delete from public.shopify_token_leases where user_id = p_user_id and lease_id = p_lease;
    return 'shop_taken';
  end if;
  return 'acquired';
end $$;

create function public.save_shopify_connection(p_user_id uuid, p_lease uuid, p_connection jsonb,
  p_token text, p_refresh_token text, p_is_refresh boolean)
returns boolean language plpgsql set search_path = '' as $$
declare
  v public.shopify_connections := jsonb_populate_record(null::public.shopify_connections, p_connection);
begin
  perform 1 from public.shopify_token_leases
  where user_id = p_user_id and lease_id = p_lease
    and shop_domain = v.shop_domain and expires_at > now()
  for update;
  if not found then return false; end if;

  if p_is_refresh then
    update public.shopify_connections set
      scopes = v.scopes, token_expires_at = v.token_expires_at,
      refresh_token_expires_at = v.refresh_token_expires_at, updated_at = now()
    where user_id = p_user_id and shop_domain = v.shop_domain and status = 'connected';
    if not found then return false; end if;
  else
    insert into public.shopify_connections (
      user_id, shop_domain, shop_gid, shop_name, currency, scopes, token_expires_at, refresh_token_expires_at
    ) values (
      p_user_id, v.shop_domain, v.shop_gid, v.shop_name, v.currency, v.scopes, v.token_expires_at, v.refresh_token_expires_at
    )
    on conflict (user_id) do update set
      shop_domain = excluded.shop_domain, shop_gid = excluded.shop_gid, shop_name = excluded.shop_name,
      currency = excluded.currency, scopes = excluded.scopes, status = 'connected',
      token_expires_at = excluded.token_expires_at, refresh_token_expires_at = excluded.refresh_token_expires_at,
      connected_at = now(), updated_at = now();
  end if;

  perform public.set_integration_token('shopify', p_user_id, p_token);
  perform public.set_integration_token('shopify_refresh', p_user_id, p_refresh_token);
  return true;
end $$;

create function public.authorize_meta_connection(p_user_id uuid, p_fb_user_id text, p_scopes text[],
  p_expires_at timestamptz, p_data_access_expires_at timestamptz, p_token text)
returns void language plpgsql set search_path = '' as $$
begin
  insert into public.meta_connections (user_id, fb_user_id, scopes, token_expires_at, data_access_expires_at)
    values (p_user_id, p_fb_user_id, p_scopes, p_expires_at, p_data_access_expires_at)
  on conflict (user_id) do update set
    authorization_id = excluded.authorization_id, fb_user_id = excluded.fb_user_id,
    scopes = excluded.scopes, status = 'action', token_expires_at = excluded.token_expires_at,
    data_access_expires_at = excluded.data_access_expires_at, ad_account_id = null, ad_account_name = null,
    ad_account_currency = null, page_id = null, page_name = null, pixel_id = null, pixel_name = null,
    authorized_at = now(), connected_at = null, updated_at = now();

  perform public.set_integration_token('meta', p_user_id, p_token);
end $$;

create function public.revoke_shopify_connection(p_shop text, p_shop_gid text, p_redact boolean,
  p_event_at timestamptz, p_lease uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_lease is not null then
    perform 1 from public.shopify_token_leases where shop_domain = p_shop and lease_id = p_lease
      and expires_at > now() for update;
    if not found then return; end if;
  end if;
  -- Un evento de una instalación anterior no debe tocar una autorización más nueva.
  delete from public.shopify_token_leases where shop_domain = p_shop
    and (p_event_at is null or expires_at <= p_event_at + interval '90 seconds');

  with affected as (
    update public.shopify_connections set
      status = 'revoked', token_expires_at = null, refresh_token_expires_at = null, updated_at = now()
    where shop_domain = p_shop and shop_gid = p_shop_gid and status = 'connected'
      and (p_event_at is null or connected_at <= p_event_at)
    returning user_id
  )
  delete from vault.secrets where name in (
    select kind || '_token_' || user_id::text from affected
    cross join (values ('shopify'), ('shopify_refresh')) as kinds(kind)
  );

  if p_redact then
    delete from public.shopify_connections where shop_domain = p_shop and shop_gid = p_shop_gid and status = 'revoked';
  end if;
end $$;

create function public.revoke_meta_connection(p_fb_user_id text, p_deletion_key text, p_event_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_confirmation uuid;
begin
  if p_deletion_key is not null then
    insert into public.data_deletion_requests (request_key) values (p_deletion_key)
      on conflict (request_key) do nothing returning confirmation_code into v_confirmation;
    if not found then
      select confirmation_code into v_confirmation from public.data_deletion_requests where request_key = p_deletion_key;
      return v_confirmation;
    end if;
  end if;

  with affected as (
    delete from public.meta_connections where fb_user_id = p_fb_user_id
      and (p_event_at is null or authorized_at < p_event_at + interval '1 second')
    returning user_id
  )
  delete from vault.secrets where name in (
    select 'meta_token_' || user_id::text from affected
  );
  return v_confirmation;
end $$;

revoke execute on function public.set_integration_token(text, uuid, text),
  public.get_integration_token(text, uuid), public.acquire_shopify_lease(uuid, text, uuid),
  public.save_shopify_connection(uuid, uuid, jsonb, text, text, boolean),
  public.authorize_meta_connection(uuid, text, text[], timestamptz, timestamptz, text),
  public.revoke_shopify_connection(text, text, boolean, timestamptz, uuid),
  public.revoke_meta_connection(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_integration_token(text, uuid, text),
  public.get_integration_token(text, uuid), public.acquire_shopify_lease(uuid, text, uuid),
  public.save_shopify_connection(uuid, uuid, jsonb, text, text, boolean),
  public.authorize_meta_connection(uuid, text, text[], timestamptz, timestamptz, text),
  public.revoke_shopify_connection(text, text, boolean, timestamptz, uuid),
  public.revoke_meta_connection(text, text, timestamptz) to service_role;

create function public.delete_user_integration_tokens()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name in (
    'shopify_token_' || old.id, 'shopify_refresh_token_' || old.id, 'meta_token_' || old.id
  );
  return old;
end $$;
revoke execute on function public.delete_user_integration_tokens() from public, anon, authenticated;

create trigger on_auth_user_deleted_integration_tokens after delete on auth.users
  for each row execute function public.delete_user_integration_tokens();
