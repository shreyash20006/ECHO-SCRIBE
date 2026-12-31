import {
  allowedOrigin,
  corsFor,
  env,
  json,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";

function inr(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

async function safeSelect(path: string): Promise<any[]> {
  try {
    const res = await serviceRest(path);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

async function safeFirst(path: string): Promise<any | null> {
  const rows = await safeSelect(path);
  return rows[0] ?? null;
}

const ECHO_KNOWLEDGE_BASE = [
  "ECHO SCRIBE FULL KNOWLEDGE BASE & POLICIES (echoscribe.shop):",
  "- OVERVIEW: Student-powered campus marketplace for handwritten manuals, Digital Library & Notes/PYQ Store, Mini-Services, 1:1 Mentorship, Opportunities, Campus Ambassador referrals, Writer/Runner earning roles, and B2B Organisation bulk orders.",
  "- AUTHENTICATION: Google Sign-In, Microsoft Sign-In, Email+Password, and 8-digit Email OTP. NO phone number / SMS OTP login is offered (phone is optional contact metadata only).",
  "- MANUAL ORDER PRICING & ZERO-LOSS QUOTA: Live rates are stored in `marketplace_finance_settings` and `pricing_rules`. Standard default: text ₹5/page (`base_rate_per_page_paise = 500`), Diagram/Practical ₹10/page, Campus Delivery (Runner Fee) ₹15 (`runner_fee_paise = 1500`), Express Rush (<48h) +25%, Promo `ECHO10` (10% off on orders ≥ ₹299), 30% Cashfree/Wallet advance. Guardrails: 15% commission, 2.5% PG fee buffer, ₹25 min subtotal (5p = ₹25 + ₹15 delivery = ₹40 total), ₹2 min net profit floor. Writer quota: max 3 active orders + weekly_page_capacity.",
  "- AUTOMATIC RUNNER DISPATCH (ZERO MANUAL ADMIN): Once a writer accepts an order AND the 30% advance is captured via Cashfree or Echo Wallet (or COD is approved), DB triggers automatically post an open job in `runner_job_offers` for campus runners — zero Admin click needed.",
  "- MANUAL ORDER FLOW: (1) Student submits course, manual type, page count, deadline & pickup location. (2) Uploads source notes/reference files (NOT a blank physical manual). (3) Final quote uses live rate settings; work begins ONLY after student confirms. (4) Four-stage physical handover verified with expiring QR or one-time code: customer_to_runner → runner_to_writer → writer_to_runner → runner_to_customer.",
  "- TERMS & REFUNDS (/terms#refunds): Submitting a request is NOT a confirmed order. Cancellations & Cashfree refunds are reviewed by the ECHO Admin team based on current order stage; approved refunds are issued back to the original payment method (or Echo Wallet).",
  "- PRIVACY & SECURITY (/privacy): Reference files & application samples live in private Supabase storage buckets accessible only to the owner, authorised admins, and assigned participants. Account deletion: /app/profile#account-settings or support@echoscribe.shop.",
  "- ECHO WALLET (/app/wallet): Top up via Cashfree from ₹10 to ₹5,000 with instant Brevo receipt email. Credits can be spent on Order 30% Advance / Full / Balance, Notes & PYQ Store, and Mini-Services.",
  "- MINI-SERVICES (/services, /app/services): Viva Q&A Revision Pack ₹99 (24 hrs), ATS Resume Review & Rewrite ₹149 (24–48 hrs), Project Report Formatting ₹199 (48 hrs), SOP / LOR Polish ₹299 (48–72 hrs), 1:1 Mock Interview Call ₹399 (scheduled 45-min call).",
  "- NOTES & PYQ STORE (/library/store): 70% creator share / 30% platform fee. Referral program (/ambassador, /app/refer): ₹25 / ₹25 bonus.",
  "- 1:1 MENTORSHIP (/mentorship): Free or paid slots via Cashfree/Wallet. Instant Google Meet link + Brevo confirmation emails to BOTH student and mentor + 30-min reminder email.",
  "- ROLES & PAYOUTS: Students, Manual Writers, Campus Runners, Mentors, Organisations (B2B bulk orders & invoices at /app/organisation), and Admin.",
  "- SUPPORT CONTACT: support@echoscribe.shop and /app/support ticket portal.",
].join("\n");

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "about", "from", "that", "this", "what", "when", "where", "which", "who",
  "show", "tell", "give", "find", "list", "info", "details", "detail", "profile", "history", "student",
  "students", "user", "users", "account", "order", "orders", "payment", "payments", "wallet", "balance",
  "batao", "bata", "dikhao", "kya", "kitna", "kitne", "kar", "karo", "kardo", "karde", "iska", "uska",
  "unka", "inke", "unke", "sab", "pura", "poora", "all", "hai", "hain", "tha", "mujhe", "mera", "meri",
  "mere", "aaj", "rate", "rates", "fee", "fees", "price", "update", "change", "set", "please", "bhai",
  "check", "status", "delivery", "runner", "writer", "mentor", "mentorship", "email", "name", "echo",
]);

/**
 * Fetches live platform rate settings & pricing rules for Admin Copilot context + action diffs.
 */
async function fetchLiveSettings(): Promise<{ finance: Record<string, any> | null; pricingRules: any[] }> {
  const [finance, pricingRules] = await Promise.all([
    safeFirst("marketplace_finance_settings?id=eq.true&limit=1"),
    safeSelect("pricing_rules?order=rule_key.asc"),
  ]);
  return { finance, pricingRules };
}

function formatSettingsContext(finance: Record<string, any> | null, pricingRules: any[]): string {
  const lines: string[] = [];
  if (finance) {
    lines.push(
      `FINANCE_SETTINGS (table=marketplace_finance_settings, id=true):`,
      `- auto_quote_enabled = ${Boolean(finance.auto_quote_enabled)}`,
      `- base_rate_per_page_paise = ${finance.base_rate_per_page_paise} (${inr(Number(finance.base_rate_per_page_paise || 0))}/page)`,
      `- min_order_subtotal_paise = ${finance.min_order_subtotal_paise} (${inr(Number(finance.min_order_subtotal_paise || 0))})`,
      `- runner_fee_paise = ${finance.runner_fee_paise} (${inr(Number(finance.runner_fee_paise || 0))} delivery fee)`,
      `- platform_commission_bps = ${finance.platform_commission_bps} (${Number(finance.platform_commission_bps || 0) / 100}%)`,
      `- pg_fee_bps = ${finance.pg_fee_bps} (${Number(finance.pg_fee_bps || 0) / 100}% PG fee buffer)`,
      `- min_net_profit_paise = ${finance.min_net_profit_paise} (${inr(Number(finance.min_net_profit_paise || 0))})`,
      `- urgent_hours_threshold = ${finance.urgent_hours_threshold} hrs`,
      `- urgent_multiplier_bps = ${finance.urgent_multiplier_bps} (${Number(finance.urgent_multiplier_bps || 10000) / 10000}x)`,
      `- advance_percent = ${finance.advance_percent}%`,
      `- max_active_orders_per_writer = ${finance.max_active_orders_per_writer}`,
    );
  } else {
    lines.push("FINANCE_SETTINGS: unavailable (check marketplace_finance_settings table).");
  }
  if (pricingRules.length > 0) {
    lines.push(
      "PRICING_RULES (table=pricing_rules):",
      ...pricingRules.map(r =>
        `- ${r.rule_key}: amount_per_page=₹${r.amount_per_page ?? "—"}, min_percent=${r.min_percent ?? "—"}%, max_percent=${r.max_percent ?? "—"}%, active=${Boolean(r.active)}`,
      ),
    );
  }
  return lines.join("\n");
}

/**
 * Admin-only Student 360 lookup. Strictly EXCLUDES passwords, OTP hashes, auth tokens,
 * bank account numbers, IFSC, UPI payout creds, PAN, Aadhaar, and private file URLs.
 */
function pickSafeProfile(p: any) {
  return {
    id: String(p?.id || ""),
    echo_id: String(p?.echo_member_id || p?.echo_id || "").trim() || null,
    full_name: String(p?.full_name || "Unnamed user").trim(),
    email: String(p?.email || "").trim() || null,
    phone: String(p?.phone || "").trim() || null,
    college_name: String(p?.college_name || "").trim() || null,
    course: String(p?.course || "").trim() || null,
    semester: String(p?.semester || p?.current_year || "").trim() || null,
    created_at: p?.created_at ? String(p.created_at).slice(0, 10) : null,
  };
}

async function buildStudentDossiers(question: string): Promise<string> {
  const qLower = question.toLowerCase();
  const [profilesRaw, walletsRaw, ordersLight] = await Promise.all([
    safeSelect("profiles?select=*&order=created_at.desc&limit=150"),
    safeSelect("echo_wallets?select=user_id,balance_paise,total_credited_paise,total_debited_paise"),
    safeSelect("orders?select=id,customer_id,status,total_amount_paise&order=created_at.desc&limit=200"),
  ]);

  const profiles = profilesRaw.map(pickSafeProfile).filter(p => p.id);
  const walletMap = new Map<string, any>();
  for (const w of walletsRaw) walletMap.set(String(w.user_id), w);

  const orderCountMap = new Map<string, number>();
  for (const o of ordersLight) {
    const cid = String(o.customer_id || "");
    if (cid) orderCountMap.set(cid, (orderCountMap.get(cid) ?? 0) + 1);
  }

  // Extract explicit identifiers from Admin's question
  const emailMatch = qLower.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  const echoIdMatch = qLower.match(/\bech-\d{3,}\b/g) ?? [];
  const hexCodeMatch = question.match(/#?([0-9a-f]{8})\b/gi) ?? [];
  const orderMatchedUserIds = new Set<string>();
  for (const rawHex of hexCodeMatch) {
    const clean = rawHex.replace(/^#/, "").toLowerCase();
    for (const o of ordersLight) {
      if (String(o.id || "").toLowerCase().startsWith(clean) && o.customer_id) {
        orderMatchedUserIds.add(String(o.customer_id));
      }
    }
  }

  const nameTokens = qLower
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(tok => tok.length >= 3 && !STOP_WORDS.has(tok));

  const scored: Array<{ profile: ReturnType<typeof pickSafeProfile>; score: number }> = [];
  for (const p of profiles) {
    let score = 0;
    const pEmail = (p.email || "").toLowerCase();
    const pEcho = (p.echo_id || "").toLowerCase();
    const pName = p.full_name.toLowerCase();
    const pCollege = (p.college_name || "").toLowerCase();
    const pPhone = (p.phone || "").replace(/\D/g, "");

    if (orderMatchedUserIds.has(p.id)) score += 100;
    for (const em of emailMatch) {
      if (pEmail === em || pEmail.includes(em)) score += 100;
    }
    for (const eid of echoIdMatch) {
      if (pEcho && pEcho === eid) score += 100;
    }
    for (const tok of nameTokens) {
      if (pName.includes(tok)) score += 20;
      else if (pEmail.includes(tok)) score += 15;
      else if (pCollege.includes(tok)) score += 8;
      else if (tok.length >= 6 && /^\d+$/.test(tok) && pPhone.includes(tok)) score += 30;
    }
    if (score > 0) scored.push({ profile: p, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const topMatches = scored.slice(0, 3).map(s => s.profile);

  const wantsDirectory = /(student|students|user|users|login|account|directory|sab\s+log|kon\s+kon|list)/i.test(question);

  const parts: string[] = [];

  if (topMatches.length > 0) {
    parts.push(`MATCHED_STUDENT_360_PROFILES (${topMatches.length} detailed match${topMatches.length > 1 ? "es" : ""}):`);
    for (const p of topMatches) {
      const uid = encodeURIComponent(p.id);
      const [orders, payments, walletTxns, writerApps, runnerApps, bookings, libPurchases, tickets, miniOrders] =
        await Promise.all([
          safeSelect(`orders?customer_id=eq.${uid}&select=id,status,page_count,final_quote,total_amount_paise,payment_mode,cod_approved,pickup_location,deadline_at,created_at&order=created_at.desc&limit=15`),
          safeSelect(`payments?customer_id=eq.${uid}&select=order_id,amount_paise,payment_type,payment_gateway,payment_method,status,receipt,cashfree_order_id,cf_payment_id,captured_at,created_at&order=created_at.desc&limit=15`),
          safeSelect(`echo_wallet_transactions?user_id=eq.${uid}&select=direction,txn_type,amount_paise,status,description,created_at&order=created_at.desc&limit=10`),
          safeSelect(`writer_applications?user_id=eq.${uid}&select=status,availability,weekly_page_capacity,course_names,college_name,created_at&limit=3`),
          safeSelect(`delivery_partner_applications?user_id=eq.${uid}&select=status,operational_status,is_available,coverage_areas,created_at&limit=3`),
          safeSelect(`mentorship_bookings?student_id=eq.${uid}&select=session_id,booking_status,payment_status,amount_paise,created_at&order=created_at.desc&limit=10`),
          safeSelect(`library_resource_purchases?user_id=eq.${uid}&select=resource_id,price_paise,payment_method,created_at&order=created_at.desc&limit=10`),
          safeSelect(`support_tickets?user_id=eq.${uid}&select=id,category,subject,status,order_reference,created_at&order=created_at.desc&limit=10`),
          safeSelect(`mini_service_orders?user_id=eq.${uid}&select=service_title,price_paise,payment_status,order_status,created_at&order=created_at.desc&limit=10`),
        ]);

      const w = walletMap.get(p.id);
      const totalCaptured = payments
        .filter(pay => pay.status === "captured" || pay.status === "partially_refunded")
        .reduce((s, pay) => s + Number(pay.amount_paise || 0), 0);

      parts.push(
        [
          `--- STUDENT: ${p.full_name} ${p.echo_id ? `[${p.echo_id}]` : ""} ---`,
          `Email: ${p.email || "—"} | Phone: ${p.phone || "—"} | College: ${p.college_name || "—"} | Course/Sem: ${[p.course, p.semester].filter(Boolean).join(" ") || "—"} | Joined: ${p.created_at || "—"}`,
          `Wallet: balance=${inr(Number(w?.balance_paise || 0))}, credited=${inr(Number(w?.total_credited_paise || 0))}, debited=${inr(Number(w?.total_debited_paise || 0))}`,
          `Total Verified Payments Captured: ${inr(totalCaptured)} (${payments.length} txn rows)`,
          `Orders (${orders.length}): ${orders.length ? orders.map(o => `#${String(o.id).slice(0, 8).toUpperCase()} status=${o.status} pages=${o.page_count} total=${inr(Number(o.total_amount_paise || Math.round(Number(o.final_quote || 0) * 100)))} mode=${o.payment_mode}${o.cod_approved ? "(COD_OK)" : ""} due=${String(o.deadline_at || "").slice(0, 10)}`).join(" ; ") : "none"}`,
          `Payments (${payments.length}): ${payments.length ? payments.map(pay => `#${String(pay.order_id || "").slice(0, 8).toUpperCase()} ${inr(Number(pay.amount_paise || 0))} ${pay.payment_type} [${pay.status}] via=${pay.payment_gateway || pay.payment_method || "—"} ref=${pay.cf_payment_id || pay.cashfree_order_id || pay.receipt || "—"} at=${String(pay.captured_at || pay.created_at || "").slice(0, 10)}`).join(" ; ") : "none"}`,
          `Recent Wallet Txns (${walletTxns.length}): ${walletTxns.length ? walletTxns.map(tx => `${tx.direction === "credit" ? "+" : "-"}${inr(Number(tx.amount_paise || 0))} ${tx.txn_type} [${tx.status}] "${String(tx.description || "").slice(0, 40)}"`).join(" ; ") : "none"}`,
          `Writer Application: ${writerApps.length ? writerApps.map(wa => `status=${wa.status} avail=${wa.availability} cap=${wa.weekly_page_capacity} courses=${JSON.stringify(wa.course_names || [])}`).join(" ; ") : "none"}`,
          `Runner Application: ${runnerApps.length ? runnerApps.map(ra => `status=${ra.status} op=${ra.operational_status} avail=${ra.is_available} areas=${ra.coverage_areas || "—"}`).join(" ; ") : "none"}`,
          `Mentorship Bookings (${bookings.length}): ${bookings.length ? bookings.map(b => `${b.booking_status}/${b.payment_status} ${inr(Number(b.amount_paise || 0))}`).join(" ; ") : "none"}`,
          `Mini-Services (${miniOrders.length}): ${miniOrders.length ? miniOrders.map(m => `${m.service_title} ${inr(Number(m.price_paise || 0))} [${m.payment_status}/${m.order_status}]`).join(" ; ") : "none"}`,
          `Library Purchases (${libPurchases.length}): ${libPurchases.length ? libPurchases.map(lp => `${inr(Number(lp.price_paise || 0))} via ${lp.payment_method}`).join(" ; ") : "none"}`,
          `Support Tickets (${tickets.length}): ${tickets.length ? tickets.map(t => `[${t.status}] ${t.category}: "${String(t.subject || "").slice(0, 50)}"`).join(" ; ") : "none"}`,
        ].join("\n"),
      );
    }
  }

  if (wantsDirectory || topMatches.length === 0) {
    const dirRows = profiles.slice(0, 30).map(p => {
      const w = walletMap.get(p.id);
      return `- ${p.full_name}${p.echo_id ? ` [${p.echo_id}]` : ""} | ${p.email || "no-email"} | ${p.college_name || "—"} | orders=${orderCountMap.get(p.id) ?? 0} | wallet=${inr(Number(w?.balance_paise || 0))} | joined=${p.created_at || "—"}`;
    });
    parts.push(`USER_DIRECTORY_SUMMARY (total_profiles_fetched=${profiles.length}, showing latest ${dirRows.length}):\n${dirRows.join("\n") || "none"}`);
  }

  return parts.join("\n\n");
}

/**
 * Builds an anonymized operational snapshot strictly excluding PII
 * (used for both chat overview and PII-free support_reply drafting).
 */
async function buildAnonymizedSnapshot(): Promise<string> {
  const [
    orders,
    payments,
    refunds,
    wallets,
    sessions,
    bookings,
    miniOrders,
    ambassadors,
    submissions,
    payouts,
    cods,
    tickets,
    opportunities,
    mentorApps,
    orgs,
    bulkOrders,
    invoices,
  ] = await Promise.all([
    safeSelect("orders?select=id,status,page_count,total_amount_paise,writer_earning_paise,runner_fee_paise,platform_commission_paise,deadline_at,created_at&order=created_at.desc&limit=120"),
    safeSelect("payments?select=amount_paise,status,payment_type,created_at&order=created_at.desc&limit=200"),
    safeSelect("refunds?select=amount_paise,status,created_at&order=created_at.desc&limit=100"),
    safeSelect("echo_wallets?select=balance_paise,total_credited_paise,total_debited_paise"),
    safeSelect("mentorship_sessions?select=id,title,status,session_date,max_seats,is_free,price_paise&order=session_date.desc&limit=25"),
    safeSelect("mentorship_bookings?select=session_id,booking_status,payment_status,amount_paise"),
    safeSelect("mini_service_orders?select=service_title,price_paise,payment_status,order_status,created_at&order=created_at.desc&limit=100"),
    safeSelect("campus_ambassadors?select=college_name,city,status,created_at&order=created_at.desc&limit=100"),
    safeSelect("library_contributor_submissions?select=status,suggested_price_paise,stream_slug,created_at&order=created_at.desc&limit=100"),
    safeSelect("worker_payouts?select=worker_role,amount,status,cycle_monday&order=created_at.desc&limit=100"),
    safeSelect("cod_collections?select=amount_paise,method,collected_at&order=collected_at.desc&limit=100"),
    safeSelect("support_tickets?select=id,category,subject,order_reference,status,created_at&order=created_at.desc&limit=100"),
    safeSelect("opportunities?select=category,status,is_verified&order=created_at.desc&limit=100"),
    safeSelect("mentor_applications?select=status,suggested_fee_inr,created_at&order=created_at.desc&limit=100"),
    safeSelect("organisations?select=org_type,status,created_at&order=created_at.desc&limit=100"),
    safeSelect("org_bulk_orders?select=service_type,quantity,quoted_amount_paise,status,created_at&order=created_at.desc&limit=100"),
    safeSelect("org_invoices?select=amount_paise,status,issued_at&order=issued_at.desc&limit=100"),
  ]);

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  const orderByStatus: Record<string, number> = {};
  let todayOrders = 0;
  for (const o of orders) {
    const s = String(o.status || "unknown");
    orderByStatus[s] = (orderByStatus[s] ?? 0) + 1;
    if (String(o.created_at || "").startsWith(todayStr)) todayOrders += 1;
  }
  const recentOrderSummaries = orders.slice(0, 15).map(o =>
    `#${String(o.id).slice(0, 8).toUpperCase()} status=${o.status} pages=${o.page_count ?? 0} total=${inr(Number(o.total_amount_paise || 0))} due=${String(o.deadline_at || "").slice(0, 10)}`,
  );

  let capturedTotal = 0;
  let capturedToday = 0;
  let failedPayCount = 0;
  for (const p of payments) {
    if (p.status === "captured" || p.status === "partially_refunded") {
      capturedTotal += Number(p.amount_paise || 0);
      if (String(p.created_at || "").startsWith(todayStr)) {
        capturedToday += Number(p.amount_paise || 0);
      }
    } else if (p.status === "failed") {
      failedPayCount += 1;
    }
  }
  const refundedTotal = refunds
    .filter(r => ["processed", "partially_refunded", "processing"].includes(String(r.status)))
    .reduce((sum, r) => sum + Number(r.amount_paise || 0), 0);
  const codTotal = cods.reduce((sum, c) => sum + Number(c.amount_paise || 0), 0);

  const walletBalance = wallets.reduce((s, w) => s + Number(w.balance_paise || 0), 0);
  const walletCredited = wallets.reduce((s, w) => s + Number(w.total_credited_paise || 0), 0);
  const walletDebited = wallets.reduce((s, w) => s + Number(w.total_debited_paise || 0), 0);

  const sessionLines = sessions.map(s => {
    const sBookings = bookings.filter(b => b.session_id === s.id);
    const confirmed = sBookings.filter(b => b.booking_status === "confirmed").length;
    const rev = sBookings
      .filter(b => b.booking_status === "confirmed" && b.payment_status === "success")
      .reduce((sum, b) => sum + Number(b.amount_paise || 0), 0);
    return `- "${s.title}" [${s.status}] date=${s.session_date} seats=${confirmed}/${s.max_seats} price=${s.is_free ? "FREE" : inr(Number(s.price_paise || 0))} confirmed_rev=${inr(rev)}`;
  });

  const miniByStatus: Record<string, number> = {};
  let miniPaidRev = 0;
  for (const m of miniOrders) {
    const s = String(m.order_status || "unknown");
    miniByStatus[s] = (miniByStatus[s] ?? 0) + 1;
    if (m.payment_status === "paid_wallet") miniPaidRev += Number(m.price_paise || 0);
  }

  const ambPending = ambassadors.filter(a => a.status === "pending").length;
  const ambApproved = ambassadors.filter(a => a.status === "approved").length;
  const subPending = submissions.filter(s => s.status === "pending").length;

  const pendingPayoutTotal = payouts
    .filter(p => ["pending_review", "approved", "processing"].includes(String(p.status)))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const ticketByStatus: Record<string, number> = {};
  for (const t of tickets) {
    const s = String(t.status || "open");
    ticketByStatus[s] = (ticketByStatus[s] ?? 0) + 1;
  }
  const recentTicketLines = tickets.slice(0, 12).map(t =>
    `- id=${t.id} [${t.status}] (${t.category}) "${String(t.subject || "").slice(0, 80)}"${t.order_reference ? ` ref=${t.order_reference}` : ""} at ${String(t.created_at || "").slice(0, 10)}`,
  );

  const oppPublished = opportunities.filter(o => o.status === "published").length;
  const mentorPending = mentorApps.filter(m => ["submitted", "under_review"].includes(String(m.status))).length;
  const mentorApproved = mentorApps.filter(m => m.status === "approved").length;
  const orgVerified = orgs.filter(o => o.status === "verified").length;
  const orgPending = orgs.filter(o => o.status === "pending").length;
  const bulkOpen = bulkOrders.filter(b => !["completed", "cancelled"].includes(String(b.status))).length;
  const invoicePaidTotal = invoices.filter(inv => inv.status === "paid").reduce((sum, inv) => sum + Number(inv.amount_paise || 0), 0);
  const invoiceIssuedTotal = invoices.filter(inv => inv.status === "issued").reduce((sum, inv) => sum + Number(inv.amount_paise || 0), 0);

  return [
    `SNAPSHOT_TIME_IST: ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`,
    `PLATFORM: ECHO SCRIBE (https://echoscribe.shop)`,
    `ORDERS (latest ${orders.length}): today=${todayOrders}, by_status=${JSON.stringify(orderByStatus)}`,
    `RECENT_ORDERS:\n${recentOrderSummaries.join("\n") || "none"}`,
    `PAYMENTS: captured_total=${inr(capturedTotal)}, captured_today=${inr(capturedToday)}, failed_attempts=${failedPayCount}, refunded_total=${inr(refundedTotal)}, cod_total=${inr(codTotal)}`,
    `ECHO_WALLETS: wallets=${wallets.length}, total_live_balance=${inr(walletBalance)}, total_credited=${inr(walletCredited)}, total_debited=${inr(walletDebited)}`,
    `SUPPORT_TICKETS: total=${tickets.length}, by_status=${JSON.stringify(ticketByStatus)}\n${recentTicketLines.join("\n") || "none"}`,
    `MENTORSHIP (${sessions.length} sessions, ${bookings.length} total bookings):\n${sessionLines.join("\n") || "none"}`,
    `MENTOR_APPLICATIONS: total=${mentorApps.length}, pending=${mentorPending}, approved=${mentorApproved}`,
    `OPPORTUNITIES: total=${opportunities.length}, published=${oppPublished}`,
    `MINI_SERVICES: total=${miniOrders.length}, paid_wallet_rev=${inr(miniPaidRev)}, by_status=${JSON.stringify(miniByStatus)}`,
    `CAMPUS_AMBASSADORS: pending=${ambPending}, approved=${ambApproved}`,
    `NOTES_SUBMISSIONS: pending_review=${subPending}, total=${submissions.length}`,
    `B2B_ORGANISATIONS: total=${orgs.length}, verified=${orgVerified}, pending=${orgPending}, open_bulk_orders=${bulkOpen}, invoices_paid=${inr(invoicePaidTotal)}, invoices_outstanding=${inr(invoiceIssuedTotal)}`,
    `WORKER_PAYOUTS: pending_amount=₹${pendingPayoutTotal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
  ].join("\n\n");
}

// ----------------------------------------------------------------------------
// Validated Admin Action Parser & Executor (1-click Confirm & Apply)
// ----------------------------------------------------------------------------

interface ActionChange {
  label: string;
  before: string;
  after: string;
}

interface ValidatedAction {
  type: "update_finance_settings" | "update_pricing_rule" | "approve_order_cod" | "set_order_quote" | "update_support_ticket_status";
  summary: string;
  changes: ActionChange[];
  payload: {
    type: string;
    params: Record<string, unknown>;
  };
}

const FINANCE_FIELD_META: Record<string, { label: string; min?: number; max?: number; isBool?: boolean; format: (v: any) => string }> = {
  auto_quote_enabled: { label: "Auto-Quote Engine", isBool: true, format: v => (v ? "ON" : "OFF") },
  base_rate_per_page_paise: { label: "Standard Text Rate / Page", min: 100, max: 50000, format: v => inr(Number(v)) },
  min_order_subtotal_paise: { label: "Min Order Subtotal", min: 500, max: 200000, format: v => inr(Number(v)) },
  runner_fee_paise: { label: "Campus Delivery (Runner Fee)", min: 0, max: 50000, format: v => inr(Number(v)) },
  platform_commission_bps: { label: "Platform Commission", min: 500, max: 5000, format: v => `${(Number(v) / 100).toFixed(2)}%` },
  pg_fee_bps: { label: "Cashfree PG Fee Buffer", min: 50, max: 1000, format: v => `${(Number(v) / 100).toFixed(2)}%` },
  min_net_profit_paise: { label: "Min Net Profit Floor", min: 0, max: 50000, format: v => inr(Number(v)) },
  urgent_hours_threshold: { label: "Urgent Deadline Threshold", min: 6, max: 168, format: v => `${Number(v)} hrs` },
  urgent_multiplier_bps: { label: "Urgent Rush Multiplier", min: 10000, max: 30000, format: v => `${(Number(v) / 10000).toFixed(2)}x` },
  advance_percent: { label: "Advance Payment %", min: 10, max: 100, format: v => `${Number(v)}%` },
  max_active_orders_per_writer: { label: "Max Active Orders / Writer", min: 1, max: 20, format: v => `${Number(v)}` },
};

const ALLOWED_RULE_KEYS = new Set(["text_page", "diagram_page", "text_per_page", "diagram_per_page", "rush"]);
const ALLOWED_TICKET_STATUS = new Set(["open", "in_progress", "resolved", "closed"]);

async function resolveOrderByRef(rawRef: string): Promise<any | null> {
  const clean = String(rawRef || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
    return await safeFirst(`orders?id=eq.${encodeURIComponent(clean)}&select=id,status,payment_mode,cod_approved,estimated_quote,final_quote,total_amount_paise&limit=1`);
  }
  if (/^[0-9a-f]{6,12}$/i.test(clean)) {
    const orders = await safeSelect("orders?select=id,status,payment_mode,cod_approved,estimated_quote,final_quote,total_amount_paise&order=created_at.desc&limit=200");
    return orders.find(o => String(o.id || "").toLowerCase().startsWith(clean.toLowerCase())) ?? null;
  }
  return null;
}

async function validateActionPayload(
  raw: any,
): Promise<{ ok: true; action: ValidatedAction } | { ok: false; error: string }> {
  const type = String(raw?.type || "").trim();
  const params = raw?.params && typeof raw.params === "object" ? raw.params as Record<string, unknown> : {};

  if (type === "update_finance_settings") {
    const { finance } = await fetchLiveSettings();
    const sanitized: Record<string, unknown> = {};
    const changes: ActionChange[] = [];

    for (const [k, rawVal] of Object.entries(params)) {
      const meta = FINANCE_FIELD_META[k];
      if (!meta) continue;
      if (meta.isBool) {
        if (typeof rawVal !== "boolean") return { ok: false, error: `${meta.label} must be true/false.` };
        sanitized[k] = rawVal;
      } else {
        const num = Math.round(Number(rawVal));
        if (!Number.isFinite(num) || num < (meta.min ?? 0) || num > (meta.max ?? 999999)) {
          return { ok: false, error: `${meta.label} is outside safe bounds (${meta.min}..${meta.max}).` };
        }
        sanitized[k] = num;
      }
      changes.push({
        label: meta.label,
        before: finance && finance[k] !== undefined ? meta.format(finance[k]) : "—",
        after: meta.format(sanitized[k]),
      });
    }

    if (changes.length === 0) {
      return { ok: false, error: "No valid finance settings fields provided." };
    }

    // Zero-loss invariant: platform commission must stay strictly higher than PG fee buffer
    const nextComm = Number(sanitized.platform_commission_bps ?? finance?.platform_commission_bps ?? 1500);
    const nextPg = Number(sanitized.pg_fee_bps ?? finance?.pg_fee_bps ?? 250);
    if (nextComm <= nextPg) {
      return { ok: false, error: "Platform commission must be strictly higher than Cashfree PG fee buffer (zero-loss rule)." };
    }

    return {
      ok: true,
      action: {
        type: "update_finance_settings",
        summary: String(raw?.summary || "Update live platform pricing settings").slice(0, 140),
        changes,
        payload: { type, params: sanitized },
      },
    };
  }

  if (type === "update_pricing_rule") {
    const ruleKey = String(params.rule_key || "").trim();
    if (!ALLOWED_RULE_KEYS.has(ruleKey)) {
      return { ok: false, error: "Unsupported pricing rule key." };
    }
    const existing = await safeFirst(`pricing_rules?rule_key=eq.${encodeURIComponent(ruleKey)}&limit=1`);
    const sanitized: Record<string, unknown> = { rule_key: ruleKey };
    const changes: ActionChange[] = [];

    if (params.amount_per_page !== undefined && params.amount_per_page !== null) {
      const amt = Number(params.amount_per_page);
      if (!Number.isFinite(amt) || amt < 1 || amt > 500) {
        return { ok: false, error: "amount_per_page must be between ₹1 and ₹500." };
      }
      sanitized.amount_per_page = amt;
      changes.push({ label: `${ruleKey} rate`, before: existing?.amount_per_page != null ? `₹${existing.amount_per_page}` : "—", after: `₹${amt}` });
    }
    if (params.min_percent !== undefined && params.min_percent !== null) {
      const v = Math.round(Number(params.min_percent));
      if (!Number.isFinite(v) || v < 0 || v > 200) return { ok: false, error: "min_percent must be 0..200." };
      sanitized.min_percent = v;
      changes.push({ label: `${ruleKey} min %`, before: existing?.min_percent != null ? `${existing.min_percent}%` : "—", after: `${v}%` });
    }
    if (params.max_percent !== undefined && params.max_percent !== null) {
      const v = Math.round(Number(params.max_percent));
      if (!Number.isFinite(v) || v < 0 || v > 200) return { ok: false, error: "max_percent must be 0..200." };
      sanitized.max_percent = v;
      changes.push({ label: `${ruleKey} max %`, before: existing?.max_percent != null ? `${existing.max_percent}%` : "—", after: `${v}%` });
    }
    if (typeof params.active === "boolean") {
      sanitized.active = params.active;
      changes.push({ label: `${ruleKey} active`, before: existing ? (existing.active ? "ON" : "OFF") : "—", after: params.active ? "ON" : "OFF" });
    }
    if (changes.length === 0) return { ok: false, error: "No valid pricing rule fields provided." };

    return {
      ok: true,
      action: {
        type: "update_pricing_rule",
        summary: String(raw?.summary || `Update pricing rule ${ruleKey}`).slice(0, 140),
        changes,
        payload: { type, params: sanitized },
      },
    };
  }

  if (type === "approve_order_cod") {
    const orderRef = String(params.order_id || params.order_code || "").trim();
    const order = await resolveOrderByRef(orderRef);
    if (!order) return { ok: false, error: `Order ${orderRef || ""} not found.` };
    return {
      ok: true,
      action: {
        type: "approve_order_cod",
        summary: `Approve Pay on Delivery for Order #${String(order.id).slice(0, 8).toUpperCase()}`,
        changes: [
          { label: "Payment Mode", before: String(order.payment_mode || "online"), after: "cod" },
          { label: "COD Approved", before: order.cod_approved ? "Yes" : "No", after: "Yes" },
        ],
        payload: { type, params: { order_id: order.id } },
      },
    };
  }

  if (type === "set_order_quote") {
    const orderRef = String(params.order_id || params.order_code || "").trim();
    const quoteRupees = Number(params.quote_rupees);
    if (!Number.isFinite(quoteRupees) || quoteRupees < 1 || quoteRupees > 100000) {
      return { ok: false, error: "Quote must be between ₹1 and ₹1,00,000." };
    }
    const order = await resolveOrderByRef(orderRef);
    if (!order) return { ok: false, error: `Order ${orderRef || ""} not found.` };
    if (!["submitted", "quoted"].includes(String(order.status))) {
      return { ok: false, error: `Order #${String(order.id).slice(0, 8).toUpperCase()} cannot be re-quoted in status '${order.status}'.` };
    }
    return {
      ok: true,
      action: {
        type: "set_order_quote",
        summary: `Set final quote of ₹${quoteRupees} for Order #${String(order.id).slice(0, 8).toUpperCase()}`,
        changes: [
          { label: "Final Quote", before: order.final_quote != null ? `₹${order.final_quote}` : "—", after: `₹${quoteRupees}` },
          { label: "Order Status", before: String(order.status), after: "quoted" },
        ],
        payload: { type, params: { order_id: order.id, quote_rupees: Math.round(quoteRupees * 100) / 100 } },
      },
    };
  }

  if (type === "update_support_ticket_status") {
    const ticketId = String(params.ticket_id || "").trim();
    const nextStatus = String(params.status || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(ticketId) || !ALLOWED_TICKET_STATUS.has(nextStatus)) {
      return { ok: false, error: "Valid ticket_id and status (open/in_progress/resolved/closed) required." };
    }
    const ticket = await safeFirst(`support_tickets?id=eq.${encodeURIComponent(ticketId)}&select=id,subject,status&limit=1`);
    if (!ticket) return { ok: false, error: "Support ticket not found." };
    return {
      ok: true,
      action: {
        type: "update_support_ticket_status",
        summary: `Mark ticket "${String(ticket.subject || "").slice(0, 50)}" as ${nextStatus}`,
        changes: [{ label: "Ticket Status", before: String(ticket.status), after: nextStatus }],
        payload: { type, params: { ticket_id: ticketId, status: nextStatus } },
      },
    };
  }

  return { ok: false, error: `Unsupported action type: ${type}` };
}

async function executeValidatedAction(action: ValidatedAction, adminId: string): Promise<string> {
  const { type, params } = action.payload;
  const nowIso = new Date().toISOString();

  if (type === "update_finance_settings") {
    await serviceRest("marketplace_finance_settings?id=eq.true", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ ...params, updated_at: nowIso }),
    });
    // Also keep pricing_rules.text_page synced if base_rate_per_page_paise was updated
    if (typeof params.base_rate_per_page_paise === "number") {
      const rupees = Math.round(params.base_rate_per_page_paise) / 100;
      await serviceRest("pricing_rules?rule_key=in.(text_page,text_per_page)", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount_per_page: rupees }),
      }).catch(() => undefined);
    }
  } else if (type === "update_pricing_rule") {
    const ruleKey = String(params.rule_key);
    const { rule_key: _ignored, ...rest } = params;
    await serviceRest(`pricing_rules?rule_key=eq.${encodeURIComponent(ruleKey)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(rest),
    });
  } else if (type === "approve_order_cod") {
    const orderId = String(params.order_id);
    await serviceRest(`orders?id=eq.${encodeURIComponent(orderId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({
        payment_mode: "cod",
        cod_approved: true,
        cod_approved_by: adminId,
        cod_approved_at: nowIso,
        updated_at: nowIso,
      }),
    });
  } else if (type === "set_order_quote") {
    const orderId = String(params.order_id);
    const quoteRupees = Number(params.quote_rupees);
    await serviceRest(`orders?id=eq.${encodeURIComponent(orderId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({
        estimated_quote: quoteRupees,
        final_quote: quoteRupees,
        total_amount_paise: Math.round(quoteRupees * 100),
        status: "quoted",
        updated_at: nowIso,
      }),
    });
  } else if (type === "update_support_ticket_status") {
    const ticketId = String(params.ticket_id);
    await serviceRest(`support_tickets?id=eq.${encodeURIComponent(ticketId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ status: params.status, updated_at: nowIso }),
    });
  }

  // Best-effort audit record (never fails the action if optional audit table isn't migrated)
  await serviceRest("admin_access_audit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      admin_user_id: adminId,
      section: "ai_copilot_action",
      action: type,
      metadata: { summary: action.summary, changes: action.changes },
    }),
  }).catch(() => undefined);

  return `Applied live: ${action.summary}`;
}

