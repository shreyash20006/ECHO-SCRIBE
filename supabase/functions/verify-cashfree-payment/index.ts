import {
  allowedOrigin,
  cashfreeConfig,
  cashfreeHeaders,
  corsFor,
  json,
  cashfreePaymentsAreTerminalFailure,
  matchesCashfreePaymentAmount,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";
import { sendCashfreePaymentReceiptEmail } from "../_shared/transactionalEmail.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const { appId, secretKey, baseUrl } = cashfreeConfig();
    if (!appId || !secretKey) {
      return json({ error: "Cashfree payment verification is not configured." }, 503, corsFor(req));
    }

    const body = await req.json();
    const paymentId = String(body?.payment_id ?? "");
    const cashfreeOrderIdParam = String(body?.cashfree_order_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) {
      return json({ error: "Payment verification details are invalid." }, 400, corsFor(req));
    }

    const rows = await serviceRest(
      `payments?id=eq.${encodeURIComponent(paymentId)}&customer_id=eq.${encodeURIComponent(user.id)}&select=id,order_id,customer_id,amount_paise,currency,status,cashfree_order_id,cf_payment_id,payment_method,captured_at`,
    );
    const payment = Array.isArray(rows) ? rows[0] : null;
    if (!payment?.id || !payment.cashfree_order_id) {
      return json({ error: "Payment attempt was not found." }, 404, corsFor(req));
    }
    if (cashfreeOrderIdParam && cashfreeOrderIdParam !== payment.cashfree_order_id) {
      return json({ error: "Cashfree order reference mismatch." }, 400, corsFor(req));
    }

    if (payment.status === "captured") {
      return json(
        {
          status: "captured",
          message: "Payment verified successfully.",
          cf_payment_id: payment.cf_payment_id ?? null,
          cashfree_order_id: payment.cashfree_order_id,
          payment_method: payment.payment_method ?? "cashfree",
          captured_at: payment.captured_at ?? null,
        },
        200,
        corsFor(req),
      );
    }

    const response = await fetch(`${baseUrl}/orders/${encodeURIComponent(payment.cashfree_order_id)}/payments`, {
      method: "GET",
      headers: cashfreeHeaders(appId, secretKey),
    });
    const providerPayments = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(providerPayments)) {
      return json({ status: "verification_pending", message: "Payment is not yet confirmed. Refresh this order in a moment." }, 202, corsFor(req));
    }

    const successPayment = providerPayments.find(
      (p: any) =>
        p?.payment_status === "SUCCESS" &&
        matchesCashfreePaymentAmount(p, Number(payment.amount_paise), String(payment.currency)).matched,
    );

    if (successPayment && successPayment.cf_payment_id) {
      const methodName =
        String(successPayment.payment_group || Object.keys(successPayment.payment_method || {})[0] || "cashfree").slice(0, 64);
      const capturedNow = await serviceRpc("record_cashfree_capture", {
        p_payment_id: payment.id,
        p_cashfree_order_id: String(payment.cashfree_order_id),
        p_cf_payment_id: String(successPayment.cf_payment_id),
        p_amount_paise: Number(payment.amount_paise),
        p_currency: String(payment.currency),
        p_method: methodName,
        p_source: "checkout",
      });
      if (capturedNow === true) {
        await sendCashfreePaymentReceiptEmail({
          paymentId: String(payment.id),
          cfPaymentId: String(successPayment.cf_payment_id),
          cashfreeOrderId: String(payment.cashfree_order_id),
          methodName,
          source: "checkout",
        }).catch(() => undefined);
      }
      return json(
        {
          status: "captured",
          message: "Payment verified successfully.",
          cf_payment_id: String(successPayment.cf_payment_id),
          cashfree_order_id: String(payment.cashfree_order_id),
          payment_method: methodName,
          captured_at: new Date().toISOString(),
        },
        200,
        corsFor(req),
      );
    }

    const orderRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(String(payment.cashfree_order_id))}`, {
      method: "GET",
      headers: cashfreeHeaders(appId, secretKey),
    }).catch(() => null);
    const cfOrder = orderRes ? await orderRes.json().catch(() => null) : null;
    if (cashfreePaymentsAreTerminalFailure(providerPayments, cfOrder?.order_status)) {
      const failedPayment = providerPayments.find((p: any) =>
        ["FAILED", "CANCELLED", "USER_DROPPED", "VOID"].includes(String(p?.payment_status ?? "").toUpperCase()),
      );
      await serviceRpc("mark_cashfree_attempt_failed", {
        p_payment_id: payment.id,
        p_failure_code: String(failedPayment?.payment_status || "payment_failed").toLowerCase(),
        p_failure_description: String(failedPayment?.payment_message || "Cashfree reports that the payment did not succeed.").slice(0, 500),
      });
      return json({ status: "failed", message: "Cashfree reports that this payment failed or was cancelled." }, 200, corsFor(req));
    }

    return json({ status: "verification_pending", message: "Payment is awaiting Cashfree confirmation. Check again shortly." }, 202, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please log in again." }, 401, corsFor(req));
    }
    return json({ error: "We could not verify the payment yet. Check payment history before retrying." }, 500, corsFor(req));
  }
});
