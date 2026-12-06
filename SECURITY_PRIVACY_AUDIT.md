# ECHO SCRIBE Security and Privacy Audit

**Review date:** 7 December 2026 (Asia/Kolkata)  
**Scope:** Repository and connected production Supabase project `wabtndxxhjhxarvvisyz` (`echo-scribe-production`).  
**Mode:** Read-only review. No app, database, auth, storage, or deployment security settings were changed.

## Executive summary

The review found several useful protections already in place: all inspected public/private application tables have RLS enabled; user-facing policies generally scope data to the owner or an order participant; storage buckets are private; the frontend uses only the Supabase publishable key; and sensitive business RPCs inspected use an empty `search_path` plus explicit participant/admin checks.

The review also found issues to address before treating the platform as production-hardened:

1. **High — Handover code creation has no visible rate limit.** A participant can repeatedly create a code for an active stage. This invalidates the previous code and can disrupt handoff; it also increases guessing/abuse opportunity against a six-digit code.
2. **High — Full bank details are readable by administrators through the payout table.** `payout_accounts` contains account number, IFSC and UPI fields, and the admin UI selects all columns. Access is role-scoped, but no read audit or masking boundary was found in that path.
3. **Medium — Reassigning a runner does not explicitly invalidate an active handover challenge.** Existing authorization checks reduce exposure, but the required invalidation behavior is not present in the inspected assignment routine.
4. **Medium — Password breach protection is disabled** in Supabase Auth according to the live security advisor.
5. **Medium — Database roles have unrelated table privileges** (`TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN`) in inspected ACLs. These are not protected by RLS. No path to exploit them through the app was identified, so this is least-privilege hardening rather than a demonstrated exploit.

Supabase also reports 19 authenticated-executable `SECURITY DEFINER` functions. Inspection of relevant functions found explicit authorization checks and empty `search_path`; this is not reported as a confirmed vulnerability. Two handover challenge tables have RLS with no policies and revoked access, which appears to be deliberate deny-all protection.

## Scope and method

Reviewed frontend auth and route guards, Supabase client configuration, application components and migrations, Vercel configuration, dependency metadata, Supabase security advisors/issues, live table RLS/policies, selected function definitions and grants, and Storage bucket configuration/policies. Searched for service-role keys, unsafe HTML/eval patterns, network call paths, dynamic SQL, signed URL use, and privacy lifecycle features.

This was a static and metadata audit. It did not perform exploit attempts, browser role switching, mobile/desktop UI testing, OAuth-provider configuration review, penetration testing, runtime header checks, or inspection of Vercel/Supabase secrets. A clean static search is not proof those risks are absent.

Architecture observed:

```text
Browser (React/Vite) ── Supabase Auth ── PostgREST / checked RPCs ── PostgreSQL with RLS
        │                                                    │
        └──────────── Vercel SPA hosting                     └── private Supabase Storage buckets
```

No deployed Supabase Edge Functions were listed. No Realtime channel use or payment gateway integration was found in the inspected application paths. SabPaisa is not integrated in this code review.

## Findings

### ES-SEC-001 — Handover code creation has no visible rate limit

- **Severity:** High
- **Status:** Verified in inspected implementation; runtime abuse testing not performed.
- **Affected resource:** `public.create_handover_code`, `public.handover_challenges`, writer/runner/customer handover workflow.
- **Evidence:** The latest inspected function validates order assignment, role/participant, and handover stage; creates a six-digit code, stores its hash, sets a ten-minute expiry, and replaces the prior active challenge. No per-user, per-order, or global creation throttle was found in the function or calling UI.
- **Impact:** A valid participant can repeatedly invalidate a counterpart’s current code, interrupting pickup/drop-off. High-volume requests can also create avoidable database load and make code guessing more practical.
- **Recommended remediation:** Add server-side throttling keyed by user, order, and stage; enforce a cooldown and daily attempt budget; use a sufficiently strong code/token strategy; log throttling and repeated failures. Keep the existing expiry, single-active-code, participant and attempt-count checks.
- **Tests after approval:** Verify cooldown and lockout across repeated calls, concurrent calls, expired codes, wrong participants, and valid handover completion.

