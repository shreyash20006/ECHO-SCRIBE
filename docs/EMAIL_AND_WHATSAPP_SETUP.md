# ECHO SCRIBE — Brevo Email & Meta WhatsApp Cloud API Setup Guide

Everything is already wired in code — follow this checklist to activate live emails and optional WhatsApp alerts on Supabase project **`wabtndxxhjhxarvvisyz`**.

---

## 1. Database Migration (Idempotent Logs)

Run this SQL file once in **Supabase Dashboard → SQL Editor**:
- `supabase/migrations/20261227030000_growth_notification_logs.sql`

This creates `public.growth_notification_logs` with explicit `service_role` GRANTs and `private.is_admin()` RLS so double-clicks or webhook retries never send duplicate emails or WhatsApp messages.

---

## 2. Supabase Edge Function Secrets

Go to **Supabase Dashboard → Edge Functions → Secrets**:

### Already active (Brevo Emails)
- `BREVO_API_KEY` *(already set)*
- `BREVO_SENDER_EMAIL` *(defaults to `no-reply@echoscribe.shop`)*
- `BREVO_SENDER_NAME` *(defaults to `Echo Scribe`)*

### Recommended new secret (Admin Instant Alerts)
- `ADMIN_ALERT_EMAILS` — comma-separated emails (defaults to `support@echoscribe.shop`), e.g. `sb108750@gmail.com,support@echoscribe.shop`

### Optional (Meta WhatsApp Cloud API — Direct, No BSP Monthly Fee)
- `WHATSAPP_ACCESS_TOKEN` — Permanent System User Token from Meta Business Manager
- `WHATSAPP_PHONE_NUMBER_ID` — Phone Number ID from Meta Developer App → WhatsApp → API Setup
- `WHATSAPP_API_VERSION` *(optional, defaults to `v21.0`)*

> If WhatsApp secrets are NOT set, every Edge Function automatically skips WhatsApp cleanly with zero errors.

---

## 3. Deploy / Redeploy Edge Functions

Deploy with these `Verify JWT` settings:

| Edge Function | Verify JWT | Purpose |
| :--- | :--- | :--- |
| `wallet-cashfree` | **ON** | Wallet top-ups + Brevo receipt + optional WhatsApp |
| `mentorship-cashfree` | **ON** | Mentorship capture + Meet link email + Admin alert |
| `cashfree-webhook` | **OFF** | Auto-credits `WALLET_`, confirms `MENTOR_`, and handles regular orders |
| `growth-notify` | **ON** | Mini-services, Notes Store (70% creator), Referrals (`+₹25`), Ambassadors, Refunds, Payouts, Welcome |
| `whatsapp-notify` | **ON** | Admin-only Meta WhatsApp Utility template sender |

Include sibling files from `supabase/functions/_shared/` (`cashfree.ts`, `echoMailer.ts`, `whatsapp.ts`, `captureAlerts.ts`, `transactionalEmail.ts`) when deploying via Dashboard or Supabase CLI.

---

## 4. Meta WhatsApp Cloud API Utility Templates (India ≈ ₹0.115/msg + GST)

Create a **Meta Business Account**, verify your business, add a **dedicated phone number** (not currently registered on normal WhatsApp), and submit these **Utility** templates (`Language: en`):

| Template Name | Exact Body Text (Copy-Paste) | Params |
| :--- | :--- | :--- |
| `echo_wallet_topup` | `Hi {{1}}, {{2}} has been added to your ECHO SCRIBE Wallet! Updated balance: {{3}}. View: https://echoscribe.shop/app/wallet` | 3 |
| `echo_mentorship_confirmed` | `Hi {{1}}, your seat for {{2}} is confirmed! Slot: {{3}}. Join link: {{4}}` | 4 |
| `echo_order_quote_ready` | `Hi {{1}}, the quote for order #{{2}} is ready ({{3}}). Confirm here: https://echoscribe.shop/login` | 3 |
| `echo_runner_arriving` | `Hi {{1}}, your ECHO runner for order #{{2}} is arriving in {{3}}. Please keep your manual ready.` | 3 |
| `echo_order_delivered` | `Hi {{1}}, your ECHO SCRIBE order #{{2}} has been delivered! Thanks for using campus delivery.` | 2 |
| `echo_mini_service_update` | `Hi {{1}}, update on {{2}}: {{3}}. View details at https://echoscribe.shop/app/services` | 3 |
| `echo_referral_reward` | `Hi {{1}}, congrats! You earned {{2}} Echo Credits from a referral. New balance: {{3}}.` | 3 |

---

## 5. Triggering Admin-Only Notifications

From your Admin UI or authenticated Admin request:
- **Mini-service delivered:** `supabase.functions.invoke('growth-notify', { body: { event: 'mini_service_delivered', order_id } })`
- **Ambassador approved/rejected:** `supabase.functions.invoke('growth-notify', { body: { event: 'ambassador_status_updated', application_id } })`
- **Writer/runner payout sent:** `supabase.functions.invoke('growth-notify', { body: { event: 'payout_processed', user_id, amount_paise, reference_id, method } })`
- **Wallet refund credited:** `supabase.functions.invoke('growth-notify', { body: { event: 'wallet_refund_credited', user_id, amount_paise, reason, reference_id } })`
- **Send WhatsApp utility alert:** `supabase.functions.invoke('whatsapp-notify', { body: { action: 'send_template', to: '9876543210', template_name: 'echo_order_quote_ready', params: ['Student', 'E99F858D', '₹250'] } })`
