import {
  allowedOrigin,
  corsFor,
  json,
  requireUser,
  serviceRest,
  serviceRpc,
} from "../_shared/cashfree.ts";
import { sendMentorshipConfirmedNotifications } from "../_shared/captureAlerts.ts";
import { fulfillMentorshipBooking } from "../_shared/googleMeet.ts";

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function isAdminUser(userId: string) {
  const isAdmin = await serviceRpc("finance_actor_is_admin", { p_actor_id: userId }).catch(() => false);
  return isAdmin === true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));
  if (req.headers.get("Origin") && !allowedOrigin(req.headers.get("Origin"))) {
    return json({ error: "Origin not allowed" }, 403, corsFor(req));
  }

  try {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    const bookingId = String(body?.booking_id ?? "").trim();
    const action = String(body?.action ?? "fulfill").trim();
    if (!UUID_RE.test(bookingId)) {
      return json({ error: "Invalid mentorship booking reference." }, 400, corsFor(req));
    }

    const rows = await serviceRest(
      `mentorship_bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,session_id,student_id,student_name,student_email,student_phone,booking_status,payment_status,amount_paise,cf_payment_id,cashfree_order_id,payment_method,payment_reference`,
    );
    const booking = Array.isArray(rows) ? rows[0] : null;
    if (!booking?.id) {
      return json({ error: "Mentorship booking not found." }, 404, corsFor(req));
    }

    const admin = await isAdminUser(user.id);
    if (booking.student_id !== user.id && !admin) {
      return json({ error: "You cannot fulfill this booking." }, 403, corsFor(req));
    }
    if (!["success", "free"].includes(String(booking.payment_status || "")) && action !== "regenerate") {
      return json({ error: "Payment is not verified for this booking." }, 409, corsFor(req));
    }
    if (action === "regenerate" && !admin) {
      return json({ error: "Administrator access required." }, 403, corsFor(req));
    }

    const meet = await fulfillMentorshipBooking(bookingId);
    if (action !== "regenerate") {
      await sendMentorshipConfirmedNotifications({
        bookingId: String(booking.id),
        sessionId: String(booking.session_id),
        studentId: String(booking.student_id),
        studentName: booking.student_name || undefined,
        studentEmail: booking.student_email || undefined,
        studentPhone: booking.student_phone || undefined,
        amountPaise: Number(booking.amount_paise || 0),
        cfPaymentId: String(booking.cf_payment_id || booking.payment_reference || "wallet"),
        cashfreeOrderId: String(booking.cashfree_order_id || booking.payment_reference || "wallet"),
        methodName: String(booking.payment_method || "echo_wallet"),
        source: "verify",
      }).catch(() => undefined);
    }

    return json({
      status: meet.status === "ready" ? "confirmed" : "confirmed_meet_pending",
      meet_url: meet.meetUrl || null,
      meet_status: meet.status,
      message: meet.meetUrl
        ? "Booking confirmed. Your Google Meet link is ready."
        : "Booking confirmed. The Meet link is pending and admin has been flagged.",
    }, 200, corsFor(req));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Authentication required") {
      return json({ error: "Session expired. Please sign in again." }, 401, corsFor(req));
    }
    return json({ error: "Unable to fulfill this mentorship booking." }, 500, corsFor(req));
  }
});
