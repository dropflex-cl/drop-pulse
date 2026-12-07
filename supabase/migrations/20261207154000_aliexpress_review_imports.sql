begin;

create table public.review_imports (
    id uuid primary key default gen_random_uuid(),
    product_id uuid not null references public.products on delete cascade,
    status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
    step text not null default 'reading' check (step in ('reading', 'saving')),
    read_count integer not null default 0 check (read_count >= 0),
    total_count integer check (total_count >= 0),
    imported_count integer not null default 0 check (imported_count >= 0),
    skipped_count integer not null default 0 check (skipped_count >= 0),
    source_item_id text,
    source_average numeric,
    source_total numeric,
    source_photo_total numeric,
    partial boolean not null default false,
    error_code text,
    created_at timestamptz not null default now()
);

create unique index review_imports_one_running on public.review_imports (product_id) where status = 'running';
create index review_imports_latest on public.review_imports (product_id, created_at desc);

-- Keep both source texts and the provenance separate from replaceable PDP documents.
create table public.product_review_import_details (
    product_id uuid not null references public.products on delete cascade,
    review_id public.product_key not null,
    source_item_id public.product_key not null,
    external_id public.product_key not null,
    body_original text,
    body_translated text,
    buyer_country text,
    variant text,
    helpful_count numeric not null,
    primary key (product_id, review_id)
);

alter table public.review_imports enable row level security;
alter table public.product_review_import_details enable row level security;
revoke all on public.review_imports, public.product_review_import_details from public, anon, authenticated;
grant select, insert, update, delete on public.review_imports, public.product_review_import_details to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-references', 'product-references', false, 8388608, array['image/webp'])
on conflict (id) do nothing;

-- Serialize with full document saves, then commit the reviews, media and progress together.
create function public.save_imported_reviews(p_import_id uuid, p_reviews jsonb, p_read_count integer)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
    job public.review_imports;
    review jsonb;
    photo jsonb;
    review_key text;
    source_url text;
    saved text[] := array[]::text[];
    skipped integer := 0;
    photo_position integer;
begin
    perform 1 from public.products p
    join public.review_imports i on i.product_id = p.id
    where i.id = p_import_id
    for no key update of p;

    select * into job from public.review_imports
    where id = p_import_id and status = 'running' and step = 'saving'
    for update;
    if not found then
        raise exception using errcode = 'PT409', message = 'The review import is no longer active';
    end if;

    source_url := 'https://es.aliexpress.com/item/' || job.source_item_id || '.html';
    for review in select value from jsonb_array_elements(p_reviews) loop
        review_key := review ->> 'id';
        insert into public.product_reviews (product_id, id, author, body_html, rating, verified_purchase, date, status, evidence_id)
        values (job.product_id, review_key, review ->> 'author', review ->> 'body_html',
            (review ->> 'rating')::numeric, false, (review ->> 'date')::timestamptz, 'draft', review_key)
        on conflict (product_id, id) do nothing;
        if not found then
            skipped := skipped + 1;
            continue;
        end if;

        insert into public.product_evidence (product_id, id, status, kind, source_url, source_reference)
        values (job.product_id, review_key, 'pending', 'customer_submission', source_url, review ->> 'external_id')
        on conflict (product_id, id) do nothing;
        insert into public.product_review_import_details (
            product_id, review_id, source_item_id, external_id, body_original, body_translated, buyer_country, variant, helpful_count
        ) values (
            job.product_id, review_key, job.source_item_id, review ->> 'external_id', review ->> 'body_original',
            review ->> 'body_translated', review ->> 'buyer_country', review ->> 'variant', (review ->> 'helpful_count')::numeric
        ) on conflict (product_id, review_id) do update set
            source_item_id = excluded.source_item_id, external_id = excluded.external_id,
            body_original = excluded.body_original, body_translated = excluded.body_translated,
            buyer_country = excluded.buyer_country, variant = excluded.variant, helpful_count = excluded.helpful_count;

        photo_position := 0;
        for photo in select value from jsonb_array_elements(review -> 'photos') loop
            insert into public.product_media (product_id, id, type, source, storage_key, mime_type, width, height, evidence_id)
            values (job.product_id, photo ->> 'id', 'image', 'storage', photo ->> 'storage_key', 'image/webp',
                (photo ->> 'width')::integer, (photo ->> 'height')::integer, review_key);
            insert into public.product_review_media (product_id, review_id, position, media_id)
            values (job.product_id, review_key, photo_position, photo ->> 'id');
            photo_position := photo_position + 1;
        end loop;
        saved := array_append(saved, review_key);
    end loop;

    update public.review_imports
    set imported_count = imported_count + cardinality(saved),
        skipped_count = skipped_count + skipped,
        read_count = p_read_count
    where id = p_import_id;
    if cardinality(saved) > 0 then
        update public.products set updated_at = statement_timestamp() where id = job.product_id;
    end if;
    return saved;
end;
$$;

revoke all on function public.save_imported_reviews(uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.save_imported_reviews(uuid, jsonb, integer) to service_role;

commit;
