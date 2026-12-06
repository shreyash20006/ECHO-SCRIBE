-- Adapt the existing ECHO SCRIBE catalogue and order tables.
-- Preserve historical course rows, but expose only the three supported programmes.
alter table public.courses add constraint courses_supported_active_only
  check (not active or code in ('BPHARM','DPHARM','BTECH')) not valid;
update public.courses set active=false where code not in ('BPHARM','DPHARM','BTECH');
insert into public.courses(code,name,active) values ('BTECH','B.Tech',true)
on conflict(code) do update set name=excluded.name,active=true;
alter table public.courses validate constraint courses_supported_active_only;

create table if not exists public.course_branches (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  code text not null,
  name text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  unique(course_id,code), unique(course_id,id)
);
insert into public.course_branches(course_id,code,name,sort_order)
select c.id,v.code,v.name,v.n from public.courses c
cross join (values
 ('CSE','Computer Science Engineering (CSE)',1),
 ('IT','Information Technology (IT)',2),
 ('AIML','Artificial Intelligence and Machine Learning (AI/ML)',3),
 ('ENTC','Electronics and Telecommunication (ENTC)',4),
 ('MECH','Mechanical Engineering',5),
 ('CIVIL','Civil Engineering',6),
 ('ELECTRICAL','Electrical Engineering',7),
 ('OTHER','Other',8)
) v(code,name,n) where c.code='BTECH'
on conflict(course_id,code) do update set name=excluded.name,active=true,sort_order=excluded.sort_order;
create or replace function private.validate_course_branch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.courses where id=new.course_id and code='BTECH') then raise exception 'Branches are supported only for B.Tech'; end if;
 return new;
end $$;
drop trigger if exists validate_course_branch on public.course_branches;
create trigger validate_course_branch before insert or update on public.course_branches for each row execute function private.validate_course_branch();
alter table public.course_branches enable row level security;
drop policy if exists "public reads active course branches" on public.course_branches;
create policy "public reads active course branches" on public.course_branches for select to anon using(active);
drop policy if exists "users read active course branches" on public.course_branches;
create policy "users read active course branches" on public.course_branches for select to authenticated using(active or private.is_admin());
drop policy if exists "admin manages course branches" on public.course_branches;
create policy "admin manages course branches" on public.course_branches for all to authenticated using(private.is_admin()) with check(private.is_admin());
grant select on public.course_branches to anon,authenticated;
grant insert,update,delete on public.course_branches to authenticated;

