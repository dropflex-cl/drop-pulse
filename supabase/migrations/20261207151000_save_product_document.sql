begin;

-- Write one product graph through the caller's RLS policies.
create function public.save_product_document(p_document jsonb, p_expected_updated_at timestamptz default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    owner_id uuid := auth.uid();
    product uuid := (p_document ->> 'id')::uuid;
    pdp jsonb := p_document -> 'pdp';
    storefront jsonb := pdp -> 'storefront';
    owner_key jsonb := jsonb_build_object('product_id', product);
    product_record public.products;
    product_fields jsonb;
    entry record;
    section_item record;
    section_content jsonb;
    section_key jsonb;
    saved_at timestamptz;
begin
    if owner_id is null then
        raise exception using errcode = '42501', message = 'An authenticated user is required';
    end if;
    if p_document ? 'user_id' and (p_document ->> 'user_id')::uuid is distinct from owner_id then
        raise exception using errcode = '42501', message = 'The document owner must match the authenticated user';
    end if;
    if product is null or jsonb_typeof(pdp -> 'sections') is distinct from 'array'
        or jsonb_array_length(pdp -> 'sections') = 0 then
        raise exception using errcode = '22023', message = 'A product ID and PDP sections are required';
    end if;

    -- Lock the root before replacing children. A stale revision cannot overwrite newer work.
    select p.updated_at into saved_at from public.products p
    where p.id = product and p.user_id = owner_id for update;
    if found then
        if p_expected_updated_at is distinct from saved_at then
            raise exception using errcode = 'PT409', message = 'The product changed. Read it again before replacing it';
        end if;
    elsif p_expected_updated_at is not null then
        raise exception using errcode = 'PT404', message = 'Product not found';
    end if;

    if exists (
        select 1 from jsonb_each(pdp -> 'packs') as k
        where k.value ->> 'id' is distinct from k.key
        union all
        select 1 from jsonb_each(pdp -> 'reviews') as r
        where r.value ->> 'id' is distinct from r.key
        union all
        select 1 from jsonb_array_elements(p_document -> 'options') as o(value)
        cross join lateral jsonb_object_keys(o.value -> 'swatches') as swatch(key)
        where not (o.value -> 'values' ? swatch.key)
    ) then
        raise exception using errcode = '22023', message = 'Pack and review IDs must match their keys; swatches must reference an option value';
    end if;

    -- The existing reader exposes default-variant pricing. Conflicting amounts
    -- would otherwise be accepted and then disappear from the assembled document.
    if pdp ? 'default_variant_id' and exists (
        select 1 from jsonb_array_elements(pdp -> 'variants') as v(value)
        where v.value ->> 'id' = pdp ->> 'default_variant_id'
          and ((p_document ? 'price' and p_document -> 'price' is distinct from v.value -> 'price')
            or (p_document ? 'compare_at_price'
                and nullif(p_document -> 'compare_at_price', 'null'::jsonb)
                    is distinct from nullif(v.value -> 'compare_at_price', 'null'::jsonb)))
    ) then
        raise exception using errcode = '22023', message = 'Root prices must match the default variant';
    end if;

    product_fields := p_document || jsonb_build_object(
        'user_id', owner_id, 'pdp_schema_version', pdp -> 'schema_version',
        'pdp_profile', pdp -> 'profile', 'default_variant_id', pdp -> 'default_variant_id',
        'appearance', pdp -> 'appearance', 'seo_title', p_document #> '{seo,title}',
        'seo_description', p_document #> '{seo,description}', 'seo_canonical_url', p_document #> '{seo,canonical_url}',
        'seo_share_media_id', p_document #> '{seo,share_media_id}'
    );
    product_record := jsonb_populate_record(null::public.products, product_fields);

    if saved_at is null then
        insert into public.products (
            id, user_id, shopify_product_id, shopify_gid, title, handle, vendor, product_type, category, tags,
            description, description_html, base_info, locale, market, currency, price, compare_at_price, cost,
            shopify_status, pdp_status, url, seo_title, seo_description, seo_canonical_url,
            seo_share_media_id, pdp_schema_version, pdp_profile, default_variant_id, appearance
        )
        select
            r.id, r.user_id, r.shopify_product_id, r.shopify_gid, r.title, r.handle, r.vendor, r.product_type,
            r.category, r.tags, r.description, r.description_html, r.base_info, r.locale, r.market,
            r.currency, r.price, r.compare_at_price, r.cost, r.shopify_status, r.pdp_status, r.url,
            r.seo_title, r.seo_description, r.seo_canonical_url, r.seo_share_media_id, r.pdp_schema_version,
            r.pdp_profile, r.default_variant_id, r.appearance
        from (select (product_record).*) r
        on conflict (id) do nothing;
        if not found then
            raise exception using errcode = 'PT409', message = 'The product ID is already in use';
        end if;
    else
        update public.products set
            shopify_product_id = product_record.shopify_product_id,
            shopify_gid = product_record.shopify_gid,
            title = product_record.title,
            handle = product_record.handle,
            vendor = product_record.vendor,
            product_type = product_record.product_type,
            category = product_record.category,
            tags = product_record.tags,
            description = product_record.description,
            description_html = product_record.description_html,
            base_info = product_record.base_info,
            locale = product_record.locale,
            market = product_record.market,
            currency = product_record.currency,
            price = product_record.price,
            compare_at_price = product_record.compare_at_price,
            cost = product_record.cost,
            shopify_status = product_record.shopify_status,
            pdp_status = product_record.pdp_status,
            url = product_record.url,
            seo_title = product_record.seo_title,
            seo_description = product_record.seo_description,
            seo_canonical_url = product_record.seo_canonical_url,
            seo_share_media_id = product_record.seo_share_media_id,
            pdp_schema_version = product_record.pdp_schema_version,
            pdp_profile = product_record.pdp_profile,
            default_variant_id = product_record.default_variant_id,
            appearance = product_record.appearance
        where id = product and user_id = owner_id;

        -- Delete from the graph roots. The schema deletes dependent rows and
        -- checks cross-references against the final graph at transaction end.
        delete from public.product_sections where product_id = product;
        delete from public.product_delivery where product_id = product;
        delete from public.product_guarantees where product_id = product;
        delete from public.product_storefronts where product_id = product;
        delete from public.product_reviews where product_id = product;
        delete from public.product_campaigns where product_id = product;
        delete from public.product_packs where product_id = product;
        delete from public.product_variants where product_id = product;
        delete from public.product_options where product_id = product;
        delete from public.product_media where product_id = product;
        delete from public.product_evidence where product_id = product;
    end if;

    insert into public.product_evidence (
        product_id, id, status, kind, source_url, source_reference, verified_at, release_status, notes
    )
    select
        r.product_id, r.id, r.status, r.kind, r.source_url, r.source_reference, r.verified_at,
        r.release_status, r.notes
    from jsonb_each(pdp -> 'evidence') as item
    cross join lateral jsonb_populate_record(null::public.product_evidence, item.value || owner_key || jsonb_build_object('id', item.key)) r;
    for entry in select * from jsonb_each(pdp -> 'media') loop
        insert into public.product_media (
            product_id, id, type, source, url, shopify_gid, storage_key, asset_key, alt, decorative, width,
            height, mime_type, poster_id, mobile_media_id, duration_seconds, focal_x, focal_y,
            transcript_html, evidence_id
        )
        select
            r.product_id, r.id, r.type, r.source, r.url, r.shopify_gid, r.storage_key, r.asset_key, r.alt,
            r.decorative, r.width, r.height, r.mime_type, r.poster_id, r.mobile_media_id, r.duration_seconds,
            r.focal_x, r.focal_y, r.transcript_html, r.evidence_id
        from jsonb_populate_record(null::public.product_media, entry.value || owner_key || jsonb_build_object(
            'id', entry.key, 'focal_x', entry.value #> '{focal_point,x}', 'focal_y', entry.value #> '{focal_point,y}'
        )) r;
        insert into public.product_media_captions (
            product_id, media_id, position, url, language, label
        )
        select
            r.product_id, r.media_id, r.position, r.url, r.language, r.label
        from jsonb_array_elements(entry.value -> 'captions') with ordinality as item(value, n)
        cross join lateral jsonb_populate_record(null::public.product_media_captions, item.value || owner_key || jsonb_build_object('media_id', entry.key, 'position', item.n - 1)) r;
    end loop;

    insert into public.product_options (
        product_id, name, position, display
    )
    select
        r.product_id, r.name, r.position, r.display
    from jsonb_array_elements(p_document -> 'options') with ordinality as item(value, n)
    cross join lateral jsonb_populate_record(null::public.product_options, item.value || owner_key || jsonb_build_object('position', item.n - 1)) r;
    insert into public.product_option_values (product_id, option_name, value, position, swatch_color, swatch_media_id)
    select product, o.value ->> 'name', item.value, item.n - 1,
        o.value #>> array['swatches', item.value, 'color'], o.value #>> array['swatches', item.value, 'media_id']
    from jsonb_array_elements(p_document -> 'options') as o(value)
    cross join lateral jsonb_array_elements_text(o.value -> 'values') with ordinality as item(value, n);

    insert into public.product_variants (
        product_id, id, position, shopify_variant_id, shopify_gid, title, sku, barcode, price,
        compare_at_price, currency, available, inventory_quantity, inventory_source, inventory_policy,
        inventory_as_of, requires_shipping, selling_plan_ids, url
    )
    select
        r.product_id, r.id, r.position, r.shopify_variant_id, r.shopify_gid, r.title, r.sku, r.barcode,
        r.price, r.compare_at_price, r.currency, r.available, r.inventory_quantity, r.inventory_source,
        r.inventory_policy, r.inventory_as_of, r.requires_shipping, r.selling_plan_ids, r.url
    from jsonb_array_elements(pdp -> 'variants') with ordinality as item(value, n)
    cross join lateral jsonb_populate_record(null::public.product_variants, item.value || owner_key || jsonb_build_object('position', item.n - 1)) r;
    for entry in select * from jsonb_array_elements(pdp -> 'variants') as v(value) loop
        insert into public.product_variant_options (product_id, variant_id, option_name, option_value)
        select product, entry.value ->> 'id', item.key, item.value
        from jsonb_each_text(entry.value -> 'selected_options') as item;
        insert into public.product_variant_media (product_id, variant_id, position, media_id)
        select product, entry.value ->> 'id', item.n - 1, item.value
        from jsonb_array_elements_text(entry.value -> 'media_ids') with ordinality as item(value, n);
    end loop;

    insert into public.product_campaigns (
        product_id, id, name, headline, subtitle, tagline, status, starts_at, ends_at, time_zone,
        offer_kind, discount_percent, discount_amount, free_shipping, delivery_cutoff_at, ad_reference,
        evidence_id
    )
    select
        r.product_id, r.id, r.name, r.headline, r.subtitle, r.tagline, r.status, r.starts_at, r.ends_at,
        r.time_zone, r.offer_kind, r.discount_percent, r.discount_amount, r.free_shipping,
        r.delivery_cutoff_at, r.ad_reference, r.evidence_id
    from jsonb_each(pdp -> 'campaigns') as item
    cross join lateral jsonb_populate_record(null::public.product_campaigns, item.value || owner_key || jsonb_build_object('id', item.key)) r;
    for entry in select * from jsonb_each(pdp -> 'packs') loop
        insert into public.product_packs (
            product_id, id, provider_deal_id, title, subtitle, badge, savings_label, caption, paid_units,
            received_units, media_id, price, compare_at_price, currency, unit_price, savings_amount,
            savings_percent, comparison_basis, discount_type, discount_value, available, free_shipping,
            selling_plan_id, variant_selection_per_unit, customer_quantity_selector, campaign_id
        )
        select
            r.product_id, r.id, r.provider_deal_id, r.title, r.subtitle, r.badge, r.savings_label, r.caption,
            r.paid_units, r.received_units, r.media_id, r.price, r.compare_at_price, r.currency, r.unit_price,
            r.savings_amount, r.savings_percent, r.comparison_basis, r.discount_type, r.discount_value,
            r.available, r.free_shipping, r.selling_plan_id, r.variant_selection_per_unit,
            r.customer_quantity_selector, r.campaign_id
        from jsonb_populate_record(null::public.product_packs, entry.value || owner_key || jsonb_build_object(
            'discount_type', entry.value #> '{discount_rule,type}', 'discount_value', entry.value #> '{discount_rule,value}'
        )) r;
        insert into public.product_pack_variants (product_id, pack_id, position, variant_id)
        select product, entry.key, item.n - 1, item.value
        from jsonb_array_elements_text(entry.value -> 'variant_ids') with ordinality as item(value, n);
        insert into public.product_pack_gifts (
            product_id, pack_id, id, position, quantity, gift_product_ref, label, media_id, value, show_value,
            include_in_compare_at, match_paid_quantity, subscription_only
        )
        select
            r.product_id, r.pack_id, r.id, r.position, r.quantity, r.gift_product_ref, r.label, r.media_id,
            r.value, r.show_value, r.include_in_compare_at, r.match_paid_quantity, r.subscription_only
        from jsonb_array_elements(entry.value -> 'gifts') with ordinality as item(value, n)
        cross join lateral jsonb_populate_record(null::public.product_pack_gifts, item.value || owner_key || jsonb_build_object('pack_id', entry.key, 'gift_product_ref', item.value -> 'product_id', 'position', item.n - 1)) r;
        insert into public.product_pack_gift_variants (product_id, pack_id, gift_id, position, variant_ref)
        select product, entry.key, g.value ->> 'id', item.n - 1, item.value
        from jsonb_array_elements(entry.value -> 'gifts') as g(value)
        cross join lateral jsonb_array_elements_text(g.value -> 'variant_ids') with ordinality as item(value, n);
    end loop;
    for entry in select * from jsonb_each(pdp -> 'campaigns') loop
        insert into public.product_campaign_packs (product_id, campaign_id, position, pack_id)
        select product, entry.key, item.n - 1, item.value
        from jsonb_array_elements_text(entry.value -> 'offer_pack_ids') with ordinality as item(value, n);
    end loop;

    insert into public.product_reviews (
        product_id, id, author, location, title, body_html, rating, verified_purchase, date, avatar_id,
        evidence_id, status, link, link_label
    )
    select
        r.product_id, r.id, r.author, r.location, r.title, r.body_html, r.rating, r.verified_purchase,
        r.date, r.avatar_id, r.evidence_id, r.status, r.link, r.link_label
    from jsonb_each(pdp -> 'reviews') as item
    cross join lateral jsonb_populate_record(null::public.product_reviews, item.value || owner_key || jsonb_build_object('id', item.key)) r;
    for entry in select * from jsonb_each(pdp -> 'reviews') loop
        insert into public.product_review_media (product_id, review_id, position, media_id)
        select product, entry.key, item.n - 1, item.value
        from jsonb_array_elements_text(entry.value -> 'media_ids') with ordinality as item(value, n);
    end loop;

    if storefront is not null then
        insert into public.product_storefronts (
            product_id, store_id, domain, name, legal_name, registration_number, legal_address, contact_email,
            support_phone, brand_summary, logo_id, footer_logo_id, footer_branding, footer_copyright,
            logo_link
        )
        select
            r.product_id, r.store_id, r.domain, r.name, r.legal_name, r.registration_number, r.legal_address,
            r.contact_email, r.support_phone, r.brand_summary, r.logo_id, r.footer_logo_id, r.footer_branding,
            r.footer_copyright, r.logo_link
        from jsonb_populate_record(null::public.product_storefronts, storefront || owner_key) r;
        insert into public.product_policies (
            product_id, id, type, label, url, shopify_handle, effective_at, market
        )
        select
            r.product_id, r.id, r.type, r.label, r.url, r.shopify_handle, r.effective_at, r.market
        from jsonb_each(storefront -> 'policies') as item
        cross join lateral jsonb_populate_record(null::public.product_policies, item.value || owner_key || jsonb_build_object('id', item.key)) r;
        insert into public.product_payment_methods (
            product_id, code, position, label, logo_id, enabled
        )
        select
            r.product_id, r.code, r.position, r.label, r.logo_id, r.enabled
        from jsonb_array_elements(storefront -> 'payment_methods') with ordinality as item(value, n)
        cross join lateral jsonb_populate_record(null::public.product_payment_methods, item.value || owner_key || jsonb_build_object('position', item.n - 1)) r;
        if storefront ? 'newsletter' then
            insert into public.product_newsletters (
                product_id, heading, body, placeholder, button_label, consent_html, privacy_policy_id, provider,
                success_message
            )
            select
                r.product_id, r.heading, r.body, r.placeholder, r.button_label, r.consent_html,
                r.privacy_policy_id, r.provider, r.success_message
            from jsonb_populate_record(null::public.product_newsletters, (storefront -> 'newsletter') || owner_key) r;
        end if;
        with recursive navigation(menu, path, item) as (
            select m.name, array[(i.n - 1)::integer], i.value
            from unnest(array['navigation', 'footer_navigation', 'social_links']) as m(name)
            cross join lateral jsonb_array_elements(storefront -> m.name) with ordinality as i(value, n)
            union all
            select n.menu, n.path || (i.n - 1)::integer, i.value
            from navigation n
            cross join lateral jsonb_array_elements(n.item -> 'children') with ordinality as i(value, n)
        )
        insert into public.product_navigation_items (product_id, menu, path, label, url, policy_id)
        select product, menu, path, item ->> 'label', item ->> 'url', item ->> 'policy_id'
        from navigation;
    end if;
    if pdp ? 'delivery' then
        insert into public.product_delivery (
            product_id, summary, policy_id, free_shipping, shipping_cost, currency, coverage, excluded_zones,
            tracking_url, preparation_min_days, preparation_max_days, transit_min_days, transit_max_days,
            day_basis, eta_starts_from, date_format, weekday_labels, month_labels
        )
        select
            r.product_id, r.summary, r.policy_id, r.free_shipping, r.shipping_cost, r.currency, r.coverage,
            r.excluded_zones, r.tracking_url, r.preparation_min_days, r.preparation_max_days,
            r.transit_min_days, r.transit_max_days, r.day_basis, r.eta_starts_from, r.date_format,
            r.weekday_labels, r.month_labels
        from jsonb_populate_record(null::public.product_delivery, (pdp -> 'delivery') || owner_key) r;
        insert into public.product_delivery_packs (product_id, position, pack_id)
        select product, item.n - 1, item.value
        from jsonb_array_elements_text(pdp #> '{delivery,eligible_pack_ids}') with ordinality as item(value, n);
        insert into public.product_delivery_milestones (
            product_id, id, position, title, detail, icon, min_days, max_days
        )
        select
            r.product_id, r.id, r.position, r.title, r.detail, r.icon, r.min_days, r.max_days
        from jsonb_array_elements(pdp #> '{delivery,milestones}') with ordinality as item(value, n)
        cross join lateral jsonb_populate_record(null::public.product_delivery_milestones, item.value || owner_key || jsonb_build_object('position', item.n - 1)) r;
    end if;
    if pdp ? 'guarantee' then
        insert into public.product_guarantees (
            product_id, policy_id, days, day_basis, starts_from, label, subtitle, body_html, conditions_html,
            minimum_usage_days, max_open_units, refund_scope, return_shipping_paid_by, request_contact,
            checkpoints, evidence_id
        )
        select
            r.product_id, r.policy_id, r.days, r.day_basis, r.starts_from, r.label, r.subtitle, r.body_html,
            r.conditions_html, r.minimum_usage_days, r.max_open_units, r.refund_scope,
            r.return_shipping_paid_by, r.request_contact, r.checkpoints, r.evidence_id
        from jsonb_populate_record(null::public.product_guarantees, (pdp -> 'guarantee') || owner_key) r;
    end if;

    for entry in select * from jsonb_array_elements(pdp -> 'sections') with ordinality as s(value, n) loop
        section_content := entry.value -> 'content';
        section_key := owner_key || jsonb_build_object('section_id', entry.value -> 'id', 'section_type', entry.value -> 'type');

        -- Only remove keys normalized by this section type. For example, FAQ
        -- chips stay in content and recommendation product IDs go to links.
        insert into public.product_sections (product_id, id, type, region, position, enabled, content, presentation, shopify)
        values (
            product, entry.value ->> 'id', entry.value ->> 'type', entry.value ->> 'region', entry.n - 1,
            (entry.value ->> 'enabled')::boolean,
            section_content - array[
                'items', 'ribbon', 'cards', 'photos', 'badge_icons', 'pack_ids', 'payment_method_codes',
                'result_evidence_ids', 'before_after_gallery_item_ids', 'photo_ids', 'review_ids', 'product_ids',
                'policy_ids', 'columns', 'rows', 'cta', 'secondary_cta', 'counter', 'rating_summary'
            ],
            nullif(entry.value -> 'presentation', 'null'::jsonb), nullif(entry.value -> 'shopify', 'null'::jsonb)
        );

        insert into public.product_section_ctas (
            product_id, section_id, section_type, slot, label, aria_label, action, target_section_id,
            target_pack_id, url, target, icon, visible_on
        )
        select
            r.product_id, r.section_id, r.section_type, r.slot, r.label, r.aria_label, r.action,
            r.target_section_id, r.target_pack_id, r.url, r.target, r.icon, r.visible_on
        from unnest(array['cta', 'secondary_cta']) as i(slot)
        cross join lateral jsonb_populate_record(
            null::public.product_section_ctas,
            (section_content -> i.slot) || section_key || jsonb_build_object('slot', i.slot)
        ) r
        where section_content ? i.slot;
        if section_content ? 'counter' then
            insert into public.product_section_counters (
                product_id, section_id, section_type, mode, ends_at, time_zone, start_minutes,
                reset_at_remaining_minutes, show_hours, label, hours_label, minutes_label, seconds_label,
                on_expiry, expiry_label, expiry_url
            )
            select
                r.product_id, r.section_id, r.section_type, r.mode, r.ends_at, r.time_zone, r.start_minutes,
                r.reset_at_remaining_minutes, r.show_hours, r.label, r.hours_label, r.minutes_label,
                r.seconds_label, r.on_expiry, r.expiry_label, r.expiry_url
            from jsonb_populate_record(null::public.product_section_counters, (section_content -> 'counter') || section_key) r;
        end if;
        if section_content ? 'rating_summary' then
            insert into public.product_section_ratings (
                product_id, section_id, value, scale, count, label, provider, source_url, evidence_id, as_of
            )
            select
                r.product_id, r.section_id, r.value, r.scale, r.count, r.label, r.provider, r.source_url,
                r.evidence_id, r.as_of
            from jsonb_populate_record(null::public.product_section_ratings, (section_content -> 'rating_summary') || section_key) r;
        end if;

        insert into public.product_section_links (product_id, section_id, section_type, slot, position, target_id)
        select product, entry.value ->> 'id', entry.value ->> 'type', link.slot, item.n - 1, item.value
        from unnest(array[
            'pack_ids', 'payment_method_codes', 'result_evidence_ids', 'before_after_gallery_item_ids',
            'photo_ids', 'review_ids', 'product_ids', 'policy_ids'
        ]) as link(slot)
        cross join lateral jsonb_array_elements_text(section_content -> link.slot) with ordinality as item(value, n);

        for section_item in
            select blocks.slot, i.value, i.n
            from unnest(array['items', 'ribbon', 'cards', 'photos', 'badge_icons']) as blocks(slot)
            cross join lateral jsonb_array_elements(section_content -> blocks.slot) with ordinality as i(value, n)
        loop
            insert into public.product_section_items (
                product_id, section_id, section_type, slot, id, position, role, title, label, text, question,
                answer_html, icon, media_id, icon_media_id, poster_id, before_media_id, after_media_id, review_id,
                evidence_id, campaign_id, pack_id, guarantee_policy_id, rating, verified_purchase, attributes
            )
            select
                r.product_id, r.section_id, r.section_type, r.slot, r.id, r.position, r.role, r.title, r.label,
                r.text, r.question, r.answer_html, r.icon, r.media_id, r.icon_media_id, r.poster_id,
                r.before_media_id, r.after_media_id, r.review_id, r.evidence_id, r.campaign_id, r.pack_id,
                r.guarantee_policy_id, r.rating, r.verified_purchase, r.attributes
            from jsonb_populate_record(null::public.product_section_items, section_item.value || section_key || jsonb_build_object(
                'slot', section_item.slot, 'position', section_item.n - 1,
                'id', case when section_item.slot = 'badge_icons' then section_item.n::text else section_item.value ->> 'id' end,
                'media_id', case when section_item.slot = 'badge_icons'
                    then section_item.value -> 'image_id' else section_item.value -> 'media_id' end,
                'attributes', section_item.value - array[
                    'id', 'role', 'title', 'label', 'text', 'question', 'answer_html', 'icon', 'media_id',
                    'icon_media_id', 'poster_id', 'before_media_id', 'after_media_id', 'review_id', 'evidence_id',
                    'campaign_id', 'pack_id', 'guarantee_policy_id', 'rating', 'verified_purchase', 'variant_ids', 'image_id'
                ]
            )) r;

            insert into public.product_gallery_item_variants (product_id, gallery_item_id, position, variant_id)
            select product, section_item.value ->> 'id', item.n - 1, item.value
            from jsonb_array_elements_text(section_item.value -> 'variant_ids') with ordinality as item(value, n);
        end loop;

        insert into public.product_comparison_columns (
            product_id, section_id, id, position, role, title, media_id, icon, badge
        )
        select
            r.product_id, r.section_id, r.id, r.position, r.role, r.title, r.media_id, r.icon, r.badge
        from jsonb_array_elements(section_content -> 'columns') with ordinality as item(value, n)
        cross join lateral jsonb_populate_record(null::public.product_comparison_columns, item.value || section_key || jsonb_build_object('position', item.n - 1)) r;
        insert into public.product_comparison_rows (
            product_id, section_id, id, position, label, detail
        )
        select
            r.product_id, r.section_id, r.id, r.position, r.label, r.detail
        from jsonb_array_elements(section_content -> 'rows') with ordinality as item(value, n)
        cross join lateral jsonb_populate_record(null::public.product_comparison_rows, item.value || section_key || jsonb_build_object('position', item.n - 1)) r;

        insert into public.product_comparison_cells (product_id, section_id, row_id, column_id, state, label, evidence_id)
        select product, entry.value ->> 'id', row_item.value ->> 'id', cell.key,
            cell.value ->> 'state', cell.value ->> 'label', cell.value ->> 'evidence_id'
        from jsonb_array_elements(section_content -> 'rows') as row_item(value)
        cross join lateral jsonb_each(row_item.value -> 'cells') as cell;
    end loop;

    return public.get_product_document(product);
end;
$$;

comment on function public.save_product_document(jsonb, timestamptz) is
    'Create or replace one product document atomically, using RLS and the last read updated_at for replacements.';

revoke all on function public.save_product_document(jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.save_product_document(jsonb, timestamptz) to authenticated;

commit;
