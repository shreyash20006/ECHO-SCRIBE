import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Briefcase,
  Compass,
  Gift,
  Home,
  Search,
  Sparkles,
  UserRound,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { CampusLoggedInBar } from '../components/CampusLoggedInBar';
import { MINI_SERVICES } from './MiniServicesPage';
import { supabase } from '../lib/supabase';
import { isNativeApp, openExternalUrl } from '../lib/nativeBridge';
import {
  formatMentorshipPrice,
  formatSlotDateIst,
  formatSlotTimeIst,
  isMissingMentorshipSchemaError,
  type MentorshipSlot,
} from '../lib/mentorshipCore';
import { formatOrderLifecycleLabel } from '../lib/workflowState.js';
import {
  getPostLoginLandingOption,
  getStaffConsoleLinks,
  resolveCampusSearchPath,
} from '../lib/postLoginLanding';
import './campus-home.css';

type OrderRow = {
  id: string;
  status?: string | null;
  page_count?: number | null;
  pickup_location?: string | null;
  deadline_at?: string | null;
};

type UpcomingBooking = {
  id: string;
  booking_status: string;
  payment_status: string;
  google_meet_url?: string | null;
  session_type?: string | null;
  session?: { title?: string | null; session_date?: string | null; start_time?: string | null } | null;
};

type SubjectRow = { id: string; name: string };

const SERVICE_TILES: Array<{
  id: string;
  label: string;
  hint: string;
  to?: string;
  icon: typeof BookOpen;
}> = [
  { id: 'manuals', label: 'Lab Manuals', hint: 'Browse subjects', to: '/app/explore', icon: Compass },
  { id: 'mentorship', label: '1:1 Mentorship', hint: 'Book a mentor', to: '/mentorship', icon: Sparkles },
  { id: 'notes', label: 'Notes & PYQs', hint: 'Digital library', to: '/library/store', icon: BookOpen },
  { id: 'services', label: 'Mini-Services', hint: 'Fixed-price help', to: '/app/services', icon: Briefcase },
  { id: 'wallet', label: 'Echo Wallet', hint: 'Balance & top-up', to: '/app/wallet', icon: Wallet },
  { id: 'refer', label: 'Refer & Earn', hint: 'Campus rewards', to: '/app/refer', icon: Gift },
];

function firstNameFrom(displayName: string, email?: string | null): string {
  const source = displayName.trim() || String(email || '').split('@')[0] || 'there';
  return source.split(/\s+/)[0] || 'there';
}

const BOTTOM_TABS = [
  { id: 'home', label: 'Home', to: '/app', icon: Home },
  { id: 'manuals', label: 'Manuals', to: '/app/explore', icon: Compass },
  { id: 'orders', label: 'Orders', to: '/app/orders', icon: BookOpen },
  { id: 'wallet', label: 'Wallet', to: '/app/wallet', icon: Wallet },
  { id: 'profile', label: 'Profile', to: '/app/profile', icon: UserRound },
] as const;

function isUpcomingIst(dateStr?: string | null, timeStr?: string | null): boolean {
  if (!dateStr) return false;
  const stamp = `${String(dateStr).slice(0, 10)}T${String(timeStr || '23:59').slice(0, 5)}:00+05:30`;
  const parsed = new Date(stamp);
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() >= Date.now() - 30 * 60 * 1000;
}

