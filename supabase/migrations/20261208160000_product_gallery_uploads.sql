begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-gallery', 'product-gallery', false, 8388608, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Files belonging to this gallery bucket can only be linked to their own product.
-- Existing reference and review buckets retain their current storage key conventions.
create function public.check_product_gallery_file()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid;
    object_name text;
    extension text;
begin
    if new.source <> 'storage' or new.storage_key is null or not starts_with(new.storage_key, 'product-gallery/') then
        return new;
    end if;

    select p.user_id into owner_id from public.products p where p.id = new.product_id;
    extension := case new.mime_type
        when 'image/png' then 'png'
        when 'image/jpeg' then 'jpg'
        when 'image/webp' then 'webp'
    end;
    object_name := owner_id::text || '/' || new.product_id::text || '/' || new.id || '.' || extension;
    if new.type <> 'image' or new.id !~ '^gallery-[a-f0-9-]{36}$' or object_name is null or
        new.storage_key <> 'product-gallery/' || object_name or not exists (
            select 1 from storage.objects o
            where o.bucket_id = 'product-gallery' and o.name = object_name and o.metadata ->> 'mimetype' = new.mime_type
        ) then
        raise exception using errcode = '23503', message = 'The image must be uploaded to this product before saving it';
    end if;

    return new;
end;
$$;

revoke all on function public.check_product_gallery_file() from public, anon, authenticated;

create trigger product_media_check_gallery_file
before insert or update on public.product_media
for each row execute function public.check_product_gallery_file();

commit;