### ES-SEC-002 — Handover QR carries the one-time code in the URL

- **Severity:** Medium
- **Status:** Verified in frontend implementation.
- **Affected resource:** `/app/handover` QR URL and browser history/referrer surfaces.
- **Evidence:** `src/pages/Workflows.tsx` constructs a QR URL containing `code` in the query string. The code is short-lived, but URLs can be retained in browser history, copied into screenshots, or appear in diagnostic/referrer data depending on browser and navigation behavior.
- **Impact:** A person with access to a live URL may obtain a usable handover code during its validity period.
- **Recommended remediation:** Put only a non-secret challenge identifier in the QR and require the recipient to authenticate before retrieving/verifying the challenge, or use a fragment that is not sent in HTTP requests plus strict no-referrer policy. Avoid logging query strings; expire and invalidate on reassignment and successful use.
- **Tests after approval:** Inspect browser history, network requests, referrer behavior, screenshots/copy flows, replay and expiry.

### ES-SEC-003 — Runner reassignment does not explicitly invalidate active challenge

- **Severity:** Medium
- **Status:** Verified omission in inspected SQL routine; impact not runtime-tested.
- **Affected resource:** `public.admin_assign_runner` and active `public.handover_challenges`.
- **Evidence:** The inspected assignment function changes/upserts the runner task but does not expire active challenges for that order/stage. The verifier checks current assignment/participation, which is a mitigating control.
- **Impact:** Challenges can remain active after reassignment. Authorization may prevent the old runner from verifying, but stale QR/code state can confuse the new runner and creates avoidable replay edge cases.
- **Recommended remediation:** In the same transaction as assignment, invalidate all unverified challenges for the order/stage and record an audit event. Ensure only the newly assigned participant can create a replacement.
- **Tests after approval:** Reassign during an active challenge; assert old and new participants cannot use the old code and the newly issued code works only once.

### ES-SEC-004 — Full payout beneficiary details are exposed in the admin read path

- **Severity:** High
- **Status:** Verified role-scoped access; excessive field exposure confirmed in inspected UI query.
- **Affected resource:** `public.payout_accounts`, `src/components/AdminPayoutManagement.tsx`.
- **Evidence:** The table stores UPI ID and full bank account number/IFSC; SELECT policy permits owners and admins. The admin page selects `*`, and its payout verification/transfer workflow reads beneficiary records. Normal worker UI masks/does not prefill the bank number, but the admin query receives the full row.
- **Impact:** Compromise or misuse of any admin account exposes sensitive financial identifiers for all workers. No application-level encryption or access log for beneficiary reads was found in the inspected path.
- **Recommended remediation:** Return only masked account details in general admin lists; expose full details only through a narrowly scoped server-side verification action when needed. Log each full-detail access with actor, account, purpose and timestamp; consider encryption/tokenization and a retention policy. Require MFA for admin accounts.
- **Tests after approval:** Confirm worker-to-worker isolation, admin list masking, audited reveal, role revocation, and no full-value leakage in browser network responses/logs.

### ES-SEC-005 — Supabase leaked-password protection is disabled

- **Severity:** Medium
- **Status:** Verified by live Supabase Auth security advisor.
- **Affected resource:** Supabase Auth password sign-in.
- **Evidence:** Live advisor `auth_leaked_password_protection` reports “Leaked Password Protection Disabled.”
- **Impact:** Users may choose passwords already present in known breach corpora, increasing account takeover risk if reused elsewhere.
- **Recommended remediation:** Enable leaked-password protection in Supabase Auth settings and confirm the user-facing error is understandable. If the app is intended to use email OTP only, confirm password sign-in is disabled consistently.
- **Reference:** [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)

### ES-SEC-006 — Unrelated database privileges granted to API roles

