// This Edge Function is deployed as a standalone entrypoint, so keep its small
// server helpers here instead of relying on an uploader-specific shared path.
const allowedOrigins = new Set(["https://echoscribe.shop", "https://www.echoscribe.shop", "http://localhost:5173"]);
function corsFor(req: Request): HeadersInit {
  const origin = req.headers.get("Origin");
  return { "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://echoscribe.shop", Vary: "Origin" };
}
function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsFor(new Request("https://echoscribe.shop")), ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
function env(name: string) { return Deno.env.get(name)?.trim() ?? ""; }
function serviceKey() {
  const raw = env("SUPABASE_SECRET_KEYS") || env("SUPABASE_SERVICE_ROLE_KEY");
  if (!raw) return "";
  try { const parsed = JSON.parse(raw); if (typeof parsed.default === "string") return parsed.default; } catch { /* raw key */ }
  return raw;
}
function publishableKey() {
  const raw = env("SUPABASE_PUBLISHABLE_KEYS") || env("SUPABASE_ANON_KEY");
  if (!raw) return "";
  try { const parsed = JSON.parse(raw); if (typeof parsed.default === "string") return parsed.default; } catch { /* raw key */ }
  return raw;
}
async function requireUser(req: Request) {
  const url = env("SUPABASE_URL"), key = publishableKey(), authorization = req.headers.get("Authorization") ?? "";
  if (!url || !key || !authorization.startsWith("Bearer ")) throw new Error("Authentication required");
  const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization } });
  if (!response.ok) throw new Error("Authentication required");
  const user = await response.json();
  if (typeof user?.id !== "string") throw new Error("Authentication required");
  return { user };
}
async function serviceRpc(name: string, args: Record<string, unknown>) {
  const url = env("SUPABASE_URL"), key = serviceKey();
  if (!url || !key) throw new Error("Supabase server configuration is unavailable");
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(args) });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* response body is not JSON */ }
  if (!response.ok) {
    const error = new Error(`Database request failed (${response.status})`);
    Object.assign(error, { databaseMessage: typeof body?.message === "string" ? body.message : "" });
    throw error;
  }
  return body;
}
function razorpayConfig() { return { keyId: env("RAZORPAY_KEY_ID"), keySecret: env("RAZORPAY_KEY_SECRET") }; }
function razorpayAuthorization(keyId: string, keySecret: string) { return `Basic ${btoa(`${keyId}:${keySecret}`)}`; }

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !["https://echoscribe.shop", "https://www.echoscribe.shop", "http://localhost:5173"].includes(req.headers.get("Origin")!)) return json({ error: "Origin not allowed" }, 403, corsFor(req));

  try {
    const { user } = await requireUser(req);
    const { keyId, keySecret } = razorpayConfig();
    if (!keyId || !keySecret) return json({ error: "Razorpay is not configured yet. Please contact ECHO SCRIBE support." }, 503, corsFor(req));
    const body = await req.json();
    const orderId = String(body?.order_id ?? "");
    const paymentType = String(body?.payment_type ?? "");
    const idempotencyKey = String(body?.idempotency_key ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId) || !["advance", "full", "balance", "cod_advance"].includes(paymentType) || !/^[A-Za-z0-9_-]{12,128}$/.test(idempotencyKey)) {
      return json({ error: "Invalid payment request." }, 400, corsFor(req));
    }

    const result = await serviceRpc("create_razorpay_payment_attempt", {
      p_customer_id: user.id,
      p_order_id: orderId,
      p_payment_type: paymentType,
      p_idempotency_key: idempotencyKey,
    });
    const attempt = Array.isArray(result) ? result[0] : result;
    if (!attempt?.id || !Number.isSafeInteger(Number(attempt.amount_paise)) || Number(attempt.amount_paise) < 1) return json({ error: "Unable to prepare payment." }, 409, corsFor(req));
    if (attempt.status === "failed") return json({ error: "That payment attempt failed. Start a new attempt." }, 409, corsFor(req));
    if (attempt.razorpay_order_id) {
      return json({ payment_id: attempt.id, razorpay_order_id: attempt.razorpay_order_id, amount_paise: Number(attempt.amount_paise), currency: "INR", key_id: keyId }, 200, corsFor(req));
    }

    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { Authorization: razorpayAuthorization(keyId, keySecret), "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Number(attempt.amount_paise),
        currency: "INR",
        receipt: attempt.receipt,
        notes: { echo_payment_id: attempt.id, echo_order_id: orderId },
      }),
    });
    const provider = await response.json().catch(() => null);
    if (!response.ok || !provider?.id || provider.amount !== Number(attempt.amount_paise) || provider.currency !== "INR") {
      // Do not return or persist provider response bodies; they may contain account or customer data.
      if (response.status >= 400 && response.status < 500) {
        await serviceRpc("mark_razorpay_attempt_failed", { p_payment_id: attempt.id, p_failure_code: "provider_rejected", p_failure_description: "Razorpay rejected order creation." }).catch(() => undefined);
      }
      return json({ error: "Unable to start checkout. Please retry or contact support." }, 502, corsFor(req));
    }
    await serviceRpc("attach_razorpay_order", { p_payment_id: attempt.id, p_razorpay_order_id: provider.id });
    return json({ payment_id: attempt.id, razorpay_order_id: provider.id, amount_paise: Number(attempt.amount_paise), currency: "INR", key_id: keyId }, 200, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    if (message.includes("Database request failed")) {
      const databaseMessage = error && typeof error === "object" && "databaseMessage" in error && typeof error.databaseMessage === "string" ? error.databaseMessage : "";
      const publicMessages: Record<string, string> = {
        "A confirmed final quote is required before payment": "Confirm the final quote before paying.",
        "Order is not eligible for payment": "This order is not currently eligible for payment. Refresh your requests.",
        "An advance or payment attempt already exists": "An advance or payment is already in progress. Refresh payment history before retrying.",
        "A payment attempt is already in progress": "A payment is already in progress. Refresh payment history before retrying.",
        "Choose the approved COD advance option": "This order uses approved pay on delivery. Use the COD advance option.",
        "Cash on delivery has not been approved": "Pay on delivery has not been approved for this order.",
        "Remaining payment is available at final handover": "The remaining balance is payable at final handover.",
        "No captured advance payment exists": "A verified advance payment is required before paying the balance.",
        "This order has no online balance due": "There is no online balance due for this order.",
      };
      return json({ error: publicMessages[databaseMessage] || "Unable to prepare payment. Refresh the order and try again." }, 409, corsFor(req));
    }
    return json({ error: "Unable to start checkout. Please retry or contact support." }, 500, corsFor(req));
  }
});
