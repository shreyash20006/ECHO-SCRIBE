-- Let cron and database triggers authorize Edge Functions with the Vault
-- secrets they already send. The functions compare the header through this
-- service-role RPC, so a missing or drifted Edge secret no longer blocks mail.

create or replace function public.verify_echo_internal_secret(p_kind text, p_secret text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected text;
  v_fallback text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    return false;
  end if;

  if nullif(btrim(coalesce(p_secret, '')), '') is null then
    return false;
  end if;

  if p_kind = 'mentorship_reminder' then
    select decrypted_secret into v_expected
    from vault.decrypted_secrets
    where name = 'echo_mentorship_reminder_secret'
    limit 1;
    v_fallback := 'echo_push_dispatch_secret';
  elsif p_kind = 'order_email' then
    select decrypted_secret into v_expected
    from vault.decrypted_secrets
    where name = 'echo_order_email_secret'
    limit 1;
    v_fallback := 'echo_push_dispatch_secret';
  elsif p_kind = 'push_dispatch' then
    select decrypted_secret into v_expected
    from vault.decrypted_secrets
    where name = 'echo_push_dispatch_secret'
    limit 1;
  else
    return false;
  end if;

  if nullif(btrim(coalesce(v_expected, '')), '') is null and v_fallback is not null then
    select decrypted_secret into v_expected
    from vault.decrypted_secrets
    where name = v_fallback
    limit 1;
  end if;

  if nullif(btrim(coalesce(v_expected, '')), '') is null then
    return false;
  end if;

  return extensions.digest(convert_to(btrim(p_secret), 'utf8'), 'sha256')
    = extensions.digest(convert_to(btrim(v_expected), 'utf8'), 'sha256');
end
$$;

revoke all on function public.verify_echo_internal_secret(text, text) from public, anon, authenticated;
grant execute on function public.verify_echo_internal_secret(text, text) to service_role;

grant select, insert, update, delete on public.notification_preferences to service_role;
grant select, insert, update, delete on public.user_push_tokens to service_role;
grant select, insert, update, delete on public.admin_broadcasts to service_role;
grant select, insert, update, delete on public.admin_broadcast_deliveries to service_role;
grant select, insert, update, delete on public.notification_push_outbox to service_role;
grant select, insert, update on public.marketplace_notifications to service_role;

notify pgrst, 'reload schema';