- **Severity:** Medium
- **Status:** Verified in inspected table ACLs; no application exploit path demonstrated.
- **Affected resource:** `anon` and `authenticated` PostgreSQL table privileges on inspected application tables, including `audit_logs` and payout tables.
- **Evidence:** ACL inspection showed `Dxtm` privileges for `anon` and/or `authenticated` on inspected tables (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN). RLS does not govern these table-level privileges. Ordinary SELECT/INSERT/UPDATE/DELETE remain separately controlled by grants and RLS.
- **Impact:** These privileges exceed the needs of API roles. If a future SQL execution surface or unsafe function is introduced, the impact could be larger; none was identified in the reviewed paths.
- **Recommended remediation:** Revoke unnecessary table privileges from `anon` and `authenticated` across application schemas, then grant only required operations. Check sequences and function grants separately; keep migrations explicit so defaults do not reintroduce broad grants.
- **Tests after approval:** Query `has_table_privilege` across all application tables and run role-specific RLS/API regression checks.

### ES-SEC-007 — Order reference storage has no direct read policy

- **Severity:** Medium (availability/functionality and workflow control)
- **Status:** Verified policy configuration; intended download path unverified.
- **Affected resource:** Private `order-references` Storage bucket.
- **Evidence:** Bucket is private and limited by size/MIME types. Upload policy scopes object paths to the authenticated owner. No Storage SELECT policy was present, and repository search found signed URL generation only for profile photos.
- **Impact:** This prevents public exposure, but assigned writers may be unable to retrieve customer reference files through the expected workflow. If a different privileged server path supplies downloads, that path was not found in this review.
- **Recommended remediation:** If writers require files, provide short-lived signed URLs only after server-side order assignment/ownership checks. Keep bucket private and record access. Add deletion/retention behavior for references after the order and dispute period.
- **Tests after approval:** Customer, assigned writer, unrelated writer, runner and admin access matrix; expired signed URL and removed/reassigned worker cases.

### ES-SEC-008 — Security event and privacy lifecycle coverage is incomplete or unverified

- **Severity:** Medium
- **Status:** Partial implementation verified; retention/export/deletion and broad access logging not found.
- **Affected resource:** `public.audit_logs`, worker payout data, account profile details, private Storage objects.
- **Evidence:** `audit_logs` contains actor/action/entity/metadata/time and is admin-readable, but no application writes to it were found in the searched source. Payout mutation audit exists in the payout workflow, but full beneficiary read access is not logged. No account export/deletion/consent/retention workflow or reference-file cleanup job was found in the repository search.
- **Impact:** Incident investigation, privacy requests, and data minimization may be difficult. Stale sensitive records and files can persist without a documented lifecycle.
- **Recommended remediation:** Define retention per data class, implement export/deletion with legal/financial retention exceptions, log sensitive reads and role changes, and add a privacy notice/consent record where required. Ensure deletion respects active orders and financial record obligations.
- **Tests after approval:** Verify user export completeness, deletion/anonymization boundaries, file cleanup, audit integrity, and retention jobs.

### ES-SEC-009 — Deployment security headers are not configured in repository

- **Severity:** Low / Unverified
- **Status:** Repository configuration checked; live response headers not inspected.
- **Affected resource:** Vercel-hosted website.
- **Evidence:** `vercel.json` contains the SPA rewrite but no explicit Content-Security-Policy, HSTS, frame protection, nosniff or referrer policy headers.
- **Impact:** Browser defense-in-depth depends on Vercel/project-level configuration or platform defaults. This is not a confirmed missing live header.
- **Recommended remediation:** Inspect the deployed response and configure an app-compatible CSP, HSTS, `X-Content-Type-Options`, frame protection and restrictive referrer policy. Test Google OAuth, Supabase, and payment-provider origins before enforcing CSP.
- **Tests after approval:** Check production response headers and exercise authentication, uploads and payment flows.

### ES-SEC-010 — Auth provider, MFA and production secrets could not be independently verified

- **Severity:** Informational / Unverified
- **Status:** Not accessible in this audit.
- **Affected resource:** Supabase Auth provider settings, MFA enforcement, Vercel environment variables and OAuth client configuration.
- **Evidence:** Repository uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; `.env*` is ignored and only placeholder `.env.example` is tracked. No service-role key was found in the source scan. External project secrets and OAuth/MFA settings were not exposed to this review.
- **Impact:** No source leak was observed, but production secret hygiene, admin MFA, redirect allowlists and OAuth consent configuration remain unverified.
- **Recommended remediation:** Verify production environment variables in provider dashboards; rotate any credential ever committed; keep service-role keys server-side only; require MFA for privileged admins; restrict OAuth redirect URLs and authorized domains.
- **Tests after approval:** Review settings with least privilege, confirm no secrets in Git history or client bundles, and test MFA and redirect allowlists.

