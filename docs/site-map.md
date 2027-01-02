# ECHO SCRIBE — Complete Read-Only Site Map & Page Audit

> **Audit mode:** Read-only code inspection starting from `src/App.tsx`. No source code, database, or deployments were modified during this audit.
> **Secrets / PII:** None included. Unverified runtime states or uninspected backend internals are marked `NOT VERIFIED`.

---

## Complete Route Inventory (`src/App.tsx`)

### Total Counts
| Category | Count | Access |
|---|---:|---|
| Public | 22 | Anyone (no login required to open route; some actions require sign-in) |
| Auth / Onboarding | 2 | Public (`/login`) + Protected (`/app/application/:applicationId`) |
| Student | 15 | Protected (`user`) |
| Writer | 1 | Protected (`user`; role checks inside workspace) |
| Runner | 1 | Protected (`user`; role checks inside workspace) |
| Mentor | 1 | Protected (`user`; role checks inside workspace) |
| Organisation | 1 | Protected (`user`; role checks inside workspace) |
| Admin | 4 | Protected (`admin`) |
| Redirects & Catch-all | 4 | Public redirects |
| Dev-only (`import.meta.env.DEV`) | 2 | Development builds only |
| **Grand Total (`<Route>` entries)** | **53** | **51 production entries / 47 real page routes** |

### All 53 Routes Listed Explicitly

**Public (22)**
1. `/` — `LandingPage` (`src/pages/Pages.tsx`)
2. `/how-it-works` — `InfoPage` (`src/pages/Pages.tsx`)
3. `/about` — `AboutPage` (`src/pages/Pages.tsx`)
4. `/about-founder` — `AboutFounderPage` (`src/pages/AboutFounderPage.tsx`)
5. `/pricing` — `PricingPage` (`src/pages/Pages.tsx`)
6. `/mentorship` — `MentorshipComingSoonPage` (`src/pages/MentorshipComingSoonPage.tsx`)
7. `/library` — `LibraryLandingPage` (`src/pages/DigitalLibraryPages.tsx`)
8. `/library/browse` — `LibraryBrowsePage` (`src/pages/DigitalLibraryPages.tsx`)
9. `/library/stream/:streamSlug` — `LibraryStreamPage` (`src/pages/DigitalLibraryPages.tsx`)
10. `/library/course/:courseSlug` — `LibraryStreamPage` (`src/pages/DigitalLibraryPages.tsx`)
11. `/library/resource/:resourceId` — `LibraryResourceDetailPage` (`src/pages/DigitalLibraryPages.tsx`)
12. `/library/store` — `NotesStorePage` (`src/pages/NotesStorePage.tsx`)
13. `/services` — `MiniServicesPublicPage` (`src/pages/MiniServicesPage.tsx`)
14. `/opportunities` — `OpportunitiesPage` (`src/pages/OpportunitiesPage.tsx`)
15. `/ambassador` — `AmbassadorPublicPage` (`src/pages/ReferAmbassadorPage.tsx`)
16. `/roadmap` — `RoadmapHubPage` (`src/pages/RoadmapPage.tsx`)
17. `/roadmap/bpharm` — `RoadmapDetailPage` (`track="bpharm"`, `src/pages/RoadmapPage.tsx`)
18. `/roadmap/btech` — `RoadmapDetailPage` (`track="btech"`, `src/pages/RoadmapPage.tsx`)
19. `/download` — `DownloadPage` (`src/pages/Pages.tsx`)
20. `/join/:kind` — `ApplicationPage` (`src/pages/Workflows.tsx`)
21. `/terms` — `LegalPage` (`kind="terms"`, `src/pages/Pages.tsx`)
22. `/privacy` — `LegalPage` (`kind="privacy"`, `src/pages/Pages.tsx`)

**Auth / Onboarding (2)**
23. `/login` — `LoginPage` (`src/pages/Pages.tsx`)
24. `/app/application/:applicationId` — `ApplicationConfirmationPage` (`src/pages/Workflows.tsx`, `<Protected>`)

**Student (15 — `<Protected>`)**
25. `/app` — `RoleHome` → `DashboardPage` (`src/pages/Pages.tsx`)
26. `/app/explore` — `ExploreManualsPage` (`src/pages/ExploreManualsPage.tsx`)
27. `/app/explore/:subjectId` — `ManualDetailsPage` (`src/pages/ManualDetailsPage.tsx`)
28. `/app/mentorship` — `MentorshipPage` (`src/pages/Pages.tsx`)
29. `/app/orders` — `CustomerOrders` (`src/pages/Workflows.tsx`)
30. `/app/orders/new` — `OrderPage` (`src/pages/Pages.tsx`)
31. `/app/pricing` — `PricingRatesPage` (`src/pages/PricingRatesPage.tsx`)
32. `/app/wallet` — `EchoWalletPage` (`src/pages/EchoWalletPage.tsx`)
33. `/app/services` — `MiniServicesPage` (`src/pages/MiniServicesPage.tsx`)
34. `/app/refer` — `ReferAmbassadorPage` (`src/pages/ReferAmbassadorPage.tsx`)
35. `/app/saved` — `SavedItemsPage` (`src/pages/SavedItemsPage.tsx`)
36. `/app/support` — `SupportPage` (`src/pages/SupportPage.tsx`)
37. `/app/profile` — `ProfileWorkspace` (`src/pages/Workflows.tsx`)
38. `/app/handover` — `HandoverVerifyPage` (`src/pages/Workflows.tsx`)
39. `/library/my-library` — `MyLibraryPage` (`src/pages/DigitalLibraryPages.tsx`)

**Writer (1 — `<Protected>`)**
40. `/app/writer` — `WriterWorkspace` (`src/pages/Workflows.tsx`)

**Runner (1 — `<Protected>`)**
41. `/app/runner` — `RunnerWorkspace` (`src/pages/Workflows.tsx`)

**Mentor (1 — `<Protected>`)**
42. `/app/mentor` — `MentorWorkspace` (`src/pages/MentorWorkspace.tsx`)

**Organisation (1 — `<Protected>`)**
43. `/app/organisation` — `OrganisationWorkspace` (`src/pages/OrganisationWorkspace.tsx`)

**Admin (4 — `<Protected admin>`)**
44. `/admin` — `AdminWorkspace` (`src/pages/Workflows.tsx`)
45. `/admin/users` — `AdminUserDirectoryPage` (`src/pages/AdminUserDirectoryPage.tsx`)
46. `/admin/users/:userId` — `AdminCustomer360Page` (`src/pages/AdminCustomer360Page.tsx`)
47. `/admin/runner-applications/:applicationId` — `AdminRunnerApplicationDetailPage` (`src/components/AdminRunnerApplications.tsx`)

**Redirects & Catch-all (4)**
48. `/roadmaps` → `/roadmap`
49. `/roadmaps/bpharm` → `/roadmap/bpharm`
50. `/roadmaps/btech` → `/roadmap/btech`
51. `*` → `/`

**Dev-only (2 — `import.meta.env.DEV`)**
52. `/showcase` — `ComponentShowcase` (`src/components/ui/ComponentShowcase.tsx`)
53. `/__course-flow-preview` — `OrderPage` (`src/pages/Pages.tsx`)

