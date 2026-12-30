import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BookOpenCheck,
  Briefcase,
  Check,
  Clock3,
  FileCheck2,
  FileText,
  Gift,
  GraduationCap,
  MapPin,
  Mic,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { formatOrderLifecycleLabel } from '../lib/workflowState.js';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import {
  SLOT_TYPE_LABELS,
  formatMentorshipPrice,
  formatSlotDateIst,
  formatSlotTimeIst,
  type MentorshipSlot,
} from '../lib/mentorshipCore';
import { EmptyState, MetricCard, StatusBadge, SurfaceCard } from './ui/AppStitchUIComponents';
import { StudentConsoleShell } from './StudentConsoleShell';
import './campus-home-hub.css';

interface HomeOrder {
  id: string;
  status?: string;
  page_count?: number;
  final_quote?: number;
  pickup_location?: string;
  created_at?: string;
  deadline_at?: string;
}

interface HomeBooking {
  id: string;
  booking_status?: string;
  google_meet_url?: string | null;
  session?: {
    title?: string;
    session_date?: string;
    start_time?: string;
  } | null;
}

const QUICK_SERVICES = [
  {
    id: 'manuals',
    title: 'Lab Manuals',
    subtitle: 'Handwritten',
    tag: 'POPULAR',
    to: '/app/orders/new',
    icon: BookOpen,
    featured: true,
    keywords: 'manual handwritten practical lab assignment order write',
  },
  {
    id: 'mentorship',
    title: '1:1 Mentorship',
    subtitle: 'Google Meet',
    tag: 'LIVE',
    to: '/mentorship',
    icon: Video,
    featured: false,
    keywords: 'mentor 1:1 call guidance career meet interview',
  },
  {
    id: 'notes',
    title: 'Notes & PYQs',
    subtitle: 'Instant PDF',
    tag: 'STORE',
    to: '/library/store',
    icon: BookOpenCheck,
    featured: false,
    keywords: 'notes pyq pdf library store exam study',
  },
  {
    id: 'services',
    title: 'Mini-Services',
    subtitle: 'From ₹99',
    tag: 'FAST',
    to: '/app/services',
    icon: Briefcase,
    featured: false,
    keywords: 'viva resume ats report ieee sop lor mock interview',
  },
  {
    id: 'wallet',
    title: 'Echo Wallet',
    subtitle: 'Top-up ₹10+',
    tag: 'CASHFREE',
    to: '/app/wallet',
    icon: Wallet,
    featured: false,
    keywords: 'wallet balance upi topup cashfree credits add money',
  },
  {
    id: 'refer',
    title: 'Refer & Earn',
    subtitle: '₹25 Bonus',
    tag: 'REWARD',
    to: '/app/refer',
    icon: Gift,
    featured: false,
    keywords: 'refer earn bonus ambassador invite friend',
  },
] as const;

const TRENDING_MINI_SERVICES = [
  {
    key: 'viva_qa_pack',
    title: 'Viva Q&A Revision Pack',
    eta: '24 hrs',
    price: '₹99',
    desc: 'Top 25 expected external viva questions + crisp answers for your lab subject.',
    icon: BookOpenCheck,
  },
  {
    key: 'ats_resume_review',
    title: 'ATS Resume Review',
    eta: '24–48 hrs',
    price: '₹149',
    desc: 'Clean LaTeX/PDF layout, keywords & placement-ready bullet upgrades.',
    icon: FileCheck2,
  },
  {
    key: 'project_report_formatting',
    title: 'Project Report Formatting',
    eta: '48 hrs',
    price: '₹199',
    desc: 'IEEE / college format: TOC, page numbers, citations, diagrams & cover.',
    icon: FileText,
  },
  {
    key: 'sop_lor_review',
    title: 'SOP / LOR Polish',
    eta: '48–72 hrs',
    price: '₹299',
    desc: 'Structured editing & grammar polish for MS, M.Pharm, M.Tech applications.',
    icon: GraduationCap,
  },
  {
    key: 'mock_interview_call',
    title: '1:1 Mock Interview Call',
    eta: 'Scheduled',
    price: '₹399',
    desc: '45-min technical + HR mock interview with live feedback & notes.',
    icon: Mic,
  },
] as const;

