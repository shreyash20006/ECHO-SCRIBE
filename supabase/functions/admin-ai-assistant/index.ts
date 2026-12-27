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

  return [
    `SNAPSHOT_TIME_IST: ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`,
    `PLATFORM: ECHO SCRIBE (https://echoscribe.shop) — Student-powered campus marketplace (manual writing, Echo Wallet, Mentorship, Mini-Services, Notes Store 70/30, Refer ₹25/₹25)`,
    `ORDERS (latest ${orders.length} fetched): today=${todayOrders}, by_status=${JSON.stringify(orderByStatus)}`,
    `RECENT_ORDERS:\n${recentOrderSummaries.join("\n") || "none"}`,
    `PAYMENTS: captured_total=${inr(capturedTotal)}, captured_today=${inr(capturedToday)}, failed_attempts=${failedPayCount}, refunded_total=${inr(refundedTotal)}, cod_total=${inr(codTotal)}`,
    `ECHO_WALLETS: wallets=${wallets.length}, total_live_balance=${inr(walletBalance)}, total_credited=${inr(walletCredited)}, total_debited=${inr(walletDebited)}`,
    `MENTORSHIP (${sessions.length} sessions, ${bookings.length} total bookings):\n${sessionLines.join("\n") || "none"}`,
    `MINI_SERVICES: total=${miniOrders.length}, paid_wallet_rev=${inr(miniPaidRev)}, by_status=${JSON.stringify(miniByStatus)}`,
    `CAMPUS_AMBASSADORS: pending=${ambPending}, approved=${ambApproved}`,
    `NOTES_SUBMISSIONS: pending_review=${subPending}, total=${submissions.length}`,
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
    const question = String(body?.question ?? "").trim().slice(0, 1500);
    if (!question) {
      return json({ error: "Please enter a question." }, 400, corsFor(req));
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
    const fullPrompt = [
      "You are ECHO AI Copilot, the internal operations & growth assistant for the ECHO SCRIBE Super Admin.",
      "Answer strictly using the live anonymized platform snapshot below when quoting numbers. If data isn't in the snapshot, say so honestly instead of guessing.",
      "Keep replies crisp, structured with short bullets, and respond in the same language style as the Admin (Hinglish or English).",
      "NEVER invent student emails, phone numbers, PAN, Aadhaar, or payment IDs.",
      "",
      "=== LIVE ANONYMIZED SNAPSHOT ===",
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
