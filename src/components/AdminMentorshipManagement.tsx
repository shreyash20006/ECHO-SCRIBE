import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle,
  Download,
  ExternalLink,
  ImagePlus,
  IndianRupee,
  Linkedin,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AdminRefundModal, type RefundModalTarget } from './AdminRefundModal';
import {
  SLOT_TYPE_LABELS,
  exportMentorshipParticipantsCsv,
  formatMentorshipPrice,
  formatSlotDateIst,
  formatSlotTimeIst,
  getIstDateOffset,
  isMissingMentorshipSchemaError,
  validateGuestSpeakerInput,
  validateSessionInput,
  type GuestSpeaker,
  type MentorshipAnalytics,
  type MentorshipBooking,
  type MentorshipSession,
  type MentorshipSlot,
  type MentorshipSlotType,
} from '../lib/mentorshipCore';

const SLOT_TYPE_DEFAULT_TITLES: Record<MentorshipSlotType, string> = {
  one_to_one: '1:1 Mentorship Call',
  group: 'Group Mentorship Session',
  career: 'Career Guidance 1:1',
  exam: 'Exam Strategy Session',
  research: 'Research Guidance 1:1',
};

const QUICK_TIMES = ['11:00', '14:00', '17:00', '18:00', '19:00', '20:00'];
const QUICK_DURATIONS = [30, 45, 60, 90];
const QUICK_PRICES = [99, 199, 299, 499, 999];

