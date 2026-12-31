import {
  allowedOrigin,
  cashfreeConfig,
  cashfreeHeaders,
  corsFor,
  env,
  json,
  cashfreePaymentsAreTerminalFailure,
  matchesCashfreePaymentAmount,
  normalizeCashfreePhone,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";
import { sendMentorshipConfirmedNotifications } from "../_shared/captureAlerts.ts";
import { fulfillMentorshipBooking } from "../_shared/googleMeet.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const { appId, secretKey, environment, baseUrl } = cashfreeConfig();
    if (!appId || !secretKey) {
      return json({ error: "Cashfree is not configured yet. Please contact ECHO SCRIBE support." }, 503, corsFor(req));
    }

    const body = await req.json().catch(() => null);
    const action = String(body?.action ?? "create_order").trim();
    const bookingId = String(body?.booking_id ?? "").trim();

    if (!UUID_RE.test(bookingId)) {
      return json({ error: "Invalid mentorship booking reference." }, 400, corsFor(req));
    }

    const rows = await serviceRest(
      `mentorship_bookings?id=eq.${encodeURIComponent(bookingId)}&student_id=eq.${encodeURIComponent(user.id)}&select=id,session_id,student_name,student_email,student_phone,booking_status,payment_status,amount_paise,cashfree_order_id,cashfree_payment_session_id,cf_payment_id,payment_method,paid_at`,
    );
    const booking = Array.isArray(rows) ? rows[0] : null;
    if (!booking?.id) {
      return json({ error: "Mentorship booking not found." }, 404, corsFor(req));
    }

    // ACTION 1: CREATE OR REUSE CASHFREE ORDER
    if (action === "create_order") {
      if (booking.booking_status === "confirmed" && booking.payment_status === "success") {
        return json({ status: "captured", message: "This seat is already paid and confirmed." }, 200, corsFor(req));
      }
      if (!["pending_payment", "payment_verification_pending"].includes(String(booking.booking_status || ""))) {
        return json({ error: "This booking is not eligible for online payment." }, 409, corsFor(req));
      }
      const amountPaise = Number(booking.amount_paise || 0);
      if (!Number.isSafeInteger(amountPaise) || amountPaise < 100) {
        return json({ error: "Invalid booking payment amount." }, 409, corsFor(req));
      }

      if (booking.cashfree_order_id && booking.cashfree_payment_session_id) {
        const existingRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(String(booking.cashfree_order_id))}`, {
          method: "GET",
          headers: cashfreeHeaders(appId, secretKey),
        }).catch(() => null);
        const existingOrder = existingRes ? await existingRes.json().catch(() => null) : null;
        const existingStatus = String(existingOrder?.order_status || "").toUpperCase();
        if (existingStatus === "PAID") {
          return json({ status: "verification_pending", message: "Cashfree already reports this seat as paid. Verify the payment." }, 202, corsFor(req));
        }
        if (existingStatus === "ACTIVE" || !existingStatus) {
          return json(
            {
              booking_id: booking.id,
              cashfree_order_id: booking.cashfree_order_id,
              payment_session_id: booking.cashfree_payment_session_id,
              environment,
              amount_paise: amountPaise,
              currency: "INR",
            },
            200,
            corsFor(req),
          );
        }
      }

      const supabaseUrl = env("SUPABASE_URL");
      const merchantOrderId = `MENTOR_${String(booking.id).replace(/-/g, "").slice(0, 12).toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;
      const amountRupees = Number((amountPaise / 100).toFixed(2));
      const customerName = String(booking.student_name || user?.user_metadata?.full_name || "ECHO Student").trim().slice(0, 100);
      const customerEmail = String(booking.student_email || user.email || "student@echoscribe.shop").trim();
      const customerPhone = normalizeCashfreePhone(booking.student_phone || user?.phone || "");

      const response = await fetch(`${baseUrl}/orders`, {
        method: "POST",
        headers: cashfreeHeaders(appId, secretKey),
        body: JSON.stringify({
          order_id: merchantOrderId,
          order_amount: amountRupees,
          order_currency: "INR",
          customer_details: {
            customer_id: user.id,
            customer_name: customerName || "ECHO Student",
            customer_email: customerEmail,
            customer_phone: customerPhone,
          },
          order_meta: {
            return_url: `https://echoscribe.shop/mentorship?cf_booking=${encodeURIComponent(booking.id)}&cf_order=${encodeURIComponent(merchantOrderId)}`,
            ...(supabaseUrl ? { notify_url: `${supabaseUrl}/functions/v1/cashfree-webhook` } : {}),
          },
          order_note: `ECHO SCRIBE Mentorship Seat (${String(booking.id).slice(0, 8)})`,
          order_tags: {
            echo_mentorship_booking_id: String(booking.id),
            echo_session_id: String(booking.session_id || ""),
          },
        }),
      });

      const provider = await response.json().catch(() => null);
      if (!response.ok || !provider?.order_id || !provider?.payment_session_id) {
        return json({ error: "Unable to start Cashfree checkout. Please retry in a moment." }, 502, corsFor(req));
      }

      const attached = await serviceRpc("attach_mentorship_cashfree_order", {
        p_booking_id: booking.id,
        p_cashfree_order_id: String(provider.order_id),
        p_payment_session_id: String(provider.payment_session_id),
      });
      if (attached !== true) {
        return json({ error: "Could not attach the Cashfree checkout to this booking. Refresh and retry." }, 409, corsFor(req));
      }

      return json(
        {
          booking_id: booking.id,
          cashfree_order_id: String(provider.order_id),
          payment_session_id: String(provider.payment_session_id),
          environment,
          amount_paise: amountPaise,
          currency: "INR",
        },
        200,
        corsFor(req),
      );
    }

    // ACTION 2: VERIFY PAYMENT DIRECTLY WITH CASHFREE & UNLOCK SEAT
    if (action === "verify_payment") {
      if (booking.booking_status === "confirmed" && booking.payment_status === "success") {
        return json(
          {
            status: "captured",
            message: "Payment verified! Your meeting link is now unlocked.",
            cf_payment_id: booking.cf_payment_id ?? null,
            cashfree_order_id: booking.cashfree_order_id ?? null,
            payment_method: booking.payment_method ?? "cashfree",
          },
          200,
          corsFor(req),
        );
      }

      const cashfreeOrderId = String(body?.cashfree_order_id || booking.cashfree_order_id || "").trim();
      if (!cashfreeOrderId || cashfreeOrderId !== String(booking.cashfree_order_id || "")) {
        return json({ error: "Cashfree order reference not found or mismatched." }, 400, corsFor(req));
      }

      const response = await fetch(`${baseUrl}/orders/${encodeURIComponent(cashfreeOrderId)}/payments`, {
        method: "GET",
        headers: cashfreeHeaders(appId, secretKey),
      });
      const providerPayments = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(providerPayments)) {
        return json(
          { status: "verification_pending", message: "Payment confirmation is still syncing with Cashfree. Click Verify again in a moment." },
          202,
          corsFor(req),
        );
      }

      const expectedPaise = Number(booking.amount_paise || 0);
      const successPayment = providerPayments.find(
        (p: any) =>
          p?.payment_status === "SUCCESS" &&
          matchesCashfreePaymentAmount(p, expectedPaise, "INR").matched,
      );

      if (successPayment?.cf_payment_id) {
        const methodName = String(
          successPayment.payment_group || Object.keys(successPayment.payment_method || {})[0] || "cashfree",
        ).slice(0, 64);

        const newlyCaptured = await serviceRpc("record_mentorship_cashfree_capture", {
          p_booking_id: booking.id,
          p_cashfree_order_id: cashfreeOrderId,
          p_cf_payment_id: String(successPayment.cf_payment_id),
          p_amount_paise: expectedPaise,
          p_method: methodName,
        });

        await fulfillMentorshipBooking(String(booking.id)).catch(() => undefined);
        if (newlyCaptured === true) {
          await sendMentorshipConfirmedNotifications({
            bookingId: String(booking.id),
            sessionId: String(booking.session_id),
            studentId: String(user.id),
            studentName: booking.student_name || undefined,
            studentEmail: booking.student_email || user.email || undefined,
            studentPhone: booking.student_phone || user?.phone || undefined,
            amountPaise: expectedPaise,
            cfPaymentId: String(successPayment.cf_payment_id),
            cashfreeOrderId,
            methodName,
            source: "verify",
          }).catch(() => {});
        }

        return json(
          {
            status: "captured",
            message: "Payment verified! Your meeting link is now unlocked and emailed to you.",
            cf_payment_id: String(successPayment.cf_payment_id),
            cashfree_order_id: cashfreeOrderId,
            payment_method: methodName,
          },
          200,
          corsFor(req),
        );
      }

      const orderRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(cashfreeOrderId)}`, {
        method: "GET",
        headers: cashfreeHeaders(appId, secretKey),
      }).catch(() => null);
      const cfOrder = orderRes ? await orderRes.json().catch(() => null) : null;
      if (cashfreePaymentsAreTerminalFailure(providerPayments, cfOrder?.order_status)) {
        return json(
          { status: "failed", message: "Payment failed or was cancelled. You can tap Pay Now to retry." },
          200,
          corsFor(req),
        );
      }

      return json(
        { status: "verification_pending", message: "Payment is awaiting Cashfree confirmation. Click Verify again shortly." },
        202,
        corsFor(req),
      );
    }

    return json({ error: "Unsupported action." }, 400, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to process Cashfree mentorship payment." }, 500, corsFor(req));
  }
});