### ES-SEC-011 — Authenticated `SECURITY DEFINER` functions require continued grant review

- **Severity:** Informational (Supabase advisor warning)
- **Status:** Advisor verified; inspected functions have relevant guards.
- **Affected resource:** 19 functions reported by Supabase advisor.
- **Evidence:** The advisor reports 19 authenticated-executable `SECURITY DEFINER` functions. Inspected order/handover/admin RPCs use `SET search_path TO ''`; user RPCs check `auth.uid()` and participant/role; admin RPCs use `private.is_admin()`. No `anon` execute grant was found on the reviewed sensitive RPCs.
- **Impact:** A future function missing these checks could bypass table policies because it executes with definer privileges.
- **Recommended remediation:** Keep explicit allowlists for EXECUTE, minimize definer use, review every function body and grant during migration review, and add authorization tests for each RPC.
- **Reference:** [Supabase database linter: authenticated SECURITY DEFINER functions](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)

## Privacy and access review

| Data | Observed access boundary | Audit note |
|---|---|---|
| Profile name, phone, avatar | Owner/admin; avatar bucket private | Signed avatar URL lasts 300 seconds. |
| Student/institution/address/emergency details | Owner/admin on `account_profile_details` | Contains DOB, gender, institution/course/branch/term, PRN, campus/hostel, saved addresses and emergency phone; minimize fields and define retention. |
| Order and assignment data | Customer, assigned worker(s), admin | RLS was present; runtime cross-role tests remain outstanding. |
| Order reference files | Private bucket, owner upload | No direct read policy found; server download path unverified. |
| Writer/runner applications | Applicant/admin | Applicant insert is constrained to pending; admin manages review. |
| Earnings and payouts | Worker owner/admin | Owner read is scoped. Admin beneficiary access needs masking and read audit. |
| QR/handover data | Participant-checked RPCs | Code is short-lived/hash-stored, but QR URL includes code; create throttling and reassignment invalidation need work. |

No account data export, account deletion/anonymization, consent record, explicit retention schedule, or comprehensive sensitive-read audit was located in the reviewed repository paths. Legal and financial retention obligations were not assessed.

## Vulnerability coverage matrix

Statuses: **Finding** = evidence-backed issue above; **No issue found in reviewed path** = static evidence only, not proof of absence; **Unverified** = needs configuration/runtime review; **N/A** = no applicable component was found in reviewed paths.