---

## Shared Chrome Referenced by Public Routes (`src/components/SiteLayout.tsx`)

Routes that **show** standard web topbar + `InstagramFollowSection` + `PaymentLogoStrip` + footer: `/`, `/how-it-works`, `/about`, `/about-founder`, `/pricing`, `/services`, `/opportunities`, `/ambassador`, `/download`, `/join/:kind`, `/terms`, `/privacy`.
Routes that **hide** standard web topbar/footer (`hideWebChrome = true`): `/mentorship`, `/library`, `/library/browse`, `/library/stream/:streamSlug`, `/library/course/:courseSlug`, `/library/resource/:resourceId`, `/library/store`, `/roadmap`, `/roadmap/bpharm`, `/roadmap/btech`.
- **Topbar links:** Logo (`/`) · `Digital Library` (`/library`) · `Roadmap` (`/roadmap`) · `How it works` (`/how-it-works`) · `Mentorship` (`/mentorship`) · `About us` (`/about`) · `Pricing` (`/pricing`) · `Become a writer` (`/join/writer`) · Mobile-only `Delivery partner` (`/join/delivery-partner`) · `NotificationCentre` bell · Account menu (`Profile` `/app/profile`, `Account settings` `/app/profile#account-settings`, `Log out`) OR `Sign in / Sign up` (`/login`) · `Order now` (`/app/orders/new` if signed in, `/login` if logged out) · Mobile hamburger menu toggle (`Menu`/`X`).
- **Footer links (visible lines inspected):** Logo (`/`) · `Home` (`/`) · `How it works` (`/how-it-works`) · `Explore Manuals` (`/app/explore` — **protected**, bounces guests to `/login`) · `Pricing` (`/pricing`) · `About Us` (`/about`) · `FAQs` (`/#faq`) · `Become a Writer` (`/join/writer`) · `Become a Runner` (`/join/delivery-partner`). Lower footer columns beyond line 530 of `SiteLayout.tsx`: `NOT VERIFIED` in this batch.

---

## Batch 1 — Public Pages (22 Routes)

### Page 1: `/`
1. **Route / File / Access:** `/` · `src/pages/Pages.tsx` (`LandingPage`), `src/components/ScrollStory.tsx`, `src/components/HomeGrowthShowcase.tsx` · Public (native Android shell shows a different compact welcome screen when signed out, or redirects to `getRoleLandingPath(roles)` when signed in).
2. **Purpose:** Primary marketing landing page combining the animated campus story, ecosystem bento showcase, public quote calculator, mini-packs, referral strip, and FAQs.
3. **Sections (top to bottom):**
   - Standard `SiteLayout` topbar (web) or `native-app-topbar` (Android)
   - `ScrollStory` scenes: (1) Hero (`#hero`), (2) Lime flip marquee & specs (`THE ECHO WAY / 01`), (3) Services 3-card grid (`WHAT WE DO`), (4) Steps (`#how-it-works`), (5) Live Campus Relay canvas (`#echo-relay`), (6) Why Echo (`WHY ECHO / 03`), (7) CTA panel (`Ready when you are.`)
   - `HomeGrowthShowcase`: (1) Ecosystem Bento Grid (5 tiles), (2) 4-box Live Campus Stats strip, (3) Public Interactive Instant Quote Calculator, (4) Exam-week Quick Student Packs (4 cards), (5) ₹25 Referral & Campus Earning Strip
   - FAQ section (`#faq`, 3-item accordion)
   - `InstagramFollowSection` → `PaymentLogoStrip` → `SiteLayout` footer
4. **Buttons, links, tabs, icons:**
   - Hero `Order a manual ↗` → `/app/orders/new` (signed in) or `/login` (guest)
   - Hero `How it works →` → smooth-scrolls to `#how-it-works`
   - Campus Relay stage buttons → scroll to progress inside `#echo-relay`
   - CTA `Get started ↗` → `/app/orders/new` or `/login` · `Become a writer →` → `/join/writer`
   - Bento `Digital Library & Notes Store` (`BookOpen`) → `/library`
   - Bento `Handwritten Manuals` (`PenLine`) → `/app/orders/new` or `/login?mode=signup&next=%2Fapp%2Forders%2Fnew`
   - Bento `Opportunities Board` (`Briefcase`) → `/opportunities`
   - Bento `Mentor Sessions` (`Sparkles`) → `/mentorship`
   - Bento `Career Roadmaps` (`Compass`) → `/roadmap`
   - Calculator course pills `B.Pharm`, `B.Tech`, `Other` → updates local `course` state
   - Calculator speed pills `Standard (3–5 days)`, `Urgent (< 48 hrs · 1.25×)` → updates local `urgent` state
   - Calculator `Lock Quote & Sign In Free` / `Continue to Order Request` → writes `localStorage['echo_pending_quote']` → navigates to `/app/orders/new` or `/login?mode=signup&next=%2Fapp%2Forders%2Fnew`
   - Quick Packs `View all mini-services →` and all 4 pack cards → `/services`
   - Referral `Claim ₹25 Credit ↗` → `/app/refer` or `/login?mode=signup&next=%2Fapp%2Frefer` · `Become a Writer` → `/join/writer` · `Join as Runner` → `/join/delivery-partner`
   - FAQ accordion buttons (`aria-expanded`) → toggles answer panels
   - *(Native shell only)* `Sign in` → `/login`, `Create account` → `/login?mode=signup`, quick links to `/how-it-works`, `/about`, `/pricing`, `/join/writer`, `/join/delivery-partner`, `/terms`, `/privacy`
5. **Form fields:**
   - Calculator range slider `Estimated manual pages` (`type="range"`, `min=10`, `max=120`, `step=5`, default `30`, optional, no form submit validation)
6. **Popups, drawers, modals:** None on page itself (only global `SiteLayout` mobile nav drawer, account popover, and `NotificationCentre`).
7. **Data:**
   - Tables read: `library_resources` (`head: true`, `count: 'exact'`, `is_published = true`), `opportunities` (`head: true`, `count: 'exact'`, `status = 'published'`)
   - Config used: `DEFAULT_AUTO_QUOTE_CONFIG` (`src/lib/autoQuoteEngine.ts`, static defaults — not live DB fetch on `/`)
   - RPCs / Edge functions / Storage: None
8. **States:** Loading: no skeleton (stats show fallback values `24/7` and `₹25` until counts resolve or if 0). Empty/Error: silently falls back to static copy in `catch {}`. Success: displays live counts with `+` suffix.
9. **Mobile behaviour:** `ScrollStory` shortens scene heights (`max(145svh, calc(--es-h * 0.52))`), stacks grids to 1 column, hides `.es-lime-specs` below `640px`, disables transitions under `760px`.
10. **Problems:**
    - **High:** `echo_pending_quote` written to `localStorage` by `handleLockQuote` is **never read anywhere** in the app (verified across `src/`).
    - **Medium:** Calculator uses hardcoded `DEFAULT_AUTO_QUOTE_CONFIG` instead of live `marketplace_finance_settings`, so rate updates made in Admin/AI Copilot do not reflect on `/`.
    - **Medium:** Inconsistent gating: `/` displays exact public pricing calculator without login, while `/pricing` blocks guests behind `PricingLockedGate`.
    - **Low:** `MINI_PACKS` array is duplicated in `HomeGrowthShowcase.tsx` instead of imported from a shared source with `MiniServicesPage.tsx`.
    - **Low:** `LegacyLandingSections` remains exported in `src/pages/Pages.tsx` (appears unused in `App.tsx`).

