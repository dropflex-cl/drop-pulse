begin;

alter table public.products add column pricing jsonb check (jsonb_typeof(pricing) = 'object');
comment on column public.products.pricing is
    'Saved COD pricing inputs, tagged with their currency. Catalog and storefront prices are stored independently.';

create function public.save_product_pricing(
    p_product_id uuid, p_expected_updated_at timestamptz, p_currency text, p_pricing jsonb
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
    saved_at timestamptz;
begin
    if auth.uid() is null then
        raise exception using errcode = '42501', message = 'An authenticated user is required';
    end if;
    if jsonb_typeof(p_pricing) is distinct from 'object'
        or jsonb_typeof(p_pricing -> 'unit_cost') is distinct from 'number'
        or (p_pricing ->> 'unit_cost')::numeric <= 0 then
        raise exception using errcode = '22023', message = 'Indica cuánto pagas al proveedor por una unidad.';
    end if;

    update public.products
    set pricing = jsonb_build_object('currency', p_currency, 'settings', p_pricing)
    where id = p_product_id and user_id = auth.uid()
      and updated_at = p_expected_updated_at and currency = p_currency
    returning updated_at into saved_at;

    if found then
        return jsonb_build_object('updated_at', saved_at);
    end if;
    if exists (select 1 from public.products where id = p_product_id and user_id = auth.uid()) then
        raise exception using errcode = 'PT409', message = 'The product changed. Read it again before saving prices';
    end if;
    raise exception using errcode = 'PT404', message = 'Product not found';
end;
$$;

revoke all on function public.save_product_pricing(uuid, timestamptz, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_product_pricing(uuid, timestamptz, text, jsonb) to authenticated;

grant create on schema public to dropflex_mcp_executor;
create function public.mcp_product_pricing(
    p_user_id uuid, p_client_id uuid, p_session_id uuid, p_token_session_id uuid,
    p_version integer, p_resource_url text, p_token_exp bigint,
    p_product_id uuid, p_expected_updated_at timestamptz default null,
    p_currency text default null, p_pricing jsonb default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    scopes text[];
    result jsonb;
    previous_claims text := current_setting('request.jwt.claims', true);
    previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
    scopes := public.mcp_check_oauth_grant(p_user_id, p_client_id, p_session_id, p_token_session_id,
        p_version, p_resource_url, p_token_exp);
    if scopes is null or not ('products:read' = any(scopes))
        or (p_pricing is not null and not ('products:write' = any(scopes))) then
        raise exception using errcode = '42501', message = 'MCP permission required';
    end if;

    perform set_config('request.jwt.claim.sub', p_user_id::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
    if p_pricing is null then
        select jsonb_build_object('title', title, 'currency', currency, 'updated_at', updated_at, 'pricing', pricing)
        into result from public.products where id = p_product_id and user_id = auth.uid();
        if not found then
            raise exception using errcode = 'PT404', message = 'Product not found';
        end if;
    else
        result := public.save_product_pricing(p_product_id, p_expected_updated_at, p_currency, p_pricing);
    end if;
    if to_timestamp(p_token_exp) <= clock_timestamp() then
        raise exception using errcode = '42501', message = 'MCP authorization expired';
    end if;
    perform set_config('request.jwt.claim.sub', coalesce(previous_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(previous_claims, ''), true);
    return result;
end;
$$;

alter function public.mcp_product_pricing(uuid, uuid, uuid, uuid, integer, text, bigint, uuid, timestamptz, text, jsonb)
    owner to dropflex_mcp_executor;
revoke create on schema public from dropflex_mcp_executor;
revoke all on function public.mcp_product_pricing(uuid, uuid, uuid, uuid, integer, text, bigint, uuid, timestamptz, text, jsonb)
    from public, anon, authenticated;
grant execute on function public.mcp_product_pricing(uuid, uuid, uuid, uuid, integer, text, bigint, uuid, timestamptz, text, jsonb)
    to service_role;

commit;
