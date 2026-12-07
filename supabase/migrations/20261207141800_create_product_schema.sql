-- DropFlex. Persistent product structure from docs/product.json, schema version 1.
-- Every child belongs to one product. Composite references keep its graph isolated.
-- Use one transaction for a graph write. Deferred references let a section and its
-- required action, or a product and its default variant, be created together.
-- The schema annotations and demo observations in product.json are reference material.

begin;

create domain public.product_key as text check (btrim(value) <> '');
create domain public.product_currency as text check (value ~ '^[A-Z]{3}$');
create domain public.product_amount as numeric(14, 2)
    check (value >= 0 and value <> 'NaN'::numeric);

create table public.products (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    shopify_product_id text check (shopify_product_id ~ '^[0-9]+$'),
    shopify_gid public.product_key,
    title public.product_key not null,
    handle public.product_key,
    vendor text,
    product_type text,
    category text,
    tags text[],
    description text,
    description_html text,
    base_info text,
    locale text,
    market text check (market ~ '^[A-Z]{2}$'),
    currency public.product_currency not null,
    price public.product_amount,
    compare_at_price public.product_amount,
    cost public.product_amount,
    shopify_status text check (shopify_status in ('active', 'draft', 'archived', 'unlisted')),
    pdp_status text not null default 'draft' check (pdp_status in ('draft', 'review', 'active', 'archived')),
    url text,
    seo_title text,
    seo_description text,
    seo_canonical_url text,
    seo_share_media_id public.product_key,
    pdp_schema_version smallint not null default 1 check (pdp_schema_version = 1),
    pdp_profile text check (pdp_profile in ('custom', 'mentor_pdf', 'petspup_demo', 'shrine_base')),
    default_variant_id public.product_key,
    appearance jsonb check (jsonb_typeof(appearance) = 'object'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, shopify_product_id),
    unique (id, currency)
);

create index products_user_updated_idx on public.products (user_id, updated_at desc);

comment on column public.products.price is
    'Base price when no default variant is set. product_documents reads variant prices when available.';
comment on column public.products.appearance is
    'Product-wide visual tokens and presentation options from pdp.appearance.';

create function public.set_product_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at := statement_timestamp();
    return new;
end;
$$;

create trigger products_set_updated_at
before update on public.products
for each row execute function public.set_product_updated_at();

create table public.product_evidence (
    product_id uuid not null references public.products on delete cascade,
    id public.product_key not null,
    status text not null check (status in ('pending', 'verified', 'placeholder', 'rejected')),
    kind text not null check (kind in (
        'verified_purchase', 'merchant_record', 'customer_submission', 'measurement', 'policy', 'other'
    )),
    source_url text,
    source_reference text,
    verified_at timestamptz,
    release_status text check (release_status in ('pending', 'granted', 'withdrawn', 'not_applicable')),
    notes text,
    primary key (product_id, id)
);

create table public.product_media (
    product_id uuid not null references public.products on delete cascade,
    id public.product_key not null,
    type text not null check (type in ('image', 'video', 'external_video', 'model_3d', 'document')),
    source text not null check (source in ('shopify', 'url', 'theme_asset', 'storage')),
    url public.product_key,
    shopify_gid public.product_key,
    storage_key public.product_key,
    asset_key public.product_key,
    alt text,
    decorative boolean,
    width integer check (width > 0),
    height integer check (height > 0),
    mime_type text,
    poster_id public.product_key,
    mobile_media_id public.product_key,
    duration_seconds numeric check (duration_seconds >= 0 and duration_seconds < 'Infinity'::numeric),
    focal_x numeric check (focal_x between 0 and 1),
    focal_y numeric check (focal_y between 0 and 1),
    transcript_html text,
    evidence_id public.product_key,
    primary key (product_id, id),
    foreign key (product_id, poster_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, mobile_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred,
    check (num_nonnulls(focal_x, focal_y) in (0, 2)),
    check (case source
        when 'shopify' then shopify_gid is not null
        when 'url' then url is not null
        when 'theme_asset' then asset_key is not null
        when 'storage' then storage_key is not null
    end)
);

alter table public.products add constraint products_seo_share_media_fk
    foreign key (id, seo_share_media_id) references public.product_media deferrable initially deferred;

create table public.product_media_captions (
    product_id uuid not null,
    media_id public.product_key not null,
    position integer not null check (position >= 0),
    url public.product_key not null,
    language public.product_key not null,
    label text,
    primary key (product_id, media_id, position),
    foreign key (product_id, media_id) references public.product_media on delete cascade
);

create table public.product_options (
    product_id uuid not null references public.products on delete cascade,
    name public.product_key not null,
    position integer not null check (position >= 0),
    display text check (display in ('button', 'dropdown', 'swatch', 'image')),
    primary key (product_id, name),
    unique (product_id, position) deferrable initially immediate
);

create table public.product_option_values (
    product_id uuid not null,
    option_name public.product_key not null,
    value public.product_key not null,
    position integer not null check (position >= 0),
    swatch_color text,
    swatch_media_id public.product_key,
    primary key (product_id, option_name, value),
    unique (product_id, option_name, position) deferrable initially immediate,
    foreign key (product_id, option_name) references public.product_options on delete cascade,
    foreign key (product_id, swatch_media_id) references public.product_media deferrable initially deferred
);

create table public.product_variants (
    product_id uuid not null,
    id public.product_key not null,
    position integer not null check (position >= 0),
    shopify_variant_id public.product_key,
    shopify_gid public.product_key,
    title text,
    sku text,
    barcode text,
    price public.product_amount not null,
    compare_at_price public.product_amount,
    currency public.product_currency not null,
    available boolean not null,
    inventory_quantity integer,
    inventory_source text check (inventory_source in ('shopify', 'external', 'untracked')),
    inventory_policy text check (inventory_policy in ('deny', 'continue')),
    inventory_as_of timestamptz,
    requires_shipping boolean,
    selling_plan_ids public.product_key[],
    url text,
    primary key (product_id, id),
    unique (product_id, position) deferrable initially immediate,
    unique (product_id, shopify_variant_id),
    foreign key (product_id, currency) references public.products (id, currency) on delete cascade
        deferrable initially deferred
);

alter table public.products add constraint products_default_variant_fk
    foreign key (id, default_variant_id) references public.product_variants deferrable initially deferred;

create table public.product_variant_options (
    product_id uuid not null,
    variant_id public.product_key not null,
    option_name public.product_key not null,
    option_value public.product_key not null,
    primary key (product_id, variant_id, option_name),
    foreign key (product_id, variant_id) references public.product_variants on delete cascade,
    foreign key (product_id, option_name, option_value) references public.product_option_values
        deferrable initially deferred
);

create table public.product_variant_media (
    product_id uuid not null,
    variant_id public.product_key not null,
    position integer not null check (position >= 0),
    media_id public.product_key not null,
    primary key (product_id, variant_id, position),
    foreign key (product_id, variant_id) references public.product_variants on delete cascade,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred
);

create table public.product_campaigns (
    product_id uuid not null references public.products on delete cascade,
    id public.product_key not null,
    name public.product_key not null,
    headline text,
    subtitle text,
    tagline jsonb check (jsonb_typeof(tagline) = 'object'),
    status text not null check (status in ('draft', 'active', 'ended')),
    starts_at timestamptz,
    ends_at timestamptz,
    time_zone text,
    offer_kind text check (offer_kind in (
        'amount', 'percent', 'up_to_percent', 'free_gift', 'free_shipping', 'bundle', 'other'
    )),
    discount_percent numeric check (discount_percent between 0 and 100),
    discount_amount public.product_amount,
    free_shipping boolean,
    delivery_cutoff_at timestamptz,
    ad_reference jsonb check (jsonb_typeof(ad_reference) = 'object'),
    evidence_id public.product_key,
    primary key (product_id, id),
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred,
    check (ends_at >= starts_at)
);

create table public.product_packs (
    product_id uuid not null,
    id public.product_key not null,
    provider_deal_id public.product_key,
    title public.product_key not null,
    subtitle text,
    badge text,
    savings_label text,
    caption text,
    paid_units integer not null check (paid_units > 0),
    received_units integer not null check (received_units >= paid_units),
    media_id public.product_key,
    price public.product_amount not null,
    compare_at_price public.product_amount,
    currency public.product_currency not null,
    unit_price public.product_amount,
    savings_amount public.product_amount,
    savings_percent numeric check (savings_percent between 0 and 100),
    comparison_basis text check (comparison_basis in (
        'same_quantity_list_price', 'single_unit_price', 'merchant_reference', 'provider'
    )),
    discount_type text check (discount_type in ('none', 'percent', 'fixed_amount', 'fixed_price', 'provider')),
    discount_value numeric check (discount_value >= 0 and discount_value < 'Infinity'::numeric),
    available boolean not null,
    free_shipping boolean,
    selling_plan_id public.product_key,
    variant_selection_per_unit boolean,
    customer_quantity_selector boolean,
    campaign_id public.product_key,
    primary key (product_id, id),
    foreign key (product_id, currency) references public.products (id, currency) on delete cascade
        deferrable initially deferred,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, campaign_id) references public.product_campaigns deferrable initially deferred
);

