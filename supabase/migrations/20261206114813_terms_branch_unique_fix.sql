alter table public.terms drop constraint if exists terms_course_id_name_key;
create unique index if not exists terms_course_branch_name_unique
on public.terms(course_id,coalesce(branch_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(name));
insert into public.terms(course_id,branch_id,name,sort_order,active)
select c.id,b.id,'Semester '||g,g,true
from public.courses c join public.course_branches b on b.course_id=c.id cross join generate_series(1,8) g
where c.code='BTECH' and c.active and b.active
on conflict do nothing;
