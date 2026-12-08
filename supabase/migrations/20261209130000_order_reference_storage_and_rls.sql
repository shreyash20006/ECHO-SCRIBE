-- Secure private order-references read/delete RLS, order_files read grants,
-- and configurable reference upload limits.

alter table public.marketplace_finance_settings
  add column if not exists max_reference_file_bytes bigint not null default 26214400
    check (max_reference_file_bytes between 1048576 and 104857600),
  add column if not exists max_reference_files integer not null default 10
    check (max_reference_files between 1 and 25);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'order-references',
  'order-references',
  false,
  26214400,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists customer_upload_own_reference_files on storage.objects;
drop policy if exists order_ref_upload_own on storage.objects;
create policy order_ref_upload_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'order-references'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists order_ref_read_participants on storage.objects;
create policy order_ref_read_participants on storage.objects
  for select to authenticated
  using (
    bucket_id = 'order-references'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or private.is_admin()
      or exists (
        select 1
        from public.order_files f
        join public.order_assignments a on a.order_id = f.order_id
        where f.object_path = storage.objects.name
          and a.writer_id = (select auth.uid())
      )
    )
  );

-- Students may delete only unsubmitted uploads; submitted order_files are protected.
drop policy if exists order_ref_delete_unsubmitted_own on storage.objects;
create policy order_ref_delete_unsubmitted_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'order-references'
    and (
      private.is_admin()
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and not exists (
          select 1
          from public.order_files f
          where f.object_path = storage.objects.name
        )
      )
    )
  );

-- Expose order_files safely to order owner, assigned writer, and admin
alter table public.order_files enable row level security;
drop policy if exists order_files_read_participants_admin on public.order_files;
create policy order_files_read_participants_admin on public.order_files
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or private.is_admin()
    or exists (
      select 1 from public.order_assignments a
      where a.order_id = order_files.order_id and a.writer_id = (select auth.uid())
    )
  );

revoke insert, update, delete on public.order_files from anon, authenticated;
grant select on public.order_files to authenticated;

create or replace function public.get_reference_upload_config()
returns table (
  max_file_bytes bigint,
  max_files integer,
  allowed_mime_types text[]
)
language sql stable security definer set search_path = ''
as $function$
  select
    coalesce((select s.max_reference_file_bytes from public.marketplace_finance_settings s where s.id = true), 26214400)::bigint,
    coalesce((select s.max_reference_files from public.marketplace_finance_settings s where s.id = true), 10)::integer,
    array['application/pdf','image/jpeg','image/png','image/webp']::text[]
$function$;
revoke all on function public.get_reference_upload_config() from public, anon;
grant execute on function public.get_reference_upload_config() to authenticated;

create or replace function public.create_order_request(
  p_course_id uuid,
  p_branch_id uuid,
  p_branch_other text,
  p_term_id uuid,
  p_subject_id uuid,
  p_subject_other text,
  p_manual_type_id uuid,
  p_page_count integer,
  p_deadline timestamptz,
  p_pickup_point_id uuid,
  p_pickup_location text,
  p_instructions text,
  p_reference_files jsonb
) returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_code text;
  v_branch_code text;
  v_order uuid;
  v_subject_count integer;
  v_max_bytes bigint;
  v_max_files integer;
  v_file_count integer;
