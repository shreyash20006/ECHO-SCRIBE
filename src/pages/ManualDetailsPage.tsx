import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, BookOpen, Minus, Plus, PlusCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getCachedCatalogueSnapshot } from '../lib/catalogueCache';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { signOut } from '../components/SiteLayout';

interface ManualDetailSubject {
  id: string;
  name: string;
  term_id: string;
  termName: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  branchId: string | null;
  branchName: string | null;
}

export function ManualDetailsPage() {
  const { subjectId = '' } = useParams();
  const nav = useNavigate();

  const [subject, setSubject] = useState<ManualDetailSubject | null>(null);
  const [manualTypes, setManualTypes] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedTypeId, setSelectedTypeId] = useState('');
  const [textPages, setTextPages] = useState<number>(30);
  const [diagramPages, setDiagramPages] = useState<number>(0);
  const [pricingRules, setPricingRules] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const loadDetails = async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const snapshot = await getCachedCatalogueSnapshot(supabase);
      setManualTypes(snapshot.manualTypes);
      if (snapshot.manualTypes.length > 0 && !selectedTypeId) {
        setSelectedTypeId(snapshot.manualTypes[0].id);
      }

      const rulesMap: Record<string, number> = {};
      for (const row of snapshot.pricingRules) {
        if (row.amount_per_page !== null && row.amount_per_page !== undefined) {
          rulesMap[row.rule_key] = Number(row.amount_per_page);
        }
      }
      setPricingRules(rulesMap);

      let matchedSubject = snapshot.subjects.find(s => s.id === subjectId) ?? null;
      if (!matchedSubject) {
        const sRes = await supabase.from('subjects').select('id,term_id,name').eq('id', subjectId).maybeSingle();
        if (sRes.error) {
          setLoadError('Unable to load manual details right now.');
          setLoading(false);
          return;
        }
        matchedSubject = sRes.data ?? null;
      }

      if (!matchedSubject) {
        setSubject(null);
        setLoading(false);
        return;
      }

      let termRow = snapshot.terms.find(t => t.id === matchedSubject!.term_id) ?? null;
      if (!termRow) {
        const tRes = await supabase.from('terms').select('id,course_id,branch_id,name,sort_order').eq('id', matchedSubject.term_id).maybeSingle();
        termRow = tRes.data ?? null;
      }

      if (!termRow) {
        setSubject(null);
        setLoading(false);
        return;
      }

      const courseRow = snapshot.courses.find(c => c.id === termRow!.course_id);
      const branchRow = termRow.branch_id ? snapshot.branches.find(b => b.id === termRow!.branch_id) : null;

      setSubject({
        id: matchedSubject.id,
        name: matchedSubject.name,
        term_id: matchedSubject.term_id,
        termName: termRow.name,
        courseId: courseRow?.id || termRow.course_id,
        courseCode: courseRow?.code || '',
        courseName: courseRow?.name || 'Academic Course',
        branchId: branchRow?.id || null,
        branchName: branchRow?.name || null,
      });
    } catch {
      setLoadError('Failed to connect to the live academic catalogue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetails();
  }, [subjectId]);

  const textRate = pricingRules.text_page ?? null;
  const diagramRate = pricingRules.diagram_page ?? null;
  const totalPages = textPages + diagramPages;

  const estimatedBreakdown = useMemo(() => {
    const textSubtotal = textRate !== null ? textPages * textRate : null;
    const diagramSubtotal =
      diagramPages === 0
        ? 0
        : diagramRate !== null
          ? diagramPages * diagramRate
          : textRate !== null
            ? diagramPages * textRate
            : null;
    const total =
      textSubtotal !== null && diagramSubtotal !== null
        ? textSubtotal + diagramSubtotal
        : textSubtotal;
    return { textSubtotal, diagramSubtotal, total };
  }, [textPages, diagramPages, textRate, diagramRate]);

  const createOrderHref = useMemo(() => {
    if (!subject) return '/app/orders/new';
    const params = new URLSearchParams({
      course: subject.courseId,
      term: subject.term_id,
      subject: subject.id,
      pages: String(Math.max(1, totalPages)),
    });
    if (subject.branchId) params.set('branch', subject.branchId);
    if (selectedTypeId) params.set('manual', selectedTypeId);
    return `/app/orders/new?${params.toString()}`;
  }, [subject, selectedTypeId, totalPages]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(nav);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <StudentConsoleShell
      title="Manual Details"
      subtitle="Review page estimate & launch your order request"
      onSignOut={() => void handleSignOut()}
      signingOut={signingOut}
    >
      <div className="w-full max-w-[440px] mx-auto bg-[#0A0A0A] border border-[#343834] rounded-[24px] overflow-hidden flex flex-col justify-between">
        {/* Phone-style Top Bar */}
        <header className="px-4 pt-4 pb-3 border-b border-[#343834] bg-[#171817] flex items-center justify-between gap-3">
          <Link
            to="/app/explore"
            aria-label="Back to Explore"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center no-underline hover:border-[#B6F20D]"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </Link>
          <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Manual Details</h2>
          <span className="px-2.5 py-1 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#D7FF81] font-label text-[11px] font-semibold">
            {subject?.courseName || 'Catalogue'}
          </span>
        </header>

        <div className="p-4 sm:p-5 flex-1 flex flex-col gap-5">
          {loading ? (
            <div className="flex flex-col gap-3">
              <div className="h-24 rounded-[16px] bg-[#171817] border border-[#343834] animate-pulse" />
              <div className="h-24 rounded-[16px] bg-[#171817] border border-[#343834] animate-pulse" />
              <div className="h-36 rounded-[16px] bg-[#171817] border border-[#343834] animate-pulse" />
            </div>
          ) : loadError ? (
            <div className="inline-message inline-message-error flex items-center justify-between gap-3" role="alert">
              <span>{loadError}</span>
              <button type="button" className="subtle-button" onClick={() => void loadDetails()}>Retry</button>
            </div>
          ) : !subject ? (
            <div className="rounded-[16px] bg-[#171817] border border-[#343834] p-6 text-center flex flex-col items-center gap-3">
              <BookOpen size={24} className="text-[#B6F20D]" />
              <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Subject not found</h3>
              <p className="text-[13px] text-[#92978F] m-0">
                This subject is unavailable or not currently active in the catalogue. You can still submit a custom subject manual.
              </p>
              <Link to="/app/orders/new" className="button w-full">
                <PlusCircle size={18} /> Create Custom Order
              </Link>
            </div>
          ) : (
            <>
              <section className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#B6F20D]">
                  {subject.courseName}
                  {subject.branchName ? ` · ${subject.branchName}` : ''}
                  {` · ${subject.termName}`}
                </span>
                <h3 className="font-headline text-[22px] leading-[28px] font-bold text-[#F5F5F0] m-0">
                  {subject.name}
                </h3>
                <p className="text-[14px] leading-[20px] text-[#92978F] m-0">
                  Handwritten academic execution tailored to your reference files, reviewed by verified writers and collected on campus.
                </p>
              </section>

              {manualTypes.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-[#C8CDC4]">Manual Format</span>
                  <div className="flex flex-wrap gap-2">
                    {manualTypes.map(mt => (
                      <button
                        key={mt.id}
                        type="button"
                        onClick={() => setSelectedTypeId(mt.id)}
                        className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-semibold cursor-pointer ${
                          selectedTypeId === mt.id
                            ? 'bg-[#B6F20D] text-[#141F00]'
                            : 'bg-[#222522] border border-[#343834] text-[#C8CDC4]'
                        }`}
                      >
                        {mt.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 2-Column Text & Diagram Pages */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-2">
                  <span className="text-[12px] text-[#92978F]">Text Pages</span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      aria-label="Decrease text pages"
                      onClick={() => setTextPages(p => Math.max(1, p - 5))}
                      className="w-8 h-8 rounded-[8px] bg-[#171817] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                    >
                      <Minus size={14} />
                    </button>
                    <p className="font-mono-code text-[17px] font-bold text-[#F5F5F0] tabular-nums m-0">
                      {textPages}
                    </p>
                    <button
                      type="button"
                      aria-label="Increase text pages"
                      onClick={() => setTextPages(p => Math.min(300, p + 5))}
                      className="w-8 h-8 rounded-[8px] bg-[#171817] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-2">
                  <span className="text-[12px] text-[#92978F]">Diagram Pages</span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      aria-label="Decrease diagram pages"
                      onClick={() => setDiagramPages(p => Math.max(0, p - 2))}
                      className="w-8 h-8 rounded-[8px] bg-[#171817] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                    >
                      <Minus size={14} />
                    </button>
                    <p className="font-mono-code text-[17px] font-bold text-[#F5F5F0] tabular-nums m-0">
                      {diagramPages}
                    </p>
                    <button
                      type="button"
                      aria-label="Increase diagram pages"
                      onClick={() => setDiagramPages(p => Math.min(150, p + 2))}
                      className="w-8 h-8 rounded-[8px] bg-[#171817] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Price Breakdown Card */}
              <section className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-2.5">
                <h4 className="font-headline text-[16px] font-semibold text-[#F5F5F0] m-0">
                  Indicative Price Breakdown
                </h4>
                <div className="flex justify-between text-[13px] text-[#92978F]">
                  <span>Text ({textPages} × {textRate !== null ? `₹${textRate.toFixed(2)}` : 'Quote'})</span>
                  <span className="font-mono-code text-[#F5F5F0] tabular-nums">
                    {estimatedBreakdown.textSubtotal !== null ? `₹${estimatedBreakdown.textSubtotal.toFixed(2)}` : 'Per quote'}
                  </span>
                </div>
                {diagramPages > 0 && (
                  <div className="flex justify-between text-[13px] text-[#92978F]">
                    <span>Diagrams ({diagramPages} × {diagramRate !== null ? `₹${diagramRate.toFixed(2)}` : textRate !== null ? `₹${textRate.toFixed(2)}` : 'Quote'})</span>
                    <span className="font-mono-code text-[#F5F5F0] tabular-nums">
                      {estimatedBreakdown.diagramSubtotal !== null ? `₹${estimatedBreakdown.diagramSubtotal.toFixed(2)}` : 'Per quote'}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[13px] text-[#92978F]">
                  <span>Campus Pickup &amp; Delivery</span>
                  <span className="font-mono-code text-[#F5F5F0]">Included in quote</span>
                </div>
                <div className="h-px bg-[#343834] my-1" />
                <div className="flex justify-between text-[14px] font-semibold text-[#B6F20D]">
                  <span>Estimated Service Total ({totalPages}p)</span>
                  <span className="font-mono-code tabular-nums">
                    {estimatedBreakdown.total !== null ? `₹${estimatedBreakdown.total.toFixed(2)}+` : 'Confirmed before work'}
                  </span>
                </div>
              </section>

              {/* Verified Execution Notice */}
              <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F] block">
                    Execution &amp; Handover
                  </span>
                  <p className="text-[14px] font-semibold text-[#F5F5F0] m-0 mt-0.5">
                    Verified Campus Writers · 4-Stage OTP/QR
                  </p>
                </div>
                <BadgeCheck size={22} className="text-[#86EFAC] shrink-0" aria-hidden="true" />
              </div>
            </>
          )}
        </div>

        {subject && (
          <footer className="px-4 pb-5 pt-2">
            <Link
              to={createOrderHref}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-[12px] bg-[#B6F20D] text-[#141F00] font-semibold text-[15px] no-underline hover:bg-[#c8fb34]"
            >
              <PlusCircle size={20} aria-hidden="true" />
              <span>Create Order from Manual</span>
            </Link>
          </footer>
        )}
      </div>
    </StudentConsoleShell>
  );
}
