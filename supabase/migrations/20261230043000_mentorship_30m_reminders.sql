-- 30-minute pre-session reminder emails for BOTH student and mentor.
-- Tracks reminder delivery idempotently and schedules mentorship-reminders every 5 minutes via pg_cron + pg_net.

create extension if not exists pg_cron;

alter table public.mentorship_bookings
  add column if not exists reminder_30m_sent_at timestamptz;

create index if not exists idx_mentorship_bookings_reminder_pending
  on public.mentorship_bookings (booking_status, payment_status)
  where booking_status in ('paid', 'confirmed')
    and payment_status in ('free', 'success')
    and reminder_30m_sent_at is null;

grant select, update on public.mentorship_bookings to service_role;
grant select on public.mentorship_sessions to service_role;
grant select on public.guest_speakers to service_role;

create or replace function private.invoke_mentorship_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return;
  end if;
  if to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'echo_supabase_url'
  limit 1;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name in ('echo_mentorship_reminder_secret', 'echo_push_dispatch_secret')
  order by case when name = 'echo_mentorship_reminder_secret' then 0 else 1 end
  limit 1;

  if nullif(btrim(coalesce(v_url, '')), '') is null or nullif(btrim(coalesce(v_secret, '')), '') is null then
    return;
  end if;

  perform net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/mentorship-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-echo-internal-secret', v_secret
    ),
    body := jsonb_build_object('window_minutes', 35),
    timeout_milliseconds := 15000
  );
exception
  when others then
    -- Never abort cron tick on transient pg_net/vault issues.
    return;
end
$$;

revoke all on function private.invoke_mentorship_reminders() from public, anon, authenticated;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule('echo-mentorship-30m-reminders')
    where exists (
      select 1 from cron.job where jobname = 'echo-mentorship-30m-reminders'
    );

    perform cron.schedule(
      'echo-mentorship-30m-reminders',
      '*/5 * * * *',
      'select private.invoke_mentorship_reminders();'
    );
  end if;
exception
  when others then
    return;
end $$;

notify pgrst, 'reload schema';
