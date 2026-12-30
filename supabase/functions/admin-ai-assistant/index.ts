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

const ECHO_KNOWLEDGE_BASE = [
  "ECHO SCRIBE FULL KNOWLEDGE BASE & POLICIES (echoscribe.shop):",
  "- OVERVIEW: Student-powered campus marketplace for handwritten manuals, Digital Library & Notes/PYQ Store, Mini-Services, 1:1 Mentorship, Opportunities, Campus Ambassador referrals, Writer/Runner earning roles, and B2B Organisation bulk orders.",
  "- AUTHENTICATION: Google Sign-In, Microsoft Sign-In, Email+Password, and 8-digit Email OTP. NO phone number / SMS OTP login is offered (phone is optional contact metadata only).",
  "- MANUAL ORDER PRICING & ZERO-LOSS QUOTA: Standard text ₹5/page (`base_rate_per_page_paise = 500`), Diagram/Practical ₹10/page, Campus Delivery (Runner Fee) ₹30, Express Rush (<48h) +25%, Promo `ECHO10` (10% off on orders ≥ ₹299), 30% Cashfree advance. Guardrails: 15% commission, 2.5% PG fee buffer, ₹25 min subtotal (5p = ₹25 + ₹30 delivery = ₹55 total), ₹2 min net profit floor (prevents ₹1/₹4 loss orders). Writer quota: max 3 active orders + weekly_page_capacity.",
  "- AUTOMATIC RUNNER DISPATCH (ZERO MANUAL ADMIN): Once a writer accepts an order AND the 30% Cashfree advance is captured (or COD is approved), DB triggers (`runner_offer_on_assignment`, `runner_offer_on_payment_capture`, `runner_offer_on_order_update`) automatically post an open job in `runner_job_offers` for campus runners — zero Admin click needed.",
  "- MANUAL ORDER FLOW: (1) Student submits course, manual type, page count, deadline & pickup location. (2) Uploads source notes/reference files (NOT a blank physical manual). (3) Final quote uses the ₹5/page standard rule (or custom Admin review); work begins ONLY after student confirms the quote. (4) Four-stage physical handover verified with expiring QR or one-time code: customer_to_runner → runner_to_writer → writer_to_runner → runner_to_customer.",
  "- TERMS & REFUNDS (/terms#refunds): Submitting a request is NOT a confirmed order. Cancellations & Cashfree refunds are reviewed by the ECHO Admin team based on current order stage; approved refunds are issued back to the original payment method. Blank physical manuals are coordinated separately through campus pickup.",
  "- PRIVACY & SECURITY (/privacy): Reference files & application samples live in private Supabase storage buckets accessible only to the owner, authorised admins, and assigned participants. Users must never upload unrelated sensitive documents. Account deletion is available inside Account Settings (/app/profile#account-settings) or by emailing support@echoscribe.shop from the registered email; accounting ledger entries are retained anonymized.",
  "- ECHO WALLET (/app/wallet): Top up via Cashfree from ₹10 to ₹5,000 with instant Brevo receipt email showing added amount & updated balance. Credits can be spent on the Notes & PYQ Store and Mini-Services.",
  "- MINI-SERVICES (/services, /app/services): Viva Q&A Revision Pack ₹99 (24 hrs), ATS Resume Review & Rewrite ₹149 (24–48 hrs), Project Report Formatting ₹199 (48 hrs), SOP / LOR Polish ₹299 (48–72 hrs), 1:1 Mock Interview Call ₹399 (scheduled 45-min call).",
  "- NOTES & PYQ STORE (/library/store): 70% creator share / 30% platform fee. Referral program (/ambassador, /app/refer): ₹25 / ₹25 bonus.",
  "- 1:1 MENTORSHIP (/mentorship): Book free or paid slots via Cashfree. Confirmed bookings automatically generate a Google Meet link, send instant Brevo confirmation emails to BOTH student and mentor, and trigger a 30-minute reminder email before the session.",
  "- ROLES & PAYOUTS: Students, Manual Writers, Campus Runners, Mentors, Organisations (B2B bulk orders & invoices at /app/organisation), and Admin. Writer/Runner payouts are reviewed and processed by Admin.",
  "- SUPPORT CONTACT: support@echoscribe.shop and /app/support ticket portal.",
].join("\n");

