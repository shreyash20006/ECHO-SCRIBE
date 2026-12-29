import { serviceRest } from "./cashfree.ts";
import {
  buildEchoEmailHtml,
  claimNotificationKey,
  escapeHtml,
  formatInr,
  formatIstNow,
  getAdminAlertEmails,
  getWalletBalancePaise,
  lookupUserContact,
  sendBrevoEmail,
  updateNotificationLog,
} from "./echoMailer.ts";
import { isWhatsAppConfigured, sendWhatsAppTemplate } from "./whatsapp.ts";

export async function sendWalletTopupNotifications(params: {
  userId: string;
  toEmail?: string;
  toName?: string;
  toPhone?: string;
  addedPaise: number;
  updatedBalancePaise?: number | null;
  cfPaymentId: string;
  cashfreeOrderId: string;
  methodName: string;
  source: "verify" | "webhook";
}) {
  const contact = (!params.toEmail || !params.toName || !params.toPhone)
    ? await lookupUserContact(params.userId)
    : null;
  const toEmail = params.toEmail || contact?.email || "";
  const toName = params.toName || contact?.name || "Student";
  const toPhone = params.toPhone || contact?.phone || "";
  const updatedBalancePaise = params.updatedBalancePaise ?? (await getWalletBalancePaise(params.userId)) ?? params.addedPaise;

  const addedLabel = formatInr(params.addedPaise);
  const balanceLabel = formatInr(updatedBalancePaise);
  const emailKey = `wallet_topup:email:${params.cashfreeOrderId}`;

  if (toEmail && await claimNotificationKey(emailKey, "email", "wallet_topup", toEmail)) {
    const htmlContent = buildEchoEmailHtml({
      badge: "WALLET",
      eyebrow: "✓ PAYMENT VERIFIED",
      eyebrowColor: "#86EFAC",
      title: `${addedLabel} Added!`,
      greetingName: toName,
      introText: "your Cashfree top-up is confirmed and credited instantly to your Echo Wallet.",
      highlights: [
        { label: "Amount Added", value: `+${addedLabel}`, tone: "positive" },
        { label: "New Balance", value: balanceLabel, tone: "lime" },
      ],
      rows: [
        { label: "Date & Time", value: `${formatIstNow()} IST` },
        { label: "Payment Method", value: (params.methodName || "Cashfree").toUpperCase() },
        { label: "Cashfree Payment ID", value: params.cfPaymentId, mono: true },
        { label: "Order Reference", value: params.cashfreeOrderId, mono: true },
      ],
      ctaLabel: "Open Echo Wallet →",
      ctaUrl: "https://echoscribe.shop/app/wallet",
      footerNoteHtml:
        `Spend Echo Credits on <a href="https://echoscribe.shop/library/store" style="color:#B6F20D;text-decoration:none;font-weight:600;">Notes &amp; PYQ Store</a> &middot; <a href="https://echoscribe.shop/app/services" style="color:#B6F20D;text-decoration:none;font-weight:600;">Mini-Services</a> &middot; <a href="https://echoscribe.shop/app/refer" style="color:#B6F20D;text-decoration:none;font-weight:600;">Refer &amp; Earn ₹25</a>`,
      preheader: `${addedLabel} added to your Echo Wallet. Updated balance: ${balanceLabel}.`,
    });

    const res = await sendBrevoEmail({
      toEmail,
      toName,
      subject: `${addedLabel} Added to Your Echo Wallet — Balance ${balanceLabel}`,
      htmlContent,
      tags: ["wallet-topup", params.source],
    });
    await updateNotificationLog(
      emailKey,
      res.sent ? "sent" : res.skipped ? "skipped" : "failed",
      res.error,
    );
  }

  if (toPhone && isWhatsAppConfigured()) {
    const waKey = `wallet_topup:wa:${params.cashfreeOrderId}`;
    if (await claimNotificationKey(waKey, "whatsapp", "wallet_topup", toPhone)) {
      const wa = await sendWhatsAppTemplate({
        to: toPhone,
        templateName: "echo_wallet_topup",
        bodyParams: [toName, addedLabel, balanceLabel],
      });
      await updateNotificationLog(waKey, wa.sent ? "sent" : wa.skipped ? "skipped" : "failed", wa.error);
    }
  }
}