create table public.product_pack_variants (
    product_id uuid not null,
    pack_id public.product_key not null,
    position integer not null check (position >= 0),
    variant_id public.product_key not null,
    primary key (product_id, pack_id, position),
    foreign key (product_id, pack_id) references public.product_packs on delete cascade,
    foreign key (product_id, variant_id) references public.product_variants deferrable initially deferred
);

create table public.product_campaign_packs (
    product_id uuid not null,
    campaign_id public.product_key not null,
    position integer not null check (position >= 0),
    pack_id public.product_key not null,
    primary key (product_id, campaign_id, position),
    foreign key (product_id, campaign_id) references public.product_campaigns on delete cascade,
    foreign key (product_id, pack_id) references public.product_packs deferrable initially deferred
);

create table public.product_pack_gifts (
    product_id uuid not null,
    pack_id public.product_key not null,
    id public.product_key not null,
    position integer not null check (position >= 0),
    quantity integer not null check (quantity > 0),
    gift_product_ref public.product_key,
    label text,
    media_id public.product_key,
    value public.product_amount,
    show_value boolean,
    include_in_compare_at boolean,
    match_paid_quantity boolean,
    subscription_only boolean,
    primary key (product_id, pack_id, id),
    unique (product_id, pack_id, position) deferrable initially immediate,
    foreign key (product_id, pack_id) references public.product_packs on delete cascade,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred
);

create table public.product_pack_gift_variants (
    product_id uuid not null,
    pack_id public.product_key not null,
    gift_id public.product_key not null,
    position integer not null check (position >= 0),
    variant_ref public.product_key not null,
    primary key (product_id, pack_id, gift_id, position),
    foreign key (product_id, pack_id, gift_id) references public.product_pack_gifts on delete cascade
);

comment on column public.product_pack_gifts.gift_product_ref is
    'Gift target from gift.product_id. It may be a catalog ID or a reference from a bundle provider.';
comment on column public.product_pack_gift_variants.variant_ref is
    'Variant of the gift target. Gifts can belong to an external product.';

