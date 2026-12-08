begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-gallery-staging', 'product-gallery-staging', false, 8388608, array['image/png', 'image/jpeg', 'image/webp']);

update storage.buckets
set allowed_mime_types = array['image/webp']
where id = 'product-gallery';

alter table public.product_media add constraint product_media_excludes_gallery_staging
check (source <> 'storage' or not starts_with(storage_key, 'product-gallery-staging/'));

commit;