begin
  if v_user is null then raise exception 'Sign in required'; end if;

  select coalesce(max_reference_file_bytes, 26214400), coalesce(max_reference_files, 10)
    into v_max_bytes, v_max_files
  from public.marketplace_finance_settings where id = true;
  v_max_bytes := coalesce(v_max_bytes, 26214400);
  v_max_files := coalesce(v_max_files, 10);

  select jsonb_array_length(coalesce(p_reference_files, '[]'::jsonb)) into v_file_count;
  if coalesce(v_file_count, 0) > v_max_files then
    raise exception 'Maximum % reference files allowed per order', v_max_files;
  end if;

  select code into v_code from public.courses where id = p_course_id and active;
  if v_code is null then raise exception 'Unsupported course'; end if;
  if not exists (select 1 from public.terms where id = p_term_id and course_id = p_course_id and active) then
    raise exception 'Invalid semester or year';
  end if;

  if v_code = 'BTECH' then
    select code into v_branch_code from public.course_branches where id = p_branch_id and course_id = p_course_id and active;
    if v_branch_code is null then raise exception 'Choose a valid B.Tech branch'; end if;
    if not exists (select 1 from public.terms where id = p_term_id and branch_id = p_branch_id and active) then
      raise exception 'Term does not match the selected branch';
    end if;
    if v_branch_code = 'OTHER' and length(btrim(coalesce(p_branch_other,''))) < 2 then
      raise exception 'Enter the B.Tech branch';
    end if;
    if v_branch_code <> 'OTHER' and nullif(btrim(coalesce(p_branch_other,'')),'') is not null then
      raise exception 'Manual branch text is only allowed for Other';
    end if;
  elsif p_branch_id is not null or nullif(btrim(coalesce(p_branch_other,'')),'') is not null then
    raise exception 'Branch is not used for this course';
  end if;

  select count(*) into v_subject_count from public.subjects where term_id = p_term_id and active;
  if p_subject_id is not null then
    if not exists (select 1 from public.subjects where id = p_subject_id and term_id = p_term_id and active) then
      raise exception 'Subject does not match this course selection';
    end if;
    if nullif(btrim(coalesce(p_subject_other,'')),'') is not null then
      raise exception 'Choose a listed subject or manual subject, not both';
    end if;
  elsif v_subject_count > 0 then
    raise exception 'Choose a configured subject for this selection';
  elsif length(btrim(coalesce(p_subject_other,''))) < 2 then
    raise exception 'Enter a subject';
  end if;

  if p_manual_type_id is null or not exists (select 1 from public.manual_types where id = p_manual_type_id and active) then
    raise exception 'Choose an active manual type';
  end if;
  if p_page_count not between 1 and 1000 or p_deadline <= now() then
    raise exception 'Check the page count and future deadline';
  end if;
  if length(btrim(coalesce(p_pickup_location,''))) < 2 then
    raise exception 'Enter a pickup location';
  end if;
  if p_pickup_point_id is not null and not exists (select 1 from public.pickup_points where id = p_pickup_point_id and active) then
    raise exception 'Choose an active pickup point';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_reference_files,'[]'::jsonb)) as f(path text, name text, mime text, bytes bigint)
    where split_part(path, '/', 1) <> v_user::text
       or coalesce(bytes, 0) < 1
       or bytes > v_max_bytes
  ) then
    raise exception 'Invalid private reference file or file exceeds size limit';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_reference_files,'[]'::jsonb)) as f(path text, name text, mime text, bytes bigint)
    where not exists (select 1 from storage.objects o where o.bucket_id = 'order-references' and o.name = f.path)
  ) then
    raise exception 'Reference upload was not found in private storage';
  end if;

  insert into public.orders (
    customer_id, course_id, term_id, subject_id, subject_text,
    manual_type_id, pickup_point_id, pickup_location, page_count,
    deadline_at, instructions, branch_other
  )
  values (
    v_user, p_course_id, p_term_id, p_subject_id, nullif(btrim(p_subject_other),''),
    p_manual_type_id, p_pickup_point_id, btrim(p_pickup_location), p_page_count,
    p_deadline, coalesce(p_instructions,''), nullif(btrim(p_branch_other),'')
  )
  returning id into v_order;

  insert into public.order_files (order_id, customer_id, object_path, original_name, mime_type, byte_size)
  select v_order, v_user, f.path, f.name, f.mime, f.bytes
  from jsonb_to_recordset(coalesce(p_reference_files,'[]'::jsonb)) as f(path text, name text, mime text, bytes bigint);

  return v_order;
end
$function$;
revoke all on function public.create_order_request(uuid,uuid,text,uuid,uuid,text,uuid,integer,timestamptz,uuid,text,text,jsonb) from public, anon;
grant execute on function public.create_order_request(uuid,uuid,text,uuid,uuid,text,uuid,integer,timestamptz,uuid,text,text,jsonb) to authenticated;