function getInitials(name?: string) {
  if (!name) return 'ES';
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(p => p[0])
    .join('')
    .toUpperCase() || 'ES';
}

export function CampusHomeHub({
  onSignOut,
  signingOut,
}: {
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const { user, roles, profileDisplayName } = useAuth();
  const nav = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [orders, setOrders] = useState<HomeOrder[]>([]);
  const [walletPaise, setWalletPaise] = useState<number | null>(null);
  const [subjects, setSubjects] = useState<Array<{ id: string; name: string }>>([]);
  const [slots, setSlots] = useState<MentorshipSlot[]>([]);
  const [upcomingCall, setUpcomingCall] = useState<HomeBooking | null>(null);
  const [showProfileTip, setShowProfileTip] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('echo:onboarding-tip-dismissed') !== '1';
    } catch {
      return false;
    }
  });
  const dismissProfileTip = () => {
    setShowProfileTip(false);
    try {
      window.localStorage.setItem('echo:onboarding-tip-dismissed', '1');
    } catch {
      // Ignore storage errors in private browsing.
    }
  };

  const firstName = String(
    profileDisplayName
    || user?.user_metadata?.full_name
    || user?.user_metadata?.name
    || user?.email?.split('@')[0]
    || 'Student',
  ).trim().split(/\s+/)[0];

  useEffect(() => {
    if (!supabase || !user?.id) return;
    let active = true;

    void Promise.all([
      supabase
        .from('orders')
        .select('id,status,page_count,final_quote,pickup_location,created_at,deadline_at')
        .eq('customer_id', user.id)
        .order('created_at', { ascending: false })
        .limit(12),
      supabase
        .from('echo_wallets')
        .select('balance_paise')
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('subjects')
        .select('id,name')
        .eq('active', true)
        .order('name')
        .limit(10),
      supabase
        .from('public_mentorship_slots')
        .select('*')
        .order('slot_date', { ascending: true })
        .order('start_time', { ascending: true })
        .limit(8),
      supabase
        .from('mentorship_bookings')
        .select('id,booking_status,google_meet_url,session:mentorship_sessions(title,session_date,start_time)')
        .eq('student_id', user.id)
        .in('booking_status', ['paid', 'confirmed'])
        .order('created_at', { ascending: false })
        .limit(1),
    ]).then(([ordRes, walRes, subRes, slotRes, bkRes]) => {
      if (!active) return;
      if (!ordRes.error) setOrders((ordRes.data ?? []) as HomeOrder[]);
      if (!walRes.error && walRes.data?.balance_paise != null) {
        setWalletPaise(Number(walRes.data.balance_paise));
      }
      if (!subRes.error) setSubjects((subRes.data ?? []) as Array<{ id: string; name: string }>);
      if (!slotRes.error) setSlots((slotRes.data ?? []) as MentorshipSlot[]);
      if (!bkRes.error && Array.isArray(bkRes.data) && bkRes.data[0]) {
        setUpcomingCall(bkRes.data[0] as HomeBooking);
      }
    }).catch(() => undefined);

    return () => {
      active = false;
    };
  }, [user?.id]);

  const q = searchQuery.trim().toLowerCase();

  const filteredOrders = useMemo(
    () => (q
      ? orders.filter(o =>
        String(o.id || '').toLowerCase().includes(q)
        || String(o.status || '').toLowerCase().includes(q)
        || String(o.pickup_location || '').toLowerCase().includes(q),
      )
      : orders),
    [orders, q],
  );
  const activeOrders = useMemo(
    () => filteredOrders.filter(o => !['completed', 'cancelled', 'expired'].includes(String(o.status || ''))),
    [filteredOrders],
  );
  const needsActionOrders = useMemo(
    () => filteredOrders.filter(o => ['submitted', 'quoted', 'quote_confirmed'].includes(String(o.status || ''))),
    [filteredOrders],
  );
  const completedCount = useMemo(
    () => orders.filter(o => o.status === 'completed').length,
    [orders],
  );
  const recentOrders = filteredOrders.slice(0, 4);
  const primaryActiveOrder = activeOrders[0] || null;

  const filteredQuick = useMemo(
    () => (q ? QUICK_SERVICES.filter(s => `${s.title} ${s.subtitle} ${s.keywords}`.toLowerCase().includes(q)) : QUICK_SERVICES),
    [q],
  );
  const filteredMini = useMemo(
    () => (q ? TRENDING_MINI_SERVICES.filter(s => `${s.title} ${s.desc} ${s.price}`.toLowerCase().includes(q)) : TRENDING_MINI_SERVICES),
    [q],
  );
  const filteredSlots = useMemo(
    () => (q ? slots.filter(s => `${s.title} ${s.mentor_name || ''} ${s.session_type}`.toLowerCase().includes(q)) : slots),
    [q, slots],
  );
  const filteredSubjects = useMemo(
    () => (q ? subjects.filter(s => s.name.toLowerCase().includes(q)) : subjects),
    [q, subjects],
  );

  const hasWorkerRole = roles.includes('writer') || roles.includes('runner') || roles.includes('admin');
  const walletLabel = walletPaise !== null
    ? `₹${Math.round(walletPaise / 100).toLocaleString('en-IN')}`
    : 'Wallet';

  return (
    <StudentConsoleShell
      title={`Hi, ${firstName}.`}
      subtitle={user?.email || 'Student to student. On campus.'}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search active orders or pickup…"
      onSignOut={onSignOut}
      signingOut={signingOut}
      headerAction={
        <>
          <Link
            to="/app/wallet"
            className="chub-wallet-pill lg:hidden"
            aria-label={`Echo Wallet balance ${walletLabel}`}
            onClick={() => void triggerNativeHaptic('light')}
          >
            <Wallet size={14} aria-hidden="true" />
            <span>{walletLabel}</span>
          </Link>
          <Link
            className="button button-small hidden lg:inline-flex"
            to="/app/orders/new"
            onClick={() => void triggerNativeHaptic('light')}
          >
            Create new order <ArrowUpRight size={15} />
          </Link>
        </>
      }
    >
      {/* PHONE VIEW (< 1024px): Zomato / Swiggy-style Campus Home Hub in exact ECHO colors + real logo */}
      <div className="chub-mobile-only">
        <div className="chub-brand-bar">
          <div className="chub-brand-id">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="chub-brand-logo" />
            <span className="chub-campus-pill">
              <span className="chub-live-dot" aria-hidden="true" />
              <MapPin size={12} aria-hidden="true" />
              <span>On Campus · Live</span>
            </span>
          </div>

          {hasWorkerRole && (
            <div className="chub-role-switcher" aria-label="Switch workspace">
              {roles.includes('admin') && (
                <Link to="/admin" className="chub-role-chip chub-role-chip--admin">
                  <ShieldCheck size={13} aria-hidden="true" /> Admin
                </Link>
              )}
              {roles.includes('writer') && (
                <Link to="/app/writer" className="chub-role-chip">
                  <BookOpen size={13} aria-hidden="true" /> Writer
                </Link>
              )}
              {roles.includes('runner') && (
                <Link to="/app/runner" className="chub-role-chip">
                  <Truck size={13} aria-hidden="true" /> Runner
                </Link>
              )}
            </div>
          )}
        </div>

        <div className="chub-search-shell">
          <Search size={17} className="chub-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="chub-search-input"
            aria-label="Search manuals, mentors, notes, mini-services"
            placeholder="Search manuals, 1:1 mentors, viva packs…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="chub-search-clear"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
            >
              <X size={13} />
            </button>
          )}
        </div>

        {showProfileTip && !profileDisplayName && !q && (
          <div className="chub-earn-banner" role="status">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <h4>Complete your campus profile</h4>
                <p>Add your name, avatar &amp; saved pickup details for faster orders.</p>
              </div>
              <button
                type="button"
                className="chub-search-clear"
                aria-label="Dismiss profile tip"
                onClick={dismissProfileTip}
              >
                <X size={13} />
              </button>
            </div>
            <Link to="/app/profile" className="chub-btn-ghost">Open Profile <ArrowUpRight size={14} /></Link>
          </div>
        )}

        {primaryActiveOrder && !q && (
          <Link to="/app/orders" className="chub-live-strip" onClick={() => void triggerNativeHaptic('light')}>
            <div className="chub-live-left">
              <span className="chub-live-badge"><Clock3 size={17} /></span>
              <div className="chub-live-copy">
                <b>Order #{String(primaryActiveOrder.id).slice(0, 8).toUpperCase()} · {String(primaryActiveOrder.status || 'active').replaceAll('_', ' ')}</b>
                <small>
                  {primaryActiveOrder.page_count ? `${primaryActiveOrder.page_count} pages` : 'Manual order'}
                  {primaryActiveOrder.pickup_location ? ` · ${primaryActiveOrder.pickup_location}` : ' · QR tracking'}
                </small>
              </div>
            </div>
            <span className="chub-live-cta">Track <ArrowRight size={12} /></span>
          </Link>
        )}

        {upcomingCall?.id && !q && (
          <a
            href={upcomingCall.google_meet_url || '/app/mentorship'}
            target={upcomingCall.google_meet_url ? '_blank' : undefined}
            rel={upcomingCall.google_meet_url ? 'noopener noreferrer' : undefined}
            className="chub-live-strip chub-live-strip--meet"
          >
            <div className="chub-live-left">
              <span className="chub-live-badge"><Video size={17} /></span>
              <div className="chub-live-copy">
                <b>{upcomingCall.session?.title || 'Upcoming 1:1 Mentorship'}</b>
                <small>
                  {formatSlotDateIst(upcomingCall.session?.session_date)} · {formatSlotTimeIst(upcomingCall.session?.start_time)}
                </small>
              </div>
            </div>
            <span className="chub-live-cta">{upcomingCall.google_meet_url ? 'Join' : 'View'} <ArrowRight size={12} /></span>
          </a>
        )}

        <section className="chub-section">
          <div className="chub-section-head">
            <div>
              <span className="chub-section-kicker">EXPLORE CAMPUS</span>
              <h3>What do you need today?</h3>
            </div>
          </div>
          <div className="chub-service-grid">
            {filteredQuick.map(item => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`chub-tile${item.featured ? ' chub-tile--featured' : ''}`}
                  onClick={() => void triggerNativeHaptic('light')}
                >
                  <div className="chub-tile-top">
                    <span className="chub-tile-icon"><Icon size={18} aria-hidden="true" /></span>
                    <span className="chub-tile-tag">{item.tag}</span>
                  </div>
                  <div className="chub-tile-copy">
                    <b>{item.title}</b>
                    <small>{item.subtitle}</small>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {!q && (
          <section className="chub-hero">
            <span className="chub-hero-eyebrow"><Sparkles size={11} /> 7-STAGE QR TRACKING</span>
            <h2>Need a handwritten manual?</h2>
            <p>Upload reference notes, review writer quotes, and pay safely via Cashfree or Echo Wallet.</p>
            <div className="chub-hero-actions">
              <Link to="/app/orders/new" className="chub-btn-lime">Order Manual <ArrowUpRight size={14} /></Link>
              <Link to="/app/pricing" className="chub-btn-ghost">Rates</Link>
            </div>
          </section>
        )}

        {!q && (
          <div className="chub-mini-metrics">
            <Link to="/app/orders" className="chub-mini-metric chub-mini-metric--lime">
              <small>Active</small>
              <b>{activeOrders.length}</b>
            </Link>
            <Link to="/app/orders" className="chub-mini-metric">
              <small>Completed</small>
              <b>{completedCount}</b>
            </Link>
            <Link to="/app/wallet" className="chub-mini-metric">
              <small>Wallet</small>
              <b>{walletPaise !== null ? `₹${Math.round(walletPaise / 100)}` : '₹0'}</b>
            </Link>
          </div>
        )}

        {(filteredSlots.length > 0 || !q) && (
          <section className="chub-section">
            <div className="chub-section-head">
              <div>
                <span className="chub-section-kicker">BOOK LIVE</span>
                <h3>1:1 Mentor Slots</h3>
              </div>
              <Link to="/mentorship#book" className="chub-section-link">See all <ArrowRight size={13} /></Link>
            </div>
            {filteredSlots.length > 0 ? (
              <div className="chub-rail">
                {filteredSlots.map(slot => (
                  <Link key={slot.id} to="/mentorship#book" className="chub-slot-item">
                    <div className="chub-offer-top">
                      <span className="chub-tile-tag">{SLOT_TYPE_LABELS[slot.session_type] || slot.session_type}</span>
                      <span className="chub-offer-price">{formatMentorshipPrice(slot.price_paise, slot.is_free)}</span>
                    </div>
                    <div className="chub-mentor-row">
                      <span className="chub-mentor-initials">{getInitials(slot.mentor_name)}</span>
                      <div className="chub-mentor-copy">
                        <b>{slot.mentor_name || 'Verified Mentor'}</b>
                        <small>{slot.duration_minutes} min · Google Meet</small>
                      </div>
                    </div>
                    <small style={{ color: '#C8CDC4', fontSize: 11.5 }}>
                      {formatSlotDateIst(slot.slot_date)} · {formatSlotTimeIst(slot.start_time)}
                    </small>
                    <div className="chub-offer-foot">
                      <span>Book 1:1 Slot</span>
                      <ArrowRight size={13} />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="chub-earn-banner">
                <div>
                  <h4>New 1:1 Mentor slots dropping soon</h4>
                  <p>Live Google Meet calls with instant link &amp; 30-min reminders.</p>
                </div>
                <Link to="/mentorship" className="chub-btn-ghost">Explore Mentors <ArrowUpRight size={14} /></Link>
              </div>
            )}
          </section>
        )}

        {filteredMini.length > 0 && (
          <section className="chub-section">
            <div className="chub-section-head">
              <div>
                <span className="chub-section-kicker">READY PACKS</span>
                <h3>Trending Mini-Services</h3>
              </div>
              <Link to="/app/services" className="chub-section-link">View all <ArrowRight size={13} /></Link>
            </div>
            <div className="chub-rail">
              {filteredMini.map(svc => {
                const Icon = svc.icon;
                return (
                  <Link key={svc.key} to="/app/services" className="chub-offer-item">
                    <div className="chub-offer-top">
                      <span className="chub-tile-icon"><Icon size={17} aria-hidden="true" /></span>
                      <span className="chub-offer-price">{svc.price}</span>
                    </div>
                    <div>
                      <span className="chub-offer-eta">{svc.eta}</span>
                      <h4>{svc.title}</h4>
                      <p>{svc.desc}</p>
                    </div>
                    <div className="chub-offer-foot">
                      <span>Book Now</span>
                      <ArrowRight size={13} />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {filteredSubjects.length > 0 && (
          <section className="chub-section">
            <div className="chub-section-head">
              <div>
                <span className="chub-section-kicker">QUICK ORDER</span>
                <h3>Popular subjects</h3>
              </div>
              <Link to="/app/explore" className="chub-section-link">Browse all <ArrowRight size={13} /></Link>
            </div>
            <div className="chub-subject-chips">
              {filteredSubjects.map(subj => (
                <Link key={subj.id} to="/app/explore" className="chub-subject-chip">{subj.name}</Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* DESKTOP VIEW (>= 1024px): Original ECHO SCRIBE Dashboard preserved untouched */}
      <div className="chub-desktop-only">
        <section className="rounded-[20px] bg-gradient-to-br from-[#222522] via-[#171817] to-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#263500] text-[#D7FF81] text-[11px] font-semibold uppercase tracking-[0.08em]">
              STUDENT WORKSPACE
            </span>
            <h2 className="font-headline text-[22px] sm:text-[26px] font-bold text-[#F5F5F0] m-0 mt-2">
              Need a handwritten manual?
            </h2>
            <p className="text-[13px] text-[#C8CDC4] m-0 mt-1 max-w-[520px]">
              Upload your reference notes, review transparent writer quotes, and track every campus handover step by step.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link className="button" to="/app/orders/new" onClick={() => void triggerNativeHaptic('light')}>
              Create New Order <ArrowUpRight size={16} />
            </Link>
            <Link className="subtle-button" to="/app/explore">
              Explore Manuals
            </Link>
          </div>
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <MetricCard
            title="ACTIVE ORDERS"
            value={String(activeOrders.length)}
            subtitle="Live pickup & writing progress"
            icon={BookOpen}
          />
          <MetricCard
            title="NEEDS ACTION"
            value={String(needsActionOrders.length)}
            subtitle="Quotes & Cashfree payments"
            icon={Clock3}
          />
          <MetricCard
            title="COMPLETED"
            value={String(completedCount)}
            subtitle={`${orders.length} total requests`}
            icon={Check}
          />
        </div>

        <section className="dashboard-list">
          <div className="list-heading">
            <div>
              <div className="eyebrow">LIVE TRACKING</div>
              <h2>Active orders</h2>
            </div>
            <Link to="/app/orders" className="text-[13px] font-semibold text-[#B6F20D] flex items-center gap-1 no-underline hover:underline">
              All orders <ArrowUpRight size={15} />
            </Link>
          </div>
          {activeOrders.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeOrders.slice(0, 4).map(o => (
                <SurfaceCard key={o.id} variant="interactive" onClick={() => nav('/app/orders')}>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <b className="font-mono-code text-[15px] text-[#F5F5F0]">Order #{String(o.id).slice(0, 8).toUpperCase()}</b>
                    <StatusBadge label={formatOrderLifecycleLabel({ ...o, status: String(o.status || 'submitted') })} variant={o.status === 'completed' ? 'success' : 'warning'} />
                  </div>
                  <small className="font-body text-[13px] text-[#92978F] block">
                    {o.page_count ? `${o.page_count} pages` : 'Manual request'}
                    {o.deadline_at ? ` · Due ${new Date(o.deadline_at).toLocaleDateString('en-IN')}` : ''}
                    {o.pickup_location ? ` · ${o.pickup_location}` : ''}
                  </small>
                </SurfaceCard>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={BookOpen}
              title="No active orders"
              description="Start a manual request to compare writer quotes and track pickup & return."
              action={
                <Link className="button button-small" to="/app/orders/new">
                  Create order <ArrowUpRight size={16} />
                </Link>
              }
            />
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="dashboard-list flex flex-col gap-3">
            <div className="list-heading">
              <div>
                <div className="eyebrow">QUICK SHORTCUTS</div>
                <h2>Campus tools</h2>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Link to="/app/explore" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Explore Manuals</b>
                <small className="text-[12px] text-[#92978F]">Courses &amp; subjects</small>
              </Link>
              <Link to="/app/orders" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Orders &amp; Receipts</b>
                <small className="text-[12px] text-[#92978F]">Payments &amp; tracking</small>
              </Link>
              <Link to="/app/profile" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Saved Addresses</b>
                <small className="text-[12px] text-[#92978F]">Academic profile</small>
              </Link>
              <Link to="/app/mentorship" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Mentorship</b>
                <small className="text-[12px] text-[#92978F]">1:1 slots &amp; calls</small>
              </Link>
            </div>
          </section>

          <section className="dashboard-list flex flex-col gap-3">
            <div className="list-heading">
              <div>
                <div className="eyebrow">CATALOGUE</div>
                <h2>Configured subjects</h2>
              </div>
              <Link to="/app/explore" className="text-[13px] font-semibold text-[#B6F20D] no-underline hover:underline">
                Browse all →
              </Link>
            </div>
            {subjects.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {subjects.map(subj => (
                  <Link
                    key={subj.id}
                    to="/app/explore"
                    className="min-h-[40px] px-3.5 rounded-full bg-[#222522] border border-[#343834] hover:border-[#B6F20D] text-[13px] font-medium text-[#F5F5F0] inline-flex items-center no-underline"
                  >
                    {subj.name}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[#92978F] m-0">
                Subjects are configured per course &amp; semester. Open <Link to="/app/explore" className="text-[#B6F20D] underline">Explore Manuals</Link> or enter any custom subject directly in your order request.
              </p>
            )}
          </section>
        </div>

        {recentOrders.length > 0 && (
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">RECENT ACTIVITY</div>
                <h2>Recent orders</h2>
              </div>
              <Link to="/app/orders" className="text-[13px] font-semibold text-[#B6F20D] no-underline hover:underline">View all <ArrowUpRight size={14} /></Link>
            </div>
            <div className="flex flex-col gap-2">
              {recentOrders.map(o => (
                <Link className="activity-row" key={o.id} to="/app/orders">
                  <span className="activity-icon"><Clock3 size={17} /></span>
                  <div>
                    <b className="font-mono-code">Order #{String(o.id).slice(0, 8).toUpperCase()}</b>
                    <small>{o.created_at ? new Date(o.created_at).toLocaleDateString('en-IN') : '—'}{o.final_quote ? ` · ₹${o.final_quote}` : ''}</small>
                  </div>
                  <span className="status-tag">{String(o.status || 'submitted').replaceAll('_', ' ')}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {hasWorkerRole ? (
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">YOUR PORTALS</div>
                <h2>Authorized workspaces</h2>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {roles.includes('writer') && <Link className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline" to="/app/writer"><span className="text-[11px] font-semibold text-[#B6F20D]">WRITER</span><h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Writer workspace</h3><p className="text-[12px] text-[#92978F] m-0">Quotes, offers &amp; assigned manuals.</p></Link>}
              {roles.includes('runner') && <Link className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline" to="/app/runner"><span className="text-[11px] font-semibold text-[#B6F20D]">RUNNER</span><h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Runner dispatch</h3><p className="text-[12px] text-[#92978F] m-0">Pickups, handovers &amp; returns.</p></Link>}
              {roles.includes('admin') && <Link className="p-4 rounded-[14px] bg-[#263500] border border-[#B6F20D]/50 no-underline" to="/admin"><span className="text-[11px] font-semibold text-[#D7FF81]">ADMIN</span><h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Admin console</h3><p className="text-[12px] text-[#D7FF81]/80 m-0">Reviews, quotes, dispatch &amp; payouts.</p></Link>}
            </div>
          </section>
        ) : (
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">EARN ON CAMPUS</div>
                <h2>Join the campus network</h2>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link className="subtle-button" to="/join/writer">Apply as Writer <ArrowUpRight size={15} /></Link>
              <Link className="subtle-button" to="/join/delivery-partner">Apply as Runner <ArrowUpRight size={15} /></Link>
            </div>
          </section>
        )}
      </div>
    </StudentConsoleShell>
  );
}
