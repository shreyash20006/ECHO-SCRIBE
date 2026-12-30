import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Compass,
  Gift,
  PenLine,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { DEFAULT_AUTO_QUOTE_CONFIG, calculateAutoQuote } from '../lib/autoQuoteEngine';
import './home-growth-showcase.css';

const MINI_PACKS = [
  { time: '24 hrs', title: 'Viva Q&A Revision Pack', desc: 'Top 25 external viva Q&As tailored to your lab subject.', price: '₹99' },
  { time: '24–48 hrs', title: 'ATS Resume Review & Rewrite', desc: 'Keyword upgrades & clean placement-ready PDF layout.', price: '₹149' },
  { time: '48 hrs', title: 'Project Report Formatting', desc: 'IEEE/college formatting, TOC, citations & cover page.', price: '₹199' },
  { time: '48–72 hrs', title: 'SOP / LOR Polish', desc: 'Structured editing for MS, M.Pharm, M.Tech & fellowships.', price: '₹299' },
];

export function HomeGrowthShowcase() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [pages, setPages] = useState(30);
  const [course, setCourse] = useState<'B.Pharm' | 'B.Tech' | 'Other'>('B.Pharm');
  const [urgent, setUrgent] = useState(false);

  const [liveCounts, setLiveCounts] = useState<{ resources: number; opportunities: number } | null>(null);

  useEffect(() => {
    let active = true;
    const loadPublicCounts = async () => {
      if (!supabase) return;
      try {
        const [libRes, oppRes] = await Promise.all([
          supabase.from('library_resources').select('id', { count: 'exact', head: true }).eq('is_published', true),
          supabase.from('opportunities').select('id', { count: 'exact', head: true }).eq('status', 'published'),
        ]);
        if (!active) return;
        setLiveCounts({
          resources: Number(libRes.count || 0),
          opportunities: Number(oppRes.count || 0),
        });
      } catch {
        // Keep clean milestone fallbacks if counts are unavailable
      }
    };
    void loadPublicCounts();
    return () => { active = false; };
  }, []);

  const quote = useMemo(
    () => calculateAutoQuote(pages, urgent ? 24 : 96, DEFAULT_AUTO_QUOTE_CONFIG),
    [pages, urgent],
  );

  const handleLockQuote = () => {
    try {
      window.localStorage.setItem(
        'echo_pending_quote',
        JSON.stringify({ pages, course, urgent, estimatedTotalPaise: quote.customerTotalPaise, savedAt: Date.now() }),
      );
    } catch {
      // Storage unavailable
    }
    navigate(user ? '/app/orders/new' : '/login?mode=signup&next=%2Fapp%2Forders%2Fnew');
  };

  return (
    <section className="ehg-root" aria-label="Explore the ECHO SCRIBE student ecosystem">
      <div className="ehg-inner">
        {/* 1. Ecosystem Bento Grid */}
        <div className="flex flex-col gap-6">
          <div className="ehg-head">
            <div>
              <div className="ehg-eyebrow"><span className="ehg-dot" /> ONE CAMPUS SUPER-APP</div>
              <h2 className="ehg-h2">More than manuals.<br /><span>Your semester edge.</span></h2>
            </div>
            <p className="ehg-sub">
              Free PYQs, career roadmaps, internships, ₹99 viva packs, 1:1 mentors &amp; verified manual writers — built student-to-student.
            </p>
          </div>

          <div className="ehg-bento">
            <Link to="/library" className="ehg-tile ehg-tile--hero">
              <div className="ehg-tile-top">
                <span className="ehg-tile-icon"><BookOpen size={22} /></span>
                <span className="ehg-badge">FREE NOTES &amp; PYQS</span>
              </div>
              <h3 className="ehg-tile-title">Digital Library &amp; Notes Store</h3>
              <p className="ehg-tile-desc">
                Semester-wise B.Pharm, B.Tech &amp; core notes, lab records, and previous year question papers. Creators keep 70% on every sale.
              </p>
              <span className="ehg-tile-cta">Browse free notes <ArrowRight size={15} /></span>
            </Link>

            <Link to={user ? '/app/orders/new' : '/login?mode=signup&next=%2Fapp%2Forders%2Fnew'} className="ehg-tile ehg-tile--lime">
              <div className="ehg-tile-top">
                <span className="ehg-tile-icon"><PenLine size={21} /></span>
                <span className="ehg-badge">QR + OTP TRACKED</span>
              </div>
              <h3 className="ehg-tile-title">Handwritten Manuals</h3>
              <p className="ehg-tile-desc">
                Upload reference PDFs, get a zero-loss instant quote, and track every campus pickup &amp; handover live.
              </p>
              <span className="ehg-tile-cta">Order now <ArrowUpRight size={16} /></span>
            </Link>

            <Link to="/opportunities" className="ehg-tile">
              <div className="ehg-tile-top">
                <span className="ehg-tile-icon"><Briefcase size={20} /></span>
                <span className="ehg-badge">VERIFIED</span>
              </div>
              <h3 className="ehg-tile-title">Opportunities Board</h3>
              <p className="ehg-tile-desc">Curated internships, hackathons, scholarships &amp; paid campus roles updated regularly.</p>
              <span className="ehg-tile-cta">Explore openings <ArrowRight size={14} /></span>
            </Link>

            <Link to="/mentorship" className="ehg-tile">
              <div className="ehg-tile-top">
                <span className="ehg-tile-icon"><Sparkles size={20} /></span>
                <span className="ehg-badge">1:1 GOOGLE MEET</span>
              </div>
              <h3 className="ehg-tile-title">Mentor Sessions</h3>
              <p className="ehg-tile-desc">Book 1:1 guidance with instant Meet link, confirmation email &amp; 30-min reminder.</p>
              <span className="ehg-tile-cta">Book a slot <ArrowRight size={14} /></span>
            </Link>

            <Link to="/roadmap" className="ehg-tile">
              <div className="ehg-tile-top">
                <span className="ehg-tile-icon"><Compass size={20} /></span>
                <span className="ehg-badge">FREE GUIDE</span>
              </div>
              <h3 className="ehg-tile-title">Career Roadmaps</h3>
              <p className="ehg-tile-desc">Clear semester-by-semester B.Pharm &amp; B.Tech paths for placements, GPAT, GATE &amp; MS.</p>
              <span className="ehg-tile-cta">Open roadmaps <ArrowRight size={14} /></span>
            </Link>
          </div>
        </div>

        {/* 2. Honest Live Campus Stats */}
        <div className="ehg-stats">
          <div className="ehg-stat-box">
            <span className="ehg-stat-num">{liveCounts && liveCounts.resources > 0 ? `${liveCounts.resources}+` : '24/7'}</span>
            <span className="ehg-stat-label">{liveCounts && liveCounts.resources > 0 ? 'Study Resources Live' : 'Free Library Access'}</span>
            <span className="ehg-stat-hint">Notes, PYQs &amp; lab guides</span>
          </div>
          <div className="ehg-stat-box">
            <span className="ehg-stat-num">70%</span>
            <span className="ehg-stat-label">Creator Revenue Share</span>
            <span className="ehg-stat-hint">On every paid notes sale</span>
          </div>
          <div className="ehg-stat-box">
            <span className="ehg-stat-num">₹10+</span>
            <span className="ehg-stat-label">Echo Wallet Top-Up</span>
            <span className="ehg-stat-hint">Cashfree instant UPI receipt</span>
          </div>
          <div className="ehg-stat-box">
            <span className="ehg-stat-num">{liveCounts && liveCounts.opportunities > 0 ? `${liveCounts.opportunities}+` : '₹25'}</span>
            <span className="ehg-stat-label">{liveCounts && liveCounts.opportunities > 0 ? 'Live Opportunities' : 'Referral Bonus Each'}</span>
            <span className="ehg-stat-hint">{liveCounts && liveCounts.opportunities > 0 ? 'Internships & hackathons' : 'For you & your friend'}</span>
          </div>
        </div>

        {/* 3. Public Interactive Instant Quote Calculator */}
        <div className="flex flex-col gap-5">
          <div className="ehg-head">
            <div>
              <div className="ehg-eyebrow"><Zap size={13} /> INSTANT ESTIMATE · NO LOGIN NEEDED</div>
              <h2 className="ehg-h2">Check your price <span>in 3 seconds.</span></h2>
            </div>
            <p className="ehg-sub">Slide page count, pick urgency, and lock your estimate straight into your order request.</p>
          </div>

          <div className="ehg-calc">
            <div className="ehg-calc-left">
              <div>
                <div className="ehg-calc-label">
                  <span>Estimated Pages</span>
                  <b>{pages} pages</b>
                </div>
                <input
                  type="range"
                  min={10}
                  max={120}
                  step={5}
                  value={pages}
                  aria-label="Estimated manual pages"
                  onChange={e => setPages(Number(e.target.value))}
                  className="ehg-range"
                />
              </div>

              <div>
                <div className="ehg-calc-label"><span>Course</span></div>
                <div className="ehg-pill-group">
                  {(['B.Pharm', 'B.Tech', 'Other'] as const).map(c => (
                    <button
                      key={c}
                      type="button"
                      className={`ehg-chip${course === c ? ' is-active' : ''}`}
                      onClick={() => setCourse(c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="ehg-calc-label"><span>Delivery Speed</span></div>
                <div className="ehg-pill-group">
                  <button type="button" className={`ehg-chip${!urgent ? ' is-active' : ''}`} onClick={() => setUrgent(false)}>
                    Standard (3–5 days)
                  </button>
                  <button type="button" className={`ehg-chip${urgent ? ' is-active' : ''}`} onClick={() => setUrgent(true)}>
                    Urgent (&lt; 48 hrs · 1.25×)
                  </button>
                </div>
              </div>
            </div>

            <div className="ehg-calc-right">
              <div>
                <small style={{ color: '#9da398', fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
                  Indicative Total ({course} · {pages}p)
                </small>
                <div className="ehg-price-big">₹{Math.round(quote.customerTotalPaise / 100)}</div>
              </div>

              <div className="ehg-calc-rows">
                <div className="ehg-calc-row"><span>Writing service</span><b>₹{Math.round(quote.subtotalPaise / 100)}</b></div>
                <div className="ehg-calc-row"><span>Tracked campus delivery</span><b>₹{Math.round(quote.runnerFeePaise / 100)}</b></div>
                <div className="ehg-calc-row"><span>Pay now (30% advance)</span><b style={{ color: '#d7ff81' }}>₹{Math.round(quote.advanceDuePaise / 100)}</b></div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button type="button" className="ehg-cta-primary" onClick={handleLockQuote}>
                  {user ? 'Continue to Order Request' : 'Lock Quote & Sign In Free'} <ArrowUpRight size={17} />
                </button>
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 11.5, color: '#9da398' }}>
                  <ShieldCheck size={13} style={{ color: '#b6f20d' }} /> Cashfree protected · Final quote confirmed first
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 4. Mini-Services Impulse Packs */}
        <div className="flex flex-col gap-5">
          <div className="ehg-head">
            <div>
              <div className="ehg-eyebrow"><span className="ehg-dot" /> QUICK STUDENT PACKS</div>
              <h2 className="ehg-h2">Exam week? <span>Sorted fast.</span></h2>
            </div>
            <Link to="/services" className="ehg-cta-ghost">View all mini-services <ArrowRight size={14} /></Link>
          </div>
          <div className="ehg-packs">
            {MINI_PACKS.map(p => (
              <Link key={p.title} to="/services" className="ehg-pack">
                <span className="ehg-pack-time">{p.time}</span>
                <h3 className="ehg-pack-title">{p.title}</h3>
                <p className="ehg-tile-desc">{p.desc}</p>
                <span className="ehg-pack-price">{p.price}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* 5. ₹25 Referral & Campus Earning Strip */}
        <div className="ehg-ref">
          <div style={{ maxWidth: 580 }}>
            <div className="ehg-eyebrow"><Gift size={14} /> CLAIM FREE ECHO CREDITS</div>
            <h2 className="ehg-h2" style={{ fontSize: 'clamp(28px, 4.5vw, 46px)' }}>
              Invite friends. <span>Get ₹25 each.</span>
            </h2>
            <p className="ehg-sub" style={{ marginTop: 10, maxWidth: 520 }}>
              Every classmate who joins with your link unlocks ₹25 Echo Wallet credits for both of you — spendable on Notes &amp; Mini-Services.
            </p>
          </div>
          <div className="ehg-ref-actions">
            <Link to={user ? '/app/refer' : '/login?mode=signup&next=%2Fapp%2Frefer'} className="ehg-cta-primary" style={{ width: 'auto', padding: '12px 24px' }}>
              Claim ₹25 Credit <ArrowUpRight size={16} />
            </Link>
            <Link to="/join/writer" className="ehg-cta-ghost">Become a Writer</Link>
            <Link to="/join/delivery-partner" className="ehg-cta-ghost">Join as Runner</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
