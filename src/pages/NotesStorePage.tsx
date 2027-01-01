import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Lock,
  ShoppingBag,
  Sparkles,
  Upload,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { fetchLibraryResources, type LibraryResource } from '../lib/digitalLibrary';
import { LibraryScreen } from './library/LibraryMotion';
import './digital-library.css';

export function NotesStorePage() {
  const { user, profileDisplayName } = useAuth();
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [purchasedIds, setPurchasedIds] = useState<Set<string>>(new Set());
  const [walletBalance, setWalletBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // Sell Notes form
  const [title, setTitle] = useState('');
  const [streamSlug, setStreamSlug] = useState<'pharmacy' | 'engineering' | 'medical'>('pharmacy');
  const [courseSlug, setCourseSlug] = useState('bpharm');
  const [semester, setSemester] = useState(1);
  const [subjectName, setSubjectName] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [suggestedPrice, setSuggestedPrice] = useState(49);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const allRes = await fetchLibraryResources({ sortBy: 'latest' });
      setResources(allRes);
      if (supabase && user?.id) {
        const [pRes, wRes] = await Promise.all([
          supabase.from('library_resource_purchases').select('resource_id').eq('user_id', user.id),
          supabase.from('echo_wallets').select('balance_paise').eq('user_id', user.id).maybeSingle(),
        ]);
        setPurchasedIds(new Set(((pRes.data ?? []) as Array<{ resource_id: string }>).map(r => r.resource_id)));
        setWalletBalance(Number(wRes.data?.balance_paise || 0));
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleBuy = async (res: LibraryResource) => {
    if (!supabase || !user?.id || busyId) return;
    setBusyId(res.id);
    setMsg('');
    setErrMsg('');
    try {
      const { error } = await supabase.rpc('purchase_library_resource_with_wallet', { p_resource_id: res.id });
      if (error) {
        setErrMsg(error.message || 'Could not unlock note.');
        return;
      }
      void supabase.functions
        .invoke('growth-notify', {
          body: { event: 'note_purchased', resource_id: res.id },
        })
        .catch(() => undefined);
      setMsg(`Unlocked "${res.title}"! Receipt sent to your email.`);
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleSellSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !user?.id || submitting) return;
    setSubmitting(true);
    setMsg('');
    setErrMsg('');
    try {
      const { data: insertedSub, error } = await supabase
        .from('library_contributor_submissions')
        .insert({
          user_id: user.id,
          title: title.trim(),
          stream_slug: streamSlug,
          course_slug: courseSlug.trim(),
          semester: Number(semester),
          subject_name: subjectName.trim(),
          description: description.trim() || null,
          file_url: fileUrl.trim(),
          author_name: profileDisplayName || user.email?.split('@')[0] || 'ECHO Topper',
          suggested_price_paise: Math.max(0, Math.round(suggestedPrice) * 100),
          status: 'pending',
        })
        .select('id')
        .single();
      if (error) {
        setErrMsg(error.message || 'Could not submit your notes.');
        return;
      }
      if (insertedSub?.id) {
        void supabase.functions
          .invoke('growth-notify', {
            body: { event: 'note_submitted', submission_id: String(insertedSub.id) },
          })
          .catch(() => undefined);
      }
      setMsg('Submitted for review! Confirmation sent to your email — once approved, you earn 70% into your Echo Wallet on every sale.');
      setTitle('');
      setSubjectName('');
      setFileUrl('');
      setDescription('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LibraryScreen>
    <div className="echo-lib-page">
      <div className="echo-lib-subnav">
        <div className="echo-lib-subnav-inner">
          <Link to="/library" className="echo-lib-brand">
            <ArrowLeft size={16} />
            <span className="echo-lib-logo-text">ECHO <b>STORE</b></span>
          </Link>
          <div className="echo-lib-links">
            <Link to="/library">Library</Link>
            <Link to="/library/store" className="active">Notes Store</Link>
            {user ? (
              <Link to="/app/wallet" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Wallet size={14} /> ₹{Math.round(walletBalance / 100)}
              </Link>
            ) : (
              <Link to="/login?next=/library/store">Sign In</Link>
            )}
          </div>
        </div>
      </div>

      <section className="echo-lib-hero-band">
        <div className="echo-lib-wrap" style={{ paddingTop: 42, paddingBottom: 44 }}>
          <p className="echo-lib-eye">
            <span className="echo-lib-eye-dot" aria-hidden="true" />
            NOTES &amp; SOLVED PYQ STORE · 70% CREATOR SHARE
          </p>
          <h1 style={{ fontSize: 'clamp(34px, 5.5vw, 60px)', margin: 0 }}>
            Buy Topper Notes. <em>Or Sell Yours.</em>
          </h1>
          <p className="echo-lib-sub" style={{ marginBottom: 0 }}>
            Verified handwritten PDFs &amp; solved PYQ packs (₹19–₹79). Upload your own notes — keep <strong>70%</strong> in your Echo Wallet on every download!
          </p>
        </div>
      </section>

      <div className="echo-lib-wrap" style={{ paddingTop: 32, display: 'flex', flexDirection: 'column', gap: 36 }}>
        {msg && <div className="p-3.5 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[13px]">{msg}</div>}
        {errMsg && <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[13px]">{errMsg}</div>}

        <section>
          <div className="echo-lib-sem-head">
            <h3>Available Store Materials</h3>
            <span>{resources.length} items</span>
          </div>
          {loading ? (
            <div className="echo-lib-empty">Loading store catalog…</div>
          ) : resources.length === 0 ? (
            <div className="echo-lib-empty">No paid/free notes uploaded yet. Be the first topper to submit yours below and earn 70%!</div>
          ) : (
            <div className="echo-lib-subject-grid">
              {resources.map(res => {
                const isPaid = Boolean(res.is_premium && Number(res.price_paise || 0) > 0);
                const unlocked = !isPaid || purchasedIds.has(res.id);
                const priceRs = Math.round(Number(res.price_paise || 0) / 100);
                return (
                  <article key={res.id} className="echo-lib-subject-card">
                    <div className="echo-lib-subject-top">
                      <span className="echo-lib-uni-pill">{isPaid ? `₹${priceRs}` : 'FREE'}</span>
                      <span className="echo-lib-code-tag">{res.course_slug.toUpperCase()} · Sem {res.semester}</span>
                    </div>
                    <div>
                      <h4>{res.title}</h4>
                      <small style={{ color: '#92978F', fontSize: 12.5 }}>{res.subject_name} · By {res.author_name}</small>
                    </div>
                    <div className="echo-lib-pill-row">
                      {unlocked ? (
                        <Link to={`/library/resource/${res.id}`} className="echo-lib-live-pill">
                          Open PDF <ExternalLink size={11} />
                        </Link>
                      ) : user ? (
                        <button
                          type="button"
                          disabled={busyId === res.id}
                          onClick={() => void handleBuy(res)}
                          className="echo-lib-live-pill"
                          style={{ border: 0, cursor: 'pointer' }}
                        >
                          <ShoppingBag size={11} /> {busyId === res.id ? 'Unlocking…' : `Buy · ₹${priceRs}`}
                        </button>
                      ) : (
                        <Link to="/login?next=/library/store" className="echo-lib-ext-pill is-notes">
                          <Lock size={11} /> Sign in to Buy (₹{priceRs})
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Sell Your Notes Form */}
        <section className="p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#B6F20D]">
              <Sparkles size={14} /> Topper Creator Program · 70% Revenue Share
            </span>
            <h3 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0 mt-1">Sell Your Notes or Solved PYQs</h3>
            <p className="text-[13px] text-[#92978F] m-0 mt-1">Upload a clean Google Drive PDF link. Admin reviews quality, publishes it, and 70% of every sale goes straight into your Echo Wallet.</p>
          </div>

          {!user ? (
            <Link to="/login?next=/library/store" className="button w-fit">
              Sign in to Submit Notes <ArrowRight size={15} />
            </Link>
          ) : (
            <form onSubmit={e => void handleSellSubmit(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Title *</span>
                <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Pharmacology I Complete Handwritten Notes" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Subject Name *</span>
                <input required value={subjectName} onChange={e => setSubjectName(e.target.value)} placeholder="e.g. BP404T Pharmacology I" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Stream</span>
                <select value={streamSlug} onChange={e => setStreamSlug(e.target.value as 'pharmacy' | 'engineering' | 'medical')} className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]">
                  <option value="pharmacy">Pharmacy</option>
                  <option value="engineering">Engineering</option>
                  <option value="medical">Medical &amp; Allied Health</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Course &amp; Semester</span>
                <div className="flex gap-2">
                  <input value={courseSlug} onChange={e => setCourseSlug(e.target.value)} placeholder="bpharm / btech" className="flex-1 rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3 py-2.5 text-[13.5px] text-[#F5F5F0]" />
                  <input type="number" min={1} max={8} value={semester} onChange={e => setSemester(Number(e.target.value))} className="w-20 rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3 py-2.5 text-[13.5px] text-[#F5F5F0]" />
                </div>
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Google Drive PDF Link (HTTPS) *</span>
                <input required type="url" value={fileUrl} onChange={e => setFileUrl(e.target.value)} placeholder="https://drive.google.com/file/d/..." className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
                <span>Suggested Price (₹19–₹79, or 0 for Free)</span>
                <input type="number" min={0} max={299} value={suggestedPrice} onChange={e => setSuggestedPrice(Number(e.target.value))} className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4] md:col-span-2">
                <span>Short Description</span>
                <textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="Units covered, page count, university (RTMNU/DBATU)…" className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13.5px] text-[#F5F5F0]" />
              </label>
              <div className="md:col-span-2">
                <button type="submit" disabled={submitting} className="button">
                  <Upload size={15} /> {submitting ? 'Submitting…' : 'Submit for Review (Earn 70%)'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
    </LibraryScreen>
  );
}
