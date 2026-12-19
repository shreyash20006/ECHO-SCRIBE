# ECHO CONNECT — Mentorship Coming Soon Live Telemetry Guide

ECHO CONNECT tracks **LIVE NOW** active tabs and **TOTAL VISITS** exclusively on the **Mentorship Coming Soon** page (`MentorshipComingSoonPage.tsx` on `/mentorship`, `page_key = 'echo-connect'`) using the existing ECHO SCRIBE Supabase backend.

---

## 1. Architecture & Privacy Rules

- **Exclusive Scope:** Mounted exclusively inside `MentorshipComingSoonPage.tsx` (`page_key = 'echo-connect'`).
- **Zero PII:** Stores only random ephemeral tab UUIDs (`anonymous_tab_id`) and random per-visit UUIDs (`visit_id`). No IP addresses, names, emails, or user IDs are stored in ECHO CONNECT tables, and no anonymous auth rows are created in `auth.users`.
- **Existing Backend Only:** Uses Supabase Postgres, Supabase Edge Functions (`echo-connect`), Supabase Realtime (`echo_connect_presence`), and optional `pg_cron`.

---

## 2. Supabase Configuration & Environment Variables

See `.env.example`:
- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Public anon/publishable key
- `VITE_ECHO_CONNECT_HEARTBEAT_MS=15000` — Optional client heartbeat interval (>= 5000 ms)
- `VITE_ECHO_CONNECT_PRESENCE_TTL_SECONDS=45` — Server presence lease TTL reference

Keep `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEYS` strictly server-side inside Supabase Edge Functions — never commit or expose secrets in client code or `.env.example`.

`supabase/config.toml` includes:
```toml
[functions.echo-connect]
verify_jwt = false
```
`verify_jwt = false` enables reliable `navigator.sendBeacon` graceful-leave calls on tab close, `pagehide`, and browser Back navigation while the Edge Function strictly enforces `page_key`, UUID format validation, origin CORS headers, and rate limits.

---

## 3. Migration Deployment

Apply the migration via **Supabase Dashboard → SQL Editor** (or `supabase db push` once approved):

- `supabase/migrations/20261219210000_echo_connect_mentorship_telemetry.sql`

Creates:
- `public.echo_connect_visits` (`id`, `created_at`, `page_key`, `visit_id`, unique `(page_key, visit_id)`)
- `public.echo_connect_presence` (`id`, `page_key`, `anonymous_tab_id`, `last_seen_at`, `expires_at`, unique `(page_key, anonymous_tab_id)`)
- `private.echo_connect_rate_limits` (per-tab burst rate limiter)
- `SECURITY DEFINER` RPCs (restricted to `service_role`):
  - `public.echo_connect_register_visit(p_page_key, p_visit_id, p_anonymous_tab_id)`
  - `public.echo_connect_get_visit_total(p_page_key)`
  - `public.echo_connect_presence_heartbeat(p_page_key, p_anonymous_tab_id)`
  - `public.echo_connect_presence_release(p_page_key, p_anonymous_tab_id)`
  - `public.echo_connect_cleanup_expired_presence()`

---

## 4. Edge Function Deployment

Deploy `echo-connect`:

```bash
supabase functions deploy echo-connect --no-verify-jwt --project-ref wabtndxxhjhxarvvisyz
```

---

## 5. Realtime & Stale Presence Cleanup

- `public.echo_connect_presence` is added to the `supabase_realtime` publication with a read-only `SELECT` policy scoped strictly to active non-expired rows (`page_key = 'echo-connect' and expires_at > now()`).
- When `pg_cron` is available, `echo-connect-cleanup-presence` runs every minute (`*/1 * * * *`) to purge expired presence records.
- Every RPC (`echo_connect_register_visit`, `echo_connect_presence_heartbeat`, `echo_connect_presence_release`) also cleans expired rows opportunistically so expired records are never counted even if `pg_cron` is disabled.

---

## 6. Local Testing

Run all 10 ECHO CONNECT lifecycle scenarios plus security/migration checks:

```bash
node --test scripts/echoConnect.test.mjs
```