export function AdminMentorshipManagement({ onMessage }: { onMessage: (msg: string) => void }) {
  const [tab, setTab] = useState<'slots' | 'sessions' | 'speakers' | 'bookings'>('slots');
  const [speakers, setSpeakers] = useState<GuestSpeaker[]>([]);
  const [sessions, setSessions] = useState<MentorshipSession[]>([]);
  const [bookings, setBookings] = useState<MentorshipBooking[]>([]);
  const [analytics, setAnalytics] = useState<MentorshipAnalytics | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [refundTarget, setRefundTarget] = useState<RefundModalTarget | null>(null);
  const [speakerFormError, setSpeakerFormError] = useState('');
  const [sessionFormError, setSessionFormError] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingSpeakerPhoto, setUploadingSpeakerPhoto] = useState(false);
  const [schemaUnprovisioned, setSchemaUnprovisioned] = useState(false);
  const [slots, setSlots] = useState<MentorshipSlot[]>([]);
  const [slotsError, setSlotsError] = useState('');
  const [editingSlot, setEditingSlot] = useState<MentorshipSlot | null>(null);
  const [slotMentorId, setSlotMentorId] = useState('');
  const [slotDate, setSlotDate] = useState(() => getIstDateOffset(1));
  const [slotTime, setSlotTime] = useState('18:00');
  const [slotDuration, setSlotDuration] = useState(45);
  const [slotType, setSlotType] = useState<MentorshipSlotType>('one_to_one');
  const [slotTitle, setSlotTitle] = useState('1:1 Mentorship Call');
  const [slotIsFree, setSlotIsFree] = useState(false);
  const [slotPrice, setSlotPrice] = useState(499);
  const [slotCapacity, setSlotCapacity] = useState(1);
  const [slotFormError, setSlotFormError] = useState('');
  const [slotBusy, setSlotBusy] = useState(false);
  const [slotFilter, setSlotFilter] = useState<'all' | 'published' | 'draft' | 'cancelled'>('all');
  const [meetDrafts, setMeetDrafts] = useState<Record<string, string>>({});

  // Speaker Modal / Form State
  const [showSpeakerForm, setShowSpeakerForm] = useState(false);
  const [editingSpeaker, setEditingSpeaker] = useState<GuestSpeaker | null>(null);
  const [speakerForm, setSpeakerForm] = useState<Partial<GuestSpeaker>>({
    full_name: '',
    designation: '',
    organization: '',
    education: '',
    university: '',
    years_of_experience: 3,
    expertise_areas: [],
    biography: '',
    linkedin_url: '',
    instagram_url: '',
    website_url: '',
    consent_recorded: true,
    consent_notes: 'Consent provided via direct email communication.',
    guest_fee_paise: 0,
    admin_notes: '',
  });

  // Session Modal / Form State
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [editingSession, setEditingSession] = useState<MentorshipSession | null>(null);
  const [sessionForm, setSessionForm] = useState<Partial<MentorshipSession>>({
    title: '',
    slug: '',
    cover_image_url: '',
    short_description: '',
    full_description: '',
    category: 'career',
    target_audience: 'Students and early-career professionals',
    language: 'English',
    difficulty_level: 'All Levels',
    learning_outcomes: [],
    prerequisites: [],
    guest_speaker_id: '',
    session_date: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
    start_time: '18:00',
    duration_minutes: 60,
    time_zone: 'Asia/Kolkata',
    max_seats: 50,
    registration_deadline: new Date(Date.now() + 86400000 * 2).toISOString(),
    is_free: true,
    price_paise: 0,
    status: 'draft',
    meeting_platform: 'Google Meet',
    google_meet_url: '',
    external_provider: '',
    external_booking_url: '',
    external_booking_approved: false,
  });

  const loadAllData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setLoadError('');

    try {
      const [spRes, ssRes, bkRes, anRes, slotRes] = await Promise.all([
        supabase.from('guest_speakers').select('*').order('created_at', { ascending: false }),
        supabase.from('mentorship_sessions').select('*, guest_speaker:guest_speakers(*)').order('created_at', { ascending: false }),
        supabase.from('mentorship_bookings').select('*, session:mentorship_sessions(*)').order('created_at', { ascending: false }),
        supabase.rpc('admin_mentorship_analytics'),
        supabase.from('mentorship_slots').select('*').order('slot_date', { ascending: true }),
      ]);
      if (slotRes.error) {
        if (isMissingMentorshipSchemaError(slotRes.error)) {
          setSlotsError('Slots table not provisioned yet. Run 20261229143000_mentorship_paid_slot_booking.sql in Supabase SQL Editor.');
        } else {
          setSlotsError(`Could not load slots: ${slotRes.error.message}`);
        }
      } else {
        setSlotsError('');
        setSlots((slotRes.data ?? []) as MentorshipSlot[]);
      }

      const firstErr = spRes.error || ssRes.error || bkRes.error;
      if (firstErr) {
        if (isMissingMentorshipSchemaError(firstErr)) {
          setSchemaUnprovisioned(true);
          setSpeakers([]);
          setSessions([]);
          setBookings([]);
          setAnalytics(null);
          return;
        }
        throw firstErr;
      }

      setSchemaUnprovisioned(false);
      const loadedSpeakers = (spRes.data ?? []) as GuestSpeaker[];
      setSpeakers(loadedSpeakers);
      setSlotMentorId(prev => prev || loadedSpeakers[0]?.id || '');
      setSessions(ssRes.data ?? []);
      setBookings(bkRes.data ?? []);
      if (anRes.data) setAnalytics(anRes.data);
    } catch (err: any) {
      setLoadError(`Mentorship data could not be loaded: ${err.message || 'Database connection error'}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  useEffect(() => {
    if (!showSessionForm && !showSpeakerForm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSessionForm(false);
        setShowSpeakerForm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSessionForm, showSpeakerForm]);

  const uploadMentorshipMedia = async (file: File, folder: 'covers' | 'speakers'): Promise<string | null> => {
    if (!supabase) return null;
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    if (!allowedTypes.has(file.type)) {
      const msg = 'Upload a valid image file (JPG, PNG, WebP, or GIF).';
      if (folder === 'covers') setSessionFormError(msg);
      else setSpeakerFormError(msg);
      return null;
    }
    if (file.size > 5 * 1024 * 1024) {
      const msg = 'Image must be 5 MB or smaller.';
      if (folder === 'covers') setSessionFormError(msg);
      else setSpeakerFormError(msg);
      return null;
    }

    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'jpg';
    const safeName = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 40) || 'image';
    const objectPath = `${folder}/${Date.now()}-${safeName}.${ext}`;

    if (folder === 'covers') {
      setUploadingCover(true);
      setSessionFormError('');
    } else {
      setUploadingSpeakerPhoto(true);
      setSpeakerFormError('');
    }

    try {
      const { error: uploadErr } = await supabase.storage
        .from('mentorship-media')
        .upload(objectPath, file, { contentType: file.type, upsert: false });
      if (uploadErr) throw uploadErr;

      const { data: pub } = supabase.storage.from('mentorship-media').getPublicUrl(objectPath);
      if (!pub?.publicUrl) throw new Error('Could not resolve uploaded image URL.');
      onMessage(folder === 'covers' ? 'Cover photo uploaded!' : 'Speaker photo uploaded!');
      return pub.publicUrl;
    } catch (err: any) {
      const msg = `Upload failed: ${err?.message || 'Storage error'}`;
      if (folder === 'covers') setSessionFormError(msg);
      else setSpeakerFormError(msg);
      onMessage(msg);
      return null;
    } finally {
      if (folder === 'covers') setUploadingCover(false);
      else setUploadingSpeakerPhoto(false);
    }
  };

  // Handle Speaker Save
  const handleSaveSpeaker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setSpeakerFormError('');
    const validation = validateGuestSpeakerInput(speakerForm);
    if (!validation.valid) {
      const msg = validation.error || 'Check speaker fields.';
      setSpeakerFormError(msg);
      onMessage(msg);
      return;
    }

    setLoading(true);
    try {
      const { id: _speakerId, created_at: _createdAt, ...cleanSpeakerFields } = speakerForm;
      if (editingSpeaker?.id) {
        const { error } = await supabase.from('guest_speakers').update({
          ...cleanSpeakerFields,
          updated_at: new Date().toISOString(),
        }).eq('id', editingSpeaker.id);
        if (error) throw error;
        onMessage('Guest Speaker profile updated successfully.');
      } else {
        const { error } = await supabase.from('guest_speakers').insert({
          ...cleanSpeakerFields,
          verification_status: 'verified',
        });
        if (error) throw error;
        onMessage('Guest Speaker added and verified.');
      }
      setSpeakerFormError('');
      setShowSpeakerForm(false);
      setEditingSpeaker(null);
      void loadAllData();
    } catch (err: any) {
      const msg = `Speaker save failed: ${err.message}`;
      setSpeakerFormError(msg);
      onMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  // Format rupee totals cleanly (shows ₹0 instead of FREE for revenue KPIs)
  const formatInrTotal = (paise: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
    }).format((paise || 0) / 100);

  const isValidMeetingUrl = (platform: string | null | undefined, url: string | null | undefined) => {
    const cleanPlatform = platform || 'Google Meet';
    if (!['Google Meet', 'Zoom'].includes(cleanPlatform)) return true;
    try {
      const parsed = new URL((url || '').trim());
      if (parsed.protocol !== 'https:') return false;
      if (cleanPlatform === 'Zoom') {
        return parsed.hostname === 'zoom.us' || parsed.hostname.endsWith('.zoom.us');
      }
      return parsed.hostname === 'meet.google.com';
    } catch {
      return false;
    }
  };

  // Handle Session Save (supports explicit Draft vs Live save mode)
  const saveSessionWithMode = async (targetStatus: 'draft' | 'published') => {
    if (!supabase) return;
    setSessionFormError('');
    const validation = validateSessionInput(sessionForm);
    if (!validation.valid) {
      const msg = validation.error || 'Check session fields.';
      setSessionFormError(msg);
      onMessage(msg);
      return;
    }

    const platform = sessionForm.meeting_platform || 'Google Meet';
    const cleanMeetUrl = (sessionForm.google_meet_url || '').trim();
    if (targetStatus === 'published' && !isValidMeetingUrl(platform, cleanMeetUrl)) {
      const msg = platform === 'Zoom'
        ? 'Add a valid HTTPS Zoom URL (https://zoom.us/...) before going live, or choose Save as Draft.'
        : 'Add a valid HTTPS Google Meet URL (https://meet.google.com/...) before going live, or choose Save as Draft.';
      setSessionFormError(msg);
      onMessage(msg);
      return;
    }

    setLoading(true);
    try {
      const {
        id: _sessionId,
        created_at: _createdAt,
        guest_speaker: _guestSpeakerRel,
        ...cleanSessionFields
      } = sessionForm;
      const slug = cleanSessionFields.slug || cleanSessionFields.title!.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const meetStatus = targetStatus === 'published' && ['Google Meet', 'Zoom'].includes(platform)
        ? 'active'
        : cleanSessionFields.google_meet_status || (cleanMeetUrl ? 'ready' : 'unconfigured');

      const payload = {
        ...cleanSessionFields,
        slug,
        status: targetStatus,
        google_meet_url: cleanMeetUrl,
        google_meet_status: meetStatus,
        updated_at: new Date().toISOString(),
      };

      if (editingSession?.id) {
        const { error } = await supabase.from('mentorship_sessions').update(payload).eq('id', editingSession.id);
        if (error) throw error;
        onMessage(targetStatus === 'published' ? 'Mentorship session saved & LIVE!' : 'Mentorship session saved as Draft.');
      } else {
        const { error } = await supabase.from('mentorship_sessions').insert(payload);
        if (error) throw error;
        onMessage(targetStatus === 'published' ? 'Mentorship session created & LIVE!' : 'Mentorship session created as Draft.');
      }
      setSessionFormError('');
      setShowSessionForm(false);
      setEditingSession(null);
      void loadAllData();
    } catch (err: any) {
      const msg = `Session save failed: ${err.message}`;
      setSessionFormError(msg);
      onMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSessionWithMode(editingSession?.status === 'published' ? 'published' : 'draft');
  };

  // Toggle Session Status (Publish, Cancel, Complete)
  const handleUpdateSessionStatus = async (session: MentorshipSession, newStatus: MentorshipSession['status']) => {
    if (!supabase) return;
    setLoading(true);
    try {
      let meetUrl = session.google_meet_url;
      let meetStatus = session.google_meet_status || 'unconfigured';
      let calEventId = session.google_calendar_event_id;

      if (newStatus === 'published' && ['Google Meet', 'Zoom'].includes(session.meeting_platform || 'Google Meet')) {
        let parsedMeetUrl: URL | null = null;
        try { parsedMeetUrl = new URL(meetUrl || ''); } catch { /* Require an admin-provided real link. */ }
        const validHost = parsedMeetUrl?.protocol === 'https:' && (
          (session.meeting_platform === 'Zoom' && (parsedMeetUrl.hostname === 'zoom.us' || parsedMeetUrl.hostname.endsWith('.zoom.us')))
          || (session.meeting_platform !== 'Zoom' && parsedMeetUrl.hostname === 'meet.google.com')
        );
        if (!validHost) {
          onMessage(session.meeting_platform === 'Zoom'
            ? 'Add a valid Zoom meeting URL before publishing this session.'
            : 'Add a valid Google Meet URL before publishing this session.');
          return;
        }
        meetStatus = 'active';
      } else if (newStatus === 'cancelled') {
        meetStatus = 'cancelled';
      }

      const { error } = await supabase.from('mentorship_sessions').update({
        status: newStatus,
        google_meet_url: meetUrl,
        google_meet_status: meetStatus,
        google_calendar_event_id: calEventId,
        updated_at: new Date().toISOString(),
      }).eq('id', session.id);

      if (error) throw error;
      onMessage(`Session status updated to ${newStatus}.`);
      void loadAllData();
    } catch (err: any) {
      onMessage(`Status update failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Verify Booking Payment Manually
  const handleVerifyBookingPayment = async (booking: MentorshipBooking) => {
    if (!supabase) return;
    const ref = booking.payment_reference?.trim();
    if (!ref) {
      onMessage('Payment cannot be verified until the student submits a payment reference and the payment is checked.');
      return;
    }
    try {
      const { error } = await supabase.rpc('verify_mentorship_payment', {
        p_booking_id: booking.id,
        p_payment_reference: ref,
      });
      if (error) throw error;
      onMessage('Booking payment verified and marked Confirmed.');
      void loadAllData();
    } catch (err: any) {
      onMessage(`Payment verification failed: ${err.message}`);
    }
  };

  // Mark Attendance
  const handleToggleAttendance = async (booking: MentorshipBooking) => {
    if (!supabase) return;
    try {
      const { error } = await supabase.from('mentorship_bookings').update({
        attended: !booking.attended,
        updated_at: new Date().toISOString(),
      }).eq('id', booking.id);
      if (error) throw error;
      onMessage(`Attendance updated for ${booking.student_name}.`);
      void loadAllData();
    } catch (err: any) {
      onMessage(`Attendance update failed: ${err.message}`);
    }
  };

  const resetSlotForm = () => {
    setEditingSlot(null);
    setSlotFormError('');
    setSlotType('one_to_one');
    setSlotTitle(SLOT_TYPE_DEFAULT_TITLES.one_to_one);
    setSlotDate(getIstDateOffset(1));
    setSlotTime('18:00');
    setSlotDuration(45);
    setSlotIsFree(false);
    setSlotPrice(499);
    setSlotCapacity(1);
    setSlotMentorId(speakers[0]?.id || '');
  };

  const openEditSlot = (slot: MentorshipSlot) => {
    setEditingSlot(slot);
    setSlotFormError('');
    setSlotMentorId(slot.mentor_id);
    setSlotType(slot.session_type);
    setSlotTitle(slot.title);
    setSlotDate(String(slot.slot_date || '').slice(0, 10));
    setSlotTime(String(slot.start_time || '18:00').slice(0, 5));
    setSlotDuration(Number(slot.duration_minutes) || 45);
    setSlotIsFree(Boolean(slot.is_free || Number(slot.price_paise) <= 0));
    setSlotPrice(Math.round(Number(slot.price_paise || 0) / 100));
    setSlotCapacity(Math.max(1, Number(slot.capacity) || 1));
    setTab('slots');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveSlot = async (targetStatus: 'published' | 'draft') => {
    if (!supabase) return;
    setSlotFormError('');
    const cleanTitle = slotTitle.trim();
    if (!slotMentorId) {
      setSlotFormError('Select a verified mentor first.');
      return;
    }
    if (!cleanTitle || cleanTitle.length < 3) {
      setSlotFormError('Enter a clear slot title (minimum 3 characters).');
      return;
    }
    if (!slotDate || !slotTime) {
      setSlotFormError('Choose both a date and IST start time.');
      return;
    }
    const cleanDuration = Math.max(15, Math.min(240, Math.round(Number(slotDuration) || 45)));
    const cleanCapacity = Math.max(1, Math.min(50, Math.round(Number(slotCapacity) || 1)));
    const cleanPriceRupees = slotIsFree ? 0 : Number(slotPrice) || 0;
    if (!slotIsFree && cleanPriceRupees < 1) {
      setSlotFormError('Enter a price of at least ₹1 or switch to Free.');
      return;
    }
    const pricePaise = Math.round(cleanPriceRupees * 100);
    const normalizedTime = slotTime.length === 5 ? `${slotTime}:00` : slotTime;

    setSlotBusy(true);
    try {
      if (editingSlot?.id) {
        const { error: slotUpdateErr } = await supabase
          .from('mentorship_slots')
          .update({
            mentor_id: slotMentorId,
            slot_date: slotDate,
            start_time: normalizedTime,
            duration_minutes: cleanDuration,
            session_type: slotType,
            title: cleanTitle,
            price_paise: pricePaise,
            is_free: slotIsFree,
            capacity: cleanCapacity,
            status: targetStatus,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingSlot.id);
        if (slotUpdateErr) throw slotUpdateErr;

        if (editingSlot.session_id) {
          const linkedCategory = slotType === 'career' ? 'career' : slotType === 'exam' || slotType === 'research' ? 'academic' : 'general';
          const { error: sessionSyncErr } = await supabase
            .from('mentorship_sessions')
            .update({
              guest_speaker_id: slotMentorId,
              title: cleanTitle,
              short_description: cleanTitle,
              category: linkedCategory,
              session_date: slotDate,
              start_time: normalizedTime,
              duration_minutes: cleanDuration,
              price_paise: pricePaise,
              is_free: slotIsFree,
              max_seats: cleanCapacity,
              status: targetStatus,
              updated_at: new Date().toISOString(),
            })
            .eq('id', editingSlot.session_id);
          if (sessionSyncErr) {
            onMessage(`Slot updated, but session sync warned: ${sessionSyncErr.message}`);
          }
        }
        onMessage(targetStatus === 'published' ? '1:1 slot updated & LIVE.' : '1:1 slot saved as Draft.');
        resetSlotForm();
      } else {
        const { data: createdSlotId, error: rpcErr } = await supabase.rpc('admin_publish_mentorship_slot', {
          p_mentor_id: slotMentorId,
          p_slot_date: slotDate,
          p_start_time: slotTime,
          p_duration_minutes: cleanDuration,
          p_session_type: slotType,
          p_title: cleanTitle,
          p_price_paise: pricePaise,
          p_capacity: cleanCapacity,
        });
        if (rpcErr) throw rpcErr;

        if (targetStatus === 'draft' && createdSlotId) {
          const { data: createdRow } = await supabase
            .from('mentorship_slots')
            .select('session_id')
            .eq('id', createdSlotId)
            .maybeSingle();
          await supabase.from('mentorship_slots').update({ status: 'draft', updated_at: new Date().toISOString() }).eq('id', createdSlotId);
          if (createdRow?.session_id) {
            await supabase.from('mentorship_sessions').update({ status: 'draft', updated_at: new Date().toISOString() }).eq('id', createdRow.session_id);
          }
          onMessage('Slot saved as Draft (not visible to students yet).');
        } else {
          onMessage('Slot published LIVE! It is now bookable on /mentorship.');
        }
        resetSlotForm();
      }
      await loadAllData();
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = code === '23505'
        ? 'A slot already exists for this mentor at that exact date & time. Pick a different time.'
        : (err?.message || 'Could not save slot.');
      setSlotFormError(msg);
      onMessage(msg);
    } finally {
      setSlotBusy(false);
    }
  };

  const handleSlotStatusChange = async (slot: MentorshipSlot, nextStatus: MentorshipSlot['status']) => {
    if (!supabase) return;
    setSlotBusy(true);
    try {
      const { error } = await supabase
        .from('mentorship_slots')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', slot.id);
      if (error) throw error;
      if (slot.session_id) {
        await supabase
          .from('mentorship_sessions')
          .update({ status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', slot.session_id);
      }
      onMessage(`Slot marked ${nextStatus.toUpperCase()}.`);
      await loadAllData();
    } catch (err: any) {
      onMessage(`Status update failed: ${err?.message || 'Error'}`);
    } finally {
      setSlotBusy(false);
    }
  };

  const handleDeleteSlot = async (slot: MentorshipSlot) => {
    if (!supabase) return;
    const confirmedBookings = bookings.filter(b => (b.slot_id === slot.id || (slot.session_id && b.session_id === slot.session_id)) && (b.booking_status === 'paid' || b.booking_status === 'confirmed')).length;
    if (confirmedBookings > 0) {
      onMessage('This slot already has paid/confirmed bookings. Cancel it instead of deleting.');
      return;
    }
    if (!window.confirm(`Delete slot "${slot.title}" (${formatSlotDateIst(slot.slot_date)} · ${formatSlotTimeIst(slot.start_time)})?`)) {
      return;
    }
    setSlotBusy(true);
    try {
      const { error } = await supabase.from('mentorship_slots').delete().eq('id', slot.id);
      if (error) throw error;
      if (slot.session_id) {
        await supabase.from('mentorship_sessions').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', slot.session_id);
      }
      if (editingSlot?.id === slot.id) resetSlotForm();
      onMessage('Slot deleted.');
      await loadAllData();
    } catch (err: any) {
      onMessage(`Delete failed: ${err?.message || 'Error'}`);
    } finally {
      setSlotBusy(false);
    }
  };

  const speakersById = new Map<string, GuestSpeaker>(speakers.map(sp => [sp.id, sp]));
  const selectedSlotMentor = speakersById.get(slotMentorId) || null;
  const visibleSlots = slots.filter(slot => slotFilter === 'all' || slot.status === slotFilter);
  const liveSlotsCount = slots.filter(slot => slot.status === 'published').length;

  const filteredBookings = selectedSessionId
    ? bookings.filter(b => b.session_id === selectedSessionId)
    : bookings;

  // Live overview stats computed from actual bookings & sessions
  const liveTotalRegistered = bookings.filter(b => b.booking_status !== 'cancelled').length;
  const liveConfirmedBookings = bookings.filter(b => b.booking_status === 'confirmed').length;
  const livePendingVerification = bookings.filter(b =>
    b.booking_status === 'pending_payment' || b.booking_status === 'payment_verification_pending',
  ).length;
  const liveRevenuePaise = bookings
    .filter(b => b.booking_status === 'confirmed' && b.payment_status === 'success')
    .reduce((sum, b) => sum + Number(b.amount_paise || 0), 0);
  const liveSessionsCount = sessions.filter(s => s.status === 'published').length;
  const draftSessionsCount = sessions.filter(s => s.status === 'draft').length;
  const filteredRevenuePaise = filteredBookings
    .filter(b => b.booking_status === 'confirmed' && b.payment_status === 'success')
    .reduce((sum, b) => sum + Number(b.amount_paise || 0), 0);

  return (
    <div className="admin-mentorship-wrap dashboard-list">
      <div className="list-heading">
        <div>
          <span className="eyebrow">ADMIN / GUEST MENTORSHIP &amp; SESSIONS</span>
          <h2>Guest Expert Mentorship Management</h2>
        </div>
        <button className="subtle-button" onClick={() => void loadAllData()} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {schemaUnprovisioned && (
        <div className="inline-message" role="status">
          Guest Mentorship tables are currently inactive on this Supabase instance (students see &ldquo;Mentorship Coming Soon&rdquo;). Run <code>20261213120000_guest_mentorship_system.sql</code> and <code>20261219010000_mentorship_and_profile_hardening.sql</code> in SQL Editor when enabling live sessions.
        </div>
      )}
      {loadError && <div className="inline-message inline-message-error" role="alert">{loadError}</div>}

      {/* Live Analytics KPI Grid */}
      <div className="mentorship-kpi-grid">
        <div className="mentorship-kpi">
          <small>Total Registered</small>
          <b>{liveTotalRegistered}</b>
          <span>{liveConfirmedBookings} confirmed · {livePendingVerification} pending</span>
        </div>
        <div className="mentorship-kpi mentorship-kpi--accent">
          <small>Verified Revenue</small>
          <b>{formatInrTotal(Math.max(liveRevenuePaise, analytics?.total_revenue_paise || 0))}</b>
          <span>From confirmed paid seats</span>
        </div>
        <div className="mentorship-kpi">
          <small>Published 1:1 / Slots</small>
          <b>{liveSlotsCount} / {slots.length}</b>
          <span>{liveSessionsCount} live sessions · {draftSessionsCount} drafts</span>
        </div>
        <div className="mentorship-kpi">
          <small>Guest Speakers</small>
          <b>{speakers.length}</b>
          <span>{speakers.filter(sp => !sp.mentor_email?.trim()).length} missing invite email</span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="tab-row" role="tablist">
        <button className={tab === 'slots' ? 'tab active' : 'tab'} onClick={() => setTab('slots')}>
          <Video size={15} /> 1:1 Slots ({slots.length})
        </button>
        <button className={tab === 'sessions' ? 'tab active' : 'tab'} onClick={() => setTab('sessions')}>
          <Calendar size={15} /> Sessions ({sessions.length})
        </button>
        <button className={tab === 'speakers' ? 'tab active' : 'tab'} onClick={() => setTab('speakers')}>
          <Users size={15} /> Guest Speakers ({speakers.length})
        </button>
        <button className={tab === 'bookings' ? 'tab active' : 'tab'} onClick={() => setTab('bookings')}>
          <UserCheck size={15} /> Bookings ({bookings.length})
        </button>
      </div>

      {/* 1:1 SLOTS TAB */}
      {tab === 'slots' && (
        <div className="tab-pane">
          {slotsError && <div className="inline-message inline-message-error" role="alert">{slotsError}</div>}

          <section className={`mentorship-slot-studio${editingSlot ? ' mentorship-slot-studio--editing' : ''}`}>
            <div className="mentorship-slot-studio-head">
              <div>
                <span className="eyebrow">{editingSlot ? 'EDIT SLOT' : 'CREATE 1:1 / PAID SLOT'}</span>
                <h3>{editingSlot ? `Editing: ${editingSlot.title}` : 'Publish a 1:1 Slot (Price, Date & Time)'}</h3>
                <p>Instantly syncs to <code>/mentorship</code> booking flow, Cashfree / Echo Wallet checkout, and Google Meet invites.</p>
              </div>
              {editingSlot && (
                <button type="button" className="subtle-button" onClick={resetSlotForm}>
                  <X size={14} /> Cancel Edit
                </button>
              )}
            </div>

            {speakers.length === 0 && (
              <div className="mentorship-slot-warn">
                <span>Add a verified mentor/speaker first before publishing 1:1 slots.</span>
                <button
                  type="button"
                  className="button button-small"
                  onClick={() => {
                    setEditingSpeaker(null);
                    setTab('speakers');
                    setShowSpeakerForm(true);
                  }}
                >
                  <UserPlus size={14} /> Add Mentor First
                </button>
              </div>
            )}

            {selectedSlotMentor && !selectedSlotMentor.mentor_email?.trim() && (
              <div className="mentorship-slot-warn">
                <span>
                  <strong>{selectedSlotMentor.full_name}</strong> has no <code>mentor_email</code> set — Google Calendar invites will only go to the student.
                </span>
                <button
                  type="button"
                  className="subtle-button"
                  onClick={() => {
                    setSpeakerFormError('');
                    setEditingSpeaker(selectedSlotMentor);
                    setSpeakerForm(selectedSlotMentor);
                    setShowSpeakerForm(true);
                  }}
                >
                  Add Mentor Email
                </button>
              </div>
            )}

            {slotFormError && (
              <div className="inline-message inline-message-error" role="alert">{slotFormError}</div>
            )}

            <div className="mentorship-slot-field">
              <label>Session Type</label>
              <div className="mentorship-type-pills" role="group" aria-label="Slot session type">
                {(Object.keys(SLOT_TYPE_LABELS) as MentorshipSlotType[]).map(typeKey => (
                  <button
                    key={typeKey}
                    type="button"
                    className={`mentorship-type-pill${slotType === typeKey ? ' is-active' : ''}`}
                    onClick={() => {
                      setSlotType(typeKey);
                      if (!editingSlot) {
                        setSlotTitle(SLOT_TYPE_DEFAULT_TITLES[typeKey]);
                        setSlotCapacity(typeKey === 'group' ? 8 : 1);
                      }
                    }}
                  >
                    {SLOT_TYPE_LABELS[typeKey]}
                  </button>
                ))}
              </div>
            </div>

            <div className="mentorship-slot-grid">
              <div className="mentorship-slot-field">
                <label htmlFor="slot-mentor-select">Mentor *</label>
                <select
                  id="slot-mentor-select"
                  value={slotMentorId}
                  onChange={e => setSlotMentorId(e.target.value)}
                >
                  <option value="">Select mentor</option>
                  {speakers.map(sp => (
                    <option key={sp.id} value={sp.id}>
                      {sp.full_name}{sp.mentor_email?.trim() ? '' : ' (no email)'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mentorship-slot-field">
                <label htmlFor="slot-title-input">Slot Title *</label>
                <input
                  id="slot-title-input"
                  type="text"
                  placeholder="e.g. 1:1 Resume & Placement Prep"
                  value={slotTitle}
                  onChange={e => setSlotTitle(e.target.value)}
                />
              </div>

              <div className="mentorship-slot-field">
                <label htmlFor="slot-date-input">Date *</label>
                <input
                  id="slot-date-input"
                  type="date"
                  value={slotDate}
                  onChange={e => setSlotDate(e.target.value)}
                />
              </div>

              <div className="mentorship-slot-field">
                <label htmlFor="slot-time-input">Start Time (IST) *</label>
                <input
                  id="slot-time-input"
                  type="time"
                  value={slotTime}
                  onChange={e => setSlotTime(e.target.value)}
                />
                <div className="mentorship-quick-chips">
                  {QUICK_TIMES.map(t => (
                    <button
                      key={t}
                      type="button"
                      className={`mentorship-quick-chip${slotTime.slice(0, 5) === t ? ' is-active' : ''}`}
                      onClick={() => setSlotTime(t)}
                    >
                      {formatSlotTimeIst(t).replace(' IST', '')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mentorship-slot-field">
                <label htmlFor="slot-duration-input">Duration (mins) *</label>
                <input
                  id="slot-duration-input"
                  type="number"
                  min={15}
                  max={240}
                  value={slotDuration}
                  onChange={e => setSlotDuration(Number(e.target.value) || 45)}
                />
                <div className="mentorship-quick-chips">
                  {QUICK_DURATIONS.map(d => (
                    <button
                      key={d}
                      type="button"
                      className={`mentorship-quick-chip${slotDuration === d ? ' is-active' : ''}`}
                      onClick={() => setSlotDuration(d)}
                    >
                      {d}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="mentorship-slot-field">
                <label htmlFor="slot-capacity-input">Seats / Capacity</label>
                <input
                  id="slot-capacity-input"
                  type="number"
                  min={1}
                  max={50}
                  value={slotCapacity}
                  onChange={e => setSlotCapacity(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                />
                <small style={{ fontSize: 11, color: '#92978F' }}>
                  {slotCapacity === 1 ? 'Private 1:1 seat (locks after 1 booking).' : `${slotCapacity} students can book this slot.`}
                </small>
              </div>
            </div>

            <div className="mentorship-slot-grid">
              <div className="mentorship-slot-field">
                <label>Pricing Mode</label>
                <div className="modal-segmented" role="group" aria-label="Slot pricing mode">
                  <button
                    type="button"
                    className={!slotIsFree ? 'is-active' : ''}
                    onClick={() => {
                      setSlotIsFree(false);
                      if (slotPrice <= 0) setSlotPrice(499);
                    }}
                  >
                    Paid (INR)
                  </button>
                  <button
                    type="button"
                    className={slotIsFree ? 'is-active' : ''}
                    onClick={() => {
                      setSlotIsFree(true);
                      setSlotPrice(0);
                    }}
                  >
                    Free Session
                  </button>
                </div>
              </div>

              {!slotIsFree && (
                <div className="mentorship-slot-field">
                  <label htmlFor="slot-price-input">Price (INR ₹) *</label>
                  <input
                    id="slot-price-input"
                    type="number"
                    min={1}
                    value={slotPrice}
                    onChange={e => setSlotPrice(Number(e.target.value) || 0)}
                  />
                  <div className="mentorship-quick-chips">
                    {QUICK_PRICES.map(p => (
                      <button
                        key={p}
                        type="button"
                        className={`mentorship-quick-chip${slotPrice === p ? ' is-active' : ''}`}
                        onClick={() => setSlotPrice(p)}
                      >
                        ₹{p}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mentorship-slot-footer">
              <div className="mentorship-slot-preview">
                <span>Live student preview</span>
                <strong>
                  {SLOT_TYPE_LABELS[slotType]} · {formatSlotDateIst(slotDate)} · {formatSlotTimeIst(slotTime)} · {slotDuration}m · {slotIsFree ? 'FREE' : `₹${slotPrice || 0}`}
                </strong>
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="subtle-button"
                  disabled={slotBusy || !slotMentorId || !slotDate || !slotTime}
                  onClick={() => void handleSaveSlot('draft')}
                >
                  {slotBusy ? 'Saving…' : 'Save as Draft'}
                </button>
                <button
                  type="button"
                  className="button button-small"
                  disabled={slotBusy || !slotMentorId || !slotDate || !slotTime}
                  onClick={() => void handleSaveSlot('published')}
                >
                  <Plus size={15} /> {slotBusy ? 'Publishing…' : editingSlot ? 'Update & Live' : 'Publish Slot Live'}
                </button>
              </div>
            </div>
          </section>

          <div className="pane-header">
            <h3>Published &amp; Saved Slots ({visibleSlots.length})</h3>
            <div className="mentorship-quick-chips">
              {(['all', 'published', 'draft', 'cancelled'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  className={`mentorship-quick-chip${slotFilter === f ? ' is-active' : ''}`}
                  onClick={() => setSlotFilter(f)}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="mentorship-list">
            {visibleSlots.map(slot => {
              const mentor = speakersById.get(slot.mentor_id);
              const slotBookings = bookings.filter(
                b => b.slot_id === slot.id || (slot.session_id && b.session_id === slot.session_id),
              );
              const takenCount = slotBookings.filter(b =>
                b.booking_status === 'paid' || b.booking_status === 'confirmed',
              ).length;
              const statusClass =
                slot.status === 'published'
                  ? 'mentorship-status-pill mentorship-status-pill--live'
                  : slot.status === 'cancelled'
                    ? 'mentorship-status-pill mentorship-status-pill--cancelled'
                    : 'mentorship-status-pill mentorship-status-pill--draft';

              return (
                <article key={slot.id} className="mentorship-card">
                  <div className="mentorship-card-head">
                    <div className="mentorship-card-title">
                      <b>{slot.title}</b>
                      <small>
                        {formatSlotDateIst(slot.slot_date)} · {formatSlotTimeIst(slot.start_time)} ({slot.duration_minutes} mins) · {mentor?.full_name || 'Mentor'}
                      </small>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="mentorship-slot-price-pill">
                        {formatMentorshipPrice(slot.price_paise, slot.is_free)}
                      </span>
                      <span className={statusClass}>
                        {slot.status === 'published' ? 'LIVE' : slot.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                  <div className="mentorship-meta-row">
                    <span className="mentorship-meta-chip">{SLOT_TYPE_LABELS[slot.session_type] || slot.session_type}</span>
                    <span className="mentorship-meta-chip">Booked: <strong>{takenCount} / {slot.capacity}</strong></span>
                    {mentor && !mentor.mentor_email?.trim() && (
                      <span className="mentorship-meta-chip" style={{ borderColor: 'rgba(245, 158, 11, 0.45)', color: '#FCD34D' }}>
                        No mentor_email (no invite)
                      </span>
                    )}
                  </div>
                  <div className="mentorship-card-actions">
                    <button type="button" className="subtle-button" onClick={() => openEditSlot(slot)}>
                      Edit Price / Time
                    </button>
                    {slot.status !== 'published' && (
                      <button
                        type="button"
                        className="button button-small"
                        disabled={slotBusy}
                        onClick={() => void handleSlotStatusChange(slot, 'published')}
                      >
                        Go Live
                      </button>
                    )}
                    {slot.status === 'published' && (
                      <>
                        <button
                          type="button"
                          className="subtle-button"
                          disabled={slotBusy}
                          onClick={() => void handleSlotStatusChange(slot, 'draft')}
                        >
                          Move to Draft
                        </button>
                        <button
                          type="button"
                          className="subtle-button"
                          disabled={slotBusy}
                          onClick={() => void handleSlotStatusChange(slot, 'cancelled')}
                        >
                          Cancel
                        </button>
                      </>
                    )}
                    {slot.session_id && (
                      <button
                        type="button"
                        className="subtle-button"
                        onClick={() => {
                          setSelectedSessionId(slot.session_id || '');
                          setTab('bookings');
                        }}
                      >
                        Bookings ({slotBookings.length})
                      </button>
                    )}
                    <button
                      type="button"
                      className="subtle-button text-[#FCA5A5]"
                      disabled={slotBusy}
                      onClick={() => void handleDeleteSlot(slot)}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </article>
              );
            })}
            {visibleSlots.length === 0 && (
              <div className="mentorship-empty-card">
                No {slotFilter === 'all' ? '' : `${slotFilter} `}slots yet. Use the form above to publish your first <strong>1:1 Slot</strong>.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SESSIONS TAB */}
      {tab === 'sessions' && (
        <div className="tab-pane">
          <div className="pane-header">
            <h3>Mentorship Sessions</h3>
            <button
              className="button button-small"
              onClick={() => {
                setSessionFormError('');
                setEditingSession(null);
                setSessionForm({
                  title: '',
                  slug: '',
                  cover_image_url: '',
                  short_description: '',
                  full_description: '',
                  category: 'career',
                  target_audience: 'Students and early-career professionals',
                  language: 'English',
                  difficulty_level: 'All Levels',
                  learning_outcomes: [],
                  prerequisites: [],
                  guest_speaker_id: speakers[0]?.id || '',
                  session_date: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
                  start_time: '18:00',
                  duration_minutes: 60,
                  time_zone: 'Asia/Kolkata',
                  max_seats: 50,
                  registration_deadline: new Date(Date.now() + 86400000 * 2).toISOString(),
                  is_free: true,
                  price_paise: 0,
                  status: 'draft',
                  meeting_platform: 'Google Meet',
                  google_meet_url: '',
                  external_provider: '',
                  external_booking_url: '',
                  external_booking_approved: false,
                });
                setShowSessionForm(true);
              }}
            >
              <Plus size={16} /> Add Session
            </button>
          </div>

          <div className="mentorship-list">
            {sessions.map(s => {
              const sessionBookings = bookings.filter(b => b.session_id === s.id);
              const registeredCount = sessionBookings.filter(b => b.booking_status !== 'cancelled').length;
              const confirmedCount = sessionBookings.filter(b => b.booking_status === 'confirmed').length;
              const pendingCount = sessionBookings.filter(b =>
                b.booking_status === 'pending_payment' || b.booking_status === 'payment_verification_pending',
              ).length;
              const attendedCount = sessionBookings.filter(b => b.attended).length;
              const sessionRevenuePaise = sessionBookings
                .filter(b => b.booking_status === 'confirmed' && b.payment_status === 'success')
                .reduce((sum, b) => sum + Number(b.amount_paise || 0), 0);
              const maxSeats = Math.max(1, Number(s.max_seats || 50));
              const fillPct = Math.min(100, Math.round((registeredCount / maxSeats) * 100));
              const statusClass =
                s.status === 'published'
                  ? 'mentorship-status-pill mentorship-status-pill--live'
                  : s.status === 'cancelled'
                    ? 'mentorship-status-pill mentorship-status-pill--cancelled'
                    : 'mentorship-status-pill mentorship-status-pill--draft';

              return (
                <article key={s.id} className="mentorship-card">
                  <div className="mentorship-card-head">
                    <div className="mentorship-card-title">
                      <b>{s.title}</b>
                      <small>
                        {s.session_date} · {String(s.start_time || '').slice(0, 5)} IST ({s.duration_minutes} mins) · {String(s.category || '').toUpperCase()} · {formatMentorshipPrice(s.price_paise, s.is_free)}
                      </small>
                    </div>
                    <span className={statusClass}>
                      {s.status === 'published' ? 'LIVE' : s.status.toUpperCase()}
                    </span>
                  </div>

                  <p className="mentorship-card-desc">{s.short_description}</p>

                  <div className="mentorship-meta-row">
                    {s.guest_speaker && (
                      <span className="mentorship-meta-chip">
                        <UserCheck size={14} />
                        <span>{s.guest_speaker.full_name} · {s.guest_speaker.designation}, {s.guest_speaker.organization}</span>
                      </span>
                    )}
                    {s.google_meet_url ? (
                      <span className="mentorship-meta-chip">
                        <Video size={14} />
                        <a href={s.google_meet_url} target="_blank" rel="noopener noreferrer">{s.google_meet_url}</a>
                      </span>
                    ) : (
                      <span className="mentorship-meta-chip">
                        <Lock size={13} />
                        <span>No meeting link added yet</span>
                      </span>
                    )}
                  </div>

                  {/* Per-Session Registrations & Revenue Strip */}
                  <div className="mentorship-stats-strip">
                    <div className="mentorship-stat">
                      <small>Registered</small>
                      <b>{registeredCount} / {maxSeats}</b>
                    </div>
                    <div className="mentorship-stat">
                      <small>Confirmed</small>
                      <b>{confirmedCount}</b>
                    </div>
                    <div className={`mentorship-stat${pendingCount > 0 ? ' mentorship-stat--warn' : ''}`}>
                      <small>Pending Pay</small>
                      <b>{pendingCount}</b>
                    </div>
                    <div className="mentorship-stat mentorship-stat--revenue">
                      <small>Revenue</small>
                      <b>{formatInrTotal(sessionRevenuePaise)}</b>
                    </div>
                    <div className="mentorship-stat">
                      <small>Attended</small>
                      <b>{attendedCount}</b>
                    </div>
                  </div>
                  <div className="mentorship-progress-track" aria-label={`Seat fill ${fillPct}%`}>
                    <div className="mentorship-progress-fill" style={{ width: `${fillPct}%` }} />
                  </div>

                  <div className="mentorship-card-actions">
                    {s.status !== 'published' && (
                      <button
                        type="button"
                        className="button button-small"
                        disabled={loading}
                        onClick={() => void handleUpdateSessionStatus(s, 'published')}
                      >
                        Go Live (Publish)
                      </button>
                    )}
                    {s.status === 'published' && (
                      <>
                        <button
                          type="button"
                          className="subtle-button"
                          disabled={loading}
                          onClick={() => void handleUpdateSessionStatus(s, 'draft')}
                        >
                          Move to Draft
                        </button>
                        <button
                          type="button"
                          className="subtle-button"
                          disabled={loading}
                          onClick={() => void handleUpdateSessionStatus(s, 'cancelled')}
                        >
                          Cancel Session
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="subtle-button"
                      onClick={() => {
                        setSessionFormError('');
                        setEditingSession(s);
                        setSessionForm(s);
                        setShowSessionForm(true);
                      }}
                    >
                      Edit Details
                    </button>
                    <button
                      type="button"
                      className="subtle-button"
                      onClick={() => {
                        setSelectedSessionId(s.id);
                        setTab('bookings');
                      }}
                    >
                      View Attendees ({registeredCount})
                    </button>
                  </div>
                </article>
              );
            })}
            {sessions.length === 0 && (
              <div className="mentorship-empty-card">No mentorship sessions created yet. Click <strong>Add Session</strong> to start.</div>
            )}
          </div>
        </div>
      )}

      {/* GUEST SPEAKERS TAB */}
      {tab === 'speakers' && (
        <div className="tab-pane">
          <div className="pane-header">
            <h3>Guest Speakers Directory</h3>
            <button
              className="button button-small"
              onClick={() => {
                setSpeakerFormError('');
                setEditingSpeaker(null);
                setSpeakerForm({
                  full_name: '',
                  designation: '',
                  organization: '',
                  education: '',
                  university: '',
                  years_of_experience: 3,
                  expertise_areas: [],
                  biography: '',
                  linkedin_url: '',
                  instagram_url: '',
                  website_url: '',
                  consent_recorded: true,
                  consent_notes: 'Consent provided via direct email communication.',
                  guest_fee_paise: 0,
                  admin_notes: '',
                });
                setShowSpeakerForm(true);
              }}
            >
              <UserPlus size={16} /> Add Guest Speaker
            </button>
          </div>

          <div className="mentorship-list">
            {speakers.map(sp => (
              <article key={sp.id} className="mentorship-card">
                <div className="mentorship-card-head">
                  <div className="mentorship-card-title">
                    <b>{sp.full_name}</b>
                    <small>{sp.designation} at {sp.organization} · {sp.years_of_experience} yrs exp</small>
                  </div>
                  <span className="mentorship-status-pill mentorship-status-pill--live">
                    {sp.verification_status.toUpperCase()}
                  </span>
                </div>
                <p className="mentorship-card-desc">{sp.biography}</p>
                <div className="mentorship-meta-row">
                  {sp.linkedin_url && (
                    <a href={sp.linkedin_url} target="_blank" rel="noopener noreferrer" className="mentorship-meta-chip" style={{ textDecoration: 'none' }}>
                      <Linkedin size={13} /> LinkedIn
                    </a>
                  )}
                  {sp.website_url && (
                    <a href={sp.website_url} target="_blank" rel="noopener noreferrer" className="mentorship-meta-chip" style={{ textDecoration: 'none' }}>
                      <ExternalLink size={13} /> Website
                    </a>
                  )}
                  <span className="mentorship-meta-chip">
                    <CheckCircle size={13} /> Consent Recorded
                  </span>
                  {sp.mentor_email?.trim() ? (
                    <span className="mentorship-meta-chip" style={{ borderColor: 'rgba(182, 242, 13, 0.4)', color: '#D7FF81' }}>
                      Invite Email: {sp.mentor_email}
                    </span>
                  ) : (
                    <span className="mentorship-meta-chip" style={{ borderColor: 'rgba(245, 158, 11, 0.45)', color: '#FCD34D' }}>
                      Missing mentor_email
                    </span>
                  )}
                </div>
                {sp.admin_notes && (
                  <div className="mentorship-admin-note">
                    <Lock size={13} /> <span><b>Admin Note:</b> {sp.admin_notes}</span>
                  </div>
                )}
                <div className="mentorship-card-actions">
                  <button
                    type="button"
                    className="subtle-button"
                    onClick={() => {
                      setSpeakerFormError('');
                      setEditingSpeaker(sp);
                      setSpeakerForm(sp);
                      setShowSpeakerForm(true);
                    }}
                  >
                    Edit Speaker Profile
                  </button>
                </div>
              </article>
            ))}
            {speakers.length === 0 && (
              <div className="mentorship-empty-card">No guest speakers added yet. Add a speaker before publishing sessions.</div>
            )}
          </div>
        </div>
      )}

      {/* BOOKINGS TAB */}
      {tab === 'bookings' && (
        <div className="tab-pane">
          <div className="pane-header">
            <h3>Session Registrations &amp; Attendees</h3>
            {selectedSessionId && filteredBookings.length > 0 && (
              <button
                className="button button-small"
                onClick={() => {
                  const s = sessions.find(x => x.id === selectedSessionId);
                  exportMentorshipParticipantsCsv(filteredBookings, s?.title || 'Session');
                }}
              >
                <Download size={15} /> Export Participants CSV
              </button>
            )}
          </div>

          <div className="mentorship-bookings-toolbar">
            <select value={selectedSessionId} onChange={e => setSelectedSessionId(e.target.value)}>
              <option value="">All Sessions ({bookings.length} total bookings)</option>
              {sessions.map(s => (
                <option key={s.id} value={s.id}>
                  {s.title} ({bookings.filter(b => b.session_id === s.id).length} registered)
                </option>
              ))}
            </select>
            <div className="mentorship-meta-row">
              <span className="mentorship-meta-chip">Registered: <strong>{filteredBookings.length}</strong></span>
              <span className="mentorship-meta-chip">Confirmed Revenue: <strong style={{ color: '#B6F20D' }}>{formatInrTotal(filteredRevenuePaise)}</strong></span>
            </div>
          </div>

          <div className="mentorship-list">
            {filteredBookings.map(b => (
              <article key={b.id} className="mentorship-card">
                <div className="mentorship-card-head">
                  <div className="mentorship-card-title">
                    <b>{b.student_name}</b>
                    <small>
                      {b.student_email}{b.student_phone ? ` · ${b.student_phone}` : ''} · {b.session?.title || 'Session'} · {formatMentorshipPrice(b.amount_paise, b.payment_status === 'free')}
                    </small>
                  </div>
                  <span className={`mentorship-status-pill ${b.booking_status === 'confirmed' ? 'mentorship-status-pill--live' : 'mentorship-status-pill--draft'}`}>
                    {b.booking_status.replace(/_/g, ' ').toUpperCase()}
                  </span>
                </div>
                <div className="mentorship-meta-row">
                  <span className="mentorship-meta-chip">Payment: <strong>{String(b.payment_status || 'pending').toUpperCase()}</strong></span>
                  {b.meet_status && <span className="mentorship-meta-chip">Meet: <strong>{b.meet_status.toUpperCase()}</strong></span>}
                  {b.payment_reference && <span className="mentorship-meta-chip">Ref: <code>{b.payment_reference}</code></span>}
                  {b.attended && <span className="mentorship-status-pill mentorship-status-pill--live">Attended</span>}
                </div>
                {b.student_questions && (
                  <div className="mentorship-admin-note">
                    <span><b>Student questions:</b> {b.student_questions}</span>
                  </div>
                )}
                {(b as { meet_error?: string | null }).meet_error && (
                  <div className="mentorship-slot-warn">
                    <span><b>Meet error:</b> {(b as { meet_error?: string | null }).meet_error}</span>
                  </div>
                )}
                <div className="mentorship-card-actions">
                  {b.booking_status !== 'confirmed' && (
                    <button type="button" className="button button-small" onClick={() => void handleVerifyBookingPayment(b)}>
                      Verify Payment &amp; Unlock Link
                    </button>
                  )}
                  <button type="button" className="subtle-button" onClick={() => void handleToggleAttendance(b)}>
                    {b.attended ? 'Mark Unattended' : 'Mark Attended'}
                  </button>
                  {(b.booking_status === 'paid' || b.booking_status === 'confirmed' || b.meet_status === 'failed') && (
                    <div className="mentorship-meet-row">
                      <input
                        type="url"
                        placeholder="Paste Google Meet link (https://meet.google.com/...)"
                        value={meetDrafts[b.id] ?? b.google_meet_url ?? ''}
                        onChange={e => setMeetDrafts(prev => ({ ...prev, [b.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="subtle-button"
                        onClick={() => {
                          if (!supabase) return;
                          const url = (meetDrafts[b.id] ?? b.google_meet_url ?? '').trim();
                          if (!url.startsWith('https://')) {
                            onMessage('Enter a valid https:// Google Meet URL first.');
                            return;
                          }
                          void supabase.rpc('admin_set_mentorship_booking_meet', {
                            p_booking_id: b.id,
                            p_meet_url: url,
                          }).then(({ error }) => {
                            if (error) onMessage(error.message);
                            else {
                              onMessage('Meet link saved for this booking.');
                              void loadAllData();
                            }
                          });
                        }}
                      >
                        Save Meet link
                      </button>
                      <button
                        type="button"
                        className="subtle-button"
                        onClick={() => {
                          if (!supabase) return;
                          void supabase.functions.invoke('mentorship-fulfill', {
                            body: { booking_id: b.id, action: 'regenerate' },
                          }).then(({ data, error }) => {
                            if (error) {
                              onMessage('Could not regenerate the Meet link.');
                            } else {
                              const payload = data as { meet_url?: string | null; message?: string } | null;
                              onMessage(payload?.message || (payload?.meet_url ? 'Google Meet link generated!' : 'Meet link still pending.'));
                              void loadAllData();
                            }
                          });
                        }}
                      >
                        Regenerate Meet
                      </button>
                    </div>
                  )}
                  {b.payment_status === 'success' && Number(b.amount_paise || 0) > 0 && (
                    <button
                      type="button"
                      className="subtle-button text-[#FCA5A5]"
                      onClick={() =>
                        setRefundTarget({
                          targetType: 'mentorship_booking',
                          targetId: b.id,
                          label: `Mentorship · ${b.student_name}`,
                          maxRefundPaise: Number(b.amount_paise || 0),
                          hasCashfreeOrderId: Boolean((b as any).cashfree_order_id),
                        })
                      }
                    >
                      <RotateCcw size={13} /> Refund
                    </button>
                  )}
                </div>
              </article>
            ))}
            {filteredBookings.length === 0 && (
              <div className="mentorship-empty-card">No registrations yet for this session.</div>
            )}
          </div>
        </div>
      )}

      {/* SPEAKER FORM MODAL */}
      {showSpeakerForm && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingSpeaker ? 'Edit Guest Speaker' : 'Add Guest Speaker'}
          onClick={e => { if (e.target === e.currentTarget) setShowSpeakerForm(false); }}
        >
          <div className="modal-card modal-card--wide">
            <div className="modal-header">
              <div>
                <span className="modal-header-eyebrow">GUEST DIRECTORY</span>
                <h3>{editingSpeaker ? 'Edit Guest Speaker' : 'Add Guest Speaker'}</h3>
                <p>Add verified mentor details shown on session cards &amp; student bios.</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close speaker form"
                onClick={() => setShowSpeakerForm(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSpeaker} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
              <div className="modal-body-scroll">
                {speakerFormError && (
                  <div className="inline-message inline-message-error" role="alert">{speakerFormError}</div>
                )}
                <div className="modal-section">
                  <div className="modal-section-title"><Users size={13} /> 01 · Identity &amp; Role</div>
                  <div className="modal-upload-box">
                    <div className="modal-upload-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        {speakerForm.photo_url?.trim() ? (
                          <img
                            src={speakerForm.photo_url.trim()}
                            alt="Speaker preview"
                            className="modal-speaker-avatar-preview"
                          />
                        ) : (
                          <span
                            className="modal-speaker-avatar-preview"
                            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#92978F' }}
                          >
                            <ImagePlus size={22} />
                          </span>
                        )}
                        <div className="modal-upload-copy">
                          <b>Speaker Photo (Optional)</b>
                          <small>Square photo recommended · JPG, PNG, WebP · Max 5 MB</small>
                        </div>
                      </div>
                      <div className="modal-upload-actions">
                        <label className="button button-small" style={{ cursor: uploadingSpeakerPhoto ? 'wait' : 'pointer', flexDirection: 'row', gap: 6, margin: 0 }}>
                          <Upload size={14} /> {uploadingSpeakerPhoto ? 'Uploading…' : speakerForm.photo_url ? 'Replace' : 'Upload Photo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            disabled={uploadingSpeakerPhoto}
                            hidden
                            onChange={e => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              void uploadMentorshipMedia(file, 'speakers').then(url => {
                                if (url) setSpeakerForm(f => ({ ...f, photo_url: url }));
                              });
                            }}
                          />
                        </label>
                        {speakerForm.photo_url && (
                          <button
                            type="button"
                            className="subtle-button"
                            onClick={() => setSpeakerForm(f => ({ ...f, photo_url: '' }))}
                          >
                            <Trash2 size={14} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="url"
                      placeholder="Or paste speaker photo URL (https://...)"
                      value={speakerForm.photo_url || ''}
                      onChange={e => setSpeakerForm(f => ({ ...f, photo_url: e.target.value }))}
                    />
                  </div>
                  <div className="modal-grid-2">
                    <label>Full Name *
                      <input
                        type="text"
                        required
                        placeholder="e.g. Rohan Deshmukh"
                        value={speakerForm.full_name || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, full_name: e.target.value }))}
                      />
                    </label>
                    <label>Designation *
                      <input
                        type="text"
                        required
                        placeholder="e.g. Senior Software Engineer"
                        value={speakerForm.designation || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, designation: e.target.value }))}
                      />
                    </label>
                    <label>Mentor email
                      <input
                        type="email"
                        placeholder="mentor@example.com"
                        value={speakerForm.mentor_email || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, mentor_email: e.target.value }))}
                      />
                    </label>
                    <label>Current Organization *
                      <input
                        type="text"
                        required
                        placeholder="e.g. Google / TCS / Alumni"
                        value={speakerForm.organization || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, organization: e.target.value }))}
                      />
                    </label>
                    <label>Years of Experience
                      <input
                        type="number"
                        min="0"
                        max="60"
                        value={speakerForm.years_of_experience ?? 3}
                        onChange={e => setSpeakerForm(f => ({ ...f, years_of_experience: Number(e.target.value) || 0 }))}
                      />
                    </label>
                  </div>
                </div>

                <div className="modal-section">
                  <div className="modal-section-title"><Sparkles size={13} /> 02 · Links &amp; Biography</div>
                  <div className="modal-grid-2">
                    <label>LinkedIn Profile URL *
                      <input
                        type="url"
                        required
                        placeholder="https://linkedin.com/in/..."
                        value={speakerForm.linkedin_url || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, linkedin_url: e.target.value }))}
                      />
                    </label>
                    <label>Website / Portfolio (Optional)
                      <input
                        type="url"
                        placeholder="https://..."
                        value={speakerForm.website_url || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, website_url: e.target.value }))}
                      />
                    </label>
                    <label className="modal-span-full">Biography *
                      <textarea
                        required
                        rows={4}
                        placeholder="Short background, achievements, and what students will learn..."
                        value={speakerForm.biography || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, biography: e.target.value }))}
                      />
                    </label>
                    <label className="modal-span-full">Private Admin Notes
                      <input
                        type="text"
                        placeholder="Fee details, contact terms (never shown to students)..."
                        value={speakerForm.admin_notes || ''}
                        onChange={e => setSpeakerForm(f => ({ ...f, admin_notes: e.target.value }))}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <span className="modal-field-hint">Saved speakers appear immediately in the session speaker dropdown.</span>
                <div className="modal-actions">
                  <button type="button" className="subtle-button" onClick={() => setShowSpeakerForm(false)}>Cancel</button>
                  <button type="submit" className="button" disabled={loading}>
                    {loading ? 'Saving…' : editingSpeaker ? 'Save Speaker Changes' : 'Add Guest Speaker'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SESSION FORM MODAL */}
      {showSessionForm && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingSession ? 'Edit Mentorship Session' : 'Create Mentorship Session'}
          onClick={e => { if (e.target === e.currentTarget) setShowSessionForm(false); }}
        >
          <div className="modal-card modal-card--wide">
            <div className="modal-header">
              <div>
                <span className="modal-header-eyebrow">MENTORSHIP STUDIO</span>
                <h3>{editingSession ? 'Edit Mentorship Session' : 'Create Mentorship Session'}</h3>
                <p>Configure session details, schedule, pricing, and server-gated post-payment meeting link.</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close session form"
                onClick={() => setShowSessionForm(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSession} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
              <div className="modal-body-scroll">
                {sessionFormError && (
                  <div className="inline-message inline-message-error" role="alert">{sessionFormError}</div>
                )}
                {/* 01: Session Basics */}
                <div className="modal-section">
                  <div className="modal-section-title"><Sparkles size={13} /> 01 · Session Basics</div>

                  {speakers.length === 0 && (
                    <div className="modal-warn-banner">
                      <span>No guest speakers added yet — add a speaker first to publish a session.</span>
                      <button
                        type="button"
                        className="subtle-button"
                        onClick={() => {
                          setShowSessionForm(false);
                          setEditingSpeaker(null);
                          setTab('speakers');
                          setShowSpeakerForm(true);
                        }}
                      >
                        <UserPlus size={14} /> Add Speaker First
                      </button>
                    </div>
                  )}

                  <div className="modal-grid-2">
                    <label>Session Title *
                      <input
                        type="text"
                        required
                        placeholder="e.g. Placement Prep & Resume Tear-down"
                        value={sessionForm.title || ''}
                        onChange={e => setSessionForm(f => ({ ...f, title: e.target.value }))}
                      />
                    </label>
                    <label>Guest Speaker *
                      <select
                        required
                        value={sessionForm.guest_speaker_id || ''}
                        onChange={e => setSessionForm(f => ({ ...f, guest_speaker_id: e.target.value }))}
                      >
                        <option value="">Select Speaker</option>
                        {speakers.map(sp => (
                          <option key={sp.id} value={sp.id}>{sp.full_name} ({sp.designation})</option>
                        ))}
                      </select>
                    </label>
                    <label>Category
                      <select
                        value={sessionForm.category || 'career'}
                        onChange={e => setSessionForm(f => ({ ...f, category: e.target.value as MentorshipSession['category'] }))}
                      >
                        <option value="career">Career &amp; Placements</option>
                        <option value="tech">Tech &amp; Coding</option>
                        <option value="academic">Academic &amp; Exams</option>
                        <option value="design">Design</option>
                        <option value="finance">Finance</option>
                        <option value="entrepreneurship">Entrepreneurship</option>
                        <option value="general">General</option>
                      </select>
                    </label>
                    <label>Max Seats
                      <input
                        type="number"
                        min="1"
                        max="1000"
                        value={sessionForm.max_seats || 50}
                        onChange={e => setSessionForm(f => ({ ...f, max_seats: Number(e.target.value) || 50 }))}
                      />
                    </label>
                    <label className="modal-span-full">Short Description *
                      <input
                        type="text"
                        required
                        placeholder="One-line summary shown on the session card"
                        value={sessionForm.short_description || ''}
                        onChange={e => setSessionForm(f => ({ ...f, short_description: e.target.value }))}
                      />
                    </label>
                    <label className="modal-span-full">Full Description *
                      <textarea
                        required
                        rows={4}
                        placeholder="Detailed agenda, takeaways, Q&A format, and who should attend..."
                        value={sessionForm.full_description || ''}
                        onChange={e => setSessionForm(f => ({ ...f, full_description: e.target.value }))}
                      />
                    </label>
                  </div>
                </div>

                {/* 02: Schedule & Audience */}
                <div className="modal-section">
                  <div className="modal-section-title"><Calendar size={13} /> 02 · Schedule &amp; Audience</div>
                  <div className="modal-grid-3">
                    <label>Session Date *
                      <input
                        type="date"
                        required
                        value={sessionForm.session_date || ''}
                        onChange={e => setSessionForm(f => ({ ...f, session_date: e.target.value }))}
                      />
                    </label>
                    <label>Start Time (Asia/Kolkata) *
                      <input
                        type="time"
                        required
                        value={sessionForm.start_time || ''}
                        onChange={e => setSessionForm(f => ({ ...f, start_time: e.target.value }))}
                      />
                    </label>
                    <label>Duration (Minutes) *
                      <input
                        type="number"
                        min="15"
                        max="480"
                        required
                        value={sessionForm.duration_minutes || 60}
                        onChange={e => setSessionForm(f => ({ ...f, duration_minutes: Number(e.target.value) || 60 }))}
                      />
                    </label>
                  </div>
                  <div className="modal-grid-2">
                    <label>Language
                      <input
                        type="text"
                        placeholder="English / Hinglish"
                        value={sessionForm.language || 'English'}
                        onChange={e => setSessionForm(f => ({ ...f, language: e.target.value }))}
                      />
                    </label>
                    <label>Level
                      <select
                        value={sessionForm.difficulty_level || 'All Levels'}
                        onChange={e => setSessionForm(f => ({ ...f, difficulty_level: e.target.value }))}
                      >
                        <option value="All Levels">All Levels</option>
                        <option value="Beginner">Beginner</option>
                        <option value="Intermediate">Intermediate</option>
                        <option value="Advanced">Advanced</option>
                      </select>
                    </label>
                  </div>
                </div>

                {/* 03: Meeting Link & Media */}
                <div className="modal-section">
                  <div className="modal-section-title"><Video size={13} /> 03 · Meeting Link &amp; Cover</div>
                  <div className="modal-grid-2">
                    <label>Meeting Platform
                      <select
                        value={sessionForm.meeting_platform || 'Google Meet'}
                        onChange={e => setSessionForm(f => ({ ...f, meeting_platform: e.target.value }))}
                      >
                        <option value="Google Meet">Google Meet (Native Server-Gated)</option>
                        <option value="Zoom">Zoom</option>
                        <option value="Campus Seminar Hall">Campus Seminar Hall</option>
                        <option value="SuperProfile">SuperProfile (Optional External)</option>
                      </select>
                    </label>
                    {['Google Meet', 'Zoom'].includes(sessionForm.meeting_platform || 'Google Meet') ? (
                      <label>Private Meeting URL (Required Before Publishing)
                        <input
                          type="url"
                          value={sessionForm.google_meet_url || ''}
                          onChange={e => setSessionForm(f => ({ ...f, google_meet_url: e.target.value.trim() }))}
                          placeholder={sessionForm.meeting_platform === 'Zoom' ? 'https://zoom.us/j/…' : 'https://meet.google.com/…'}
                        />
                      </label>
                    ) : (
                      <div className="modal-info-banner" style={{ alignSelf: 'end' }}>
                        <span>Join details are shared according to your selected platform.</span>
                      </div>
                    )}
                    <div className="modal-upload-box modal-span-full">
                      <div className="modal-upload-row">
                        <div className="modal-upload-copy">
                          <b>Cover Photo (Recommended 1280×720)</b>
                          <small>Upload directly from your device · JPG, PNG, WebP, GIF · Max 5 MB</small>
                        </div>
                        <div className="modal-upload-actions">
                          <label className="button button-small" style={{ cursor: uploadingCover ? 'wait' : 'pointer', flexDirection: 'row', gap: 6, margin: 0 }}>
                            <Upload size={14} /> {uploadingCover ? 'Uploading…' : sessionForm.cover_image_url ? 'Replace Cover' : 'Upload Cover'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              disabled={uploadingCover}
                              hidden
                              onChange={e => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                void uploadMentorshipMedia(file, 'covers').then(url => {
                                  if (url) setSessionForm(f => ({ ...f, cover_image_url: url }));
                                });
                              }}
                            />
                          </label>
                          {sessionForm.cover_image_url && (
                            <button
                              type="button"
                              className="subtle-button"
                              onClick={() => setSessionForm(f => ({ ...f, cover_image_url: '' }))}
                            >
                              <Trash2 size={14} /> Remove
                            </button>
                          )}
                        </div>
                      </div>
                      {sessionForm.cover_image_url?.trim().startsWith('https://') && (
                        <img
                          src={sessionForm.cover_image_url.trim()}
                          alt="Session cover preview"
                          className="modal-cover-preview"
                        />
                      )}
                      <label style={{ marginTop: 2 }}>Cover Image URL (Recommended 1280×720)
                        <input
                          type="url"
                          value={sessionForm.cover_image_url || ''}
                          onChange={e => setSessionForm(f => ({ ...f, cover_image_url: e.target.value }))}
                          placeholder="Or paste cover image URL (https://.../cover-1280x720.jpg)"
                        />
                      </label>
                    </div>
                    <label className="modal-span-full">Optional SuperProfile Booking URL (Disabled until approved)
                      <input
                        type="url"
                        value={sessionForm.external_booking_url || ''}
                        onChange={e => setSessionForm(f => ({
                          ...f,
                          external_booking_url: e.target.value,
                          external_provider: e.target.value.trim() ? 'superprofile' : '',
                        }))}
                        placeholder="https://superprofile.bio/..."
                      />
                    </label>
                    <label className="modal-check-card modal-span-full">
                      <input
                        type="checkbox"
                        checked={Boolean(sessionForm.external_booking_approved)}
                        onChange={e => setSessionForm(f => ({ ...f, external_booking_approved: e.target.checked }))}
                      />
                      <span>Approve &amp; publish external SuperProfile booking link on student page</span>
                    </label>
                  </div>
                </div>

                {/* 04: Pricing & Post-Payment Gate */}
                <div className="modal-section">
                  <div className="modal-section-title"><IndianRupee size={13} /> 04 · Pricing &amp; Payment Gate</div>
                  <div className="modal-grid-2" style={{ alignItems: 'end' }}>
                    <label>Pricing Type
                      <div className="modal-segmented" role="group" aria-label="Pricing Type">
                        <button
                          type="button"
                          className={sessionForm.is_free ? 'is-active' : ''}
                          onClick={() => setSessionForm(f => ({ ...f, is_free: true, price_paise: 0 }))}
                        >
                          Free Session
                        </button>
                        <button
                          type="button"
                          className={!sessionForm.is_free ? 'is-active' : ''}
                          onClick={() => setSessionForm(f => ({ ...f, is_free: false, price_paise: f.price_paise || 19900 }))}
                        >
                          Paid (INR)
                        </button>
                      </div>
                    </label>
                    {!sessionForm.is_free ? (
                      <label>Price in Rupees (₹) *
                        <div className="modal-input-with-prefix">
                          <span className="modal-input-prefix">₹</span>
                          <input
                            type="number"
                            min="1"
                            required
                            value={(sessionForm.price_paise || 0) / 100}
                            onChange={e => setSessionForm(f => ({ ...f, price_paise: Math.round(Number(e.target.value) * 100) }))}
                          />
                        </div>
                      </label>
                    ) : (
                      <div className="modal-info-banner">
                        <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>Students get instant confirmation and access on free sessions.</span>
                      </div>
                    )}
                  </div>
                  {!sessionForm.is_free && (
                    <div className="modal-info-banner">
                      <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>Meeting URL stays locked on the server until you verify the student&apos;s payment inside <strong>Bookings</strong>.</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <span className="modal-field-hint">
                  Draft saves privately. Going Live publishes immediately to students.
                </span>
                <div className="modal-actions">
                  <button type="button" className="subtle-button" onClick={() => setShowSessionForm(false)}>Cancel</button>
                  <button
                    type="button"
                    className="subtle-button"
                    disabled={loading}
                    onClick={() => void saveSessionWithMode('draft')}
                  >
                    {loading ? 'Saving…' : 'Save as Draft'}
                  </button>
                  <button
                    type="button"
                    className="button button-small"
                    disabled={loading}
                    onClick={() => void saveSessionWithMode('published')}
                  >
                    {loading ? 'Publishing…' : 'Save & Go Live'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {refundTarget && (
        <AdminRefundModal
          target={refundTarget}
          onClose={() => setRefundTarget(null)}
          onSuccess={msg => {
            onMessage(msg);
            void loadAllData();
          }}
        />
      )}
    </div>
  );
}
