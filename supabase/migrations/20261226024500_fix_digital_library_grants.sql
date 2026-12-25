-- Ensure Digital Library tables have proper GRANTs and use SECURITY DEFINER private.is_admin()
-- so Admins can manage resources, streams, courses, branches, and submissions cleanly,
-- while students/public can read published resources and manage their own bookmarks/submissions.

grant select on public.library_streams to anon, authenticated;
grant select on public.library_courses to anon, authenticated;
grant select on public.library_branches to anon, authenticated;
grant select on public.library_resources to anon, authenticated;
grant insert, update, delete on public.library_streams to authenticated;
grant insert, update, delete on public.library_courses to authenticated;
grant insert, update, delete on public.library_branches to authenticated;
grant insert, update, delete on public.library_resources to authenticated;
grant select, insert, delete on public.library_bookmarks to authenticated;
grant select, insert, update, delete on public.library_contributor_submissions to authenticated;

grant select, insert, update, delete on public.library_streams to service_role;
grant select, insert, update, delete on public.library_courses to service_role;
grant select, insert, update, delete on public.library_branches to service_role;
grant select, insert, update, delete on public.library_resources to service_role;
grant select, insert, update, delete on public.library_bookmarks to service_role;
grant select, insert, update, delete on public.library_contributor_submissions to service_role;

drop policy if exists "Admins manage resources" on public.library_resources;
create policy "Admins manage resources" on public.library_resources
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists "Admins manage streams" on public.library_streams;
create policy "Admins manage streams" on public.library_streams
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists "Admins manage courses" on public.library_courses;
create policy "Admins manage courses" on public.library_courses
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists "Admins manage branches" on public.library_branches;
create policy "Admins manage branches" on public.library_branches
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists "Users view own submissions" on public.library_contributor_submissions;
create policy "Users view own submissions" on public.library_contributor_submissions
  for select to authenticated
  using (auth.uid() = user_id or private.is_admin());

drop policy if exists "Admins update submissions" on public.library_contributor_submissions;
create policy "Admins update submissions" on public.library_contributor_submissions
  for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());

notify pgrst, 'reload schema';