export function CampusHomePage() {
  const { user, roles, profileDisplayName } = useAuth();
  const greetingName = firstNameFrom(
    String(profileDisplayName || user?.user_metadata?.full_name || user?.user_metadata?.name || ''),
    user?.email,
  );
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const nativeApp = isNativeApp();
  const landingOption = getPostLoginLandingOption();
  const staffLinks = getStaffConsoleLinks(roles);

  const [query, setQuery] = useState('');
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [bookings, setBookings] = useState<UpcomingBooking[]>([]);
  const [slots, setSlots] = useState<MentorshipSlot[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [miniOrderCounts, setMiniOrderCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!supabase || !user?.id) return;
    let active = true;

    void supabase
      .from('orders')
      .select('id,status,page_count,pickup_location,deadline_at')
      .eq('customer_id', user.id)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (active) setOrders((data ?? []) as OrderRow[]);
      });

    void supabase
      .from('mentorship_bookings')
      .select('id, booking_status, payment_status, google_meet_url, session_type, session:mentorship_sessions(title, session_date, start_time)')
      .eq('student_id', user.id)
      .in('booking_status', ['paid', 'confirmed'])
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (active) setBookings((data ?? []) as UpcomingBooking[]);
      });

    void supabase
      .from('public_mentorship_slots')
      .select('*')
      .order('slot_date', { ascending: true })
      .order('start_time', { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error && !isMissingMentorshipSchemaError(error)) {
          setSlots([]);
          return;
        }
        setSlots(((data ?? []) as MentorshipSlot[]).filter(slot => slot.status === 'published' || !slot.status));
      });

    void supabase
      .from('subjects')
      .select('id,name')
      .eq('active', true)
      .order('name')
      .limit(16)
      .then(({ data }) => {
        if (active) setSubjects((data ?? []) as SubjectRow[]);
      });

    void supabase
      .from('mini_service_orders')
      .select('service_title')
      .then(({ data }) => {
        if (!active || !data) return;
        const counts: Record<string, number> = {};
        for (const row of data as Array<{ service_title?: string | null }>) {
          const title = String(row.service_title || '').trim();
          if (!title) continue;
          counts[title] = (counts[title] || 0) + 1;
        }
        setMiniOrderCounts(counts);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  const activeOrder = orders.find(order => !['completed', 'cancelled', 'expired'].includes(String(order.status || '')));
  const nextSession = bookings.find(booking => {
    const paid = booking.payment_status === 'success' || booking.booking_status === 'paid' || booking.booking_status === 'confirmed';
    return paid && isUpcomingIst(booking.session?.session_date, booking.session?.start_time);
  });

  const liveSlots = useMemo(
    () =>
      slots
        .filter(slot => slot.session_type === 'one_to_one' && isUpcomingIst(slot.slot_date, slot.start_time))
        .slice(0, 10),
    [slots],
  );

  const trendingServices = useMemo(() => {
    return [...MINI_SERVICES].sort((a, b) => (miniOrderCounts[b.title] || 0) - (miniOrderCounts[a.title] || 0));
  }, [miniOrderCounts]);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    navigate(resolveCampusSearchPath(query));
  };

  const isTabActive = (to: string) => {
    if (to === '/app') return pathname === '/app';
    return pathname.startsWith(to);
  };

  return (
    <div className="campus-home-shell echo-student-console">
      <header className="campus-home-topbar">
        <CampusLoggedInBar compact embedded />
        <nav className="campus-desktop-nav" aria-label="Campus desktop navigation">
          {BOTTOM_TABS.map(tab => (
            <Link key={tab.id} to={tab.to} className={isTabActive(tab.to) ? 'is-active' : undefined}>
              <tab.icon size={15} aria-hidden="true" />
              {tab.label}
            </Link>
          ))}
        </nav>
      </header>

      <div className="campus-home-body campus-home-enter">
        {landingOption === 'A' && staffLinks.length > 0 && (
          <div className="campus-staff-pills">
            {staffLinks.map(link => (
              <Link key={link.to} to={link.to}>{link.label}</Link>
            ))}
          </div>
        )}

        <section className="campus-hello" aria-label="Campus greeting">
          <p className="campus-hello-kicker">Campus home</p>
          <h1>Hi, {greetingName}</h1>
          <p>Manuals, mentors, notes, and campus help in one place.</p>
        </section>

        <form className="campus-search-panel" onSubmit={onSearch} role="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search campus services"
            aria-label="Search campus services"
          />
          <button type="submit">Search</button>
        </form>

        <section aria-label="Campus services">
          <div className="campus-tile-grid">
            {SERVICE_TILES.map(tile => {
              const Icon = tile.icon;
              if (!tile.to) {
                return (
                  <div key={tile.id} className="campus-service-tile is-soon">
                    <span className="campus-service-icon"><Icon size={18} aria-hidden="true" /></span>
                    <b>{tile.label}</b>
                    <small>Coming soon</small>
                  </div>
                );
              }
              return (
                <Link key={tile.id} to={tile.to} className="campus-service-tile" data-service={tile.id}>
                  <span className="campus-service-icon"><Icon size={20} aria-hidden="true" /></span>
                  <b>{tile.label}</b>
                  <small>{tile.hint}</small>
                </Link>
              );
            })}
          </div>
        </section>

        {(activeOrder || nextSession) && (
          <section className="campus-live-strip" aria-label="Live campus activity">
            {activeOrder && (
              <div className="campus-live-panel">
                <div>
                  <small className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B6F20D]">Active order</small>
                  <h2>#{String(activeOrder.id).slice(0, 8).toUpperCase()}</h2>
                  <p>
                    {formatOrderLifecycleLabel({ ...activeOrder, status: String(activeOrder.status || '') })}
                    {activeOrder.page_count ? ` · ${activeOrder.page_count} pages` : ''}
                    {activeOrder.pickup_location ? ` · ${activeOrder.pickup_location}` : ''}
                  </p>
                </div>
                <Link className="campus-book-btn" to="/app/orders">Track order</Link>
              </div>
            )}
            {nextSession && (
              <div className="campus-live-panel">
                <div>
                  <small className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B6F20D]">Upcoming 1:1</small>
                  <h2>{nextSession.session?.title || 'Paid mentorship session'}</h2>
                  <p>
                    {formatSlotDateIst(nextSession.session?.session_date)}
                    {' · '}
                    {formatSlotTimeIst(nextSession.session?.start_time)}
                  </p>
                </div>
                {nextSession.google_meet_url ? (
                  <a
                    className="campus-book-btn"
                    href={nextSession.google_meet_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={event => {
                      if (!nativeApp || !nextSession.google_meet_url) return;
                      event.preventDefault();
                      void openExternalUrl(nextSession.google_meet_url);
                    }}
                  >
                    Join Google Meet
                  </a>
                ) : (
                  <Link className="campus-book-btn" to="/app/mentorship">View booking</Link>
                )}
              </div>
            )}
          </section>
        )}

        <section>
          <div className="campus-section-head">
            <h2>Trending mini-services</h2>
            <Link to="/app/services">See all</Link>
          </div>
          {trendingServices.length > 0 ? (
            <div className="campus-carousel">
              {trendingServices.map(service => (
                <Link key={service.key} to="/app/services" className="campus-carousel-tile">
                  <b>{service.title}</b>
                  <small>{service.summary}</small>
                  <span className="campus-price">₹{service.price}</span>
                  <small>{service.eta}{miniOrderCounts[service.title] ? ` · ${miniOrderCounts[service.title]} campus orders` : ''}</small>
                </Link>
              ))}
            </div>
          ) : (
            <p className="campus-empty-copy">Mini-services will appear here once the catalogue is available.</p>
          )}
        </section>

        <section>
          <div className="campus-section-head">
            <h2>Live 1:1 mentor slots</h2>
            <Link to="/mentorship">Open booking</Link>
          </div>
          {liveSlots.length > 0 ? (
            <div className="campus-carousel">
              {liveSlots.map(slot => (
                <article key={slot.id} className="campus-carousel-tile">
                  <b>{slot.mentor_name || slot.title || 'Campus mentor'}</b>
                  <small>{slot.title}</small>
                  <small>{formatSlotDateIst(slot.slot_date)} · {formatSlotTimeIst(slot.start_time)}</small>
                  <span className="campus-price">{formatMentorshipPrice(slot.price_paise, slot.is_free)}</span>
                  <Link className="campus-book-btn" to={`/mentorship?slot=${encodeURIComponent(slot.id)}#book`}>
                    Book
                  </Link>
                </article>
              ))}
            </div>
          ) : (
            <p className="campus-empty-copy">No published 1:1 slots are open right now. Check Mentorship for the next release.</p>
          )}
        </section>

        <section>
          <div className="campus-section-head">
            <h2>Popular subjects</h2>
            <Link to="/app/explore">Browse manuals</Link>
          </div>
          {subjects.length > 0 ? (
            <div className="campus-carousel">
              {subjects.map(subject => (
                <Link key={subject.id} to={`/app/explore?q=${encodeURIComponent(subject.name)}`} className="campus-subject-chip">
                  {subject.name}
                </Link>
              ))}
            </div>
          ) : (
            <p className="campus-empty-copy">Subjects appear here after the academic catalogue is configured. You can still open Explore Manuals.</p>
          )}
        </section>
      </div>

      {!nativeApp && (
        <nav className="campus-home-bottom-nav" aria-label="Campus mobile navigation">
          {BOTTOM_TABS.map(tab => {
            const Icon = tab.icon;
            return (
              <Link key={tab.id} to={tab.to} className={isTabActive(tab.to) ? 'is-active' : undefined}>
                <Icon size={19} aria-hidden="true" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
