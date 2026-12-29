# Mentorship paid booking, Cashfree, and Google Meet

This feature is committed as code and SQL only. Do **not** apply these changes to production until you are ready.

## Secrets (names only)

Already used by Cashfree / Brevo / WhatsApp:

- `CASHFREE_APP_ID` or `CASHFREE_CLIENT_ID`
- `CASHFREE_SECRET_KEY` or `CASHFREE_CLIENT_SECRET`
- `CASHFREE_WEBHOOK_SECRET`
- `CASHFREE_ENV`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL` (`no-reply@echoscribe.shop`)
- `WHATSAPP_ACCESS_TOKEN` (optional)
- `WHATSAPP_PHONE_NUMBER_ID` (optional)

Google Calendar secrets, stored only in Supabase Edge Function secrets. Either name set works; the `GOOGLE_CALENDAR_*` names are preferred when both are present:

- `GOOGLE_CALENDAR_CLIENT_ID` or `GOOGLE_CLIENT_ID`
- `GOOGLE_CALENDAR_CLIENT_SECRET` or `GOOGLE_CLIENT_SECRET`
- `GOOGLE_CALENDAR_REFRESH_TOKEN` or `GOOGLE_REFRESH_TOKEN`
- `GOOGLE_CALENDAR_ID` (optional, defaults to `primary`)

### How to obtain the Google secrets

1. Open [Google Cloud Console](https://console.cloud.google.com/) with the ECHO admin Google account.
2. Create or select a project, then enable **Google Calendar API**.
3. Configure the OAuth consent screen for that account.
4. Create an **OAuth client ID** of type **Web application** or **Desktop**.
5. Add `https://developers.google.com/oauthplayground` as an authorized redirect URI if you use OAuth Playground.
6. Copy the client ID and client secret.
7. In [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/):
   - Use your own OAuth credentials.
   - Authorize scope `https://www.googleapis.com/auth/calendar`.
   - Exchange the code for tokens and copy the **refresh token**.
8. In Supabase Dashboard → Edge Functions → Secrets, set either Google name set above. Production may already have the older `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, and `GOOGLE_CALENDAR_ID` names.

If neither name set is present, or Calendar fails, the booking is still confirmed, `meet_status` is flagged, and Admin can paste or regenerate a Meet link.

## Deploy order

1. Apply `supabase/migrations/20261229143000_mentorship_paid_slot_booking.sql` in the Supabase SQL editor.
2. Confirm one Google secret name set is present: `GOOGLE_CALENDAR_*` or the older `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN`.
3. Deploy Edge Functions, including `_shared` files:
   - `mentorship-cashfree` (JWT on)
   - `mentorship-fulfill` (JWT on)
   - `cashfree-webhook` (JWT off)
4. Confirm Cashfree webhook URL still points at `cashfree-webhook`.
5. Deploy the frontend.
6. In Admin → Mentorship, add mentor emails and publish dates/slots.
