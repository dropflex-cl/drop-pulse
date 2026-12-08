begin;

alter table public.products
  add column dropi_product_url text
    check (dropi_product_url ~ '^https://app[.]dropi[.]cl/dashboard/product-details/[1-9][0-9]*/[a-z0-9-]+$');

comment on column public.products.dropi_product_url is
  'Last known link to the Dropi Chile catalog product linked by Dropify in Shopify.';

create function public.sync_shopify_dropi_product_urls(p_user_id uuid, p_lease uuid, p_links jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.shopify_token_leases l
  join public.shopify_connections c on c.user_id = l.user_id and c.shop_domain = l.shop_domain
  where l.user_id = p_user_id and l.lease_id = p_lease and l.expires_at > clock_timestamp()
    and c.status = 'connected'
  for update of l, c;
  if not found then
    raise exception 'La conexión de Shopify cambió mientras se sincronizaban los enlaces de Dropi';
  end if;

  update public.products p set dropi_product_url = link.url
  from jsonb_to_recordset(p_links) as link(id uuid, shopify_id text, url text)
  where p.user_id = p_user_id and p.id = link.id
    and coalesce(p.shopify_product_id, p.shopify_gid) in (link.shopify_id, 'gid://shopify/Product/' || link.shopify_id)
    and link.url is not null and p.dropi_product_url is distinct from link.url;
end;
$$;

revoke all on function public.sync_shopify_dropi_product_urls(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sync_shopify_dropi_product_urls(uuid, uuid, jsonb) to service_role;

commit;
