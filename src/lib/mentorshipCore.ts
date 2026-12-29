export interface GuestSpeaker {
  id: string;
  full_name: string;
  photo_url?: string;
  designation: string;
  organization: string;
  education?: string;
  university?: string;
  graduation_year?: number;
  years_of_experience: number;
  expertise_areas: string[];
  biography: string;
  linkedin_url: string;
  instagram_url?: string;
  website_url?: string;
  verification_status: 'pending' | 'verified' | 'archived';
  consent_recorded: boolean;
  consent_notes?: string;
  guest_fee_paise?: number;
  admin_notes?: string;
  mentor_email?: string;
  mentor_phone?: string;
  created_at?: string;
}

export type MentorshipSlotType = 'one_to_one' | 'group' | 'career' | 'exam' | 'research';

export interface MentorshipSlot {
  id: string;
  mentor_id: string;
  session_id?: string | null;
  slot_date: string;
  start_time: string;
  duration_minutes: number;
  session_type: MentorshipSlotType;
  title: string;
  price_paise: number;
  is_free: boolean;
  capacity: number;
  status: 'draft' | 'published' | 'cancelled';
  mentor_name?: string;
  mentor_designation?: string;
  mentor_organization?: string;
  mentor_photo_url?: string;
}

export interface MentorshipSession {
  id: string;
  title: string;
  slug: string;
  cover_image_url?: string;
  short_description: string;
  full_description: string;
  category: 'career' | 'tech' | 'academic' | 'design' | 'finance' | 'entrepreneurship' | 'general';
  target_audience?: string;
  language: string;
  difficulty_level: string;
  learning_outcomes: string[];
  prerequisites: string[];
  guest_speaker_id: string;
  session_date: string;
  start_time: string;
  duration_minutes: number;
  time_zone: string;
  max_seats: number;
  registration_deadline: string;
  is_free: boolean;
  price_paise: number;
  status: 'draft' | 'published' | 'rescheduled' | 'cancelled' | 'completed';
  meeting_platform?: string | null;
  google_calendar_event_id?: string;
  google_meet_url?: string; // Private
  google_meet_status?: string;
  external_provider?: string | null;
  external_booking_url?: string | null;
  external_booking_approved?: boolean;
  policy_id?: string;
  guest_speaker?: GuestSpeaker;
  created_at?: string;
  updated_at?: string;
}

export interface MentorshipBooking {
  id: string;
  session_id: string;
  student_id: string;
  student_name: string;
  student_email: string;
  student_phone?: string;
  booking_status: 'pending_payment' | 'payment_verification_pending' | 'paid' | 'confirmed' | 'cancelled' | 'failed' | 'refunded';
  payment_status: 'free' | 'pending' | 'success' | 'failed' | 'refunded';
  payment_reference?: string;
  amount_paise: number;
  policy_version_accepted: number;
  attended: boolean;
  certificate_issued: boolean;
  certificate_url?: string;
  slot_id?: string | null;
  student_questions?: string | null;
  session_type?: string | null;
  google_meet_url?: string | null;
  meet_status?: string | null;
  hold_expires_at?: string | null;
  created_at?: string;
  session?: MentorshipSession;
}

export const SESSION_TYPE_TO_SLOT: Record<string, MentorshipSlotType> = {
  'One-to-one': 'one_to_one',
  Group: 'group',
  'Career guidance': 'career',
  'Exam strategy': 'exam',
  'Research guidance': 'research',
};

export const SLOT_TYPE_LABELS: Record<MentorshipSlotType, string> = {
  one_to_one: '1:1 Session',
  group: 'Group',
  career: 'Career guidance',
  exam: 'Exam strategy',
  research: 'Research guidance',
};

export const SLOT_TYPE_TO_LABEL: Record<MentorshipSlotType, string> = {
  one_to_one: 'One-to-one',
  group: 'Group',
  career: 'Career guidance',
  exam: 'Exam strategy',
  research: 'Research guidance',
};