alter table public.terms add column if not exists branch_id uuid;
alter table public.terms drop constraint if exists terms_course_branch_fk;
alter table public.terms add constraint terms_course_branch_fk foreign key(course_id,branch_id) references public.course_branches(course_id,id);
alter table public.terms drop constraint if exists terms_course_id_name_key;
create unique index if not exists terms_course_branch_name_unique
on public.terms(course_id,coalesce(branch_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(name));

create or replace function private.validate_course_term_branch()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
 select code into v_code from public.courses where id=new.course_id;
 if v_code='BTECH' and new.branch_id is null then raise exception 'B.Tech term requires a branch'; end if;
 if v_code in ('BPHARM','DPHARM') and new.branch_id is not null then raise exception 'Pharmacy terms do not use a branch'; end if;
 if v_code not in ('BPHARM','DPHARM','BTECH') then raise exception 'Unsupported course'; end if;
 return new;
end $$;
drop trigger if exists validate_course_term_branch on public.terms;
create trigger validate_course_term_branch before insert or update on public.terms for each row execute function private.validate_course_term_branch();

-- Terms are database rows so their labels and ordering can be administered.
insert into public.terms(course_id,name,sort_order,active)
select c.id,'Semester '||g,g,true from public.courses c cross join generate_series(1,8) g where c.code='BPHARM'
on conflict do nothing;
insert into public.terms(course_id,name,sort_order,active)
select c.id,'Year '||g,g,true from public.courses c cross join generate_series(1,2) g where c.code='DPHARM'
on conflict do nothing;
insert into public.terms(course_id,branch_id,name,sort_order,active)
select c.id,b.id,'Semester '||g,g,true from public.courses c join public.course_branches b on b.course_id=c.id cross join generate_series(1,8) g where c.code='BTECH'
on conflict do nothing;

-- Subjects remain empty until admins enter the institution's verified catalogue.
create unique index if not exists subjects_term_name_active_unique
on public.subjects(term_id,lower(name)) where active;
alter table public.subjects enable row level security;

-- Extend the existing order table with branch/manual-subject/location detail.
alter table public.orders add column if not exists branch_other text;
alter table public.orders add column if not exists subject_text text;
alter table public.orders add column if not exists pickup_location text;
alter table public.orders alter column subject_id drop not null;
alter table public.orders alter column pickup_point_id drop not null;

create or replace function public.create_order_request(
 p_course_id uuid,p_branch_id uuid,p_branch_other text,p_term_id uuid,p_subject_id uuid,p_subject_other text,
 p_manual_type_id uuid,p_page_count integer,p_deadline timestamptz,p_pickup_point_id uuid,p_pickup_location text,
 p_instructions text,p_reference_files jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_code text; v_branch_code text; v_order uuid; v_subject_count integer;
begin
 if v_user is null then raise exception 'Sign in required'; end if;
 select code into v_code from public.courses where id=p_course_id and active;
 if v_code is null then raise exception 'Unsupported course'; end if;
 if not exists(select 1 from public.terms where id=p_term_id and course_id=p_course_id and active) then raise exception 'Invalid semester or year'; end if;
 if v_code='BTECH' then
   select code into v_branch_code from public.course_branches where id=p_branch_id and course_id=p_course_id and active;
   if v_branch_code is null then raise exception 'Choose a valid B.Tech branch'; end if;
   if not exists(select 1 from public.terms where id=p_term_id and branch_id=p_branch_id and active) then raise exception 'Term does not match the selected branch'; end if;
   if v_branch_code='OTHER' and length(btrim(coalesce(p_branch_other,'')))<2 then raise exception 'Enter the B.Tech branch'; end if;
   if v_branch_code<>'OTHER' and nullif(btrim(coalesce(p_branch_other,'')),'') is not null then raise exception 'Manual branch text is only allowed for Other'; end if;
 elsif p_branch_id is not null or nullif(btrim(coalesce(p_branch_other,'')),'') is not null then
   raise exception 'Branch is not used for this course';
 end if;
 select count(*) into v_subject_count from public.subjects where term_id=p_term_id and active;
 if p_subject_id is not null then
   if not exists(select 1 from public.subjects where id=p_subject_id and term_id=p_term_id and active) then raise exception 'Subject does not match this course selection'; end if;
   if nullif(btrim(coalesce(p_subject_other,'')),'') is not null then raise exception 'Choose a listed subject or manual subject, not both'; end if;
 elsif v_subject_count>0 then
   raise exception 'Choose a configured subject for this selection';
 elsif length(btrim(coalesce(p_subject_other,'')))<2 then
   raise exception 'Enter a subject';
 end if;
 if p_manual_type_id is null or not exists(select 1 from public.manual_types where id=p_manual_type_id and active) then raise exception 'Choose an active manual type'; end if;
 if p_page_count not between 1 and 1000 or p_deadline<=now() then raise exception 'Check the page count and future deadline'; end if;
 if length(btrim(coalesce(p_pickup_location,'')))<2 then raise exception 'Enter a pickup location'; end if;
 if p_pickup_point_id is not null and not exists(select 1 from public.pickup_points where id=p_pickup_point_id and active) then raise exception 'Choose an active pickup point'; end if;
 if exists(select 1 from jsonb_to_recordset(coalesce(p_reference_files,'[]'::jsonb)) as f(path text,name text,mime text,bytes bigint) where split_part(path,'/',1)<>v_user::text or coalesce(bytes,0)<1) then raise exception 'Invalid private reference file'; end if;
 if exists(select 1 from jsonb_to_recordset(coalesce(p_reference_files,'[]'::jsonb)) as f(path text,name text,mime text,bytes bigint) where not exists(select 1 from storage.objects o where o.bucket_id='order-references' and o.name=f.path)) then raise exception 'Reference upload was not found in private storage'; end if;
 insert into public.orders(customer_id,course_id,term_id,subject_id,subject_text,manual_type_id,pickup_point_id,pickup_location,page_count,deadline_at,instructions,branch_other)
 values(v_user,p_course_id,p_term_id,p_subject_id,nullif(btrim(p_subject_other),''),p_manual_type_id,p_pickup_point_id,btrim(p_pickup_location),p_page_count,p_deadline,coalesce(p_instructions,''),nullif(btrim(p_branch_other),'')) returning id into v_order;
 insert into public.order_files(order_id,customer_id,object_path,original_name,mime_type,byte_size)
 select v_order,v_user,f.path,f.name,f.mime,f.bytes from jsonb_to_recordset(coalesce(p_reference_files,'[]'::jsonb)) as f(path text,name text,mime text,bytes bigint);
 return v_order;
end $$;
revoke all on function public.create_order_request(uuid,uuid,text,uuid,uuid,text,uuid,integer,timestamptz,uuid,text,text,jsonb) from public,anon;
grant execute on function public.create_order_request(uuid,uuid,text,uuid,uuid,text,uuid,integer,timestamptz,uuid,text,text,jsonb) to authenticated;