export async function sendMentorshipConfirmedNotifications(params: {
  bookingId: string;
  sessionId: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  studentPhone?: string;
  amountPaise: number;
  cfPaymentId: string;
  cashfreeOrderId: string;
  methodName: string;
  source: "verify" | "webhook";
}) {
  let sessionTitle = "ECHO CONNECT Mentorship Session";
  let sessionDate = "";
  let startTime = "";
  let durationMinutes = 60;
  let timeZone = "Asia/Kolkata";
  let meetUrl = "";
  let studentQuestions = "";
  let mentorEmail = "";
  let mentorName = "Mentor";

  try {
    const bookingRows = await serviceRest(
      `mentorship_bookings?id=eq.${encodeURIComponent(params.bookingId)}&select=google_meet_url,student_questions`,
    );
    const booking = Array.isArray(bookingRows) ? bookingRows[0] : null;
    meetUrl = String(booking?.google_meet_url || "").trim();
    studentQuestions = String(booking?.student_questions || "").trim();

    const sRows = await serviceRest(
      `mentorship_sessions?id=eq.${encodeURIComponent(params.sessionId)}&select=title,session_date,start_time,duration_minutes,time_zone,google_meet_url,guest_speaker_id`,
    );
    const s = Array.isArray(sRows) ? sRows[0] : null;
    if (s) {
      sessionTitle = String(s.title || sessionTitle);
      sessionDate = String(s.session_date || "");
      startTime = String(s.start_time || "").slice(0, 5);
      durationMinutes = Number(s.duration_minutes || 60);
      timeZone = String(s.time_zone || "Asia/Kolkata");
      if (!meetUrl) meetUrl = String(s.google_meet_url || "").trim();
      if (s.guest_speaker_id) {
        const mentorRows = await serviceRest(
          `guest_speakers?id=eq.${encodeURIComponent(String(s.guest_speaker_id))}&select=full_name,mentor_email`,
        );
        const mentor = Array.isArray(mentorRows) ? mentorRows[0] : null;
        mentorName = String(mentor?.full_name || mentorName);
        mentorEmail = String(mentor?.mentor_email || "").trim();
      }
    }
  } catch {
    // Fallback to safe defaults if session metadata read fails.
  }

  const contact = (!params.studentEmail || !params.studentName || !params.studentPhone)
    ? await lookupUserContact(params.studentId)
    : null;
  const studentEmail = params.studentEmail || contact?.email || "";
  const studentName = params.studentName || contact?.name || "Student";
  const studentPhone = params.studentPhone || contact?.phone || "";
  const amountLabel = formatInr(params.amountPaise);
  const scheduleLabel = sessionDate
    ? `${sessionDate}${startTime ? ` · ${startTime}` : ""} (${durationMinutes} min, ${timeZone})`
    : "Check your Mentorship dashboard for slot details";

  const studentEmailKey = `mentorship_confirmed:email:${params.bookingId}`;
  if (studentEmail && await claimNotificationKey(studentEmailKey, "email", "mentorship_confirmed", studentEmail)) {
    const meetCallout = meetUrl
      ? `<div style="background-color:#1F2B00;border:1px solid #5D8200;border-radius:14px;padding:14px 16px;">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#D7FF81;">YOUR GOOGLE MEET LINK</div>
          <div style="font-size:13px;font-weight:700;color:#B6F20D;margin-top:4px;word-break:break-all;">
            <a href="${escapeHtml(meetUrl)}" style="color:#B6F20D;text-decoration:underline;">${escapeHtml(meetUrl)}</a>
          </div>
          <div style="font-size:11.5px;color:#D7FF81;margin-top:5px;">Please keep this link private — it is strictly for your registered seat.</div>
        </div>`
      : `<div style="background-color:#261E09;border:1px solid #664C12;border-radius:14px;padding:14px 16px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#FDE68A;">MEETING LINK COMING SOON</div>
          <div style="font-size:12.5px;color:#FDE68A;margin-top:4px;">Your Google Meet link will appear inside your Mentorship Dashboard as soon as the host publishes it.</div>
        </div>`;

    const htmlContent = buildEchoEmailHtml({
      badge: "MENTORSHIP",
      eyebrow: "✓ SEAT CONFIRMED",
      eyebrowColor: "#86EFAC",
      title: sessionTitle,
      greetingName: studentName,
      introText: "your payment is verified and your mentorship seat is officially locked in!",
      highlights: [
        { label: "Amount Paid", value: amountLabel, tone: "positive" },
        { label: "Seat Status", value: "Confirmed", tone: "lime" },
      ],
      calloutHtml: meetCallout,
      rows: [
        { label: "Schedule", value: scheduleLabel },
        { label: "Payment Method", value: (params.methodName || "Cashfree").toUpperCase() },
        { label: "Cashfree Payment ID", value: params.cfPaymentId, mono: true },
        { label: "Booking ID", value: params.bookingId.slice(0, 8).toUpperCase(), mono: true },
        ...(studentQuestions ? [{ label: "Your questions", value: studentQuestions }] : []),
      ],
      ctaLabel: meetUrl ? "Join Google Meet / Dashboard →" : "Open My Mentorship Dashboard →",
      ctaUrl: meetUrl || "https://echoscribe.shop/app/mentorship",
      preheader: `Seat confirmed for ${sessionTitle}. ${meetUrl ? "Google Meet link inside!" : "View schedule inside."}`,
    });

    const res = await sendBrevoEmail({
      toEmail: studentEmail,
      toName: studentName,
      subject: `Seat Confirmed: ${sessionTitle} | ECHO SCRIBE`,
      htmlContent,
      tags: ["mentorship-confirmed", params.source],
    });
    await updateNotificationLog(studentEmailKey, res.sent ? "sent" : res.skipped ? "skipped" : "failed", res.error);
  }

  // Admin alert email
  for (const adminEmail of getAdminAlertEmails()) {
    const adminKey = `mentorship_confirmed:admin:${params.bookingId}:${adminEmail}`;
    if (await claimNotificationKey(adminKey, "email", "admin_mentorship_booking", adminEmail)) {
      const adminHtml = buildEchoEmailHtml({
        badge: "ADMIN ALERT",
        eyebrow: "NEW PAID SEAT",
        eyebrowColor: "#B6F20D",
        title: `${amountLabel} Mentorship Booking`,
        greetingName: "Admin",
        introText: "a student just completed payment for a live mentorship session.",
        rows: [
          { label: "Session", value: sessionTitle },
          { label: "Student", value: `${studentName} (${studentEmail || "no email"})` },
          { label: "Phone", value: studentPhone || "Not provided" },
          { label: "Amount Paid", value: amountLabel },
          { label: "Schedule", value: scheduleLabel },
          { label: "Cashfree Order", value: params.cashfreeOrderId, mono: true },
        ],
        ctaLabel: "Open Admin Mentorship →",
        ctaUrl: "https://echoscribe.shop/admin",
      });
      const res = await sendBrevoEmail({
        toEmail: adminEmail,
        toName: "ECHO Admin",
        subject: `[Admin] Paid Mentorship Seat: ${amountLabel} — ${sessionTitle}`,
        htmlContent: adminHtml,
        tags: ["admin-alert", "mentorship"],
      });
      await updateNotificationLog(adminKey, res.sent ? "sent" : res.skipped ? "skipped" : "failed", res.error);
    }
  }

  if (mentorEmail) {
    const mentorKey = `mentorship_confirmed:mentor:${params.bookingId}`;
    if (await claimNotificationKey(mentorKey, "email", "mentorship_mentor_confirmed", mentorEmail)) {
      const mentorHtml = buildEchoEmailHtml({
        badge: "MENTORSHIP",
        eyebrow: "NEW CONFIRMED SESSION",
        eyebrowColor: "#B6F20D",
        title: sessionTitle,
        greetingName: mentorName,
        introText: "a student booking is confirmed. Session details and the Google Meet link are below.",
        calloutHtml: meetUrl
          ? `<div style="background-color:#1F2B00;border:1px solid #5D8200;border-radius:14px;padding:14px 16px;">
              <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#D7FF81;">GOOGLE MEET LINK</div>
              <div style="font-size:13px;font-weight:700;color:#B6F20D;margin-top:4px;word-break:break-all;">
                <a href="${escapeHtml(meetUrl)}" style="color:#B6F20D;text-decoration:underline;">${escapeHtml(meetUrl)}</a>
              </div>
            </div>`
          : `<div style="background-color:#261E09;border:1px solid #664C12;border-radius:14px;padding:14px 16px;">
              <div style="font-size:12.5px;color:#FDE68A;">The Meet link is being prepared. Admin will share it if automatic generation is delayed.</div>
            </div>`,
        rows: [
          { label: "Student", value: studentName },
          { label: "Schedule", value: scheduleLabel },
          ...(studentQuestions ? [{ label: "Student questions", value: studentQuestions }] : []),
        ],
        ctaLabel: meetUrl ? "Join Google Meet →" : "Open ECHO SCRIBE →",
        ctaUrl: meetUrl || "https://echoscribe.shop/mentorship",
        preheader: `Confirmed mentorship session: ${sessionTitle}`,
      });
      const mentorRes = await sendBrevoEmail({
        toEmail: mentorEmail,
        toName: mentorName,
        subject: `Session Confirmed: ${sessionTitle} | ECHO SCRIBE`,
        htmlContent: mentorHtml,
        tags: ["mentorship-mentor-confirmed", params.source],
      });
      await updateNotificationLog(mentorKey, mentorRes.sent ? "sent" : mentorRes.skipped ? "skipped" : "failed", mentorRes.error);
    }
  }

  // Optional WhatsApp utility message
  if (studentPhone && isWhatsAppConfigured()) {
    const waKey = `mentorship_confirmed:wa:${params.bookingId}`;
    if (await claimNotificationKey(waKey, "whatsapp", "mentorship_confirmed", studentPhone)) {
      const wa = await sendWhatsAppTemplate({
        to: studentPhone,
        templateName: "echo_mentorship_confirmed",
        bodyParams: [studentName, sessionTitle, scheduleLabel, meetUrl || "https://echoscribe.shop/app/mentorship"],
      });
      await updateNotificationLog(waKey, wa.sent ? "sent" : wa.skipped ? "skipped" : "failed", wa.error);
    }
  }
}
