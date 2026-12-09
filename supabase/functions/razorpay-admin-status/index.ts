import { corsFor, json, razorpayAuthorization, razorpayConfig, requireUser, serviceRest, serviceRpc } from "../_shared/razorpay.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !["https://echoscribe.shop", "https://www.echoscribe.shop", "http://localhost:5173", "https://localhost", "capacitor://localhost"].includes(req.headers.get("Origin")!)) return json({ error: "Origin not allowed" }, 403, corsFor(req));
  try {
    const { user } = await requireUser(req);
    const admin = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id });
    if (admin !== true) return json({ error: "Administrator access required." }, 403, corsFor(req));
    const { keyId, keySecret, webhookSecret } = razorpayConfig();
    const credentialsConfigured = Boolean(keyId && keySecret);
    const webhookConfigured = Boolean(webhookSecret);
    let providerConnection: "not_checked" | "reachable" | "error" = "not_checked";
    if (credentialsConfigured) {
      const response = await fetch("https://api.razorpay.com/v1/payments?count=1", {
        headers: { Authorization: razorpayAuthorization(keyId, keySecret) },
      });
      providerConnection = response.ok ? "reachable" : "error";
      await response.body?.cancel();
    }
    const [payments, events, verifiedCaptures, reconciliation] = await Promise.all([
      serviceRest("payments?status=eq.captured&select=captured_at,razorpay_payment_id&order=captured_at.desc&limit=1"),
      serviceRest("payment_webhook_events?select=received_at,processing_status,event_type&order=received_at.desc&limit=1"),
      serviceRest("payment_webhook_events?event_type=eq.payment.captured&processing_status=eq.processed&select=razorpay_payment_id,received_at&order=received_at.desc&limit=1"),
      serviceRest("settlement_records?select=created_at&order=created_at.desc&limit=1"),
    ]);
    const lastPayment = Array.isArray(payments) ? payments[0] : null;
    const lastEvent = Array.isArray(events) ? events[0] : null;
    const verifiedCapture = Array.isArray(verifiedCaptures) ? verifiedCaptures[0] : null;
    const lastRecon = Array.isArray(reconciliation) ? reconciliation[0] : null;
    const operational = Boolean(
      credentialsConfigured && webhookConfigured && providerConnection === "reachable" &&
      lastPayment?.razorpay_payment_id && verifiedCapture?.razorpay_payment_id === lastPayment.razorpay_payment_id,
    );
    const status = !credentialsConfigured || !webhookConfigured ? "Missing" : providerConnection === "error" ? "Error" : operational ? "Operational" : "Verification pending";
    return json({
      gateway: "Razorpay",
      status,
      credentials_configured: credentialsConfigured,
      webhook_configured: webhookConfigured,
      provider_connection: providerConnection,
      last_successful_payment_at: lastPayment?.captured_at ?? null,
      last_webhook_received_at: lastEvent?.received_at ?? null,
      last_webhook_status: lastEvent?.processing_status ?? null,
      last_reconciliation_at: lastRecon?.created_at ?? null,
      operational,
    }, 200, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Authentication required") return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    return json({ error: "Unable to load gateway status." }, 500, corsFor(req));
  }
});