---

### Page 2: `/how-it-works`
1. **Route / File / Access:** `/how-it-works` · `src/pages/Pages.tsx` (`InfoPage`) · Public
2. **Purpose:** Explains the 4-step manual request, reference upload, quote confirmation, and handover workflow.
3. **Sections (top to bottom):** `SiteLayout` topbar → `PageFrame` eyebrow (`HOW IT WORKS / 01`), `<h1>` (`A clear path from here.`), intro paragraph → 4-row `feature-list` (`01` Start with the details, `02` Share the right material, `03` Review and confirm, `04` Track the handovers) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:** Decorative `ArrowUpRight` icon per row (non-clickable). Header/footer links only.
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** None (static copy).
8. **States:** Static render only; no loading, empty, error, or success states.
9. **Mobile behaviour:** Uses `.section-wrap.page-frame` and `.feature-list` CSS (`NOT VERIFIED` pixel-by-pixel).
10. **Problems:**
    - **Low:** Copy in step `04` is outdated: `"Secure verification is being rolled out with the backend workflows."` even though QR/OTP verification is already implemented.
    - **Low:** Rows display `ArrowUpRight` icons that look like links but are not interactive.
    - **Low:** No CTA button at the bottom to start an order (`/app/orders/new`) or apply as a writer/runner.

---

### Page 3: `/about`
1. **Route / File / Access:** `/about` · `src/pages/Pages.tsx` (`AboutPage`) · Public
2. **Purpose:** Presents a concise overview of ECHO SCRIBE, its service model, and official support contact details.
3. **Sections (top to bottom):** `SiteLayout` topbar → `PageFrame` eyebrow (`ABOUT US / ECHO SCRIBE`), `<h1>` (`Student to student. On campus.`), intro → 3-row `feature-list` (`01` Campus-first coordination, `02` How the service works, `03` Direct contact & support) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:** Decorative `ArrowUpRight` icons per row (non-clickable). Header/footer links only.
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** Constants `BUSINESS_CONTACT_EMAIL`, `BUSINESS_WEBSITE_URL` from `src/components/FounderSection.tsx`. No Supabase calls.
8. **States:** Static render only.
9. **Mobile behaviour:** Uses `.section-wrap.page-frame` and `.feature-list` (`NOT VERIFIED` visually).
10. **Problems:**
    - **Low:** Email and website in row `03` are plain text, not clickable `mailto:` / `https://` links.
    - **Low:** Does not link to `/about-founder`, even though that page exists separately.
    - **Low:** Non-interactive `ArrowUpRight` icons look clickable.

---

### Page 4: `/about-founder`
1. **Route / File / Access:** `/about-founder` · `src/pages/AboutFounderPage.tsx` · Public
2. **Purpose:** Displays founder identity, portrait, mission overview, and official contact cards for compliance and transparency.
3. **Sections (top to bottom):** `SiteLayout` topbar → `af-hero` (portrait image `/brand/founder-shreyash-borkar.jpg`, `FOUNDER · ECHO SCRIBE` badge, eyebrow, `<h1>`, founder name/role, 2 bio paragraphs, 2 contact cards) → `af-pillars` (3-card grid: `01` Founded by, `02` How the service works, `03` Direct contact & support) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:**
   - Official Support Email card (`Mail`) → `mailto:<BUSINESS_CONTACT_EMAIL>`
   - Official Website card (`Globe`) → `BUSINESS_WEBSITE_URL` (`target="_blank"`, `rel="noopener noreferrer"`)
   - Decorative `UserRound` icon next to role text
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** Constants `FOUNDER_LEGAL_NAME`, `BUSINESS_CONTACT_EMAIL`, `BUSINESS_WEBSITE_URL`; static image `/brand/founder-shreyash-borkar.jpg`.
8. **States:** Static render only (no image fallback if portrait fails to load).
9. **Mobile behaviour:** Uses `about-founder.css` layout classes (`NOT VERIFIED` visually).
10. **Problems:**
    - **Low:** Two adjacent bio paragraphs (`af-bio`) repeat essentially the same sentence.
    - **Low:** No broken-image fallback on `/brand/founder-shreyash-borkar.jpg`.

---

### Page 5: `/pricing`
1. **Route / File / Access:** `/pricing` · `src/pages/Pages.tsx` (`PricingPage`) → renders `PricingLockedGate` (guest) or `PricingRatesContent` (`src/pages/PricingRatesPage.tsx`, signed in) · Public route (content gated by auth)
2. **Purpose:** Shows either a sign-in gate (guests) or the live rate card and calculator (signed-in members).
3. **Sections (top to bottom):** `SiteLayout` topbar → `PageFrame` heading → *(loading)* `"Checking your session…"` OR *(guest)* `PricingLockedGate` card (`Lock` icon, heading, description, 2 CTA buttons) OR *(signed in)* `PricingRatesContent` (3+ live rate cards + interactive calculator — full inner lines of `PricingRatesPage.tsx` beyond line 115 audited under Student `/app/pricing` in Batch 3) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:**
   - Guest `Sign in to View Pricing →` → `/login?next=/app/pricing`
   - Guest `Create Free Account` → `/login?mode=signup&next=/app/pricing`
   - Signed-in controls: audited fully under `/app/pricing` in Batch 3.
5. **Form fields:** None for guests. Signed-in calculator fields audited under `/app/pricing` in Batch 3.
6. **Popups, drawers, modals:** None.
7. **Data:** `useAuth()` (`user`, `loading`). When signed in: `pricing_rules` (`active = true`), `marketplace_finance_settings` (`id = true`).
8. **States:** Loading (`"Checking your session…"`), guest gate (`PricingLockedGate`), signed-in (`PricingRatesContent`). Error: falls back to `DEFAULT_RATES` silently.
9. **Mobile behaviour:** Responsive Tailwind grid inside `PricingRatesContent` / centered card for gate.
10. **Problems:**
    - **Medium:** Contradicts `/` which already exposes a public quote calculator without login.
    - **Low:** `DEFAULT_RATES` is used silently if DB fetch fails (no banner warning that rates are fallback defaults).

---

### Page 6: `/mentorship`
1. **Route / File / Access:** `/mentorship` · `src/pages/MentorshipComingSoonPage.tsx` + `src/components/MentorshipPaidBooking.tsx` · Public (standalone chrome: `hideWebChrome = true`)
2. **Purpose:** Public mentorship discovery directory, live visitor counter, 6-step slot booking wizard, and mentor onboarding overview.
3. **Sections (top to bottom):**
   - Custom sticky header (`echo-connect-header`: brand logo + `Explore Mentors`, `Become a Mentor`, `Book a Session`)
   - Hero (`mc-hero` with SVG orbit backdrop, heading, 2 CTAs, live visitor/visit counter badge, featured mentor preview card)
   - `#mentors` directory (`Search` input, 9 category filter chips, session cards grid or `EmptyGuideArt` empty state)
   - `#book` (`MentorshipPaidBooking` 6-step slot booking wizard)
   - `#become` (`For mentors` 4-step pipeline timeline + outcome chips + CTA)
   - Custom minimal footer (`ECHO SCRIBE. Learn. Connect. Grow.`)
