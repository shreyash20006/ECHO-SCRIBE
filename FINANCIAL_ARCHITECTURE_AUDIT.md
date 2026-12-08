# ECHO SCRIBE marketplace finance audit

Audit date: 2026-12-08. The code and migration history were compared with the connected production Supabase project `wabtndxxhjhxarvvisyz`.

## Existing foundation

- React, Vite, TypeScript, Supabase Auth, role-protected routes, and customer/writer/runner/admin workspaces are present.
- Production has the expected course/order, writer application, runner application/task, order assignment/offer, four-stage QR/OTP handover, payout, payment, webhook, ledger, COD, refund, settlement, and audit tables. RLS is enabled on the finance tables inspected.
- Production has 26 migrations through `grant_webhook_event_writes` and four active Edge Functions: `create-razorpay-order`, `verify-razorpay-payment`, `razorpay-webhook`, and `razorpay-admin-status`.
- Razorpay order creation, checkout signature/provider verification, captured-payment recording, webhook signature verification, idempotent event IDs, COD approval/collection, and the final-payment gate for final handover exist.
- Weekly Monday worker payout, ₹100 threshold, account verification, admin manual transfer recording, and UTR history exist. These are manual bank/UPI payouts, not gateway split settlement.

## Gaps against the supplied architecture

1. **Quote/assignment journey:** Admin currently sets the quote and selects a writer to offer it to; the student does not choose between writer-submitted quotes/profiles. Writer acceptance is row-locked and prevents a second assignment, but the quote marketplace described in the prompt is not implemented.
2. **Commercial calculations:** Payment advance was hard-coded to 30%. Orders did not snapshot service subtotal, platform commission, writer net, runner fee, or accepted advance terms. The new migration adds configurable 15% commission, ₹20/order delivery allocation, configurable advance %, snapshots for new quotes, and uses the order snapshot for payment calculation. It preserves existing totals.
3. **Worker earnings:** Existing finance UI let Admin manually enter arbitrary writer/runner amounts. New backend logic derives writer 85%/commission 15%/runner ₹20 from the order terms after fully paid completion and all four verified handovers. The manual amount RPC is revoked for authenticated clients.
4. **Refunds:** A refunds table exists, but no refund request/review/provider API or webhook state handling exists. Current webhook stores refund events as ignored; no refund reversal entries are posted.
5. **Settlement/reconciliation:** Settlement records are read-only data storage; no Razorpay settlement import, reconciliation workflow, discrepancy UI, or actual bank-credit verification is implemented. No provider marketplace split facility is integrated.
6. **Finance control room:** Admin has gateway status, payment history, COD controls, payout management, and pricing rules, but not the full separate payment/webhook/commission/refund/reconciliation/audit tabs and aggregate finance summaries requested.
7. **Other provider:** No Cashfree integration or Cashfree credentials/functions exist. Current implementation uses Razorpay only.
8. **Test coverage:** Repository scripts include a logout test only. No automated database RLS, Edge Function, webhook idempotency, payment/refund, or commission/payout acceptance tests are present.

## Current security observations

- Inspected production RLS policies restrict payments and COD to their customer/admin; worker earnings and payouts to their worker/admin; payout accounts to owner/admin; ledger to owner/admin; webhook events, settlement records, and finance audit logs to admins.
- Authenticated clients cannot directly insert/update/delete payment, webhook, COD, ledger, refund, or settlement rows under the inspected policies/grants. Server functions use Supabase server secrets, not Vite secrets.
- Razorpay webhook JWT verification is disabled as expected for provider callbacks; its code validates the webhook signature before processing.

## Implemented in this pass

- Migration `20261208190000_marketplace_commercial_terms.sql` was applied to production and verified. Defaults are 1,500 bps commission, ₹2,000 runner fee per order, and 30% advance. Existing order totals were preserved; new quotes store a commercial snapshot.
- Payment attempt calculation now reads the order's stored advance percentage.
- Verified, fully paid completion plus all four handovers creates writer and runner earnings from the saved order terms. Client execution of the automatic-earnings function is revoked; arbitrary manual earning entry is no longer available to authenticated clients.
- Writer offer summaries now show service subtotal, commission, writer earning, and runner fee before acceptance. Customer order cards show service/delivery/total amounts. Admin can configure terms for new quotes.
- Admin Finance Control Room now displays summaries and separate read-only views for payments, webhooks, commission ledger, writer/runner earnings, payouts, COD, refunds, reconciliation, and finance audit events.
- Admin payout verification now reads from an RLS-respecting masked view; the UI receives only the final four bank account digits. The masking view migration was applied to production.

Production migration application was verified for the expected columns, functions, default settings, and completion trigger. The frontend production build passes. Browser-based role flow tests, refund provider state handling/reversals, provider settlement import/reconciliation actions, and student selection from writer-submitted quotes remain outstanding before the whole prompt can be called production-ready.
