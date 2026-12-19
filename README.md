# ECHO-SCRIBE

## ECHO CONNECT Live Visitors & Total Visits

The live visitor and total visits telemetry runs exclusively on the public `/mentorship` Coming Soon page (`page_key = 'echo-connect'`). It uses the existing ECHO SCRIBE Supabase backend (`echo_connect_visits`, `echo_connect_presence`, Edge Function `supabase/functions/echo-connect`, Supabase Realtime, and `pg_cron` cleanup) with random per-tab UUIDs and zero PII. No anonymous Auth sign-ins or `auth.users` rows are required.

See [docs/ECHO_CONNECT_BACKEND.md](docs/ECHO_CONNECT_BACKEND.md) for the complete architecture, RLS rules, Edge Function contract, deployment commands, and local testing checklist (`node --test scripts/echoConnect.test.mjs`).

### Deployment Checklist (Staging First)

1. Apply database migration `supabase/migrations/20261219210000_echo_connect_mentorship_telemetry.sql` (`supabase db push`).
2. Deploy Edge Function `echo-connect`: `supabase functions deploy echo-connect --no-verify-jwt`.
3. Configure `.env` / `.env.local` using `.env.example` (`VITE_ECHO_CONNECT_HEARTBEAT_MS=15000`, `VITE_ECHO_CONNECT_PRESENCE_TTL_SECONDS=45`). Keep `SUPABASE_SERVICE_ROLE_KEY` exclusively in Supabase Edge Function secrets.