4. **Buttons, links, tabs, icons:**
   - Header Logo → `/` · `Explore Mentors` → `#mentors` · `Become a Mentor` → `#become` · `Book a Session` → `#book`
   - Hero `Explore Mentors →` → `#mentors` · `Become a Mentor →` → `#become`
   - 9 filter chip buttons (`aria-pressed`): `All`, `GATE`, `GPAT`, `NEET`, `CAT`, `Higher Studies`, `Research & Academia`, `Career Guidance`, `Medical & Pharmacy Careers`
   - Session card `Book Free Seat →` / `Book 1:1 · ₹X →` → selects session & scrolls to `#book`
   - Session card `My Bookings` → `/app/mentorship`
   - `#become` `Contact ECHO Team →` → `/join/writer` (**wrong destination!**)
   - `#book` buttons/steps: `MentorshipPaidBooking.tsx` lines 251–751 not yet read line-by-line (`NOT VERIFIED` for individual step buttons beyond data calls verified below).
5. **Form fields:**
   - Search input (`type="search"`, optional, client-side filter)
   - Booking wizard fields in `MentorshipPaidBooking.tsx` lines 251–751 (`NOT VERIFIED` individually in this batch — flagged for Batch 3 `/app/mentorship` verification).
6. **Popups, drawers, modals:** Cashfree modal checkout launched by `window.Cashfree({ mode }).checkout(...)` inside `MentorshipPaidBooking`.
7. **Data:**
   - Tables/views read: `public_mentorship_sessions` (`status in ('published','rescheduled')`), `public_guest_speakers`, `public_mentorship_slots`, `mentorship_bookings` (signed-in upcoming list)
   - RPCs: `release_expired_mentorship_holds`, `get_my_mentorship_booking`, `release_mentorship_hold`, `register_mentorship_booking`, `hold_mentorship_slot`, `pay_mentorship_booking_with_wallet`
   - Edge functions: `mentorship-cashfree`, `mentorship-fulfill`
   - Dynamic import: `../lib/mentorshipPresence` (`startMentorshipPresence`)
   - Storage: none directly called here (`cover_image_url` / `photo_url` rendered from DB values)
8. **States:** Loading: no skeleton on session grid (starts empty and swaps to empty card until query resolves). Empty: `EmptyGuideArt` + `"No mentors to show yet"`. Error: silent catch on session/speaker load (falls back to empty); `MentorshipPaidBooking` shows `error` string for slot errors except missing schema. Success: booking result states `idle`/`pending`/`success`/`failed`.
9. **Mobile behaviour:** Uses `mentorship-coming-soon.css` and `useHideOnScroll('/mentorship')`; exact breakpoint rendering `NOT VERIFIED`.
10. **Problems:**
    - **High:** `MentorshipPaidBooking.tsx` line 318 calls `release_mentorship_hold` on failed verify even though the same Cashfree order can still succeed later.
    - **Medium:** `#become` button labelled **`"Contact ECHO Team →"`** links to **`/join/writer`** (writer application) instead of a mentor contact/application route or `mailto:`.
    - **Medium:** Missing loading state on `#mentors` directory — users briefly see `"No mentors to show yet"` while sessions are still fetching.
    - **Low:** Session query error is silently swallowed with no Retry button.
    - **Low:** File/component name is still `MentorshipComingSoonPage` even though live mentorship booking is active.

---

### Page 7: `/library`
1. **Route / File / Access:** `/library` · `src/pages/DigitalLibraryPages.tsx` (`LibraryLandingPage`) · Public (standalone chrome: `hideWebChrome = true`)
2. **Purpose:** Digital Library hub for discovering disciplines, searching resources, and previewing recently published materials.
3. **Sections (top to bottom):** `LibrarySubNav` (brand + 7 links) → Hero band (eyebrow, title, subtitle, 3 CTAs, decorative doc cards) → Search bar with live suggestions dropdown → `#browse` Explore by Discipline (3 stream cards) → `#recent` Recently Added grid (up to 6 cards).
4. **Buttons, links, tabs, icons:**
   - `LibrarySubNav`: Logo (`/`), `Home` (`/`), `Digital Library` (`/library`), `Browse Resources` (`/library/browse`), `Free Notes` (`/library/browse?filter=free`), `Premium` (`/library/browse?filter=premium`), `Notes Store` (`/library/store`), `My Saved` (`/library/my-library` — protected)
   - Hero: `Explore Library →` (`#browse`), `Browse Subjects` (`/library/browse`), `My Saved` (`/library/my-library`)
   - Search form `Search` submit → `/library/browse?q=<query>` (or `/library/browse` if empty)
   - Suggestion dropdown links → `/library/stream/:slug` or `/library/resource/:id`
   - Discipline cards (`Pill`, `Cpu`, `Stethoscope`) → `/library/stream/:slug`
   - Recently Added `View All →` → `/library/browse` · resource cards (`Eye`) → `/library/resource/:id`
5. **Form fields:** Search input (`type="search"`, optional, navigates on submit).
6. **Popups, drawers, modals:** Inline search suggestions dropdown (always rendered in DOM below search input).
7. **Data:** `fetchLibraryStreams()`, `fetchLibraryResources({ sortBy: 'latest' })` (`src/lib/digitalLibrary.ts` — underlying tables `NOT VERIFIED` here). Fallback hardcoded `FALLBACK_STREAMS` (`pharmacy`, `engineering`, `medical`) when DB returns empty.
8. **States:** Loading: 3 skeleton cards (`.echo-lib-sk`) in Recently Added. Empty: `"No academic resources published yet..."`. Error: `NOT VERIFIED` inside `digitalLibrary.ts`. Success: up to 6 resource cards.
9. **Mobile behaviour:** Uses `digital-library.css` and `useHideOnScroll`.
10. **Problems:**
    - **Low:** No site footer rendered on standalone library pages (`hideWebChrome = true`).
    - **Low:** Decorative doc art says `Law` alongside `Engineering` and `Pharmacy`, whereas `FALLBACK_STREAMS` offers `Medical & Allied Health` (not Law).
    - **Low:** `LibrarySubNav` marks `activeTab="home"` on `/library`, and links `My Saved` to protected `/library/my-library` with no guest hint.

---

