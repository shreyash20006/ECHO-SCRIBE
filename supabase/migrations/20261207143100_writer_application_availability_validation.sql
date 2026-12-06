-- Normalize legacy yes/no values from already-deployed forms and reject invalid availability.
create or replace function public.normalize_writer_application_availability()
returns trigger language plpgsql set search_path = '' as $$
begin
  case lower(btrim(coalesce(new.availability, '')))
    when 'yes' then new.availability := 'available';
    when 'available' then new.availability := 'available';
    when 'limited' then new.availability := 'limited';
    when 'no' then new.availability := 'unavailable';
    when 'unavailable' then new.availability := 'unavailable';
    else raise exception 'Availability must be available, limited, or unavailable';
  end case;
  return new;
end $$;
revoke all on function public.normalize_writer_application_availability() from public, anon, authenticated;
drop trigger if exists writer_application_availability_normalize on public.writer_applications;
create trigger writer_application_availability_normalize
before insert or update of availability on public.writer_applications
for each row execute function public.normalize_writer_application_availability();
