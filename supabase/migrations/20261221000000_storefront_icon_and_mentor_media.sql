begin;

alter table public.products add column storefront_icon text
  check (storefront_icon in ('paw', 'heart', 'star', 'sparkles', 'leaf', 'bolt', 'gift'));

do $$
declare previous_check text;
begin
  select pg_get_expr(conbin, conrelid) into previous_check from pg_constraint
  where conrelid = 'public.pi_idempotency_records'::regclass and conname = 'pi_idempotency_records_tool_check';
  alter table public.pi_idempotency_records drop constraint pi_idempotency_records_tool_check;
  execute format('alter table public.pi_idempotency_records add constraint pi_idempotency_records_tool_check check ((%s) or tool=%L)', previous_check, 'save_storefront_icon');
end $$;

-- La UI y el MCP guardan el mismo ajuste. El bloqueo y el recibo hacen seguro reintentar
-- una misma escritura aunque otra edición del ícono haya llegado después.
create function public.pi_storefront_icon(
  p_access jsonb, p_product_id uuid, p_key text default null, p_hash text default null,
  p_icon text default null, p_dry_run boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  writing boolean := p_key is not null;
  scope text := case when writing then 'product_intelligence:write' else 'product_intelligence:read' end;
  owner_id uuid;
  icon text;
  rev bigint;
  request_id uuid := gen_random_uuid();
  receipt public.pi_idempotency_records;
  result jsonb;
begin
  owner_id := public.pi_authorize_context(p_access, scope);
  if writing then
    select storefront_icon into icon from public.products
      where id=p_product_id and user_id=owner_id and pi_deleting_at is null for update;
  else
    select storefront_icon into icon from public.products
      where id=p_product_id and user_id=owner_id and pi_deleting_at is null for share;
  end if;
  if not found then raise exception 'PI_NOT_FOUND'; end if;
  perform public.pi_authorize_context(p_access, scope);
  select coalesce((select revision from public.product_intelligence where product_id=p_product_id), 0) into rev;
  if writing then
    if p_key !~ '^[A-Za-z0-9._:-]{8,128}$' or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
      or p_icon not in ('paw', 'heart', 'star', 'sparkles', 'leaf', 'bolt', 'gift')
      then raise exception 'PI_VALIDATION_ERROR';
    end if;
    if not p_dry_run then
      select * into receipt from public.pi_idempotency_records where product_id=p_product_id and user_id=owner_id
        and tool='save_storefront_icon' and idempotency_key=p_key and expires_at>clock_timestamp();
      if found then
        if receipt.payload_hash<>p_hash then raise exception 'PI_IDEMPOTENCY_KEY_REUSED'; end if;
        return receipt.result;
      end if;
      if icon is distinct from p_icon then
        update public.products set storefront_icon=p_icon, updated_at=clock_timestamp() where id=p_product_id and user_id=owner_id;
      end if;
    end if;
    icon := p_icon;
  end if;
  result := jsonb_build_object('ok',true,'product_id',p_product_id,'revision',rev,'request_id',request_id,
    'data',jsonb_build_object('icon',icon,'dry_run',p_dry_run));
  if writing and not p_dry_run then
    delete from public.pi_idempotency_records where product_id=p_product_id and user_id=owner_id
      and tool='save_storefront_icon' and idempotency_key=p_key and expires_at<=clock_timestamp();
    insert into public.pi_idempotency_records(product_id,user_id,tool,idempotency_key,payload_hash,required_scopes,result,resulting_revision,request_id)
      values(p_product_id,owner_id,'save_storefront_icon',p_key,p_hash,array[scope],result,rev,request_id);
  end if;
  return result;
end $$;
revoke all on function public.pi_storefront_icon(jsonb,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.pi_storefront_icon(jsonb,uuid,text,text,text,boolean) to service_role;

-- El catálogo MCP ya ofrece estos espacios. El validador transaccional coincide con sus límites.
CREATE OR REPLACE FUNCTION public.pi_visual_validate_target_before_carousels(p_product_id uuid, p_owner uuid, t jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row public.page_components; effective jsonb; max_position int;
begin
 if t->>'type'='gallery_shot' then
  if t->>'slot' not in ('cover','gallery') and not exists(select 1 from public.page_image_shots where product_id=p_product_id and user_id=p_owner and slot=t->>'slot' and superseded_at is null) then raise exception 'PI_INVALID_REFERENCE'; end if;
  if t->>'slot'='gallery' and (t->>'position')::int not between 1 and 12 then raise exception 'PI_VALIDATION_ERROR'; end if;
 elsif t->>'type'='landing_section' then
  if not exists(select 1 from public.pi_landing_experiences e,jsonb_array_elements(e.payload->'sections') s where e.id=(t->>'experience_id')::uuid and e.product_id=p_product_id and e.user_id=p_owner and e.status<>'archived'
    and s->>'section_key'=t->>'section_key' and s->>'component'=t->>'component' and s->>'content_variant_key'=t->>'content_variant_key') then raise exception 'PI_INVALID_REFERENCE'; end if;
 elsif t->>'type'='landing_component' then
  max_position:=case (t->>'component')||':'||(t->>'slot')
   when 'community-photos:photos' then 8
   when 'mechanism:steps' then 4
   when 'comparison-table:product' then 1 when 'comparison-table:alternatives' then 2
   when 'faq-and-text:stage' then 1 when 'faq-and-text:questions' then 8
   when 'guarantee:photos' then 3
   when 'listing:cover' then 1 when 'listing:gallery' then 9
   when 'image-with-benefits:main' then 1 when 'mechanism:main' then 1
   when 'use-cases:cases' then 5 when 'before-after:before' then 1 when 'before-after:after' then 1
   when 'stats-with-image:collage' then 4 when 'usage-steps:steps' then 5
   when 'product-includes:items' then 6 when 'insta-story:stories' then 10 when 'expert-endorsement:portrait' then 1 else 0 end;
  if max_position=0 or coalesce((t->>'position')::int,0) not between 1 and max_position then raise exception 'PI_INVALID_REFERENCE'; end if;
  select * into row from public.page_components where product_id=p_product_id and user_id=p_owner and component=t->>'component' and superseded_at is null;
  if row.id is null or row.status='rejected' then raise exception 'PI_INVALID_REFERENCE'; end if;
  effective:=coalesce(row.content,row.proposal);
  if jsonb_typeof(effective)='array' then
   if not exists(select 1 from jsonb_array_elements(effective) v where v->>'key'=t->>'content_variant_key') then raise exception 'PI_INVALID_REFERENCE'; end if;
  elsif t->>'content_variant_key' is distinct from 'default' then raise exception 'PI_INVALID_REFERENCE'; end if;
 elsif t->>'type'='creative_concept' then
  if not exists(select 1 from public.creative_concepts where id=(t->>'concept_id')::uuid and product_id=p_product_id and user_id=p_owner and superseded_at is null) then raise exception 'PI_INVALID_REFERENCE'; end if;
 elsif t->>'type'='ugc_shot' then
  if not exists(select 1 from public.video_shots v join public.video_scripts s on s.id=v.script_id where v.id=(t->>'video_shot_id')::uuid and v.script_id=(t->>'script_id')::uuid and v.product_id=p_product_id and v.user_id=p_owner
    and v.superseded_at is null and s.superseded_at is null and ((t->>'slot'='keyframe' and v.kind='keyframe') or (t->>'slot'='b_roll' and v.kind='b_roll'))) then raise exception 'PI_INVALID_REFERENCE'; end if;
 else raise exception 'PI_INVALID_REFERENCE'; end if;
end $function$;

commit;