export function formatSlotDateIst(dateStr?: string | null): string {
  if (!dateStr) return 'Date TBD';
  const parsed = new Date(`${String(dateStr).slice(0, 10)}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return String(dateStr);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatSlotTimeIst(timeStr?: string | null): string {
  if (!timeStr) return 'Time TBD';
  const match = /^(\d{1,2}):(\d{2})/.exec(String(timeStr).trim());
  if (!match) return `${String(timeStr).slice(0, 5)} IST`;
  const hours = Number(match[1]);
  const minutes = match[2];
  if (!Number.isFinite(hours) || hours < 0 || hours > 23) return `${String(timeStr).slice(0, 5)} IST`;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${minutes} ${suffix} IST`;
}

export function getIstDateOffset(daysAhead = 1): string {
  const target = new Date(Date.now() + daysAhead * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const pick = (type: string) => parts.find(p => p.type === type)?.value || '01';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

export interface MentorshipAnalytics {
  total_guests: number;
  total_sessions: number;
  published_sessions: number;
  upcoming_sessions: number;
  total_bookings: number;
  confirmed_bookings: number;
  pending_payments: number;
  total_revenue_paise: number;
}

export function validateGuestSpeakerInput(input: Partial<GuestSpeaker>): { valid: boolean; error?: string } {
  if (!input.full_name || input.full_name.trim().length < 2) {
    return { valid: false, error: 'Full name is required (minimum 2 characters).' };
  }
  if (!input.designation || input.designation.trim().length < 2) {
    return { valid: false, error: 'Professional designation is required.' };
  }
  if (!input.organization || input.organization.trim().length < 2) {
    return { valid: false, error: 'Current organization is required.' };
  }
  if (!input.biography || input.biography.trim().length < 10) {
    return { valid: false, error: 'Professional biography is required (minimum 10 characters).' };
  }
  if (!input.linkedin_url || !/^https:\/\/(www\.)?linkedin\.com\/.+/i.test(input.linkedin_url.trim())) {
    return { valid: false, error: 'A valid LinkedIn profile URL (https://linkedin.com/in/...) is required.' };
  }
  if (!input.consent_recorded) {
    return { valid: false, error: 'Guest consent must be explicitly verified and recorded.' };
  }
  return { valid: true };
}

export function validateSessionInput(input: Partial<MentorshipSession>): { valid: boolean; error?: string } {
  if (!input.title || input.title.trim().length < 3) {
    return { valid: false, error: 'Session title is required.' };
  }
  if (!input.short_description || input.short_description.trim().length < 10) {
    return { valid: false, error: 'Short description is required.' };
  }
  if (!input.full_description || input.full_description.trim().length < 20) {
    return { valid: false, error: 'Full session description is required.' };
  }
  if (!input.guest_speaker_id) {
    return { valid: false, error: 'A guest speaker must be selected.' };
  }
  if (!input.session_date) {
    return { valid: false, error: 'Session date is required.' };
  }
  if (!input.start_time) {
    return { valid: false, error: 'Start time is required.' };
  }
  if (!input.max_seats || input.max_seats < 1) {
    return { valid: false, error: 'Maximum seats must be at least 1.' };
  }
  if (!input.is_free && (!input.price_paise || input.price_paise <= 0)) {
    return { valid: false, error: 'Price in INR is required for paid sessions.' };
  }
  return { valid: true };
}

export function formatMentorshipPrice(paise: number, isFree: boolean): string {
  if (isFree || paise <= 0) return 'FREE';
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(rupees);
}

export function exportMentorshipParticipantsCsv(bookings: MentorshipBooking[], sessionTitle: string): void {
  if (!bookings || bookings.length === 0) return;
  const headers = ['Booking ID', 'Student Name', 'Student Email', 'Student Phone', 'Booking Status', 'Payment Status', 'Amount (INR)', 'Payment Ref', 'Attended', 'Date Booked'];
  const rows = bookings.map(b => [
    b.id,
    `"${(b.student_name || '').replace(/"/g, '""')}"`,
    `"${(b.student_email || '').replace(/"/g, '""')}"`,
    `"${(b.student_phone || '').replace(/"/g, '""')}"`,
    b.booking_status,
    b.payment_status,
    (b.amount_paise / 100).toFixed(2),
    `"${(b.payment_reference || '').replace(/"/g, '""')}"`,
    b.attended ? 'Yes' : 'No',
    b.created_at ? new Date(b.created_at).toLocaleString('en-IN') : '',
  ]);

  const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Mentorship_Participants_${sessionTitle.replace(/[^a-zA-Z0-9]/g, '_')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Returns true when PostgREST / PostgreSQL reports that mentorship tables/views
 * have not yet been provisioned in the active database schema cache.
 */
export function isMissingMentorshipSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}