### Page 8: `/library/browse`
1. **Route / File / Access:** `/library/browse` · `src/pages/DigitalLibraryPages.tsx` (`LibraryBrowsePage`) · Public (standalone chrome)
2. **Purpose:** Filterable catalog browser for all published free and premium library resources.
3. **Sections (top to bottom):** `LibrarySubNav` → eyebrow + `<h1>` (`Browse Resources`) → Filter bar (search, discipline select, semester select, Free Only / Premium Only buttons) → Results list.
4. **Buttons, links, tabs, icons:** `LibrarySubNav` links · `Free Only` toggle · `Premium Only` toggle · Resource row `Open Material` (`Eye`) → `/library/resource/:id`.
5. **Form fields:**
   - Search text input (`type="text"`, optional)
   - Discipline select (`all`, `pharmacy`, `engineering`, `medical`, optional)
   - Semester select (`all`, `1`–`8`, optional)
6. **Popups, drawers, modals:** None.
7. **Data:** `fetchLibraryResources({ streamSlug, semester, isPremium, searchQuery })`. Reads URL params `?filter=free|premium` and `?q=`.
8. **States:** Loading: `"Loading academic catalog..."`. Empty: `.empty-state` paragraph. Error: `NOT VERIFIED` in helper. Success: list of `.activity-row` entries.
9. **Mobile behaviour:** Flex-wrap filter bar; uses `page-frame` + `LibrarySubNav`.
10. **Problems:**
    - **Medium:** Empty-state condition checks `search.trim() || streamSlug || semester || isFreeOnly || isPremiumOnly` — since default `streamSlug` and `semester` are `'all'` (truthy!), the friendly default empty message is **unreachable**.
    - **Low:** Clicking `Free Only` or `Premium Only` in `LibrarySubNav` while already on `/library/browse` updates URL query `?filter=` but `useState(filterType === ...)` does not sync when URL params change after mount.
    - **Low:** No `"Clear Filters"` button.
    - **Low:** No footer (`hideWebChrome = true`).

---

### Page 9: `/library/stream/:streamSlug`
1. **Route / File / Access:** `/library/stream/:streamSlug` · `src/pages/DigitalLibraryPages.tsx` (`LibraryStreamPage`) · Public (standalone chrome)
2. **Purpose:** Displays syllabus subjects, university/semester filters, quick external portals, and linked notes/PYQs/manuals for a discipline stream.
3. **Sections (top to bottom):** `LibrarySubNav` → Hero band (eyebrow, title, subtitle) → Quick University & Notes Portals grid (external links) → Course chip bar (when DB courses exist) → University & search filter bar → Semester chip bar → Semester-grouped subject cards.
4. **Buttons, links, tabs, icons:**
   - `LibrarySubNav` links
   - Portal cards (`ExternalLink`) → external URLs (`target="_blank"`, `rel="noopener noreferrer"`)
   - `All Courses` → `/library/stream/:resolvedStreamSlug` · Course chips → `/library/course/:slug`
   - University filter buttons (`All Universities`, `RTMNU`, `DBATU` for pharmacy/engineering)
   - Semester filter buttons (`All Semesters`, `Sem N`)
   - Subject pills: live DB link (`Notes · Open →`, `PYQs · Open →`, `Manuals · Open →`) → `/library/resource/:id`, OR external portal links (`ExternalLink`)
5. **Form fields:** `Filter subject name or code...` (`type="search"`, optional, client-side filter).
6. **Popups, drawers, modals:** None.
7. **Data:** `fetchLibraryCourses(resolvedStreamSlug)`, `fetchLibraryResources({ streamSlug: resolvedStreamSlug })`, static `LIBRARY_SYLLABI` & `STREAM_PORTALS` (`src/lib/librarySyllabi.ts`).
8. **States:** Loading: no loading indicator. Empty: `"No subjects matched your current filter..."`. Error: `NOT VERIFIED`. Success: semester-grouped cards.
9. **Mobile behaviour:** Uses `digital-library.css` responsive grids (`NOT VERIFIED` visually).
10. **Problems:**
    - **Low:** No loading indicator while fetching courses/resources.
    - **Low:** Unknown `:streamSlug` silently renders an empty page (no 404/fallback redirect).
    - **Low:** Subject-to-resource matching uses `slice(0, 14)` substring matching (`r.subject_name.toLowerCase().includes(...)`), which can mismatch similarly prefixed subjects.
    - **Low:** No footer (`hideWebChrome = true`).

---

### Page 10: `/library/course/:courseSlug`
1. **Route / File / Access:** `/library/course/:courseSlug` · `src/pages/DigitalLibraryPages.tsx` (`LibraryStreamPage` rendered with `courseSlug` param) · Public (standalone chrome)
2. **Purpose:** Course-scoped syllabus view (e.g., `bpharm`, `btech`, `bsc-nursing`, `bpt`) with university/semester filters, portals, and subject cards.
3. **Sections (top to bottom):** `LibrarySubNav` → Hero band (`{courseSlug} Subjects & PYQs.`) → Quick University & Notes Portals grid → Course chip bar (when DB courses exist) → University & search filter bar → Semester chip bar → Semester-grouped subject cards.
4. **Buttons, links, tabs, icons:** `LibrarySubNav` links · external portal cards · `All Courses` (`/library/stream/:resolvedStreamSlug`) · course chips (`/library/course/:slug`) · university filter buttons (`All Universities`, `RTMNU`, `DBATU`) · semester filter buttons (`All Semesters`, `Sem N`) · subject `Notes / PYQs / Manuals` links (internal `/library/resource/:id` or external `target="_blank"`).
5. **Form fields:** `Filter subject name or code...` (`type="search"`, optional).
6. **Popups, drawers, modals:** None.
7. **Data:** `fetchLibraryCourses(resolvedStreamSlug)`, `fetchLibraryResources({ streamSlug: resolvedStreamSlug })`, static `LIBRARY_SYLLABI` & `STREAM_PORTALS`. Maps `bpharm → pharmacy`, `btech → engineering`, `bsc-nursing` / `bpt → medical`; unknown slugs default to `pharmacy`.
8. **States:** Loading: none. Empty: `"No subjects matched your current filter..."`. Error: `NOT VERIFIED`. Success: semester-grouped subject cards.
9. **Mobile behaviour:** Uses `digital-library.css` responsive grids (`NOT VERIFIED` visually).
10. **Problems:**
    - **Low:** Unknown `:courseSlug` silently sets `resolvedStreamSlug = 'pharmacy'` and renders pharmacy portals with zero matching subjects (no 404).
    - **Low:** Uses substring `slice(0, 14)` resource matching (can collide).
    - **Low:** No loading indicator or footer.

---

