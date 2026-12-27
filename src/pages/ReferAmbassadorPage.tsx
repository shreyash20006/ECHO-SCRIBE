import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  Check,
  Copy,
  Gift,
  MessageCircle,
  Sparkles,
  Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { StudentConsoleShell } from '../components/StudentConsoleShell';

interface ReferralStats {
  code: string;
  uses_count: number;
  total_earned_paise: number;
}

interface AmbassadorApp {
  id: string;
  college_name: string;
  city: string;
  course_semester: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export function ReferAmbassadorPage() {
  const { user, profileDisplayName } = useAuth();
  const [stats, setStats] = useState<ReferralStats>({ code: '', uses_count: 0, total_earned_paise: 0 });
  const [redeemCode, setRedeemCode] = useState('');
  const [alreadyRedeemed, setAlreadyRedeemed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [ambApp, setAmbApp] = useState<AmbassadorApp | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);

  const [fullName, setFullName] = useState(profileDisplayName || '');
  const [collegeName, setCollegeName] = useState('');
  const [city, setCity] = useState('');
  const [courseSemester, setCourseSemester] = useState('');
  const [contactHandle, setContactHandle] = useState('');
  const [whyJoin, setWhyJoin] = useState('');

  useEffect(() => {
    if (profileDisplayName && !fullName) setFullName(profileDisplayName);
  }, [profileDisplayName, fullName]);

  const loadData = useCallback(async () => {
    if (!supabase || !user?.id) return;
    try {
      const codeRes = await supabase.rpc('get_or_create_referral_code');
      if (codeRes.error) {
        if (/does not exist|PGRST202|42883/i.test(`${codeRes.error.code || ''} ${codeRes.error.message || ''}`)) {
          setSchemaMissing(true);
          return;
        }
      }
      setSchemaMissing(false);
      const [rowRes, redRes, ambRes] = await Promise.all([
        supabase.from('referral_codes').select('code,uses_count,total_earned_paise').eq('user_id', user.id).maybeSingle(),
        supabase.from('referral_redemptions').select('id').eq('referred_user_id', user.id).maybeSingle(),
        supabase.from('campus_ambassadors').select('id,college_name,city,course_semester,status,created_at').eq('user_id', user.id).maybeSingle(),
      ]);
      if (rowRes.data) setStats(rowRes.data as ReferralStats);
      else if (typeof codeRes.data === 'string') setStats(s => ({ ...s, code: codeRes.data }));
      setAlreadyRedeemed(Boolean(redRes.data?.id));
      setAmbApp((ambRes.data as AmbassadorApp | null) ?? null);
    } catch {
      // Keep UI usable even before migration.
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const shareUrl = stats.code
    ? `https://www.echoscribe.shop/login?mode=signup&ref=${encodeURIComponent(stats.code)}`
    : 'https://www.echoscribe.shop';
  const whatsappText = encodeURIComponent(
    `Join ECHO SCRIBE for handwritten manuals, PYQs & notes! Use my referral code ${stats.code} to get ₹25 Echo Credits instantly: ${shareUrl}`,
  );

  const copyValue = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures.
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setMsg('');
    setErrMsg('');
    try {
      const { data, error } = await supabase.rpc('apply_referral_code', { p_code: redeemCode.trim() });
      if (error) {
        setErrMsg(error.message || 'Could not apply referral code.');
        return;
      }
      void supabase.functions
        .invoke('growth-notify', {
          body: { event: 'referral_redeemed' },
        })
        .catch(() => undefined);
      setMsg(typeof data === 'string' ? data : '₹25 Echo Credits added!');
      setRedeemCode('');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleAmbassadorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !user?.id || busy) return;
    setBusy(true);
    setMsg('');
    setErrMsg('');
    try {
      const { error } = await supabase.from('campus_ambassadors').insert({
        user_id: user.id,
        full_name: fullName.trim(),
        college_name: collegeName.trim(),
        city: city.trim(),
        course_semester: courseSemester.trim(),
        whatsapp_or_instagram: contactHandle.trim(),
        why_join: whyJoin.trim() || null,
      });
      if (error) {
        setErrMsg(error.message || 'Could not submit application.');
        return;
      }
      void supabase.functions
        .invoke('growth-notify', {
          body: { event: 'ambassador_applied' },
        })
        .catch(() => undefined);
      setMsg('Campus Ambassador application submitted! Confirmation sent to your email.');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudentConsoleShell
      title="Refer & Earn · Ambassadors"
      subtitle="Give ₹25, Get ₹25 Echo Credits on every classmate invite · Lead ECHO SCRIBE on your campus"
    >
      <div className="max-w-6xl w-full flex flex-col gap-6">
        {schemaMissing && (
          <div className="p-4 rounded-[14px] bg-[#2B240E] border border-[#F59E0B]/40 text-[#FDE68A] text-[13px]">
            Referral database setup is pending. Admin needs to run <code>20261227011500_echo_wallet_referrals_store_services.sql</code> in Supabase.
          </div>
        )}
        {msg && <div className="p-3.5 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[13px]">{msg}</div>}
        {errMsg && <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[13px]">{errMsg}</div>}

        {/* Referral Hero + Stats */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 p-6 rounded-[22px] bg-[#263500] border border-[#B6F20D]/40 flex flex-col justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#B6F20D]">
                <Gift size={15} /> Give ₹25 · Get ₹25 Echo Credits
              </span>
              <h2 className="font-headline text-[26px] sm:text-[30px] font-bold text-[#F5F5F0] m-0 mt-2">
                Invite your batch. Earn wallet cash.
              </h2>
              <p className="text-[13.5px] text-[#D7FF81] m-0 mt-1.5 leading-relaxed">
                Share your unique code in your college WhatsApp group. When a classmate redeems it, both of you instantly get <strong>₹25 Echo Credits</strong> inside your wallet!
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="px-4 py-2.5 rounded-[12px] bg-[#0A0A0A] border border-[#B6F20D]/50 font-mono-code text-[18px] font-bold tracking-widest text-[#B6F20D]">
                {stats.code || 'ECHO------'}
              </div>
              <button type="button" disabled={!stats.code} onClick={() => void copyValue(stats.code)} className="button">
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? 'Copied!' : 'Copy Code'}
              </button>
              <a
                href={`https://wa.me/?text=${whatsappText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="subtle-button"
              >
                <MessageCircle size={16} /> Share on WhatsApp
              </a>
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-2 gap-4">
            <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col justify-center gap-1">
              <Users size={18} className="text-[#B6F20D]" />
              <strong className="font-headline text-[32px] font-bold text-[#F5F5F0] leading-none mt-2">{stats.uses_count}</strong>
              <span className="text-[12px] text-[#92978F]">Friends Joined</span>
            </div>
            <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col justify-center gap-1">
              <Sparkles size={18} className="text-[#B6F20D]" />
              <strong className="font-headline text-[32px] font-bold text-[#86EFAC] leading-none mt-2">
                ₹{Math.round(Number(stats.total_earned_paise || 0) / 100)}
              </strong>
              <span className="text-[12px] text-[#92978F]">Credits Earned</span>
            </div>
            <div className="col-span-2 p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-2.5">
              <b className="text-[13.5px] text-[#F5F5F0]">Have a friend&apos;s code?</b>
              {alreadyRedeemed ? (
                <p className="text-[12.5px] text-[#86EFAC] m-0">Referral welcome bonus already claimed! Check your <Link to="/app/wallet" className="text-[#B6F20D] underline">Echo Wallet</Link>.</p>
              ) : (
                <form onSubmit={e => void handleRedeem(e)} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    value={redeemCode}
                    onChange={e => setRedeemCode(e.target.value.toUpperCase())}
                    placeholder="e.g. ECHO1A2B3C"
                    className="flex-1 min-w-[140px] rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3 py-2 text-[13.5px] text-[#F5F5F0] font-mono-code"
                  />
                  <button type="submit" disabled={busy || schemaMissing} className="button">
                    Claim ₹25
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Campus Ambassador Application */}
        <section className="p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#B6F20D]">
                <Award size={15} /> Campus Ambassador Program
              </span>
              <h3 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0 mt-1">Represent ECHO SCRIBE in your college</h3>
              <p className="text-[12.5px] text-[#92978F] m-0 mt-1">Earn bonus credits, certificate of leadership, and free access to mentorship bootcamps.</p>
            </div>
          </div>

          {ambApp ? (
            <div className="p-5 rounded-[14px] bg-[#222522] border border-[#B6F20D]/30 flex flex-wrap items-center justify-between gap-3">
              <div>
                <b className="text-[15px] text-[#F5F5F0] block">{ambApp.college_name} · {ambApp.city}</b>
                <small className="text-[12.5px] text-[#92978F]">{ambApp.course_semester} · Applied {new Date(ambApp.created_at).toLocaleDateString('en-IN')}</small>
              </div>
              <span className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase ${
                ambApp.status === 'approved'
                  ? 'bg-[#143520] text-[#86EFAC]'
                  : ambApp.status === 'rejected'
                    ? 'bg-[#3B1214] text-[#FCA5A5]'
                    : 'bg-[#2B240E] text-[#FCD34D]'
              }`}>
                {ambApp.status}
              </span>
            </div>
          ) : (
            <form onSubmit={e => void handleAmbassadorSubmit(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Full Name *</span>
                <input required value={fullName} onChange={e => setFullName(e.target.value)} className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>College / University *</span>
                <input required value={collegeName} onChange={e => setCollegeName(e.target.value)} placeholder="e.g. GHRCE Nagpur / RTMNU" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>City *</span>
                <input required value={city} onChange={e => setCity(e.target.value)} placeholder="Nagpur / Pune / Mumbai" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Course &amp; Semester *</span>
                <input required value={courseSemester} onChange={e => setCourseSemester(e.target.value)} placeholder="B.Pharm Sem 5 / B.Tech Sem 4" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4] md:col-span-2">
                <span>WhatsApp Group / Instagram Handle *</span>
                <input required value={contactHandle} onChange={e => setContactHandle(e.target.value)} placeholder="@yourhandle or group size (e.g. 120 students batch group)" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4] md:col-span-2">
                <span>Why do you want to lead ECHO SCRIBE on your campus?</span>
                <textarea rows={3} value={whyJoin} onChange={e => setWhyJoin(e.target.value)} className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0]" />
              </label>
              <div className="md:col-span-2">
                <button type="submit" disabled={busy || schemaMissing} className="button">
                  Apply as Campus Ambassador <ArrowRight size={16} />
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </StudentConsoleShell>
  );
}

export function AmbassadorPublicPage() {
  return (
    <div className="section-wrap page-frame">
      <div className="max-w-3xl mx-auto p-8 rounded-[24px] bg-[#171817] border border-[#343834] text-center flex flex-col items-center gap-4">
        <span className="w-14 h-14 rounded-2xl bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center">
          <Gift size={26} />
        </span>
        <div className="eyebrow" style={{ justifyContent: 'center' }}>ECHO SCRIBE / EARN ON CAMPUS</div>
        <h1 style={{ fontSize: 'clamp(32px, 5vw, 52px)', margin: 0 }}>
          Refer &amp; Earn <span>₹25 Credits</span>
        </h1>
        <p className="text-[14.5px] text-[#92978F] max-w-lg m-0 leading-relaxed">
          Invite classmates to ECHO SCRIBE — both of you earn <strong>₹25 Echo Credits</strong> inside your wallet. Want more? Apply to become your college&apos;s official <strong>Campus Ambassador</strong>!
        </p>
        <div className="flex flex-wrap gap-3 justify-center mt-2">
          <Link to="/login?next=/app/refer" className="button">
            Get My Referral Code <ArrowRight size={16} />
          </Link>
          <Link to="/pricing" className="subtle-button">View Pricing</Link>
        </div>
      </div>
    </div>
  );
}
