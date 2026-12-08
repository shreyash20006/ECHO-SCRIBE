import { corsFor, hmacHex, json, razorpayConfig, serviceRest, serviceRpc } from "../_shared/razorpay.ts";

async function sha256Hex(bytes: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function markEvent(eventId: string, status: "processed" | "ignored" | "failed", safeError?: string) {
  await serviceRest(`payment_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ processing_status: status, safe_error: safeError ?? null, processed_at: new Date().toISOString(), ...(status === "failed" ? { retry_count: 1 } : {}) }),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  const { webhookSecret } = razorpayConfig();
  if (!webhookSecret) return json({ error: "Webhook endpoint is not configured" }, 503, corsFor(req));
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  const eventId = req.headers.get("x-razorpay-event-id") ?? "";
  if (!eventId || eventId.length > 160 || !/^[a-f0-9]{64}$/i.test(signature)) return json({ error: "Invalid webhook headers" }, 400, corsFor(req));
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.byteLength === 0 || raw.byteLength > 1_000_000) return json({ error: "Invalid webhook body" }, 400, corsFor(req));
  const expected = await hmacHex(webhookSecret, raw);
  if (expected.toLowerCase() !== signature.toLowerCase()) return json({ error: "Invalid webhook signature" }, 401, corsFor(req));

  let payload: any;
  try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: "Invalid webhook JSON" }, 400, corsFor(req)); }
  const eventType = String(payload?.event ?? "unknown").slice(0, 120);
  const payment = payload?.payload?.payment?.entity ?? null;
  const refund = payload?.payload?.refund?.entity ?? null;
  const settlement = payload?.payload?.settlement?.entity ?? null;
  const orderId = String(payment?.order_id ?? payload?.payload?.order?.entity?.id ?? "") || null;
  const providerPaymentId = String(payment?.id ?? "") || null;

  try {
    await serviceRest("payment_webhook_events?on_conflict=event_id", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({
        event_id: eventId,
        event_type: eventType,
        razorpay_order_id: orderId,
        razorpay_payment_id: providerPaymentId,
        payload_sha256: await sha256Hex(raw),
        processing_status: "received",
      }),
    });
    if ((eventType === "payment.captured" || eventType === "order.paid") && payment?.status === "captured" && payment?.captured === true && orderId && providerPaymentId) {
      const rows = await serviceRest(`payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}&select=id,razorpay_order_id,amount_paise,currency`);
      const internal = Array.isArray(rows) ? rows[0] : null;
      if (!internal) { await markEvent(eventId, "ignored", "No matching internal payment attempt."); return json({ received: true }, 200, corsFor(req)); }
      if (Number(internal.amount_paise) !== Number(payment.amount) || internal.currency !== payment.currency) throw new Error("Provider payment amount or currency did not match the internal attempt.");
      await serviceRpc("record_razorpay_capture", {
        p_payment_id: internal.id,
        p_razorpay_order_id: orderId,
        p_razorpay_payment_id: providerPaymentId,
        p_amount_paise: Number(payment.amount),
        p_currency: String(payment.currency),
        p_method: String(payment.method ?? ""),
        p_source: "webhook",
      });
      await markEvent(eventId, "processed");
      return json({ received: true }, 200, corsFor(req));
    }
    if (eventType === "payment.authorized" && orderId && providerPaymentId) {
      const rows = await serviceRest(`payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}&select=id`);
      const internal = Array.isArray(rows) ? rows[0] : null;
      if (!internal) { await markEvent(eventId, "ignored", "No matching internal payment attempt."); return json({ received: true }, 200, corsFor(req)); }
      await serviceRpc("mark_razorpay_payment_authorized", { p_payment_id: internal.id, p_razorpay_order_id: orderId, p_razorpay_payment_id: providerPaymentId });
      await markEvent(eventId, "processed");
      return json({ received: true }, 200, corsFor(req));
    }
    if (eventType === "payment.failed" && orderId) {
      const rows = await serviceRest(`payments?razorpay_order_id=eq.${encodeURIComponent(orderId)}&select=id`);
      const internal = Array.isArray(rows) ? rows[0] : null;
      if (internal) await serviceRpc("mark_razorpay_attempt_failed", { p_payment_id: internal.id, p_failure_code: String(payment?.error_code ?? "payment_failed"), p_failure_description: "Razorpay reports that the payment failed." });
      await markEvent(eventId, internal ? "processed" : "ignored", internal ? undefined : "No matching internal payment attempt.");
      return json({ received: true }, 200, corsFor(req));
    }
    // Other verified events are retained for refund and settlement reconciliation workflows.
    const knownEntityId = String(refund?.id ?? settlement?.id ?? "");
    await markEvent(eventId, "ignored", knownEntityId ? `${eventType} recorded for later reconciliation.` : `${eventType} recorded; no automated state transition is configured.`);
    return json({ received: true }, 200, corsFor(req));
  } catch {
    await markEvent(eventId, "failed", "Event processing failed; Razorpay may retry.").catch(() => undefined);
    return json({ error: "Webhook processing failed. Please retry delivery." }, 500, corsFor(req));
  }
});
