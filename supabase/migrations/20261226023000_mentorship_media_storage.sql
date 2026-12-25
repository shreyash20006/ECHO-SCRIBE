-- Public media bucket for ECHO SCRIBE Mentorship cover banners & guest speaker photos.
-- Read is public so /mentorship and /app/mentorship load images directly.
-- Upload, update, and delete are strictly restricted to Admins (private.is_admin()).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mentorship-media',
  'mentorship-media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "mentorship_media_public_read" on storage.objects;
create policy "mentorship_media_public_read" on storage.objects
  for select to public
  using (bucket_id = 'mentorship-media');

drop policy if exists "mentorship_media_admin_insert" on storage.objects;
create policy "mentorship_media_admin_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'mentorship-media' and private.is_admin());

drop policy if exists "mentorship_media_admin_update" on storage.objects;
create policy "mentorship_media_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'mentorship-media' and private.is_admin())
  with check (bucket_id = 'mentorship-media' and private.is_admin());

drop policy if exists "mentorship_media_admin_delete" on storage.objects;
create policy "mentorship_media_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'mentorship-media' and private.is_admin());