| # | Category | Status | Evidence / limitation |
|---:|---|---|---|
| 1 | Broken access control / IDOR / BOLA | No issue found in reviewed path | RLS and participant policies inspected; no adversarial role tests performed. |
| 2 | Exposed secret keys | No issue found in source | Publishable key only referenced; production env/history/bundles not fully inspected. |
| 3 | Price manipulation | No issue found in reviewed path | Quote/order values are server-side RPC controlled in inspected paths; no adversarial requests tested. |
| 4 | Quantity manipulation | No issue found in reviewed path | Order RPC validates page count 1–1000; no runtime boundary tests. |
| 5 | Fake payment success | N/A in reviewed app path | No live payment integration/payment success endpoint found. |
| 6 | Coupon abuse | N/A in reviewed app path | No coupon flow found. |
| 7 | Privilege escalation / role tampering | No issue found in reviewed path | Roles DB-controlled; route-level role restrictions are incomplete and should be reviewed. |
| 8 | OTP guessing/replay | Finding | Six-digit short-lived code, 5 verification attempts; creation has no visible throttle; QR contains code. |
| 9 | AI prompt injection | N/A in reviewed app path | No AI feature found in the inspected app. |
| 10 | XSS | No issue found in source search | No `innerHTML`, `dangerouslySetInnerHTML`, eval, or `new Function` found; browser tests not run. |
| 11 | Malicious uploads | Unverified / partial controls | Private buckets enforce size and MIME allowlists; signature scanning and malware scanning not found. |
| 12 | Environment/configuration leaks | Unverified | `.env` ignored, placeholder example tracked; provider settings not inspected. |
| 13 | SQL injection | No issue found in reviewed functions | Inspected SQL uses static statements; full function corpus/runtime fuzzing not done. |
| 14 | JWT/session handling | Unverified | Supabase SDK session usage observed; token lifecycle and revocation tests not performed. |
| 15 | Rate limiting / abuse | Finding | Handover challenge creation lacks visible per-user/order throttling. |
| 16 | RLS misconfiguration | No critical issue found; advisor findings reviewed | All inspected app tables have RLS; challenge tables have deny-all policy posture; runtime RLS matrix not run. |
| 17 | Unpredictable token/session IDs | Finding / partial | Handover code is six digits (guessable by nature); hashes and expiry help; throttle absent. |
| 18 | CSRF | Unverified | Supabase bearer/session model observed; browser attack testing not performed. |
| 19 | CORS | Unverified | Live API CORS allowlist not inspected. |
| 20 | SSRF | N/A in reviewed app path | No server-side URL fetch/Edge Function found; platform-level paths not inspected. |
| 21 | Session fixation / account switching | Unverified | No browser session tests performed. |
| 22 | OAuth redirect/config abuse | Unverified | App restricts callback to same-origin `/app` or `/admin`; provider allowlist not inspected. |
| 23 | Prototype pollution | No issue found in source search | No targeted dependency/runtime test. |
| 24 | ReDoS | Unverified | No targeted regex review/fuzzing. |
| 25 | WebSocket / Realtime exposure | N/A in reviewed source | No Realtime channel usage found; project-level configuration not audited. |
| 26 | SSTI | N/A in reviewed app path | No server-side template engine found. |
| 27 | Vulnerable dependencies | No vulnerabilities in offline audit | `npm audit --offline` reported 0 vulnerabilities using available local audit data; freshness/network advisory check unavailable. |
| 28 | Mass assignment | No issue found in reviewed path | Order/profile functions constrain fields; broader runtime payload tests not performed. |
| 29 | Security misconfiguration | Findings | Leaked-password protection disabled; unrelated table ACL privileges; headers not configured in repository (live status unverified). |
| 30 | Sensitive data exposure / privacy | Finding | Full payout details in admin `select('*')`; no broad sensitive-read logging/lifecycle found. |

## Verification evidence

- Supabase project status: `ACTIVE_HEALTHY`; PostgreSQL 17.12.
- Supabase security advisor: leaked-password protection disabled; 19 authenticated-executable `SECURITY DEFINER` functions; two RLS-enabled/no-policy handover tables (deny-all posture reviewed).
- Supabase critical issues query: no critical issues returned; security/performance/health coverage reported complete.
- RLS metadata: no public/private application table with RLS disabled in the inspected query.
- Storage: all inspected buckets private; bucket size and MIME restrictions present.
- Edge Functions: none listed.
- Repository scan: no service-role key, `innerHTML`, `dangerouslySetInnerHTML`, `eval`, `new Function`, or direct Realtime use found in scanned source.
- Dependency check: `npm audit --offline` returned `found 0 vulnerabilities`; local/offline data may be stale.
- No end-to-end, browser, exploit, mobile/desktop, or live-header tests were run. No security settings or database objects were changed.

## Recommended remediation order

1. Add server-side handover-code issuance throttling and invalidate challenges on runner reassignment; remove the code from query strings.
2. Mask payout beneficiary details in admin list responses, tightly control reveal, and audit reads; enforce admin MFA.
3. Enable leaked-password protection (or disable password auth if email OTP is the only intended method).
4. Revoke unrelated API-role table privileges and verify grants across all app schemas.
5. Define reference-file access/retention, account export/deletion, consent and audit-event coverage.
6. Verify deployed headers, CORS, OAuth allowlists, secrets, storage access and role isolation with runtime tests.

Per the supplied audit instructions, these are recommendations only. Apply security-control changes after review and approval.