### Page 11: `/library/resource/:resourceId`
1. **Route / File / Access:** `/library/resource/:resourceId` · `src/pages/DigitalLibraryPages.tsx` (`LibraryResourceDetailPage`) · Public (standalone chrome)
2. **Purpose:** Displays metadata, embedded preview (when allowed), bookmark toggle, and direct open/download link for a library resource.
3. **Sections (top to bottom):** `LibrarySubNav` → eyebrow (`stream · course · sem`) → `<h1>` title → description → detail card (subject/author/provider + Save button) → Preview/embed iframe box + `Open / Download Resource` link button.
4. **Buttons, links, tabs, icons:**
   - `LibrarySubNav` links
   - `Save to My Library` / `Saved in My Library` (`BookMarked`) → calls `toggleResourceBookmark(user.id, resource.id, isBookmarked)` (no-op when logged out!)
   - `Open / Download Resource` (`ExternalLink`) → `resource.file_url` (`target="_blank"`, `rel="noopener noreferrer"`)
   - *(Not found state)* `Back to Library` → `/library/browse`
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** `fetchLibraryResourceById(resourceId)`, `fetchUserBookmarks(user.id)`, `toggleResourceBookmark(...)`, `validateExternalResourceUrl(resource.file_url)`.
8. **States:** Loading: `"Loading resource details..."`. Not found/Empty: `"Resource Not Found"`. Error: `NOT VERIFIED` in helper. Success: metadata + preview + link.
9. **Mobile behaviour:** Detail box uses `maxWidth: '640px'`, iframe fixed height `420px` (`NOT VERIFIED` visually on 320px).
10. **Problems:**
    - **High (Security / Revenue Leak):** **Does NOT check purchase status for `is_premium` paid resources!** Embed iframe and direct `Open / Download Resource` (`resource.file_url`) render unconditionally for anyone who has the resource URL (previously flagged in audit; RLS fix pending).
    - **Medium:** Clicking `Save to My Library` while logged out silently does nothing (no sign-in prompt or redirect).
    - **Low:** Does not validate `resource.file_url` scheme right on the `<a>` tag (relies solely on `validateExternalResourceUrl` for `embedUrl`, not for `href={resource.file_url}`).
    - **Low:** No footer (`hideWebChrome = true`).

---

### Page 12: `/library/store`
1. **Route / File / Access:** `/library/store` · `src/pages/NotesStorePage.tsx` · Public browse; sign-in required to buy or submit notes (standalone chrome)
2. **Purpose:** Paid Notes & Solved PYQ Store (70% creator / 30% platform split) with Wallet checkout and creator submission form.
3. **Sections (top to bottom):** Custom store subnav (`ECHO STORE`, `Library`, `Notes Store`, wallet balance or `Sign In`) → Hero band → Status/Error banner (conditional) → `Available Store Materials` grid → `Sell Your Notes or Solved PYQs` creator submission section.
4. **Buttons, links, tabs, icons:**
   - Subnav: `ECHO STORE` (`/library`), `Library` (`/library`), `Notes Store` (`/library/store`), Wallet balance (`/app/wallet`) or `Sign In` (`/login?next=/library/store`)
   - Card buttons: `Open PDF` (`/library/resource/:id`), `Buy · ₹X` (`ShoppingBag`, calls `purchase_library_resource_with_wallet`), or `Sign in to Buy (₹X)` (`/login?next=/library/store`)
   - Sell section (guest): `Sign in to Submit Notes →` (`/login?next=/library/store`)
   - Sell form (signed in): `Submit for Review (Earn 70%)` (`Upload`)
5. **Form fields (signed-in creator submission):**
   - `Title *` (`text`, `required`)
   - `Subject Name *` (`text`, `required`)
   - `Stream` (`select`: `pharmacy`, `engineering`, `medical`)
   - `Course` (`text`, optional, default `'bpharm'`) + `Semester` (`number`, `min=1`, `max=8`, default `1`)
   - `Google Drive PDF Link (HTTPS) *` (`url`, `required`)
   - `Suggested Price` (`number`, `min=0`, `max=299`, default `49`)
   - `Short Description` (`textarea`, optional)
6. **Popups, drawers, modals:** None.
7. **Data:**
   - Tables: `library_resources` (via `fetchLibraryResources`), `library_resource_purchases` (`select`), `echo_wallets` (`balance_paise`), `library_contributor_submissions` (`insert`)
   - RPC: `purchase_library_resource_with_wallet(p_resource_id)`
   - Edge function: `growth-notify` (`note_purchased`, `note_submitted`)
   - Storage: None (links external HTTPS URL)
8. **States:** Loading: `"Loading store catalog…"`. Empty: `"No paid/free notes uploaded yet..."`. Error: red banner (`errMsg`). Success: green banner (`msg`).
9. **Mobile behaviour:** Responsive Tailwind grids (`md:grid-cols-2`).
10. **Problems:**
    - **Medium:** Label says `Google Drive PDF Link (HTTPS) *` and `Suggested Price (₹19–₹79, or 0 for Free)`, but input accepts **any URL** (no HTTPS-only/Drive check) and allows prices up to `₹299`.
    - **Medium:** No confirmation prompt before debiting Echo Wallet on `Buy · ₹X`.
    - **Low:** No search/filter controls on store materials.
    - **Low:** No footer (`hideWebChrome = true`).

---

### Page 13: `/services`
1. **Route / File / Access:** `/services` · `src/pages/MiniServicesPage.tsx` (`MiniServicesPublicPage`) · Public
2. **Purpose:** Showcases the 5 fixed-price digital academic & career mini-services (`₹99`–`₹399`).
3. **Sections (top to bottom):** `SiteLayout` topbar → eyebrow (`ECHO SCRIBE / MINI-SERVICES HUB`) → `<h1>` (`Career & Viva Mini-Services.`) → intro text → 5-card `ServicesGrid` (`Viva Q&A Revision Pack` ₹99, `ATS Resume Review & Rewrite` ₹149, `Project Report Formatting` ₹199, `SOP / LOR Polish` ₹299, `1:1 Mock Interview Call` ₹399) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:** All 5 card `Book Now →` links → `/login?next=/app/services`. Icons: `BookOpenCheck`, `FileCheck2`, `FileText`, `GraduationCap`, `Mic`.
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** Static `MINI_SERVICES` array in `src/pages/MiniServicesPage.tsx` (no Supabase fetch).
8. **States:** Static render only.
9. **Mobile behaviour:** `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`.
10. **Problems:**
    - **Low:** Signed-in users visiting `/services` still see `Book Now` linking to `/login?next=/app/services` (which redirects back through `/login`) instead of linking directly to `/app/services` or opening the booking modal.
    - **Low:** Service prices are hardcoded in frontend (not synced from DB).

---

### Page 14: `/opportunities`
1. **Route / File / Access:** `/opportunities` · `src/pages/OpportunitiesPage.tsx` · Public
2. **Purpose:** Curated board of verified internships, hackathons, scholarships, fellowships, workshops, and campus roles with bookmarking and application tracking.
3. **Sections (top to bottom):** `SiteLayout` topbar → Header block (`ECHO OPPORTUNITIES` pill, `<h1>`, subtitle) → Conditional notice banner → Search bar + 7 category tabs → Opportunities 2-column card grid (or loading/empty fallback card) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:**
   - 7 category tabs (`role="tab"`): `All`, `Internships`, `Hackathons`, `Scholarships`, `Fellowships`, `Workshops`, `Campus Roles`
   - Bookmark button (`Bookmark` / `BookmarkCheck`) → inserts/deletes `saved_items` (or shows notice when logged out)
   - `Apply & Track` / `Applied — Open Link` (`ExternalLink`) → upserts `opportunity_applications` + opens `apply_url` if `https://`
   - Notice `Dismiss` button → clears notice
   - Empty state links: `Become a Writer` (`/join/writer`), `Become a Runner` (`/join/delivery-partner`), `Campus Ambassador` (`/ambassador`)