function extractEchoAction(rawReply: string): { cleanReply: string; rawAction: any | null } {
  const regex = /```echo_action\s*([\s\S]*?)```/i;
  const match = rawReply.match(regex);
  if (!match) return { cleanReply: rawReply.trim(), rawAction: null };
  const cleanReply = rawReply.replace(regex, "").trim();
  try {
    const parsed = JSON.parse(match[1].trim());
    return { cleanReply, rawAction: parsed };
  } catch {
    return { cleanReply, rawAction: null };
  }
}

function extractInteractionsText(data: any): string {
  if (!data) return "";
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text.trim();
  if (typeof data.outputText === "string" && data.outputText.trim()) return data.outputText.trim();
  if (Array.isArray(data.outputs)) {
    const parts = data.outputs
      .map((o: any) => (typeof o?.text === "string" ? o.text : typeof o?.content === "string" ? o.content : ""))
      .filter(Boolean);
    if (parts.length > 0) return parts.join("\n").trim();
  }
  if (Array.isArray(data.steps)) {
    const texts: string[] = [];
    for (const step of data.steps) {
      if (Array.isArray(step?.content)) {
        for (const block of step.content) {
          if (block?.type === "text" && typeof block?.text === "string") texts.push(block.text);
        }
      } else if (typeof step?.text === "string") texts.push(step.text);
    }
    if (texts.length > 0) return texts.join("\n").trim();
  }
  if (Array.isArray(data.candidates)) {
    const text = data.candidates?.[0]?.content?.parts
      ?.map((p: any) => (typeof p?.text === "string" ? p.text : ""))
      .filter(Boolean)
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "";
}

async function callModalLlm(prompt: string): Promise<{ ok: boolean; reply?: string; model?: string; status?: number; error?: string }> {
  const rawUrl = env("MODAL_LLM_URL");
  if (!rawUrl) return { ok: false, status: 503, error: "MODAL_LLM_URL is not configured." };
  const apiKey = env("MODAL_LLM_API_KEY");
  const endpoint = rawUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ messages: [{ role: "user", content: prompt }], temperature: 0.25, max_tokens: 900 }),
    signal: AbortSignal.timeout(55_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, status: res.status, error: String(data?.detail || data?.error || `Modal LLM HTTP ${res.status}`).slice(0, 260) };
  const reply = String(data?.choices?.[0]?.message?.content || data?.reply || "").trim();
  const model = String(data?.model || "Qwen2.5-7B-Instruct (Modal L4)");
  return reply ? { ok: true, reply, model } : { ok: false, status: 502, model, error: "Modal LLM returned an empty response." };
}

