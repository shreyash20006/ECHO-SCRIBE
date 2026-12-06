drop policy if exists writer_sample_delete_own on storage.objects;
create policy writer_sample_delete_own on storage.objects for delete to authenticated
using(bucket_id='writer-samples' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists profile_photo_delete_own on storage.objects;
create policy profile_photo_delete_own on storage.objects for delete to authenticated
using(bucket_id='profile-photos' and (storage.foldername(name))[1]=auth.uid()::text);