5. **Form fields:** Search input (`type="search"`, optional, client-side filter).
6. **Popups, drawers, modals:** None.
7. **Data:** Tables: `opportunities` (`status = 'published'`), `saved_items` (`item_type = 'opportunity'`), `opportunity_applications` (`upsert`).
8. **States:** Loading: `"Loading opportunities…"`. Empty/modulePending: `"Opportunities Board Launching Soon"` or `"No matching opportunities right now"`. Error: caught and switches to `modulePending` fallback (no Retry button). Success: 2-column verified cards.
9. **Mobile behaviour:** Responsive `grid-cols-1 md:grid-cols-2`, wrapping tab chips, `min-h-[44px]` bookmark buttons.
10. **Problems:**
    - **Medium:** Any runtime DB/network error is treated identically to missing schema (`setModulePending(true)`), misleading users into thinking the module is "Launching Soon" with no Retry button.
    - **Low:** `trackApplication` calls `window.open` unconditionally after `upsert` without checking if popup was blocked, and silently ignores `upsert` errors.
    - **Low:** Non-HTTPS `apply_url` links silently fail to open when clicked.

---

### Page 15: `/ambassador`
1. **Route / File / Access:** `/ambassador` · `src/pages/ReferAmbassadorPage.tsx` (`AmbassadorPublicPage`) · Public
2. **Purpose:** Promotes the ₹25/₹25 referral credit program and Campus Ambassador leadership program.
3. **Sections (top to bottom):** `SiteLayout` topbar → Centered hero card (`Gift` icon, eyebrow, `<h1>`, description, 2 CTA buttons) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:** `Get My Referral Code →` → `/login?next=/app/refer` · `View Pricing` → `/pricing`.
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** None (static copy).
8. **States:** Static render only.
9. **Mobile behaviour:** Centered `max-w-3xl` card with flex-wrap CTAs.
10. **Problems:**
    - **Low:** Does not show Campus Ambassador perks, eligibility, or FAQ details directly on the public page before forcing login.
    - **Low:** Signed-in users clicking `Get My Referral Code →` are routed via `/login?next=/app/refer` instead of straight to `/app/refer`.

---

### Page 16: `/roadmap`
1. **Route / File / Access:** `/roadmap` · `src/pages/RoadmapPage.tsx` (`RoadmapHubPage`) · Public (standalone chrome: `hideWebChrome = true`)
2. **Purpose:** Hub letting visitors choose between the interactive B.Pharm and B.Tech 4-year career roadmaps.
3. **Sections (top to bottom):** Custom sticky header (`echo-road-nav`: brand + 4 links) → Hero band → 2-card track grid (`B.Pharm Roadmap`, `B.Tech Roadmap`).
4. **Buttons, links, tabs, icons:**
   - Header: Logo (`/`), `Home` (`/`), `Digital Library` (`/library`), `Mentorship` (`/mentorship`), `Roadmap` (`/roadmap`)
   - `B.Pharm Roadmap` card (`Pill`, `ArrowRight`) → `/roadmap/bpharm`
   - `B.Tech Roadmap` card (`Cpu`, `ArrowRight`) → `/roadmap/btech`
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** Static cover images `/roadmaps/bpharm-roadmap-cover.jpg`, `/roadmaps/iit-delhi-bg.jpg`. No Supabase calls.
8. **States:** Static render only (no image fallback).
9. **Mobile behaviour:** Uses `roadmap.css` and `useHideOnScroll('/roadmap')` (`NOT VERIFIED` visually).
10. **Problems:**
    - **Low:** No site footer rendered (`hideWebChrome = true`).
    - **Low:** No broken-image fallback on roadmap cover images.

---

### Page 17: `/roadmap/bpharm`
1. **Route / File / Access:** `/roadmap/bpharm` · `src/pages/RoadmapPage.tsx` (`RoadmapDetailPage track="bpharm"`) · Public (standalone chrome)
2. **Purpose:** Embeds the standalone interactive B.Pharm 4-year roadmap HTML page inside a switcher toolbar.
3. **Sections (top to bottom):** Switcher bar (`All Roadmaps` link + `B.Pharm`, `B.Tech`, `Library`, `Mentorship`) → full-page `<iframe>` loading `/roadmaps/bpharm.html`.
4. **Buttons, links, tabs, icons:** `All Roadmaps` (`ArrowLeft`) → `/roadmap` · `B.Pharm` → `/roadmap/bpharm` · `B.Tech` → `/roadmap/btech` · `Library` → `/library` · `Mentorship` → `/mentorship`.
5. **Form fields:** None in React wrapper (internal controls inside `/roadmaps/bpharm.html`: `NOT VERIFIED` in this batch).
6. **Popups, drawers, modals:** None in React wrapper.
7. **Data:** Static iframe document `/roadmaps/bpharm.html`.
8. **States:** No loading indicator or error fallback if iframe fails to load.
9. **Mobile behaviour:** Full-height iframe container (`roadmap.css`; inner HTML responsiveness `NOT VERIFIED`).
10. **Problems:**
    - **Low:** No `sandbox` attribute or load-error fallback on `<iframe>`.
    - **Low:** No site footer (`hideWebChrome = true`).

---

### Page 18: `/roadmap/btech`
1. **Route / File / Access:** `/roadmap/btech` · `src/pages/RoadmapPage.tsx` (`RoadmapDetailPage track="btech"`) · Public (standalone chrome)
2. **Purpose:** Embeds the standalone interactive B.Tech 4-year roadmap HTML page inside a switcher toolbar.
3. **Sections (top to bottom):** Switcher bar (`All Roadmaps` link + `B.Pharm`, `B.Tech`, `Library`, `Mentorship`) → full-page `<iframe>` loading `/roadmaps/btech.html`.
4. **Buttons, links, tabs, icons:** `All Roadmaps` (`ArrowLeft`) → `/roadmap` · `B.Pharm` → `/roadmap/bpharm` · `B.Tech` → `/roadmap/btech` · `Library` → `/library` · `Mentorship` → `/mentorship`.
5. **Form fields:** None in React wrapper (internal controls inside `/roadmaps/btech.html`: `NOT VERIFIED`).
6. **Popups, drawers, modals:** None in React wrapper.
7. **Data:** Static iframe document `/roadmaps/btech.html`.
8. **States:** No loading indicator or error fallback if iframe fails to load.
9. **Mobile behaviour:** Full-height iframe container (`roadmap.css`; inner HTML responsiveness `NOT VERIFIED`).
10. **Problems:**
    - **Low:** No `sandbox` attribute or load-error fallback on `<iframe>`.
    - **Low:** No site footer (`hideWebChrome = true`).

---

