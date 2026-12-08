insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('theme-artifacts', 'theme-artifacts', false, 16777216, array['application/zip'])
on conflict (id) do nothing;
