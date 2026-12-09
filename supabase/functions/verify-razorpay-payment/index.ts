import { constantTimeEqual, corsFor, hmacHex, json, razorpayAuthorization, razorpayConfig, requireUser, serviceRest, serviceRpc } from "../_shared/razorpay.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !["https://echoscribe.shop", "https://www.echoscribe.shop", "http://localhost:5173", "https://localhost", "capacitor://localhost"].includes(req.headers.get("Origin")!)) return json({ error: "Origin not allowed" }, 403, corsFor(req));
  try {
    const { user } = await requireUser(req);
    const { keyId, keySecret } = razorpayConfig();
    if (!keyId || !keySecret) return json({ error: "Razorpay payment verification is not configured." }, 503, corsFor(req));
    const body = await req.json();
    const paymentId = String(body?.payment_id ?? "");
    const providerPaymentId = String(body?.razorpay_payment_id ?? "");
    const signature = String(body?.razorpay_signature ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(paymentId) || !/^pay_[A-Za-z0-9]+$/.test(providerPaymentId) || !/^[0-9a-f]{64}$/i.test(signature)) {
      return json({ error: "Payment verification details are invalid." }, 400, corsFor(req));
    }
    const rows = await serviceRest(`payments?id=eq.${encodeURIComponent(paymentId)}&customer_id=eq.${encodeURIComponent(user.id)}&select=id,order_id,customer_id,amount_paise,currency,status,razorpay_order_id,razorpay_payment_id`);
    const payment = Array.isArray(rows) ? rows[0] : null;
    if (!payment?.id || !payment.razorpay_order_id) return json({ error: "Payment attempt was not found." }, 404, corsFor(req));
    const expected = await hmacHex(keySecret, `${payment.razorpay_order_id}|${providerPaymentId}`);
    if (!constantTimeEqual(expected.toLowerCase(), signature.toLowerCase())) return json({ error: "Payment signature could not be verified." }, 400, corsFor(req));

    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(providerPaymentId)}`, {
      headers: { Authorization: razorpayAuthorization(keyId, keySecret) },
    });
    const provider = await response.json().catch(() => null);
    if (!response.ok || !provider?.id || provider.id !== providerPaymentId || provider.order_id !== payment.razorpay_order_id || provider.amount !== Number(payment.amount_paise) || provider.currency !== payment.currency) {
      return json({ status: "verification_pending", message: "Payment is not yet confirmed. Refresh this order in a moment." }, 202, corsFor(req));
    }
    if (provider.status === "captured" && provider.captured === true) {
      await serviceRpc("record_razorpay_capture", {
        p_payment_id: payment.id,
        p_razorpay_order_id: payment.razorpay_order_id,
        p_razorpay_payment_id: provider.id,
        p_amount_paise: provider.amount,
        p_currency: provider.currency,
        p_method: String(provider.method ?? ""),
        p_source: "checkout",
      });
      return json({ status: "captured", message: "Payment verified successfully." }, 200, corsFor(req));
    }
    if (provider.status === "authorized") {
      await serviceRpc("mark_razorpay_payment_authorized", { p_payment_id: payment.id, p_razorpay_order_id: payment.razorpay_order_id, p_razorpay_payment_id: provider.id });
      return json({ status: "verification_pending", message: "Payment is authorized and awaiting capture confirmation." }, 202, corsFor(req));
    }
    if (provider.status === "failed") {
      await serviceRpc("mark_razorpay_attempt_failed", { p_payment_id: payment.id, p_failure_code: "payment_failed", p_failure_description: "Razorpay reports that the payment failed." });
      return json({ status: "failed", message: "Razorpay reports that this payment failed." }, 200, corsFor(req));
    }
    return json({ status: "verification_pending", message: "Payment is not yet captured. Check again shortly." }, 202, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    return json({ error: "We could not verify the payment yet. Check payment history before retrying." }, 500, corsFor(req));
  }
});