create table public.product_reviews (
    product_id uuid not null references public.products on delete cascade,
    id public.product_key not null,
    author text,
    location text,
    title text,
    body_html text,
    rating numeric check (rating between 0 and 5),
    verified_purchase boolean,
    date timestamptz,
    avatar_id public.product_key,
    evidence_id public.product_key,
    status text not null check (status in ('published', 'draft', 'placeholder', 'hidden')),
    link text,
    link_label text,
    primary key (product_id, id),
    foreign key (product_id, avatar_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred
);

create table public.product_review_media (
    product_id uuid not null,
    review_id public.product_key not null,
    position integer not null check (position >= 0),
    media_id public.product_key not null,
    primary key (product_id, review_id, position),
    foreign key (product_id, review_id) references public.product_reviews on delete cascade,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred
);

-- Storefront is a per-product snapshot. Brand-level fields are grouped with its policies,
-- navigation, payment methods and newsletter instead of being repeated on every section.
create table public.product_storefronts (
    product_id uuid primary key references public.products on delete cascade,
    store_id public.product_key,
    domain text,
    name text,
    legal_name text,
    registration_number text,
    legal_address text,
    contact_email text,
    support_phone text,
    brand_summary jsonb check (jsonb_typeof(brand_summary) = 'object'),
    logo_id public.product_key,
    footer_logo_id public.product_key,
    footer_branding text,
    footer_copyright text,
    logo_link text,
    foreign key (product_id, logo_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, footer_logo_id) references public.product_media deferrable initially deferred
);

create table public.product_policies (
    product_id uuid not null references public.product_storefronts on delete cascade,
    id public.product_key not null,
    type text not null check (type in ('shipping', 'refund', 'terms', 'privacy', 'contact', 'other')),
    label public.product_key not null,
    url public.product_key not null,
    shopify_handle public.product_key,
    effective_at timestamptz,
    market text,
    primary key (product_id, id)
);

create table public.product_payment_methods (
    product_id uuid not null references public.product_storefronts on delete cascade,
    code public.product_key not null,
    position integer not null check (position >= 0),
    label text,
    logo_id public.product_key,
    enabled boolean,
    primary key (product_id, code),
    unique (product_id, position) deferrable initially immediate,
    foreign key (product_id, logo_id) references public.product_media deferrable initially deferred
);

create table public.product_navigation_items (
    product_id uuid not null references public.product_storefronts on delete cascade,
    menu text not null check (menu in ('navigation', 'footer_navigation', 'social_links')),
    path integer[] not null,
    parent_path integer[] generated always as (
        case when cardinality(path) > 1 then path[1:cardinality(path) - 1] end
    ) stored,
    label public.product_key not null,
    url text,
    policy_id public.product_key,
    primary key (product_id, menu, path),
    check (array_ndims(path) = 1 and array_lower(path, 1) = 1 and cardinality(path) > 0),
    check (0 <= all (path) and array_position(path, null) is null),
    foreign key (product_id, menu, parent_path) references public.product_navigation_items
        on delete cascade deferrable initially deferred,
    foreign key (product_id, policy_id) references public.product_policies deferrable initially deferred
);

create table public.product_newsletters (
    product_id uuid primary key references public.product_storefronts on delete cascade,
    heading text,
    body jsonb check (jsonb_typeof(body) = 'object'),
    placeholder text,
    button_label text,
    consent_html text,
    privacy_policy_id public.product_key,
    provider text,
    success_message text,
    foreign key (product_id, privacy_policy_id) references public.product_policies deferrable initially deferred
);

create table public.product_delivery (
    product_id uuid primary key references public.products on delete cascade,
    summary jsonb check (jsonb_typeof(summary) = 'object'),
    policy_id public.product_key,
    free_shipping boolean,
    shipping_cost public.product_amount,
    currency public.product_currency,
    coverage text,
    excluded_zones public.product_key[],
    tracking_url text,
    preparation_min_days integer check (preparation_min_days >= 0),
    preparation_max_days integer check (preparation_max_days >= preparation_min_days and preparation_max_days >= 0),
    transit_min_days integer check (transit_min_days >= 0),
    transit_max_days integer check (transit_max_days >= transit_min_days and transit_max_days >= 0),
    day_basis text check (day_basis in ('business', 'calendar')),
    eta_starts_from text check (eta_starts_from in ('order', 'payment', 'dispatch')),
    date_format text,
    weekday_labels public.product_key[],
    month_labels public.product_key[],
    foreign key (product_id, currency) references public.products (id, currency) deferrable initially deferred,
    foreign key (product_id, policy_id) references public.product_policies deferrable initially deferred
);

create table public.product_delivery_packs (
    product_id uuid not null references public.product_delivery on delete cascade,
    position integer not null check (position >= 0),
    pack_id public.product_key not null,
    primary key (product_id, position),
    foreign key (product_id, pack_id) references public.product_packs deferrable initially deferred
);

create table public.product_delivery_milestones (
    product_id uuid not null references public.product_delivery on delete cascade,
    id public.product_key not null,
    position integer not null check (position >= 0),
    title text,
    detail jsonb check (jsonb_typeof(detail) = 'object'),
    icon jsonb check (jsonb_typeof(icon) = 'object'),
    icon_media_id public.product_key generated always as (icon ->> 'image_id') stored,
    min_days integer check (min_days >= 0),
    max_days integer check (max_days >= min_days and max_days >= 0),
    primary key (product_id, id),
    unique (product_id, position) deferrable initially immediate,
    foreign key (product_id, icon_media_id) references public.product_media deferrable initially deferred
);

create table public.product_guarantees (
    product_id uuid primary key references public.products on delete cascade,
    policy_id public.product_key,
    days integer check (days > 0),
    day_basis text check (day_basis in ('calendar', 'business')),
    starts_from text check (starts_from in ('delivery', 'purchase', 'dispatch')),
    label text,
    subtitle text,
    body_html text,
    conditions_html text,
    minimum_usage_days integer check (minimum_usage_days >= 0),
    max_open_units integer check (max_open_units >= 0),
    refund_scope text,
    return_shipping_paid_by text check (return_shipping_paid_by in ('merchant', 'customer', 'depends')),
    request_contact text,
    checkpoints public.product_key[],
    evidence_id public.product_key,
    foreign key (product_id, policy_id) references public.product_policies deferrable initially deferred,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred
);

-- Singleton content belongs to the section instance. Repeated blocks, list references,
-- comparison cells, actions, timers and ratings are stored in child tables.
create table public.product_sections (
    product_id uuid not null references public.products on delete cascade,
    id public.product_key not null,
    type text not null,
    region text not null,
    position integer not null check (position >= 0),
    enabled boolean not null default true,
    content jsonb not null default '{}' check (jsonb_typeof(content) = 'object'),
    presentation jsonb check (jsonb_typeof(presentation) = 'object'),
    shopify jsonb check (jsonb_typeof(shopify) = 'object'),
    campaign_id public.product_key generated always as (content ->> 'campaign_id') stored,
    default_pack_id public.product_key generated always as (content ->> 'default_pack_id') stored,
    featured_item_id public.product_key generated always as (content ->> 'featured_item_id') stored,
    rating_target_section_id public.product_key generated always as (content ->> 'rating_target_section_id') stored,
    trigger_section_id public.product_key generated always as (content ->> 'trigger_section_id') stored,
    trust_badge_media_id public.product_key generated always as (content ->> 'trust_badge_media_id') stored,
    payment_media_id public.product_key generated always as (content ->> 'payment_media_id') stored,
    thumbnail_id public.product_key generated always as (content ->> 'thumbnail_id') stored,
    stage_media_id public.product_key generated always as (content ->> 'stage_media_id') stored,
    policy_id public.product_key generated always as (content ->> 'policy_id') stored,
    shipping_policy_id public.product_key generated always as (content ->> 'shipping_policy_id') stored,
    guarantee_policy_id public.product_key generated always as (content ->> 'guarantee_policy_id') stored,
    claim_evidence_id public.product_key generated always as (content ->> 'claim_evidence_id') stored,
    stock_evidence_id public.product_key generated always as (content #>> '{inventory_notice,evidence_id}') stored,
    alert_evidence_id public.product_key generated always as (content #>> '{alert,evidence_id}') stored,
    size_guide_media_id public.product_key generated always as (content #>> '{size_guide,media_id}') stored,
    icon_media_id public.product_key generated always as (content #>> '{icon,image_id}') stored,
    prefix_icon_media_id public.product_key generated always as (content #>> '{prefix_icon,image_id}') stored,
    suffix_icon_media_id public.product_key generated always as (content #>> '{suffix_icon,image_id}') stored,
    secondary_prefix_media_id public.product_key generated always as (content #>> '{secondary_prefix_icon,image_id}') stored,
    secondary_suffix_media_id public.product_key generated always as (content #>> '{secondary_suffix_icon,image_id}') stored,
    primary_cta_slot text generated always as (
        case when type in ('purchase_trust', 'sticky_purchase') then 'cta' end
    ) stored,
    primary key (product_id, id),
    unique (product_id, id, type),
    unique (product_id, position) deferrable initially immediate,
    foreign key (product_id, campaign_id) references public.product_campaigns deferrable initially deferred,
    foreign key (product_id, default_pack_id) references public.product_packs deferrable initially deferred,
    foreign key (product_id, rating_target_section_id) references public.product_sections deferrable initially deferred,
    foreign key (product_id, trigger_section_id) references public.product_sections deferrable initially deferred,
    foreign key (product_id, trust_badge_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, payment_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, thumbnail_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, stage_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, policy_id) references public.product_policies deferrable initially deferred,
    foreign key (product_id, shipping_policy_id) references public.product_policies deferrable initially deferred,
    foreign key (product_id, guarantee_policy_id) references public.product_policies deferrable initially deferred,
    foreign key (product_id, claim_evidence_id) references public.product_evidence deferrable initially deferred,
    foreign key (product_id, stock_evidence_id) references public.product_evidence deferrable initially deferred,
    foreign key (product_id, alert_evidence_id) references public.product_evidence deferrable initially deferred,
    foreign key (product_id, size_guide_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, icon_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, prefix_icon_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, suffix_icon_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, secondary_prefix_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, secondary_suffix_media_id) references public.product_media deferrable initially deferred,
    constraint product_sections_type_region_check check (case type
        when 'announcement_bar' then region = 'header'
        when 'site_header' then region = 'header'
        when 'gallery' then region = 'product_main'
        when 'identity' then region = 'product_main'
        when 'benefits' then region = 'product_main'
        when 'pricing_packs' then region = 'product_main'
        when 'purchase_trust' then region = 'product_main'
        when 'sticky_purchase' then region = 'overlay'
        when 'offer_ticker' then region in ('body', 'header')
        when 'guarantee' then region in ('body', 'product_main')
        when 'written_reviews' then region in ('body', 'product_main')
        when 'description' then region in ('body', 'product_main')
        when 'accordion_note' then region in ('body', 'product_main')
        when 'shipping_timeline' then region in ('body', 'product_main')
        when 'inline_notice' then region = 'product_main'
        when 'static_divider' then region in ('body', 'footer')
        when 'site_footer' then region = 'footer'
        when 'app_block' then region in ('body', 'product_main')
        else type in (
            'testimonials_video', 'animated_separator', 'comparison', 'journey',
            'faq', 'community', 'recommendations'
        ) and region = 'body'
    end),
    constraint product_sections_content_keys_check check (
        (content - case type
            when 'announcement_bar' then array['campaign_id','title','subtitle','icon','phrase','show_icon','show_phrase','show_button','show_ribbon']
            when 'site_header' then array['store_ref','menu_handle','secondary_menu_handle']
            when 'gallery' then array['featured_item_id','trust_badge_media_id']
            when 'identity' then array['title_override','benefit_line','rating_target_section_id']
            when 'benefits' then array['source_html']
            when 'pricing_packs' then array['heading','native_badge','default_pack_id','provider','provider_config_id','show_price','show_compare_at_price','show_per_unit','show_savings','hide_unavailable_variants','update_native_price']
            when 'purchase_trust' then array['prefix_icon','suffix_icon','secondary_prefix_icon','secondary_suffix_icon','button_states','payment_intro','payment_media_id','show_payment','inventory_notice','alert','shipping_summary','shipping_policy_id','guarantee_summary','guarantee_policy_id','size_guide']
            when 'sticky_purchase' then array['trigger','trigger_section_id','scroll_threshold_px','thumbnail_id','rating_label','use_selected_variant','use_selected_pack']
            when 'testimonials_video' then array['label','heading','claim','claim_evidence_id','verified_label','autoplay_muted','loop_media','show_video_controls','claim_metric']
            when 'animated_separator' then array['text','show_arrow']
            when 'comparison' then array['show_label','label','title','subtitle','show_button']
            when 'journey' then array['show_label','label','title','intro','closing','show_button']
            when 'faq' then array['show_label','label','title_top','title_big','title_bottom','intro','show_stage','stage_media_id','show_chips','chips','hint','first_open','one_at_a_time','show_button']
            when 'community' then array['show_label','label','title','description','show_button']
            when 'offer_ticker' then array['campaign_id']
            when 'guarantee' then array['label','subtitle','unit_label','show_shield','show_checks','checkpoints','show_photos','show_link','policy_link_label','policy_id']
            when 'written_reviews' then array['heading','intro','provider','show_rating','show_verified','empty_state']
            when 'description' then array['heading','body_html_override']
            when 'accordion_note' then array['heading','body_html','page_handle','icon','initially_open']
            when 'shipping_timeline' then array['heading','show_estimates']
            when 'inline_notice' then array['message','campaign_id']
            when 'recommendations' then array['title','strategy']
            when 'site_footer' then array['store_ref','about_heading','navigation_heading','menu_handle']
            when 'app_block' then array['provider','block_type','configuration_ref']
            else array[]::text[]
        end) = '{}'
    ),
    constraint product_sections_app_fields_check check (
        type <> 'app_block' or (
            content ?& array['provider', 'block_type']
            and (jsonb_typeof(content -> 'provider') = 'string' and btrim(content ->> 'provider') <> '')
            and (jsonb_typeof(content -> 'block_type') = 'string' and btrim(content ->> 'block_type') <> '')
        )
    )
);

create table public.product_section_ctas (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text not null,
    slot text not null check (slot in ('cta', 'secondary_cta')),
    label public.product_key not null,
    aria_label text,
    action text not null check (action in (
        'scroll_to_section', 'select_pack', 'add_to_cart', 'checkout', 'open_url', 'open_cart'
    )),
    target_section_id public.product_key,
    target_pack_id public.product_key,
    url public.product_key,
    target text check (target in ('_self', '_blank')),
    icon jsonb check (jsonb_typeof(icon) = 'object'),
    icon_media_id public.product_key generated always as (icon ->> 'image_id') stored,
    visible_on text check (visible_on in ('all', 'desktop', 'mobile')),
    primary key (product_id, section_id, slot),
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade,
    foreign key (product_id, target_section_id) references public.product_sections deferrable initially deferred,
    foreign key (product_id, target_pack_id) references public.product_packs deferrable initially deferred,
    foreign key (product_id, icon_media_id) references public.product_media deferrable initially deferred,
    check (section_type in (
        'announcement_bar', 'purchase_trust', 'sticky_purchase', 'comparison',
        'journey', 'faq', 'community', 'guarantee', 'written_reviews'
    )),
    check (slot <> 'secondary_cta' or section_type = 'purchase_trust'),
    check (action <> 'scroll_to_section' or target_section_id is not null),
    check (action <> 'select_pack' or target_pack_id is not null),
    check (action <> 'open_url' or url is not null)
);

alter table public.product_sections add constraint product_sections_primary_cta_fk
    foreign key (product_id, id, primary_cta_slot) references public.product_section_ctas
    deferrable initially deferred;

create table public.product_section_counters (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text not null check (section_type in ('announcement_bar', 'offer_ticker')),
    mode text not null check (mode in ('fixed_end', 'local_midnight', 'loop', 'hidden')),
    ends_at timestamptz,
    time_zone text,
    start_minutes integer check (start_minutes > 0),
    reset_at_remaining_minutes integer check (reset_at_remaining_minutes >= 0),
    show_hours boolean,
    label text,
    hours_label text,
    minutes_label text,
    seconds_label text,
    on_expiry text check (on_expiry in ('hide', 'show_expired', 'redirect', 'restart')),
    expiry_label text,
    expiry_url text,
    primary key (product_id, section_id),
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade,
    check (mode <> 'fixed_end' or ends_at is not null),
    check (mode <> 'local_midnight' or time_zone is not null),
    check (mode <> 'loop' or (
        start_minutes is not null and reset_at_remaining_minutes is not null
        and reset_at_remaining_minutes < start_minutes
    ))
);

create table public.product_section_ratings (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text generated always as ('identity') stored,
    value numeric not null check (value >= 0),
    scale integer not null check (scale > 0),
    count integer check (count >= 0),
    label jsonb check (jsonb_typeof(label) = 'object'),
    provider text,
    source_url text,
    evidence_id public.product_key,
    as_of timestamptz,
    primary key (product_id, section_id),
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred,
    check (value <= scale)
);

create table public.product_section_items (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text not null,
    slot text not null,
    id public.product_key not null,
    position integer not null check (position >= 0),
    role text,
    title text,
    label text,
    text text,
    question text,
    answer_html text,
    icon jsonb check (jsonb_typeof(icon) = 'object'),
    icon_image_id public.product_key generated always as (icon ->> 'image_id') stored,
    media_id public.product_key,
    icon_media_id public.product_key,
    poster_id public.product_key,
    before_media_id public.product_key,
    after_media_id public.product_key,
    review_id public.product_key,
    evidence_id public.product_key,
    campaign_id public.product_key,
    pack_id public.product_key,
    guarantee_policy_id public.product_key,
    rating numeric check (rating between 0 and 5),
    verified_purchase boolean,
    attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
    gallery_item_id public.product_key generated always as (
        case when section_type = 'gallery' then id end
    ) stored,
    primary key (product_id, section_id, slot, id),
    unique (product_id, section_id, slot, position) deferrable initially immediate,
    unique (product_id, gallery_item_id),
    unique (product_id, section_id, gallery_item_id),
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade,
    foreign key (product_id, icon_image_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, icon_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, poster_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, before_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, after_media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, review_id) references public.product_reviews deferrable initially deferred,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred,
    foreign key (product_id, campaign_id) references public.product_campaigns deferrable initially deferred,
    foreign key (product_id, pack_id) references public.product_packs deferrable initially deferred,
    foreign key (product_id, guarantee_policy_id) references public.product_policies deferrable initially deferred,
    constraint product_section_items_slot_check check (case section_type
        when 'announcement_bar' then slot = 'ribbon' and position < 8
        when 'offer_ticker' then slot = 'items' and position < 8
        when 'gallery' then slot = 'items'
        when 'benefits' then slot = 'items'
        when 'pricing_packs' then slot = 'badge_icons' and position < 2
        when 'testimonials_video' then slot = 'items' and position < 5
        when 'journey' then slot = 'cards' and position < 6
        when 'faq' then slot = 'items' and position < 8
        when 'community' then slot = 'photos' and position < 12
        else false
    end),
    constraint product_section_items_required_fields_check check (case section_type
        when 'gallery' then media_id is not null and role is not null and role in (
            'offer_cover', 'problem', 'symptoms', 'benefits', 'mechanism',
            'before_after', 'social_proof', 'usage', 'guarantee', 'other'
        )
        when 'journey' then nullif(btrim(title), '') is not null and role is not null and role in (
            'state_a', 'origin', 'solution', 'step', 'state_b'
        )
        when 'faq' then nullif(btrim(question), '') is not null and answer_html is not null
        when 'community' then media_id is not null
        when 'testimonials_video' then media_id is not null
        when 'benefits' then nullif(btrim(text), '') is not null
        when 'announcement_bar' then nullif(btrim(text), '') is not null
        when 'offer_ticker' then nullif(btrim(text), '') is not null
        else true
    end),
    constraint product_section_items_attribute_keys_check check (
        (attributes - case section_type
            when 'gallery' then array['alt_override','caption','objection','subtitle','overlay_texts','badge_texts','points','steps','before_label','after_label','elapsed_time_label']
            when 'journey' then array['badge_style','body','media_position']
            when 'testimonials_video' then array['name','quote','objection']
            when 'community' then array['caption','alt_override']
            when 'announcement_bar' then array['highlighted','url']
            when 'offer_ticker' then array['highlighted','url']
            when 'pricing_packs' then array['symbol','filled']
            else array[]::text[]
        end) = '{}'
    ),
    constraint product_section_items_fields_by_type_check check (
        (role is null or section_type in ('gallery', 'journey'))
        and (title is null or section_type in ('gallery', 'journey'))
        and (label is null or section_type in ('benefits', 'journey', 'pricing_packs'))
        and (text is null or section_type in ('benefits', 'announcement_bar', 'offer_ticker'))
        and (num_nonnulls(question, answer_html, icon_media_id) = 0 or section_type = 'faq')
        and (icon is null or section_type in ('benefits', 'announcement_bar', 'offer_ticker'))
        and (media_id is null or section_type in ('gallery','journey','community','testimonials_video','pricing_packs'))
        and (num_nonnulls(poster_id, review_id, rating, verified_purchase) = 0 or section_type = 'testimonials_video')
        and (num_nonnulls(before_media_id, after_media_id, pack_id, guarantee_policy_id) = 0 or section_type = 'gallery')
        and (campaign_id is null or section_type in ('gallery', 'announcement_bar', 'offer_ticker'))
        and (evidence_id is null or section_type <> 'pricing_packs')
    )
);

alter table public.product_sections add constraint product_sections_featured_item_fk
    foreign key (product_id, id, featured_item_id)
    references public.product_section_items (product_id, section_id, gallery_item_id)
    deferrable initially deferred;

create table public.product_gallery_item_variants (
    product_id uuid not null,
    gallery_item_id public.product_key not null,
    position integer not null check (position >= 0),
    variant_id public.product_key not null,
    primary key (product_id, gallery_item_id, position),
    foreign key (product_id, gallery_item_id)
        references public.product_section_items (product_id, gallery_item_id) on delete cascade,
    foreign key (product_id, variant_id) references public.product_variants deferrable initially deferred
);

create table public.product_comparison_columns (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text generated always as ('comparison') stored,
    id public.product_key not null,
    position integer not null check (position between 0 and 2),
    role text not null check (role in ('product', 'alternative')),
    title public.product_key not null,
    media_id public.product_key,
    icon jsonb check (jsonb_typeof(icon) = 'object'),
    icon_media_id public.product_key generated always as (icon ->> 'image_id') stored,
    badge text,
    primary key (product_id, section_id, id),
    unique (product_id, section_id, position) deferrable initially immediate,
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, icon_media_id) references public.product_media deferrable initially deferred
);

create table public.product_comparison_rows (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text generated always as ('comparison') stored,
    id public.product_key not null,
    position integer not null check (position between 0 and 9),
    label public.product_key not null,
    detail text,
    primary key (product_id, section_id, id),
    unique (product_id, section_id, position) deferrable initially immediate,
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade
);

create table public.product_comparison_cells (
    product_id uuid not null,
    section_id public.product_key not null,
    row_id public.product_key not null,
    column_id public.product_key not null,
    state text not null check (state in ('yes', 'no', 'partial', 'unknown', 'text')),
    label text,
    evidence_id public.product_key,
    primary key (product_id, section_id, row_id, column_id),
    foreign key (product_id, section_id, row_id) references public.product_comparison_rows on delete cascade,
    foreign key (product_id, section_id, column_id) references public.product_comparison_columns on delete cascade,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred
);

-- Each ordered reference list keeps the same JSON name in slot. Generated keys enforce its target.
create table public.product_section_links (
    product_id uuid not null,
    section_id public.product_key not null,
    section_type text not null,
    slot text not null,
    position integer not null check (position >= 0),
    target_id public.product_key not null,
    pack_id public.product_key generated always as (case when slot = 'pack_ids' then target_id end) stored,
    method_code public.product_key generated always as (case when slot = 'payment_method_codes' then target_id end) stored,
    media_id public.product_key generated always as (case when slot = 'photo_ids' then target_id end) stored,
    review_id public.product_key generated always as (case when slot = 'review_ids' then target_id end) stored,
    policy_id public.product_key generated always as (case when slot = 'policy_ids' then target_id end) stored,
    evidence_id public.product_key generated always as (case when slot = 'result_evidence_ids' then target_id end) stored,
    gallery_item_id public.product_key generated always as (
        case when slot = 'before_after_gallery_item_ids' then target_id end
    ) stored,
    primary key (product_id, section_id, slot, position),
    foreign key (product_id, section_id, section_type) references public.product_sections (product_id, id, type)
        on delete cascade,
    foreign key (product_id, pack_id) references public.product_packs deferrable initially deferred,
    foreign key (product_id, method_code) references public.product_payment_methods deferrable initially deferred,
    foreign key (product_id, media_id) references public.product_media deferrable initially deferred,
    foreign key (product_id, review_id) references public.product_reviews deferrable initially deferred,
    foreign key (product_id, policy_id) references public.product_policies deferrable initially deferred,
    foreign key (product_id, evidence_id) references public.product_evidence deferrable initially deferred,
    foreign key (product_id, gallery_item_id) references public.product_section_items (product_id, gallery_item_id)
        deferrable initially deferred,
    constraint product_section_links_slot_check check (case section_type
        when 'pricing_packs' then slot = 'pack_ids'
        when 'purchase_trust' then slot = 'payment_method_codes'
        when 'journey' then slot in ('result_evidence_ids', 'before_after_gallery_item_ids')
        when 'guarantee' then slot = 'photo_ids' and position < 5
        when 'written_reviews' then slot = 'review_ids'
        when 'recommendations' then slot = 'product_ids'
        when 'site_footer' then slot in ('policy_ids', 'payment_method_codes')
        else false
    end)
);

comment on column public.product_section_links.target_id is
    'Stable reference from the PDP. Recommendation product IDs may refer to an external catalog.';

-- Supabase ownership. SQL reads, embedded relations and the document RPC all use these policies.
alter table public.products enable row level security;

revoke all on table public.products from public, anon, authenticated;
grant select, insert, update, delete on table public.products to authenticated, service_role;

create policy product_owner on public.products
    for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

do $$
declare
    table_name text;
begin
    foreach table_name in array array[
        'product_evidence', 'product_media', 'product_media_captions',
        'product_options', 'product_option_values', 'product_variants', 'product_variant_options', 'product_variant_media',
        'product_campaigns', 'product_packs', 'product_pack_variants', 'product_campaign_packs',
        'product_pack_gifts', 'product_pack_gift_variants', 'product_reviews', 'product_review_media',
        'product_storefronts', 'product_policies', 'product_payment_methods', 'product_navigation_items',
        'product_newsletters', 'product_delivery', 'product_delivery_packs', 'product_delivery_milestones',
        'product_guarantees', 'product_sections', 'product_section_ctas', 'product_section_counters',
        'product_section_ratings', 'product_section_items', 'product_gallery_item_variants',
        'product_comparison_columns', 'product_comparison_rows', 'product_comparison_cells', 'product_section_links'
    ]
    loop
        execute format('alter table public.%I enable row level security', table_name);
        execute format('revoke all on table public.%I from public, anon, authenticated', table_name);
        execute format('grant select, insert, update, delete on table public.%I to authenticated, service_role', table_name);
        execute format(
            'create policy product_owner on public.%1$I for all to authenticated
                using (product_id in (select p.id from public.products p where p.user_id = (select auth.uid())))
                with check (product_id in (select p.id from public.products p where p.user_id = (select auth.uid())))',
            table_name
        );
    end loop;
end;
$$;

revoke all on function public.set_product_updated_at() from public, anon, authenticated;

create schema dropflex_private;

revoke all on schema dropflex_private from public, anon, authenticated;
grant usage on schema dropflex_private to authenticated, service_role;

-- Drop SQL null fields at the current level, preserving nested Liquid and presentation values.
create function dropflex_private.present_fields(document jsonb)
returns jsonb
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
    select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    from jsonb_each(document)
    where value <> 'null'::jsonb
$$;

create function dropflex_private.navigation_document(product uuid, menu_name text, ancestor integer[])
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select jsonb_agg(
        dropflex_private.present_fields(jsonb_build_object(
            'label', item.label, 'url', item.url, 'policy_id', item.policy_id,
            'children', dropflex_private.navigation_document(product, menu_name, item.path)
        ))
        order by item.path
    )
    from public.product_navigation_items item
    where item.product_id = product
      and item.menu = menu_name
      and item.parent_path is not distinct from ancestor
$$;

revoke all on function dropflex_private.present_fields(jsonb) from public, anon, authenticated;
revoke all on function dropflex_private.navigation_document(uuid, text, integer[]) from public, anon, authenticated;
grant execute on function dropflex_private.present_fields(jsonb) to authenticated, service_role;
grant execute on function dropflex_private.navigation_document(uuid, text, integer[]) to authenticated, service_role;

-- Compose the document contract from the normalized records. Structured edits target the tables.
create function public.get_product_document(p_product_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    with section_block_arrays as (
        select i.section_id, i.slot,
            jsonb_agg(
                case
                    when i.slot = 'badge_icons' then i.attributes || dropflex_private.present_fields(
                        jsonb_build_object('label', i.label, 'image_id', i.media_id)
                    )
                    else i.attributes || dropflex_private.present_fields(
                        (to_jsonb(i) - array['product_id','section_id','section_type','slot','position','attributes','gallery_item_id','icon_image_id'])
                        || jsonb_build_object('variant_ids', (
                            select jsonb_agg(v.variant_id order by v.position)
                            from public.product_gallery_item_variants v
                            where v.product_id = i.product_id and v.gallery_item_id = i.gallery_item_id
                        ))
                    )
                end
                order by i.position
            ) as items
        from public.product_section_items i
        where i.product_id = p_product_id
        group by i.section_id, i.slot
    ),
    section_link_arrays as (
        select l.section_id, l.slot, jsonb_agg(l.target_id order by l.position) as items
        from public.product_section_links l
        where l.product_id = p_product_id
        group by l.section_id, l.slot
    ),
    sections as (
        select s.position, dropflex_private.present_fields(jsonb_build_object(
            'id',s.id,'type',s.type,'region',s.region,'enabled',s.enabled,'presentation',s.presentation,'shopify',s.shopify,
            'content',
                case s.type
                    when 'gallery' then '{"items":[]}'::jsonb
                    when 'benefits' then '{"items":[]}'::jsonb
                    when 'testimonials_video' then '{"items":[]}'::jsonb
                    when 'faq' then '{"items":[]}'::jsonb
                    when 'journey' then '{"cards":[]}'::jsonb
                    when 'community' then '{"photos":[]}'::jsonb
                    when 'offer_ticker' then '{"items":[]}'::jsonb
                    when 'written_reviews' then '{"review_ids":[]}'::jsonb
                    when 'comparison' then jsonb_build_object(
                        'columns', coalesce((
                            select jsonb_agg(dropflex_private.present_fields(
                                to_jsonb(c) - array['product_id','section_id','section_type','position','icon_media_id']
                            ) order by c.position)
                            from public.product_comparison_columns c
                            where c.product_id = s.product_id and c.section_id = s.id
                        ), '[]'::jsonb),
                        'rows', coalesce((
                            select jsonb_agg(dropflex_private.present_fields(
                                (to_jsonb(r) - array['product_id','section_id','section_type','position'])
                                || jsonb_build_object('cells', coalesce((
                                    select jsonb_object_agg(c.column_id, dropflex_private.present_fields(
                                        to_jsonb(c) - array['product_id','section_id','row_id','column_id']
                                    ))
                                    from public.product_comparison_cells c
                                    where c.product_id = r.product_id and c.section_id = r.section_id and c.row_id = r.id
                                ), '{}'::jsonb))
                            ) order by r.position)
                            from public.product_comparison_rows r
                            where r.product_id = s.product_id and r.section_id = s.id
                        ), '[]'::jsonb)
                    )
                    else '{}'::jsonb
                end || s.content
                || coalesce((select jsonb_object_agg(a.slot, a.items) from section_block_arrays a where a.section_id = s.id), '{}'::jsonb)
                || coalesce((select jsonb_object_agg(a.slot, a.items) from section_link_arrays a where a.section_id = s.id), '{}'::jsonb)
                || coalesce((
                    select jsonb_object_agg(c.slot, dropflex_private.present_fields(
                        to_jsonb(c) - array['product_id','section_id','section_type','slot','icon_media_id']
                    ))
                    from public.product_section_ctas c
                    where c.product_id = s.product_id and c.section_id = s.id
                ), '{}'::jsonb)
                || dropflex_private.present_fields(jsonb_build_object(
                    'counter', (
                        select dropflex_private.present_fields(to_jsonb(t) - array['product_id','section_id','section_type'])
                        from public.product_section_counters t
                        where t.product_id = s.product_id and t.section_id = s.id
                    ),
                    'rating_summary', (
                        select dropflex_private.present_fields(to_jsonb(r) - array['product_id','section_id','section_type'])
                        from public.product_section_ratings r
                        where r.product_id = s.product_id and r.section_id = s.id
                    )
                ))
        )) as item
        from public.product_sections s
        where s.product_id = p_product_id
    ),
    packs as (
        select k.id, dropflex_private.present_fields(
            (to_jsonb(k) - array['product_id','discount_type','discount_value'])
            || jsonb_build_object(
                'discount_rule', case when num_nonnulls(k.discount_type, k.discount_value) > 0
                    then dropflex_private.present_fields(jsonb_build_object('type',k.discount_type,'value',k.discount_value)) end,
                'variant_ids', (
                    select jsonb_agg(v.variant_id order by v.position)
                    from public.product_pack_variants v where v.product_id = k.product_id and v.pack_id = k.id
                ),
                'gifts', (
                    select jsonb_agg(dropflex_private.present_fields(
                        (to_jsonb(g) - array['product_id','pack_id','position','gift_product_ref'])
                        || jsonb_build_object(
                            'product_id',g.gift_product_ref,
                            'variant_ids', (
                                select jsonb_agg(v.variant_ref order by v.position)
                                from public.product_pack_gift_variants v
                                where v.product_id = g.product_id and v.pack_id = g.pack_id and v.gift_id = g.id
                            )
                        )
                    ) order by g.position)
                    from public.product_pack_gifts g where g.product_id = k.product_id and g.pack_id = k.id
                )
            )
        ) as item
        from public.product_packs k
        where k.product_id = p_product_id
    )
    select dropflex_private.present_fields(
        (to_jsonb(p) - array[
            'pdp_schema_version','pdp_profile','default_variant_id','appearance',
            'seo_title','seo_description','seo_canonical_url','seo_share_media_id'
        ]) || jsonb_build_object(
            'price', case when selected.id is null then p.price else selected.price end,
            'compare_at_price', case when selected.id is null then p.compare_at_price else selected.compare_at_price end,
            'seo', case when num_nonnulls(p.seo_title, p.seo_description, p.seo_canonical_url, p.seo_share_media_id) > 0
                then dropflex_private.present_fields(jsonb_build_object(
                    'title',p.seo_title,'description',p.seo_description,
                    'canonical_url',p.seo_canonical_url,'share_media_id',p.seo_share_media_id
                )) end,
            'options', (
                select jsonb_agg(dropflex_private.present_fields(jsonb_build_object(
                    'name',o.name,'display',o.display,
                    'values',option_values.values,'swatches',option_values.swatches
                )) order by o.position)
                from public.product_options o
                cross join lateral (
                    select coalesce(jsonb_agg(ov.value order by ov.position), '[]'::jsonb) as values,
                           jsonb_object_agg(ov.value, dropflex_private.present_fields(jsonb_build_object(
                               'color',ov.swatch_color,'media_id',ov.swatch_media_id
                           ))) filter (where ov.swatch_color is not null or ov.swatch_media_id is not null) as swatches
                    from public.product_option_values ov
                    where ov.product_id = o.product_id and ov.option_name = o.name
                ) option_values
                where o.product_id = p.id
            ),
            'pdp', dropflex_private.present_fields(jsonb_build_object(
                'schema_version',p.pdp_schema_version,'profile',p.pdp_profile,
                'default_variant_id',p.default_variant_id,'appearance',p.appearance,
                'sections',coalesce((select jsonb_agg(s.item order by s.position) from sections s),'[]'::jsonb),
                'variants', (
                    select jsonb_agg(dropflex_private.present_fields(
                        (to_jsonb(v) - array['product_id','position'])
                        || jsonb_build_object(
                            'selected_options', (
                                select jsonb_object_agg(o.option_name,o.option_value)
                                from public.product_variant_options o where o.product_id = v.product_id and o.variant_id = v.id
                            ),
                            'media_ids', (
                                select jsonb_agg(m.media_id order by m.position)
                                from public.product_variant_media m where m.product_id = v.product_id and m.variant_id = v.id
                            )
                        )
                    ) order by v.position)
                    from public.product_variants v where v.product_id = p.id
                ),
                'packs',(select jsonb_object_agg(k.id,k.item) from packs k),
                'campaigns', (
                    select jsonb_object_agg(c.id,dropflex_private.present_fields(
                        (to_jsonb(c) - array['product_id','id'])
                        || jsonb_build_object('offer_pack_ids', (
                            select jsonb_agg(k.pack_id order by k.position)
                            from public.product_campaign_packs k where k.product_id = c.product_id and k.campaign_id = c.id
                        ))
                    ))
                    from public.product_campaigns c where c.product_id = p.id
                ),
                'media', (
                    select jsonb_object_agg(m.id,dropflex_private.present_fields(
                        (to_jsonb(m) - array['product_id','id','focal_x','focal_y'])
                        || jsonb_build_object(
                            'focal_point', case when m.focal_x is not null then jsonb_build_object('x',m.focal_x,'y',m.focal_y) end,
                            'captions', (
                                select jsonb_agg(dropflex_private.present_fields(
                                    to_jsonb(c) - array['product_id','media_id','position']
                                ) order by c.position)
                                from public.product_media_captions c where c.product_id = m.product_id and c.media_id = m.id
                            )
                        )
                    ))
                    from public.product_media m where m.product_id = p.id
                ),
                'evidence', (
                    select jsonb_object_agg(e.id,dropflex_private.present_fields(to_jsonb(e) - array['product_id','id']))
                    from public.product_evidence e where e.product_id = p.id
                ),
                'reviews', (
                    select jsonb_object_agg(r.id,dropflex_private.present_fields(
                        (to_jsonb(r) - 'product_id') || jsonb_build_object('media_ids', (
                            select jsonb_agg(m.media_id order by m.position)
                            from public.product_review_media m where m.product_id = r.product_id and m.review_id = r.id
                        ))
                    ))
                    from public.product_reviews r where r.product_id = p.id
                ),
                'delivery', (
                    select dropflex_private.present_fields(
                        (to_jsonb(d) - 'product_id') || jsonb_build_object(
                            'eligible_pack_ids', (
                                select jsonb_agg(k.pack_id order by k.position)
                                from public.product_delivery_packs k where k.product_id = d.product_id
                            ),
                            'milestones', (
                                select jsonb_agg(dropflex_private.present_fields(
                                    to_jsonb(m) - array['product_id','position','icon_media_id']
                                ) order by m.position)
                                from public.product_delivery_milestones m where m.product_id = d.product_id
                            )
                        )
                    )
                    from public.product_delivery d where d.product_id = p.id
                ),
                'guarantee', (
                    select dropflex_private.present_fields(to_jsonb(g) - 'product_id')
                    from public.product_guarantees g where g.product_id = p.id
                ),
                'storefront', (
                    select dropflex_private.present_fields(
                        (to_jsonb(s) - 'product_id') || jsonb_build_object(
                            'policies', (
                                select jsonb_object_agg(q.id,dropflex_private.present_fields(to_jsonb(q) - array['id','product_id']))
                                from public.product_policies q where q.product_id = s.product_id
                            ),
                            'payment_methods', (
                                select jsonb_agg(dropflex_private.present_fields(
                                    to_jsonb(m) - array['product_id','position']
                                ) order by m.position)
                                from public.product_payment_methods m where m.product_id = s.product_id
                            ),
                            'navigation',dropflex_private.navigation_document(s.product_id,'navigation',null),
                            'footer_navigation',dropflex_private.navigation_document(s.product_id,'footer_navigation',null),
                            'social_links',dropflex_private.navigation_document(s.product_id,'social_links',null),
                            'newsletter', (
                                select dropflex_private.present_fields(to_jsonb(n) - 'product_id')
                                from public.product_newsletters n where n.product_id = s.product_id
                            )
                        )
                    )
                    from public.product_storefronts s where s.product_id = p.id
                )
            ))
        )
    )
    from public.products p
    left join public.product_variants selected on selected.product_id = p.id and selected.id = p.default_variant_id
    where p.id = p_product_id
$$;

comment on function public.get_product_document(uuid) is
    'Rebuilds docs/product.json for an authorized product. Validate the assembled document and publishable claims before activation.';

revoke all on function public.get_product_document(uuid) from public, anon, authenticated;
grant execute on function public.get_product_document(uuid) to authenticated, service_role;

commit;