/**
 * Builds an anonymized operational snapshot strictly excluding PII
 * (no emails, phone numbers, PAN, Aadhaar, passwords, or addresses).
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

  // Orders breakdown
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

  // Payments & Refunds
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

  // Wallets
  const walletBalance = wallets.reduce((s, w) => s + Number(w.balance_paise || 0), 0);
  const walletCredited = wallets.reduce((s, w) => s + Number(w.total_credited_paise || 0), 0);
  const walletDebited = wallets.reduce((s, w) => s + Number(w.total_debited_paise || 0), 0);

  // Mentorship
  const sessionLines = sessions.map(s => {
    const sBookings = bookings.filter(b => b.session_id === s.id);
    const confirmed = sBookings.filter(b => b.booking_status === "confirmed").length;
    const rev = sBookings
      .filter(b => b.booking_status === "confirmed" && b.payment_status === "success")
      .reduce((sum, b) => sum + Number(b.amount_paise || 0), 0);
    return `- "${s.title}" [${s.status}] date=${s.session_date} seats=${confirmed}/${s.max_seats} price=${s.is_free ? "FREE" : inr(Number(s.price_paise || 0))} confirmed_rev=${inr(rev)}`;
  });

  // Mini-Services
  const miniByStatus: Record<string, number> = {};
  let miniPaidRev = 0;
  for (const m of miniOrders) {
    const s = String(m.order_status || "unknown");
    miniByStatus[s] = (miniByStatus[s] ?? 0) + 1;
    if (m.payment_status === "paid_wallet") miniPaidRev += Number(m.price_paise || 0);
  }

  // Ambassadors & Note submissions
  const ambPending = ambassadors.filter(a => a.status === "pending").length;
  const ambApproved = ambassadors.filter(a => a.status === "approved").length;
  const subPending = submissions.filter(s => s.status === "pending").length;

  // Worker payouts
  const pendingPayoutTotal = payouts
    .filter(p => ["pending", "approved", "processing"].includes(String(p.status)))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  // Support tickets (counts + anonymized recent list)
  const ticketByStatus: Record<string, number> = {};
  for (const t of tickets) {
    const s = String(t.status || "open");
    ticketByStatus[s] = (ticketByStatus[s] ?? 0) + 1;
  }
  const recentTicketLines = tickets.slice(0, 12).map(t =>
    `- [${t.status}] (${t.category}) "${String(t.subject || "").slice(0, 80)}"${t.order_reference ? ` ref=${t.order_reference}` : ""} at ${String(t.created_at || "").slice(0, 10)}`,
  );

  // Opportunities, Mentor Applications & B2B Organisations
  const oppPublished = opportunities.filter(o => o.status === "published").length;
  const mentorPending = mentorApps.filter(m => ["submitted", "under_review"].includes(String(m.status))).length;
  const mentorApproved = mentorApps.filter(m => m.status === "approved").length;
  const orgVerified = orgs.filter(o => o.status === "verified").length;
  const orgPending = orgs.filter(o => o.status === "pending").length;
  const bulkOpen = bulkOrders.filter(b => !["completed", "cancelled"].includes(String(b.status))).length;
  const invoicePaidTotal = invoices
    .filter(inv => inv.status === "paid")
    .reduce((sum, inv) => sum + Number(inv.amount_paise || 0), 0);
  const invoiceIssuedTotal = invoices
    .filter(inv => inv.status === "issued")
    .reduce((sum, inv) => sum + Number(inv.amount_paise || 0), 0);

  return [
    `SNAPSHOT_TIME_IST: ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`,
    `PLATFORM: ECHO SCRIBE (https://echoscribe.shop) — Student-powered campus marketplace (manual writing, Echo Wallet, Mentorship, Mini-Services, Notes Store 70/30, Refer ₹25/₹25)`,
    `ORDERS (latest ${orders.length} fetched): today=${todayOrders}, by_status=${JSON.stringify(orderByStatus)}`,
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
          if (block?.type === "text" && typeof block?.text === "string") {
            texts.push(block.text);
          }
        }
      } else if (typeof step?.text === "string") {
        texts.push(step.text);
      }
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
    body: JSON.stringify({
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
      max_tokens: 700,
    }),
    signal: AbortSignal.timeout(55_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = String(data?.detail || data?.error || `Modal LLM HTTP ${res.status}`);
    return { ok: false, status: res.status, error: msg.slice(0, 260) };
  }
  const reply = String(data?.choices?.[0]?.message?.content || data?.reply || "").trim();
  const model = String(data?.model || "Qwen2.5-7B-Instruct (Modal L4)");
  if (!reply) {
    return { ok: false, status: 502, model, error: "Modal LLM returned an empty response." };
  }
  return { ok: true, reply, model };
}

async function callGeminiInteractions(prompt: string): Promise<{ ok: boolean; reply?: string; model?: string; status?: number; error?: string }> {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) return { ok: false, status: 503, error: "GEMINI_API_KEY secret is not configured." };
  const model = env("GEMINI_MODEL") || "gemini-4-hydrogen";

  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      model,
      input: prompt,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = String(data?.error?.message || `Gemini API HTTP ${res.status}`);
    return { ok: false, status: res.status, model, error: msg.slice(0, 260) };
  }
  const reply = extractInteractionsText(data);
  if (!reply) {
    return { ok: false, status: 502, model, error: "Gemini returned an empty response." };
  }
  return { ok: true, reply, model };
}

async function callGroqFallback(prompt: string): Promise<{ ok: boolean; reply?: string; model?: string; error?: string }> {
  const apiKey = env("GROQ_API_KEY");
  if (!apiKey) return { ok: false, error: "GROQ_API_KEY not configured." };
  const model = env("GROQ_MODEL") || "openai/gpt-oss-120b";

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.35,
      max_tokens: 900,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return { ok: false, model, error: String(data?.error?.message || `Groq HTTP ${res.status}`).slice(0, 220) };
  }
  const reply = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!reply) return { ok: false, model, error: "Groq returned an empty response." };
  return { ok: true, reply, model };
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

    const snapshot = await buildAnonymizedSnapshot();
    const fullPrompt = mode === "support_reply"
      ? [
          "You are the official ECHO SCRIBE Support Specialist drafting a reply on behalf of the ECHO Admin team.",
          "Base your reply strictly on the ECHO SCRIBE Knowledge Base, Terms & Conditions, Refund Policy, Privacy Policy, and live snapshot below.",
          "Write a warm, clear, concise plain-text reply (2–4 short sentences or up to 3 simple lines — NO markdown headers, NO asterisks, NO raw internal field names).",
          "Match the language style of the student's ticket (English or polite Hinglish). Never promise an automatic refund/approval without Admin review; instead explain the exact policy & next step clearly. Include support@echoscribe.shop only when helpful.",
          "",
          ECHO_KNOWLEDGE_BASE,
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
          "You are ECHO AI Copilot, the executive operations, policy & growth assistant for the ECHO SCRIBE Super Admin.",
          "You have full read-only access to the ECHO SCRIBE Knowledge Base (Terms, Privacy, Refunds, Pricing, Handover/OTP, Wallet, Mentorship, Mini-Services, Notes Store, B2B) AND the live platform data below.",
          "Answer strictly using those facts when quoting numbers or policies. If a figure is missing, say so honestly instead of guessing.",
          "FORMATTING RULES (always follow — output clean GitHub-Flavored Markdown):",
          "1. Start with a short Markdown heading (`### Title`).",
          "2. Whenever listing 2 or more sessions, orders, tickets, or queues, ALWAYS use a compact Markdown table (`| Col | Col | Col |`) showing all key details (e.g. for mentorship: Session, Date, Seats Booked/Max, Price, Revenue, Status).",
          "3. Bold important totals & KPIs (`**₹X**`, `**N seats**`).",
          "4. End with a crisp 1-line `> Takeaway: ...` quote (or next action).",
          "FORBIDDEN PHRASES: NEVER write 'as per snapshot', 'according to the snapshot', 'recorded in the platform snapshot', 'captured_today', 'by_status', or 'total_amount_paise'. Speak naturally like ChatGPT advising a startup founder.",
          "Respond in the same language style as the Admin (Hinglish or English).",
          "NEVER invent student emails, phone numbers, PAN, Aadhaar, or payment IDs.",
          "",
          ECHO_KNOWLEDGE_BASE,
          "",
          "=== LIVE PLATFORM DATA ===",
          snapshot,
          ...(historyItems ? ["", "=== RECENT CHAT ===", historyItems] : []),
          "",
          `ADMIN QUESTION: ${question}`,
        ].join("\n");

    // Priority 1: Private Self-Hosted Modal.com GPU LLM
    if (hasModal) {
      const modalRes = await callModalLlm(fullPrompt).catch(err => ({
        ok: false as const,
        status: 504,
        model: undefined,
        error: err instanceof Error ? err.message : "Modal GPU request timed out.",
      }));
      if (modalRes.ok && modalRes.reply) {
        return json(
          {
            reply: modalRes.reply,
            provider: "modal-gpu",
            model: modalRes.model,
            snapshot_at: new Date().toISOString(),
          },
          200,
          corsFor(req),
        );
      }
      if (!hasGemini && !hasGroq) {
        return json(
          { error: modalRes.error || "Modal LLM request failed." },
          modalRes.status === 401 ? 401 : 502,
          corsFor(req),
        );
      }
    }

    // Priority 2: Google Gemini Interactions API
    if (hasGemini) {
      const gemini = await callGeminiInteractions(fullPrompt);
      if (gemini.ok && gemini.reply) {
        return json(
          {
            reply: gemini.reply,
            provider: "gemini",
            model: gemini.model,
            snapshot_at: new Date().toISOString(),
          },
          200,
          corsFor(req),
        );
      }
      if (hasGroq) {
        const groq = await callGroqFallback(fullPrompt);
        if (groq.ok && groq.reply) {
          return json(
            {
              reply: groq.reply,
              provider: "groq-fallback",
              model: groq.model,
              snapshot_at: new Date().toISOString(),
            },
            200,
            corsFor(req),
          );
        }
      }
      return json(
        { error: gemini.error || "Gemini API request failed." },
        gemini.status === 429 ? 429 : 502,
        corsFor(req),
      );
    }

    const groq = await callGroqFallback(fullPrompt);
    if (groq.ok && groq.reply) {
      return json(
        {
          reply: groq.reply,
          provider: "groq",
          model: groq.model,
          snapshot_at: new Date().toISOString(),
        },
        200,
        corsFor(req),
      );
    }
    return json({ error: groq.error || "AI request failed." }, 502, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process AI assistant request." }, 500, corsFor(req));
  }
});
