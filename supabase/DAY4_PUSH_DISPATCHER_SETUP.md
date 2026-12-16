# ECHO SCRIBE — Day 4 Push Dispatcher Setup Guide (Staging & Production)

This document describes the server-side configuration required for automatic FCM push delivery from `public.notification_push_outbox` to `supabase/functions/dispatch-push-notifications/index.ts`.

> **Security rule:** Never place `PUSH_DISPATCH_SECRET`, `FCM_SERVICE_ACCOUNT_JSON`, or `SUPABASE_SERVICE_ROLE_KEY` in frontend code, Capacitor assets, `.env` files shipped to clients, or git history.

---

## 1. Required Edge Function Secrets

Configure these secrets in Supabase Edge Functions (via Supabase Dashboard → **Edge Functions → Secrets** or `supabase secrets set` during the authorized deployment window):

| Secret Name | Purpose |
| --- | --- |
| `PUSH_DISPATCH_SECRET` | Random high-entropy shared secret (at least 32 chars) used in `x-echo-internal-secret` header to authorize `dispatch-push-notifications`. |
| `FCM_SERVICE_ACCOUNT_JSON` | Full Firebase Admin SDK service account JSON for Firebase project `echo-scribe-c43d2` (used to mint short-lived OAuth2 tokens for FCM HTTP v1). |
| `BREVO_API_KEY` *(optional)* | Brevo transactional SMTP API key when sending `email` channel admin broadcasts. |
| `BREVO_SENDER_EMAIL` *(optional)* | Verified sender email address for Brevo broadcasts. |
| `BREVO_SENDER_NAME` *(optional)* | Sender display name (defaults to `ECHO SCRIBE`). |

---

## 2. Automatic Push Dispatch Mechanism (Primary: `pg_net` + Vault + `pg_cron`)

Migration `supabase/migrations/20261210180000_day4_complete_notifications.sql` installs:

1. `private.invoke_push_dispatcher(p_limit)` — reads `echo_supabase_url` and `echo_push_dispatch_secret` from `vault.decrypted_secrets` and calls `net.http_post(...)` inside an exception-safe block (so push network issues never roll back business transactions).
2. `notification_push_outbox_async_dispatch` (`AFTER INSERT ... FOR EACH STATEMENT`) — triggers near-real-time push dispatch whenever new rows enter `notification_push_outbox`.
3. `cron.job` (`echo-dispatch-push-outbox`, `* * * * *`) — runs every minute to pick up exponential-backoff retries (`next_attempt_at <= now()`) and recover stale `processing` leases (`> 180s`).

### Configure Vault Secrets in SQL Editor (Staging First)

Verify extensions are enabled:
```sql
select extname, extversion
from pg_extension
where extname in ('pg_net', 'pg_cron', 'supabase_vault', 'pgcrypto');
```

Store the two Vault secrets (replace placeholders with your project URL and the exact `PUSH_DISPATCH_SECRET` value set in Edge Functions):
```sql
select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'echo_supabase_url');
select vault.create_secret('<EXACT_PUSH_DISPATCH_SECRET>', 'echo_push_dispatch_secret');
```

Verify the scheduled cron job exists:
```sql
select jobid, jobname, schedule, command, active
from cron.job
where jobname = 'echo-dispatch-push-outbox';
```

---

## 3. Fallback Option: Supabase Dashboard Database Webhook

If `pg_net` or `supabase_vault` is unavailable on a given project tier, configure a Supabase Dashboard Database Webhook instead (or alongside the `pg_cron` retry sweep):

1. Open **Database → Webhooks → Create a new hook**.
2. **Name:** `day4_dispatch_push_outbox`
3. **Table:** `public.notification_push_outbox`
4. **Events:** `Insert`
5. **Type:** `HTTP Request`
6. **Method:** `POST`
7. **URL:** `https://<PROJECT_REF>.supabase.co/functions/v1/dispatch-push-notifications`
8. **HTTP Headers:**
   - `Content-Type`: `application/json`
   - `x-echo-internal-secret`: `<EXACT_PUSH_DISPATCH_SECRET>`
9. **Timeout:** `5000` ms

> Keep `verify_jwt = false` on `dispatch-push-notifications` in `supabase/config.toml` **only** because the function enforces constant-time SHA-256 verification of `x-echo-internal-secret` (or `service_role` key) on every request and rejects `anon` / `authenticated` callers with HTTP `403`.
