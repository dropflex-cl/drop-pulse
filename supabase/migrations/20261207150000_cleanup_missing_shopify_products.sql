begin;

comment on column public.product_media.storage_key is
  'Product uploads live under <user_id>/<product_id>/. Use bucket/path for explicit references to other owned objects.';

-- Remove objects through the Storage API before cascading the product deletion.
-- The product row stays available for the next retry if any file removal fails.
create function public.cleanup_missing_shopify_product(
  p_user_id uuid, p_lease uuid, p_product_id uuid, p_shopify_id text
)
returns table (bucket_id text, object_name text)
language plpgsql set search_path = '' as $$
declare
  product_prefix text := p_user_id::text || '/' || p_product_id::text || '/';
begin
  perform 1 from public.shopify_token_leases l
  join public.shopify_connections c on c.user_id = l.user_id and c.shop_domain = l.shop_domain
  where l.user_id = p_user_id and l.lease_id = p_lease and l.expires_at > clock_timestamp()
    and c.status = 'connected'
  for update of l, c;
  if not found then
    raise exception 'La conexión de Shopify cambió mientras se sincronizaba el catálogo';
  end if;

  perform 1 from public.products p
  where p.id = p_product_id and p.user_id = p_user_id and p_shopify_id ~ '^[0-9]+$'
    and coalesce(p.shopify_product_id, p.shopify_gid) in (p_shopify_id, 'gid://shopify/Product/' || p_shopify_id)
  for update;
  if not found then return; end if;

  return query
  select o.bucket_id, o.name from storage.objects o
  where (
    o.name like product_prefix || '%'
    or (o.owner_id = p_user_id::text and exists (
      select 1 from public.product_media m where m.product_id = p_product_id and m.source = 'storage'
        and m.storage_key = o.bucket_id || '/' || o.name
    ))
  ) and not exists (
    select 1 from public.product_media m where m.product_id <> p_product_id and m.source = 'storage'
      and m.storage_key in (o.name, o.bucket_id || '/' || o.name)
  )
  order by o.bucket_id, o.name
  limit 100;

  if not found then
    delete from public.products p where p.id = p_product_id;
  end if;
end;
$$;

revoke all on function public.cleanup_missing_shopify_product(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.cleanup_missing_shopify_product(uuid, uuid, uuid, text) to service_role;

commit;
