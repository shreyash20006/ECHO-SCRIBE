import { env, serviceRest, serviceRpc } from "./cashfree.ts";

type MeetResult = {
  meetUrl: string;
  eventId: string;
  status: "ready" | "failed";
  error?: string;
};

function googleSecret(primary: string, fallback: string) {
  return env(primary) || env(fallback);
}

function googleClientId() {
  return googleSecret("GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CLIENT_ID");
}

function googleClientSecret() {
  return googleSecret("GOOGLE_CALENDAR_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET");
}

function googleRefreshToken() {
  return googleSecret("GOOGLE_CALENDAR_REFRESH_TOKEN", "GOOGLE_REFRESH_TOKEN");
}

function googleConfigured() {
  return Boolean(googleClientId() && googleClientSecret() && googleRefreshToken());
}

async function googleAccessToken(): Promise<string> {
  const body = new URLSearchParams({
    client_id: googleClientId(),
    client_secret: googleClientSecret(),
    refresh_token: googleRefreshToken(),
    grant_type: "refresh_token",
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = await response.json().catch(() => null);
  const token = String(payload?.access_token || "").trim();
  if (!response.ok || !token) {
    throw new Error("Google Calendar token refresh failed");
  }
  return token;
}

function istDateTime(date: string, time: string) {
  const cleanTime = String(time || "10:00:00").slice(0, 8);
  return `${date}T${cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime}`;
}

function addMinutes(date: string, time: string, minutes: number) {
  const start = new Date(`${istDateTime(date, time)}+05:30`);
  const end = new Date(start.getTime() + Math.max(15, minutes) * 60_000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(end);
  const pick = (type: string) => parts.find(part => part.type === type)?.value || "00";
  return `${pick("year")}-${pick("month")}-${pick("day")}T${pick("hour")}:${pick("minute")}:${pick("second")}`;
}

export async function createMentorshipMeetEvent(params: {
  bookingId: string;
  title: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  studentEmail?: string;
  mentorEmail?: string;
  questions?: string;
}): Promise<MeetResult> {
  if (!googleConfigured()) {
    return { meetUrl: "", eventId: "", status: "failed", error: "Google Calendar secrets are not configured" };
  }

  try {
    const token = await googleAccessToken();
    const calendarId = encodeURIComponent(env("GOOGLE_CALENDAR_ID") || "primary");
    const attendees = [params.studentEmail, params.mentorEmail]
      .map(email => String(email || "").trim())
      .filter(email => email.includes("@"))
      .map(email => ({ email }));

    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?conferenceDataVersion=1&sendUpdates=all`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          summary: params.title,
          description: params.questions
            ? `ECHO SCRIBE mentorship session.\n\nStudent questions:\n${params.questions}`
            : "ECHO SCRIBE mentorship session.",
          start: { dateTime: istDateTime(params.date, params.startTime), timeZone: "Asia/Kolkata" },
          end: {
            dateTime: addMinutes(params.date, params.startTime, params.durationMinutes),
            timeZone: "Asia/Kolkata",
          },
          attendees,
          conferenceData: {
            createRequest: {
              requestId: `echo-mentor-${params.bookingId}`,
              conferenceSolutionKey: { type: "hangoutsMeet" },
            },
          },
        }),
      },
    );
    const payload = await response.json().catch(() => null);
    const meetUrl = String(payload?.hangoutLink || payload?.conferenceData?.entryPoints?.[0]?.uri || "").trim();
    const eventId = String(payload?.id || "").trim();
    if (!response.ok || !meetUrl) {
      return {
        meetUrl: "",
        eventId,
        status: "failed",
        error: "Google Calendar did not return a Meet link",
      };
    }
    return { meetUrl, eventId, status: "ready" };
  } catch (error) {
    return {
      meetUrl: "",
      eventId: "",
      status: "failed",
      error: error instanceof Error ? error.message : "Google Meet generation failed",
    };
  }
}

export async function fulfillMentorshipBooking(bookingId: string): Promise<MeetResult> {
  const rows = await serviceRest(
    `mentorship_bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,session_id,student_email,student_questions,google_meet_url,google_calendar_event_id,meet_status,booking_status,payment_status`,
  );
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (!booking?.id) {
    return { meetUrl: "", eventId: "", status: "failed", error: "Booking not found" };
  }
  if (booking.google_meet_url && booking.meet_status === "ready") {
    return {
      meetUrl: String(booking.google_meet_url),
      eventId: String(booking.google_calendar_event_id || ""),
      status: "ready",
    };
  }

  const sessionRows = await serviceRest(
    `mentorship_sessions?id=eq.${encodeURIComponent(String(booking.session_id))}&select=id,title,session_date,start_time,duration_minutes,guest_speaker_id,google_meet_url`,
  );
  const session = Array.isArray(sessionRows) ? sessionRows[0] : null;
  let mentorEmail = "";
  if (session?.guest_speaker_id) {
    const mentorRows = await serviceRest(
      `guest_speakers?id=eq.${encodeURIComponent(String(session.guest_speaker_id))}&select=mentor_email,full_name`,
    );
    mentorEmail = String((Array.isArray(mentorRows) ? mentorRows[0]?.mentor_email : "") || "").trim();
  }

  const created = await createMentorshipMeetEvent({
    bookingId,
    title: String(session?.title || "ECHO SCRIBE Mentorship"),
    date: String(session?.session_date || ""),
    startTime: String(session?.start_time || "10:00:00"),
    durationMinutes: Number(session?.duration_minutes || 45),
    studentEmail: String(booking.student_email || ""),
    mentorEmail,
    questions: String(booking.student_questions || ""),
  });

  const fallbackMeet = created.meetUrl || String(session?.google_meet_url || "").trim();
  await serviceRpc("mark_mentorship_booking_meet", {
    p_booking_id: bookingId,
    p_meet_url: fallbackMeet,
    p_event_id: created.eventId,
    p_meet_status: created.status === "ready" ? "ready" : fallbackMeet ? "manual" : "failed",
    p_meet_error: created.status === "ready" ? null : created.error || "Meet generation failed",
  });

  return {
    meetUrl: fallbackMeet,
    eventId: created.eventId,
    status: fallbackMeet ? "ready" : "failed",
    error: created.error,
  };
}
