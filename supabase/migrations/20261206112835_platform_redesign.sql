-- Private role assignments; never trust user-editable metadata for authorization.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists private.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('customer','writer','runner','admin')),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
alter table private.user_roles enable row level security;
drop policy if exists "read own role assignments" on private.user_roles;
create policy "read own role assignments" on private.user_roles for select to authenticated using (user_id = auth.uid());
grant select on private.user_roles to authenticated;

create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.user_roles r where r.user_id = (select auth.uid()) and r.role = 'admin');
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace view public.current_user_roles
with (security_invoker = true) as
select role from private.user_roles where user_id = (select auth.uid());
grant select on public.current_user_roles to authenticated;
