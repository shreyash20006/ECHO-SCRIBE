import { corsFor, env, json, razorpayAuthorization, razorpayConfig, requireUser, serviceRpc } from "../_shared/razorpay.ts";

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
    if (message.includes("Database request failed")) return json({ error: "Unable to prepare payment. Check the order status and try again." }, 409, corsFor(req));
    return json({ error: "Unable to start checkout. Please retry or contact support." }, 500, corsFor(req));
  }
});
