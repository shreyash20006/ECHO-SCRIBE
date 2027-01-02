import {
  cashfreeConfig,
  cashfreeHeaders,
  constantTimeEqual,
  corsFor,
  hmacBase64,
  json,
  matchesCashfreePaymentAmount,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";
import {
  sendMentorshipConfirmedNotifications,
  sendWalletTopupNotifications,
} from "../_shared/captureAlerts.ts";
import { sendCashfreePaymentReceiptEmail } from "../_shared/transactionalEmail.ts";
import { fulfillMentorshipBooking } from "../_shared/googleMeet.ts";

async function sha256Hex(bytes: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function markEvent(eventId: string, status: "processed" | "ignored" | "failed", safeError?: string) {
  await serviceRest(`payment_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      processing_status: status,
      safe_error: safeError ?? null,
      processed_at: new Date().toISOString(),
      ...(status === "failed" ? { retry_count: 1 } : {}),
    }),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));

  const { webhookSecret } = cashfreeConfig();
  if (!webhookSecret) return json({ error: "Cashfree webhook is not configured" }, 503, corsFor(req));

  const signature = req.headers.get("x-webhook-signature") ?? "";
  const timestamp = req.headers.get("x-webhook-timestamp") ?? "";
  if (!signature || !timestamp || timestamp.length > 64) {
    return json({ error: "Invalid Cashfree webhook headers" }, 400, corsFor(req));
  }

  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.byteLength === 0 || raw.byteLength > 1_000_000) {
    return json({ error: "Invalid webhook body" }, 400, corsFor(req));
  }

  const rawText = new TextDecoder().decode(raw);
  const expectedSignature = await hmacBase64(webhookSecret, `${timestamp}${rawText}`);
  if (!constantTimeEqual(expectedSignature, signature)) {
    return json({ error: "Invalid Cashfree webhook signature" }, 401, corsFor(req));
  }

  let payload: any;
  try {
    payload = JSON.parse(rawText);
  } catch {
    return json({ error: "Invalid webhook JSON" }, 400, corsFor(req));
  }

  const eventType = String(payload?.type ?? "unknown").slice(0, 120);
  const orderEntity = payload?.data?.order ?? null;
  const paymentEntity = payload?.data?.payment ?? null;
  const refundEntity = payload?.data?.refund ?? null;
  const cashfreeOrderId = String(orderEntity?.order_id ?? "") || null;
  const cfPaymentId = paymentEntity?.cf_payment_id ? String(paymentEntity.cf_payment_id) : null;
  const payloadHash = await sha256Hex(raw);
  const eventId = `cf:${eventType}:${cfPaymentId || cashfreeOrderId || payloadHash.slice(0, 16)}:${timestamp}`.slice(0, 160);

  try {
    await serviceRest("payment_webhook_events?on_conflict=event_id", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({
        event_id: eventId,
        event_type: eventType,
        payment_gateway: "cashfree",
        cashfree_order_id: cashfreeOrderId,
        cf_payment_id: cfPaymentId,
        payload_sha256: payloadHash,
        processing_status: "received",
      }),
    });

    if (
      eventType === "PAYMENT_SUCCESS_WEBHOOK" &&
      paymentEntity?.payment_status === "SUCCESS" &&
      cashfreeOrderId &&
      cfPaymentId
    ) {
      const methodName = String(
        paymentEntity.payment_group || Object.keys(paymentEntity.payment_method || {})[0] || "cashfree",
      ).slice(0, 64);

      // 1) ECHO WALLET TOP-UP AUTO-CREDIT (backup when user closes browser mid-UPI)
      if (cashfreeOrderId.startsWith("MENTOR_")) {
        const { appId, secretKey, baseUrl } = cashfreeConfig();
        let orderStatus = "";
        if (appId && secretKey) {
          const ordRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(cashfreeOrderId)}`, {
            method: "GET",
            headers: cashfreeHeaders(appId, secretKey),
          }).catch(() => null);
          const ordJson = ordRes ? await ordRes.json().catch(() => null) : null;
          orderStatus = String(ordJson?.order_status || "").toUpperCase();
        }
        if (["EXPIRED", "TERMINATED", "CANCELLED"].includes(orderStatus)) {
          const mRows = await serviceRest(
            `mentorship_bookings?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&select=id`,
          ).catch(() => []);
          const mb = Array.isArray(mRows) ? mRows[0] : null;
          if (mb?.id) {
            await serviceRpc("release_mentorship_hold_server", {
              p_booking_id: mb.id,
              p_reason: `cashfree_order_${orderStatus.toLowerCase()}`,
            }).catch(() => undefined);
          }
          await markEvent(eventId, mb?.id ? "processed" : "ignored", `order_${orderStatus.toLowerCase()}`);
          return json({ received: true }, 200, corsFor(req));
        }
        await markEvent(eventId, "ignored", "Mentorship order still active; hold preserved.");
        return json({ received: true }, 200, corsFor(req));
      }

      if (cashfreeOrderId.startsWith("WALLET_")) {
        const wRows = await serviceRest(
          `echo_wallet_transactions?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&select=id,user_id,amount_paise,status`,
        );
        const txn = Array.isArray(wRows) ? wRows[0] : null;
        if (!txn?.id) {
          await markEvent(eventId, "ignored", "No matching wallet transaction found.");
          return json({ received: true }, 200, corsFor(req));
        }
        const amountCheck = matchesCashfreePaymentAmount(
          paymentEntity,
          Number(txn.amount_paise),
          "INR",
          orderEntity?.order_amount,
          payload?.data?.payment_offers,
        );
        if (!amountCheck.matched) {
          throw new Error("Wallet webhook amount or currency mismatch.");
        }
        const newlyCaptured = await serviceRpc("record_wallet_cashfree_capture", {
          p_txn_id: txn.id,
          p_cashfree_order_id: cashfreeOrderId,
          p_cf_payment_id: cfPaymentId,
          p_amount_paise: Number(txn.amount_paise),
          p_method: methodName,
        });
        await markEvent(eventId, "processed");
        if (newlyCaptured === true) {
          await sendWalletTopupNotifications({
            userId: String(txn.user_id),
            addedPaise: Number(txn.amount_paise),
            cfPaymentId,
            cashfreeOrderId,
            methodName,
            source: "webhook",
          }).catch(() => undefined);
        }
        return json({ received: true }, 200, corsFor(req));
      }

      // 2) MENTORSHIP BOOKING AUTO-CONFIRM + GOOGLE MEET EMAIL
      if (cashfreeOrderId.startsWith("MENTOR_")) {
        const mRows = await serviceRest(
          `mentorship_bookings?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&select=id,session_id,student_id,student_name,student_email,student_phone,amount_paise`,
        );
        const booking = Array.isArray(mRows) ? mRows[0] : null;
        if (!booking?.id) {
          await markEvent(eventId, "ignored", "No matching mentorship booking found.");
          return json({ received: true }, 200, corsFor(req));
        }
        const amountCheck = matchesCashfreePaymentAmount(
          paymentEntity,
          Number(booking.amount_paise),
          "INR",
          orderEntity?.order_amount,
          payload?.data?.payment_offers,
        );
        if (!amountCheck.matched) {
          throw new Error("Mentorship webhook amount or currency mismatch.");
        }
        const captureStatus = String(await serviceRpc("record_mentorship_cashfree_capture_v2", {
          p_booking_id: booking.id,
          p_cashfree_order_id: cashfreeOrderId,
          p_cf_payment_id: cfPaymentId,
          p_amount_paise: Number(booking.amount_paise),
          p_method: methodName,
        }));

        if (captureStatus === "slot_full_refund_needed" || captureStatus === "terminal_refund_needed") {
          const { appId, secretKey, baseUrl } = cashfreeConfig();
          const refundRef = `MREF_LATE_${cfPaymentId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24)}`;
          let refunded = false;
          if (appId && secretKey) {
            const cfRefundRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(cashfreeOrderId)}/refunds`, {
              method: "POST",
              headers: cashfreeHeaders(appId, secretKey),
              body: JSON.stringify({
                refund_amount: Number((Number(booking.amount_paise) / 100).toFixed(2)),
                refund_id: refundRef,
                refund_note: captureStatus === "slot_full_refund_needed"
                  ? "Auto-refund: mentorship slot filled before late payment capture"
                  : "Auto-refund: booking closed/cancelled before late payment capture",
              }),
            }).catch(() => null);
            refunded = Boolean(cfRefundRes?.ok);
          }
          await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify({
              payment_status: refunded ? "refunded" : "refund_pending",
              cf_payment_id: cfPaymentId,
              failure_reason: captureStatus,
              updated_at: new Date().toISOString(),
            }),
          }).catch(() => undefined);
          await markEvent(eventId, "processed", `${captureStatus}:${refunded ? "auto_refunded" : "refund_pending"}`);
          return json({ received: true }, 200, corsFor(req));
        }

        if (captureStatus === "mismatch") {
          await markEvent(eventId, "ignored", "Mentorship webhook booking/order mismatch.");
          return json({ received: true }, 200, corsFor(req));
        }

        await markEvent(eventId, "processed");
        await fulfillMentorshipBooking(String(booking.id)).catch(() => undefined);
        if (captureStatus === "captured") {
          await sendMentorshipConfirmedNotifications({
            bookingId: String(booking.id),
            sessionId: String(booking.session_id),
            studentId: String(booking.student_id),
            studentName: booking.student_name || undefined,
            studentEmail: booking.student_email || undefined,
            studentPhone: booking.student_phone || undefined,
            amountPaise: Number(booking.amount_paise),
            cfPaymentId,
            cashfreeOrderId,
            methodName,
            source: "webhook",
          }).catch(() => undefined);
        }
        return json({ received: true }, 200, corsFor(req));
      }

      // 3) REGULAR MANUAL / ASSIGNMENT ORDERS
      const rows = await serviceRest(
        `payments?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&select=id,cashfree_order_id,amount_paise,currency`,
      );
      const internal = Array.isArray(rows) ? rows[0] : null;
      if (!internal) {
        await markEvent(eventId, "ignored", "No matching internal payment attempt.");
        return json({ received: true }, 200, corsFor(req));
      }

      const webhookCurrency = String(paymentEntity.payment_currency ?? orderEntity?.order_currency ?? "INR").toUpperCase();
      const amountCheck = matchesCashfreePaymentAmount(
        paymentEntity,
        Number(internal.amount_paise),
        String(internal.currency),
        orderEntity?.order_amount,
        payload?.data?.payment_offers,
      );
      if (!amountCheck.matched) {
        throw new Error("Provider payment amount or currency did not match internal attempt.");
      }

      const capturedNow = await serviceRpc("record_cashfree_capture", {
        p_payment_id: internal.id,
        p_cashfree_order_id: cashfreeOrderId,
        p_cf_payment_id: cfPaymentId,
        p_amount_paise: Number(internal.amount_paise),
        p_currency: webhookCurrency,
        p_method: methodName,
        p_source: "webhook",
      });
      await markEvent(eventId, "processed");
      if (capturedNow === true) {
        await sendCashfreePaymentReceiptEmail({
          paymentId: String(internal.id),
          cfPaymentId,
          cashfreeOrderId,
          methodName,
          source: "webhook",
        }).catch(() => undefined);
      }
      return json({ received: true }, 200, corsFor(req));
    }

    if ((eventType === "PAYMENT_FAILED_WEBHOOK" || eventType === "PAYMENT_USER_DROPPED_WEBHOOK") && cashfreeOrderId) {
      if (cashfreeOrderId.startsWith("MENTOR_")) {
        const { appId, secretKey, baseUrl } = cashfreeConfig();
        let orderStatus = "";
        if (appId && secretKey) {
          const ordRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(cashfreeOrderId)}`, {
            method: "GET",
            headers: cashfreeHeaders(appId, secretKey),
          }).catch(() => null);
          const ordJson = ordRes ? await ordRes.json().catch(() => null) : null;
          orderStatus = String(ordJson?.order_status || "").toUpperCase();
        }
        if (["EXPIRED", "TERMINATED", "CANCELLED"].includes(orderStatus)) {
          const mRows = await serviceRest(
            `mentorship_bookings?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&select=id`,
          ).catch(() => []);
          const mb = Array.isArray(mRows) ? mRows[0] : null;
          if (mb?.id) {
            await serviceRpc("release_mentorship_hold_server", {
              p_booking_id: mb.id,
              p_reason: `cashfree_order_${orderStatus.toLowerCase()}`,
            }).catch(() => undefined);
          }
          await markEvent(eventId, mb?.id ? "processed" : "ignored", `order_${orderStatus.toLowerCase()}`);
          return json({ received: true }, 200, corsFor(req));
        }
        await markEvent(eventId, "ignored", "Mentorship order still active; hold preserved.");
        return json({ received: true }, 200, corsFor(req));
      }

      if (cashfreeOrderId.startsWith("WALLET_")) {
        const wRows = await serviceRest(
          `echo_wallet_transactions?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&status=eq.pending&select=id`,
        );
        const txn = Array.isArray(wRows) ? wRows[0] : null;
        if (txn?.id) {
          await serviceRest(`echo_wallet_transactions?id=eq.${encodeURIComponent(txn.id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify({ status: "failed" }),
          });
        }
        await markEvent(eventId, txn?.id ? "processed" : "ignored", txn?.id ? undefined : "No matching pending wallet txn.");
        return json({ received: true }, 200, corsFor(req));
      }

      const rows = await serviceRest(`payments?cashfree_order_id=eq.${encodeURIComponent(cashfreeOrderId)}&select=id`);
      const internal = Array.isArray(rows) ? rows[0] : null;
      if (internal) {
        await serviceRpc("mark_cashfree_attempt_failed", {
          p_payment_id: internal.id,
          p_failure_code: String(paymentEntity?.payment_status || eventType).toLowerCase().slice(0, 120),
          p_failure_description: String(paymentEntity?.payment_message || "Cashfree reports that the payment failed.").slice(0, 500),
        });
      }
      await markEvent(eventId, internal ? "processed" : "ignored", internal ? undefined : "No matching internal payment attempt.");
      return json({ received: true }, 200, corsFor(req));
    }

    const knownRef = String(refundEntity?.cf_refund_id ?? refundEntity?.refund_id ?? "");
    await markEvent(
      eventId,
      "ignored",
      knownRef ? `${eventType} recorded for reconciliation.` : `${eventType} recorded; no state change required.`,
    );
    return json({ received: true }, 200, corsFor(req));
  } catch {
    await markEvent(eventId, "failed", "Webhook processing failed; Cashfree may retry.").catch(() => undefined);
    return json({ error: "Webhook processing failed. Please retry delivery." }, 500, corsFor(req));
  }
});
