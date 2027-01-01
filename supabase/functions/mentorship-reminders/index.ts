import {
  constantTimeEqual,
  corsFor,
  env,
  json,
  secretApiKey,
  serviceRest,
  vaultSecretMatches,
} from "../_shared/cashfree.ts";
import { sendMentorshipReminderNotifications } from "../_shared/captureAlerts.ts";

async function isAuthorizedCronCall(req: Request): Promise<boolean> {
  const headerSecret = req.headers.get("x-echo-internal-secret") ?? "";
  const reminderSecret = env("MENTORSHIP_REMINDER_SECRET");
  const dispatchSecret = env("PUSH_DISPATCH_SECRET");
  if (reminderSecret && headerSecret && constantTimeEqual(headerSecret, reminderSecret)) {
    return true;
  }
  if (dispatchSecret && headerSecret && constantTimeEqual(headerSecret, dispatchSecret)) {
    return true;
  }
  if (headerSecret && await vaultSecretMatches("mentorship_reminder", headerSecret)) {
    return true;
  }
  const srvKey = secretApiKey();
  const auth = req.headers.get("Authorization") ?? "";
  const apiKey = req.headers.get("apikey") ?? "";
  if (srvKey && auth.startsWith("Bearer ") && constantTimeEqual(auth.slice(7).trim(), srvKey)) {
    return true;
  }
  if (srvKey && apiKey && constantTimeEqual(apiKey.trim(), srvKey)) {
    return true;
  }
  return false;
}

function getSessionStartMs(dateStr: string, timeStr: string): number | null {
  if (!dateStr) return null;
  const cleanTime = String(timeStr || "10:00:00").trim();
  const normalized = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime.slice(0, 8);
  const parsed = new Date(`${dateStr.slice(0, 10)}T${normalized}+05:30`).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsFor(req));

  if (!await isAuthorizedCronCall(req)) {
    return json({ error: "Server authorization required" }, 403, corsFor(req));
  }

  try {
    const body = await req.json().catch(() => ({}));
    const windowMinutes = Math.max(15, Math.min(Number(body?.window_minutes ?? 35) || 35, 120));
    const dryRun = Boolean(body?.dry_run);
    const nowMs = Date.now();

    const rows = await serviceRest(
      "mentorship_bookings?booking_status=in.(paid,confirmed)&payment_status=in.(free,success)&reminder_30m_sent_at=is.null&select=id,session_id,student_id,student_name,student_email,student_questions,google_meet_url",
    );
    const bookings = Array.isArray(rows) ? rows : [];

    let due = 0;
    let studentSent = 0;
    let mentorSent = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const booking of bookings) {
      if (!booking?.id || !booking?.session_id) continue;

      const sRows = await serviceRest(
        `mentorship_sessions?id=eq.${encodeURIComponent(String(booking.session_id))}&select=id,title,session_date,start_time,duration_minutes,time_zone,google_meet_url,guest_speaker_id,status`,
      );
      const session = Array.isArray(sRows) ? sRows[0] : null;
      if (!session || session.status === "cancelled") continue;

      const startMs = getSessionStartMs(String(session.session_date || ""), String(session.start_time || ""));
      if (!startMs) continue;

      const minutesUntilStart = (startMs - nowMs) / 60_000;
      if (minutesUntilStart <= 0 || minutesUntilStart > windowMinutes) continue;

      due += 1;
      if (dryRun) continue;

      let mentorName = "Mentor";
      let mentorEmail = "";
      if (session.guest_speaker_id) {
        const mRows = await serviceRest(
          `guest_speakers?id=eq.${encodeURIComponent(String(session.guest_speaker_id))}&select=full_name,mentor_email`,
        );
        const mentor = Array.isArray(mRows) ? mRows[0] : null;
        mentorName = String(mentor?.full_name || mentorName);
        mentorEmail = String(mentor?.mentor_email || "").trim();
      }

      const meetUrl = String(booking.google_meet_url || session.google_meet_url || "").trim();

      const result = await sendMentorshipReminderNotifications({
        bookingId: String(booking.id),
        sessionTitle: String(session.title || "ECHO SCRIBE Mentorship"),
        sessionDate: String(session.session_date || ""),
        startTime: String(session.start_time || ""),
        durationMinutes: Number(session.duration_minutes || 45),
        timeZone: String(session.time_zone || "Asia/Kolkata"),
        minutesUntilStart,
        meetUrl,
        studentId: String(booking.student_id || ""),
        studentName: booking.student_name || undefined,
        studentEmail: booking.student_email || undefined,
        studentQuestions: String(booking.student_questions || "").trim() || undefined,
        mentorName,
        mentorEmail,
      });

      if (result.studentSent) studentSent += 1;
      if (result.mentorSent) mentorSent += 1;
      if (result.skipped) skipped += 1;
      if (result.errors.length > 0) errors.push(...result.errors);

      // Mark sent once at least one recipient was delivered (or skipped when Brevo isn't configured)
      // so cron never spam-loops on the same booking.
      if ((result.studentSent || result.mentorSent || result.skipped || result.alreadyHandled) && result.errors.length === 0) {
        await serviceRest(`mentorship_bookings?id=eq.${encodeURIComponent(String(booking.id))}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({
            reminder_30m_sent_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => undefined);
      }
    }

    return json({
      ok: true,
      dry_run: dryRun,
      checked: bookings.length,
      due,
      student_sent: studentSent,
      mentor_sent: mentorSent,
      skipped,
      errors_count: errors.length,
    }, 200, corsFor(req));
  } catch (err) {
    return json({
      ok: false,
      error: err instanceof Error ? err.message : "Reminder job failed",
    }, 500, corsFor(req));
  }
});
