-- Store optional role-specific profile details separately from public profile fields.
create table if not exists public.account_profile_details (
  user_id uuid primary key references auth.users(id) on delete cascade,
  date_of_birth date,
  gender text check (gender is null or length(gender) <= 40),
  institution_name text check (institution_name is null or length(institution_name) <= 180),
  student_course text check (student_course is null or student_course in ('B.Pharm','D.Pharm','B.Tech')),
  student_branch text check (student_branch is null or length(student_branch) <= 120),
  study_term text check (study_term is null or length(study_term) <= 80),
  prn text check (prn is null or length(prn) <= 80),
  campus_name text check (campus_name is null or length(campus_name) <= 160),
  hostel_building text check (hostel_building is null or length(hostel_building) <= 160),
  pickup_location text check (pickup_location is null or length(pickup_location) <= 240),
  saved_addresses text[] not null default '{}',
  city text check (city is null or length(city) <= 120),
  emergency_contact text check (emergency_contact is null or length(emergency_contact) <= 40),
  transport_mode text check (transport_mode is null or transport_mode in ('Own vehicle','Walking','Other')),
  vehicle_type text check (vehicle_type is null or length(vehicle_type) <= 100),
  availability_schedule text check (availability_schedule is null or length(availability_schedule) <= 300),
  writer_handwriting_type text check (writer_handwriting_type is null or length(writer_handwriting_type) <= 120),
  writer_preferred_categories text check (writer_preferred_categories is null or length(writer_preferred_categories) <= 300),
  writer_accepts_rush boolean not null default false,
  writer_diagram_capability boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint student_branch_only_for_btech check (student_course = 'B.Tech' or student_branch is null)
);

alter table public.account_profile_details enable row level security;
drop policy if exists account_profile_details_read_owner_admin on public.account_profile_details;
create policy account_profile_details_read_owner_admin on public.account_profile_details
  for select to authenticated using (user_id = auth.uid() or private.is_admin());
drop policy if exists account_profile_details_insert_owner on public.account_profile_details;
create policy account_profile_details_insert_owner on public.account_profile_details
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists account_profile_details_update_owner on public.account_profile_details;
create policy account_profile_details_update_owner on public.account_profile_details
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.account_profile_details to authenticated;
revoke all on public.account_profile_details from anon;

create or replace function public.validate_account_profile_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.student_course <> 'B.Tech' then new.student_branch := null; end if;
  if new.student_course = 'B.Tech' and new.student_branch is null then
    -- Branch may be completed later; the selector remains optional until a course is fully entered.
    null;
  end if;
  if cardinality(new.saved_addresses) > 10 then raise exception 'You can save up to 10 addresses'; end if;
  if exists (select 1 from unnest(new.saved_addresses) address where length(trim(address)) = 0 or length(address) > 300) then
    raise exception 'Saved addresses must contain 1 to 300 characters';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists validate_account_profile_details on public.account_profile_details;
create trigger validate_account_profile_details before insert or update on public.account_profile_details
for each row execute function public.validate_account_profile_details();

