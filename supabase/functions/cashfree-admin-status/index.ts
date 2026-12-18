import {
  allowedOrigin,
  cashfreeConfig,
  cashfreeHeaders,
  corsFor,
  json,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const admin = await serviceRpc("finance_actor_is_admin", { p_actor_id: user.id });
    if (admin !== true) return json({ error: "Administrator access required." }, 403, corsFor(req));

    const { appId, secretKey, webhookSecret, environment, baseUrl } = cashfreeConfig();
    const credentialsConfigured = Boolean(appId && secretKey);
    const webhookConfigured = Boolean(webhookSecret);
    let providerConnection: "not_checked" | "reachable" | "error" = "not_checked";

    if (credentialsConfigured) {
      // Lightweight Cashfree auth probe on a non-existent order ID:
      // 404 or 400 confirms valid credentials & API reachability without creating an order.
      const response = await fetch(`${baseUrl}/orders/echo_health_probe`, {
        method: "GET",
        headers: cashfreeHeaders(appId, secretKey),
      });
      providerConnection = response.status === 401 || response.status === 403 || response.status >= 500 ? "error" : "reachable";
      await response.body?.cancel();
    }

    const [payments, events, reconciliation] = await Promise.all([
      serviceRest("payments?status=eq.captured&select=captured_at,cf_payment_id,razorpay_payment_id&order=captured_at.desc&limit=1"),
      serviceRest("payment_webhook_events?select=received_at,processing_status,event_type&order=received_at.desc&limit=1"),
      serviceRest("settlement_records?select=created_at&order=created_at.desc&limit=1"),
    ]);

    const lastPayment = Array.isArray(payments) ? payments[0] : null;
    const lastEvent = Array.isArray(events) ? events[0] : null;
    const lastRecon = Array.isArray(reconciliation) ? reconciliation[0] : null;
    const operational = Boolean(credentialsConfigured && webhookConfigured && providerConnection === "reachable");
    const status = !credentialsConfigured
      ? "Missing Credentials"
      : providerConnection === "error"
        ? "Error"
        : operational
          ? `Operational (${environment})`
          : "Verification pending";

    return json(
      {
        gateway: "Cashfree",
        environment,
        status,
        credentials_configured: credentialsConfigured,
        webhook_configured: webhookConfigured,
        provider_connection: providerConnection,
        last_successful_payment_at: lastPayment?.captured_at ?? null,
        last_webhook_received_at: lastEvent?.received_at ?? null,
        last_webhook_status: lastEvent?.processing_status ?? null,
        last_reconciliation_at: lastRecon?.created_at ?? null,
        operational,
      },
      200,
      corsFor(req),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to load Cashfree gateway status." }, 500, corsFor(req));
  }
});
