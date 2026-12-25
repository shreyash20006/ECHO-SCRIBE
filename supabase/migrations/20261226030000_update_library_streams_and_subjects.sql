-- Remove Management & Commerce, Law, and Competitive Exams from Digital Library
-- and ensure Medical & Allied Health courses (B.Sc Nursing, BPT) exist.

delete from public.library_streams
where slug in ('management', 'law', 'competitive');

insert into public.library_courses (stream_id, slug, title, code, duration_years, has_branches, display_order)
select id, 'bsc-nursing', 'B.Sc. Nursing', 'BSCN', 4, false, 1
from public.library_streams where slug = 'medical'
on conflict (slug) do nothing;

insert into public.library_courses (stream_id, slug, title, code, duration_years, has_branches, display_order)
select id, 'bpt', 'Bachelor of Physiotherapy (BPT)', 'BPT', 4, false, 2
from public.library_streams where slug = 'medical'
on conflict (slug) do nothing;

notify pgrst, 'reload schema';