### Page 19: `/download`
1. **Route / File / Access:** `/download` · `src/pages/Pages.tsx` (`DownloadPage`) · Public
2. **Purpose:** Official Android Direct Release APK download page with version metadata, SHA-256 checksum copy, channel info, and install guide.
3. **Sections (top to bottom):** `SiteLayout` topbar → `PageFrame` heading → Hero release card (package pill, version heading, 4-cell metadata grid, checksum box OR publishing-soon banner, action buttons, release notes list) → 2-card distribution channels grid (Direct/Uptodown, Google Play Coming Soon) → 4-step install/transparency `feature-list` → Legal strip → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:**
   - *(When APK published)* `Copy SHA-256` (`Copy`) → copies checksum · `Download Direct APK` (`Download`) → downloads APK · `Continue on Web App ↗` → `/login`
   - *(When pending)* `Use ECHO SCRIBE Web App ↗` → `/login` · `How ECHO SCRIBE works →` → `/how-it-works`
   - Legal strip: `Privacy Policy ↗` (`/privacy`), `Terms & Refunds ↗` (`/terms`), `About ECHO SCRIBE ↗` (`/about`), `Support · <email>` (`mailto:`)
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** `useAndroidReleaseManifest()` (reads `/android/version.json`; hook internals `NOT VERIFIED` here).
8. **States:** Loading (`"Checking latest release…"`), empty/pending (`"Direct Release Publishing Soon"`), published (checksum + APK button + release notes).
9. **Mobile behaviour:** Responsive `min-w-0` and `break-all` on SHA-256 hash.
10. **Problems:**
    - **Low:** Install step `01` displays `https://www.echoscribe.shop/download` (`www.`) instead of canonical non-`www` `https://echoscribe.shop/download`.
    - **Low:** Non-interactive `ArrowUpRight` icons on install step rows.

---

### Page 20: `/join/:kind`
1. **Route / File / Access:** `/join/:kind` (`kind = 'writer' | 'delivery-partner'`) · `src/pages/Workflows.tsx` (`ApplicationPage` → `ApplicationForm`) · Public entry; form requires sign-in
2. **Purpose:** Application form for joining the ECHO SCRIBE network as a Manual Writer or Delivery Partner (Runner).
3. **Sections (top to bottom):** `SiteLayout` topbar →
   - *(Guest)* Sign-in required card (`ECHO NETWORK / SIGN IN REQUIRED`, `Sign in` CTA)
   - *(Runner with existing app, not editing changes)* `Application already on file` status card
   - *(Form)* 2-column `apply-layout` (left intro + 24h review promise; right form card with header pill, field grid, optional fee disclaimer for runners, notice/error messages, submit button) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:**
   - Guest: `Sign in ↗` → `/login`
   - Existing runner: `Update requested information ↗` → `/join/delivery-partner?edit=<id>` · `View application status ↗` → `/app/application/<id>` · `Runner workspace` → `/app/runner`
   - Form: submit button (exact label beyond line 730: `NOT VERIFIED` in this batch).
5. **Form fields:**
   - Common: `Full name` (`text`, required), `Account email` (read-only), `Phone number` (`tel`, required), `College / institution` (`text`, required), `College ID / PRN / enrollment number` (`text`, optional), `Can you visit our campus when required? *` (`select`: `yes`/`no`, required)
   - Writer only: `Course(s)` (`text`, required), `Current year` (`text`, required), `Semester` (`text`, required), `Branch / department` (`text`, required), `Subjects you can handle` (`text`, required), `Languages` (`text`, required), `Writing experience` (`text`, optional), `Approximate pages per week` (`number`, `min=1`, required), `Availability *` (`select`: `available`/`limited`/`unavailable`, required), `Profile photo` (`file`, `jpeg/png/webp`, max 5 MB, optional), `Handwriting sample` (`file`, `jpeg/png/webp/pdf`, max 10 MB, optional)
   - Runner only: `Do you have your own delivery person/team? *` (`select`, required), `Would you like to use ECHO’s delivery network? *` (`select`, required), `Partner arrangement *` (`select`: `Independent`/`ECHO-appointed`, required), `Areas you can cover` (`text`, required), `College ID / verification document` (`file`, `jpeg/png/webp/pdf`, max 10 MB, optional)
6. **Popups, drawers, modals:** None.
7. **Data:**
   - Tables: `delivery_partner_applications` (`select`, insert/update lines beyond 470 `NOT VERIFIED`), `profiles` (`update avatar_path` on writer photo upload)
   - Storage buckets: `writer-samples`, `profile-photos`, `runner-documents`
8. **States:** Guest gate, existing-application gate, upload/submit error banner (`failedError`), success redirect/notice (`NOT VERIFIED` beyond line 470).
9. **Mobile behaviour:** `.apply-layout` / `.form-grid` (`NOT VERIFIED` visually).
10. **Problems:**
    - **Medium:** Any unknown `:kind` (e.g. `/join/mentor`, `/join/xyz`) silently renders the **Writer** form (`rawKind === 'delivery-partner' ? 'delivery-partner' : 'writer'`).
    - **Medium:** Guest `Sign in` button links to `/login` with **no `?next=/join/...` param**, so after logging in the user lands on `/app` instead of returning to their application form.
    - **Low:** Writer form has no explicit client-side duplicate-application check shown at lines 369–371 (`if (writer) return;`), unlike Runner.
    - **Low:** File upload size limits (`5 MB` / `10 MB`) shown in `<small>` hints; client-side enforcement before `storage.upload` is `NOT VERIFIED`.

---

### Page 21: `/terms`
1. **Route / File / Access:** `/terms` · `src/pages/Pages.tsx` (`LegalPage kind="terms"`) · Public
2. **Purpose:** Plain-language Terms of Service, quote confirmation rules, cancellation/refund policy, and account deletion details.
3. **Sections (top to bottom):** `SiteLayout` topbar → `PageFrame` eyebrow (`ECHO SCRIBE / TERMS`), `<h1>` (`Use ECHO thoughtfully.`), intro → `.legal-copy` (`#refunds` Service & confirmation, Physical materials, Questions & account deletion) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:** Header/footer links only.
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** None (static copy).
8. **States:** Static render only.
9. **Mobile behaviour:** Single-column prose container.
10. **Problems:**
    - **Low:** `/app/profile#account-settings` and `support@echoscribe.shop` are plain text, not clickable links.
    - **Low:** Does not explicitly mention Echo Wallet refund credit rules, digital library 70/30 store terms, or mentorship cancellation windows.

---

### Page 22: `/privacy`
1. **Route / File / Access:** `/privacy` · `src/pages/Pages.tsx` (`LegalPage kind="privacy"`) · Public
2. **Purpose:** Plain-language Privacy Policy explaining handled account data, private storage buckets, and account deletion.
3. **Sections (top to bottom):** `SiteLayout` topbar → `PageFrame` eyebrow (`ECHO SCRIBE / PRIVACY`), `<h1>` (`Your details stay yours.`), intro → `.legal-copy` (Information we handle, Storage & access, Questions & account deletion) → `InstagramFollowSection` → `PaymentLogoStrip` → footer.
4. **Buttons, links, tabs, icons:** Header/footer links only.
5. **Form fields:** None.
6. **Popups, drawers, modals:** None.
7. **Data:** None (static copy).
8. **States:** Static render only.
9. **Mobile behaviour:** Single-column prose container.
10. **Problems:**
    - **Low:** `/app/profile#account-settings` and `support@echoscribe.shop` are plain text, not clickable links.
    - **Low:** Does not disclose third-party processors currently integrated in code (Cashfree, Brevo, Google/Microsoft OAuth, Groq/Gemini AI for reference scanning & support drafts).