async function callGeminiInteractions(prompt: string): Promise<{ ok: boolean; reply?: string; model?: string; status?: number; error?: string }> {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) return { ok: false, status: 503, error: "GEMINI_API_KEY secret is not configured." };
  const model = env("GEMINI_MODEL") || "gemini-4-hydrogen";

  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ model, input: prompt }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, status: res.status, model, error: String(data?.error?.message || `Gemini API HTTP ${res.status}`).slice(0, 260) };
  const reply = extractInteractionsText(data);
  return reply ? { ok: true, reply, model } : { ok: false, status: 502, model, error: "Gemini returned an empty response." };
}

async function callGroqFallback(prompt: string): Promise<{ ok: boolean; reply?: string; model?: string; error?: string }> {
  const apiKey = env("GROQ_API_KEY");
  if (!apiKey) return { ok: false, error: "GROQ_API_KEY not configured." };
  const model = env("GROQ_MODEL") || "openai/gpt-oss-120b";

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0.25, max_tokens: 1100 }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, model, error: String(data?.error?.message || `Groq HTTP ${res.status}`).slice(0, 220) };
  const reply = String(data?.choices?.[0]?.message?.content || "").trim();
  return reply ? { ok: true, reply, model } : { ok: false, model, error: "Groq returned an empty response." };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const isAdmin = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id }).catch(() => false);
    if (isAdmin !== true) {
      return json({ error: "Admin access required." }, 403, corsFor(req));
    }

    const body = await req.json().catch(() => null);

    // 1. Confirmed Admin Action Execution (re-validated strictly server-side)
    if (body?.mode === "execute_action") {
      const checked = await validateActionPayload(body?.action);
      if (!checked.ok) {
        return json({ error: checked.error }, 400, corsFor(req));
      }
      const message = await executeValidatedAction(checked.action, user.id);
      return json(
        { ok: true, message, action: checked.action, updated_at: new Date().toISOString() },
        200,
        corsFor(req),
      );
    }

    const mode = body?.mode === "support_reply" ? "support_reply" : "chat";
    const ticket = mode === "support_reply" && body?.ticket && typeof body.ticket === "object"
      ? body.ticket as Record<string, unknown>
      : null;
    const question = mode === "support_reply"
      ? String(ticket?.subject ?? "").trim().slice(0, 300)
      : String(body?.question ?? "").trim().slice(0, 1500);
    if (!question) {
      return json({ error: mode === "support_reply" ? "Ticket details are required." : "Please enter a question." }, 400, corsFor(req));
    }

    const hasModal = Boolean(env("MODAL_LLM_URL"));
    const hasGemini = Boolean(env("GEMINI_API_KEY"));
    const hasGroq = Boolean(env("GROQ_API_KEY"));
    if (!hasModal && !hasGemini && !hasGroq) {
      return json(
        {
          error: "Add MODAL_LLM_URL (+ MODAL_LLM_API_KEY), GEMINI_API_KEY, or GROQ_API_KEY inside Supabase Edge Functions → Secrets to activate AI Copilot.",
          configured: false,
        },
        503,
        corsFor(req),
      );
    }

    const historyItems = Array.isArray(body?.history)
      ? body.history
        .slice(-6)
        .map((m: any) => `${m?.role === "assistant" ? "Assistant" : "Admin"}: ${String(m?.content || "").slice(0, 450)}`)
        .join("\n")
      : "";

    const [snapshot, liveSettings, studentContext] = await Promise.all([
      buildAnonymizedSnapshot(),
      fetchLiveSettings(),
      mode === "chat" ? buildStudentDossiers(question) : Promise.resolve(""),
    ]);

    const settingsText = formatSettingsContext(liveSettings.finance, liveSettings.pricingRules);

    const fullPrompt = mode === "support_reply"
      ? [
          "You are the official ECHO SCRIBE Support Specialist drafting a reply on behalf of the ECHO Admin team.",
          "Base your reply strictly on the ECHO SCRIBE Knowledge Base, live rate settings, Terms & Conditions, Refund Policy, and Privacy Policy below.",
          "Write a warm, clear, concise plain-text reply (2–4 short sentences — NO markdown headers, NO asterisks, NO raw internal field names).",
          "Match the language style of the student's ticket (English or polite Hinglish). Never promise an automatic refund/approval without Admin review. Never include other students' PII.",
          "",
          ECHO_KNOWLEDGE_BASE,
          "",
          settingsText,
          "",
          "=== LIVE ANONYMIZED SNAPSHOT ===",
          snapshot,
          "",
          "=== SUPPORT TICKET ===",
          `Category: ${String(ticket?.category || "general").slice(0, 60)}`,
          `Order Reference: ${String(ticket?.order_reference || "None provided").slice(0, 80)}`,
          `Status: ${String(ticket?.status || "open").slice(0, 40)}`,
          `Subject: ${String(ticket?.subject || "").slice(0, 250)}`,
          `Description: ${String(ticket?.description || "").slice(0, 1200)}`,
          "",
          "Draft ONLY the ready-to-send reply text shown to the student:",
        ].join("\n")
      : [
          "You are ECHO AI Copilot — the Super Admin's Executive Operations & Control Assistant for ECHO SCRIBE.",
          "You are strictly ADMIN-ONLY and have:",
          "1. Full live platform analytics & policies (orders, payments, refunds, wallets, mentorship, mini-services, B2B, tickets, rates).",
          "2. Full Student 360 lookup context (name, email, ECHO ID, college, phone metadata, wallet balance & txns, orders, payments, writer/runner apps, mentorship, library, support tickets). NEVER reveal passwords, tokens, CVV, bank numbers, PAN, or Aadhaar.",
          "3. Permission to PROPOSE live database updates via a single fenced `echo_action` JSON block. The Admin clicks 'Confirm & Apply' in the UI to execute it safely.",
          "",
          "SUPPORTED `echo_action` SCHEMAS (emit ONLY when the Admin asks to CHANGE/UPDATE/SET/APPROVE something):",
          "- Update rates / commission / delivery / advance / writer quota / auto-quote:",
          "  ```echo_action",
          "  {\"type\":\"update_finance_settings\",\"summary\":\"Set runner delivery fee to ₹15\",\"params\":{\"runner_fee_paise\":1500}}",
          "  ```",
          "  Valid keys inside params: auto_quote_enabled (bool), base_rate_per_page_paise (100..50000), min_order_subtotal_paise (500..200000), runner_fee_paise (0..50000), platform_commission_bps (500..5000), pg_fee_bps (50..1000), min_net_profit_paise (0..50000), urgent_hours_threshold (6..168), urgent_multiplier_bps (10000..30000), advance_percent (10..100), max_active_orders_per_writer (1..20).",
          "  Note: ₹1 = 100 paise, 1% = 100 bps (e.g., 15% = 1500 bps, ₹15 = 1500 paise, 1.25x = 12500 bps).",
          "- Update pricing rule (diagram_page, text_page, rush):",
          "  ```echo_action",
          "  {\"type\":\"update_pricing_rule\",\"summary\":\"Set diagram page rate to ₹12\",\"params\":{\"rule_key\":\"diagram_page\",\"amount_per_page\":12}}",
          "  ```",
          "- Approve COD on an order:",
          "  ```echo_action",
          "  {\"type\":\"approve_order_cod\",\"summary\":\"Approve COD for order #DBA507FB\",\"params\":{\"order_code\":\"DBA507FB\"}}",
          "  ```",
          "- Set quote on a submitted/quoted order:",
          "  ```echo_action",
          "  {\"type\":\"set_order_quote\",\"summary\":\"Set final quote ₹60 on order #E99F858D\",\"params\":{\"order_code\":\"E99F858D\",\"quote_rupees\":60}}",
          "  ```",
          "- Update support ticket status (open | in_progress | resolved | closed):",
          "  ```echo_action",
          "  {\"type\":\"update_support_ticket_status\",\"summary\":\"Mark ticket resolved\",\"params\":{\"ticket_id\":\"<uuid>\",\"status\":\"resolved\"}}",
          "  ```",
          "",
          "FORMATTING RULES (always follow — clean GitHub-Flavored Markdown):",
          "1. Start with a short Markdown heading (`### Title`).",
          "2. Whenever showing 2+ items (students, orders, payments, rates, sessions, tickets), use a crisp Markdown table (`| Col | Col | Col |`).",
          "3. Bold key numbers & KPIs (`**₹X**`, `**N orders**`).",
          "4. When proposing an action, explain the exact change briefly and tell the Admin to click **Confirm & Apply** below. Append EXACTLY ONE `echo_action` block at the very end.",
          "5. End with a crisp 1-line `> Takeaway: ...` quote.",
          "6. Never say 'as per snapshot' or dump raw JSON field names in prose. Answer strictly from the provided real records — never fabricate student details or payment IDs.",
          "7. Respond in the same language style as the Admin (Hinglish or English).",
          "",
          ECHO_KNOWLEDGE_BASE,
          "",
          settingsText,
          "",
          "=== LIVE PLATFORM DATA ===",
          snapshot,
          ...(studentContext ? ["", "=== STUDENT 360 & USER DIRECTORY ===", studentContext] : []),
          ...(historyItems ? ["", "=== RECENT CHAT ===", historyItems] : []),
          "",
          `ADMIN QUESTION: ${question}`,
        ].join("\n");

    let llmRes: { ok: boolean; reply?: string; model?: string; status?: number; error?: string };
    let provider = "groq";

    if (hasModal) {
      llmRes = await callModalLlm(fullPrompt).catch(err => ({
        ok: false as const, status: 504, model: undefined, error: err instanceof Error ? err.message : "Modal GPU request timed out.",
      }));
      provider = "modal-gpu";
      if (!llmRes.ok && hasGemini) {
        llmRes = await callGeminiInteractions(fullPrompt);
        provider = "gemini-fallback";
      }
      if (!llmRes.ok && hasGroq) {
        llmRes = await callGroqFallback(fullPrompt);
        provider = "groq-fallback";
      }
    } else if (hasGemini) {
      llmRes = await callGeminiInteractions(fullPrompt);
      provider = "gemini";
      if (!llmRes.ok && hasGroq) {
        llmRes = await callGroqFallback(fullPrompt);
        provider = "groq-fallback";
      }
    } else {
      llmRes = await callGroqFallback(fullPrompt);
      provider = "groq";
    }

    if (!llmRes.ok || !llmRes.reply) {
      return json(
        { error: llmRes.error || "AI request failed." },
        llmRes.status === 429 ? 429 : llmRes.status === 401 ? 401 : 502,
        corsFor(req),
      );
    }

    if (mode === "support_reply") {
      return json(
        { reply: llmRes.reply, provider, model: llmRes.model, snapshot_at: new Date().toISOString() },
        200,
        corsFor(req),
      );
    }

    const { cleanReply, rawAction } = extractEchoAction(llmRes.reply);
    let pendingAction: ValidatedAction | null = null;
    let actionError: string | null = null;
    if (rawAction) {
      const checked = await validateActionPayload(rawAction);
      if (checked.ok) pendingAction = checked.action;
      else actionError = checked.error;
    }

    return json(
      {
        reply: cleanReply || (pendingAction ? `Ready to apply: **${pendingAction.summary}**.` : "Done."),
        provider,
        model: llmRes.model,
        snapshot_at: new Date().toISOString(),
        pending_action: pendingAction,
        action_error: actionError,
      },
      200,
      corsFor(req),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process AI assistant request." }, 500, corsFor(req));
  }
});
