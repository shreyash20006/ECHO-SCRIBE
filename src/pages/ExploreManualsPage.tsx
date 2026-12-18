import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, BookOpen, Compass, FileText, GraduationCap, Search, Sparkles, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { signOut } from '../components/SiteLayout';

interface SubjectEntry {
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

export function ExploreManualsPage() {
  const nav = useNavigate();
  const [courses, setCourses] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [manualTypes, setManualTypes] = useState<any[]>([]);
  const [textPageRate, setTextPageRate] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [query, setQuery] = useState('');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [selectedTermId, setSelectedTermId] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<SubjectEntry | null>(null);
  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [signingOut, setSigningOut] = useState(false);

  const loadCatalogue = async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const [cRes, bRes, tRes, sRes, mtRes, prRes] = await Promise.all([
        supabase.from('courses').select('id,code,name').eq('active', true).order('name'),
        supabase.from('course_branches').select('id,course_id,code,name').eq('active', true).order('sort_order'),
        supabase.from('terms').select('id,course_id,branch_id,name').eq('active', true).order('sort_order'),
        supabase.from('subjects').select('id,term_id,name').eq('active', true).order('name'),
        supabase.from('manual_types').select('id,name').eq('active', true).order('name'),
        supabase.from('pricing_rules').select('amount_per_page').eq('rule_key', 'text_page').eq('active', true).maybeSingle(),
      ]);

      if (cRes.error || tRes.error || sRes.error || mtRes.error) {
        setLoadError('Unable to load the live academic catalogue right now.');
      } else {
        setCourses(cRes.data ?? []);
        setBranches(bRes.data ?? []);
        setTerms(tRes.data ?? []);
        setSubjects(sRes.data ?? []);
        setManualTypes(mtRes.data ?? []);
        const rate = prRes.data?.amount_per_page;
        setTextPageRate(rate !== null && rate !== undefined ? Number(rate) : null);
      }
    } catch {
      setLoadError('Unable to reach the academic catalogue. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalogue();
  }, []);

  const enrichedSubjects = useMemo<SubjectEntry[]>(() => {
    const courseMap = new Map(courses.map(c => [c.id, c]));
    const branchMap = new Map(branches.map(b => [b.id, b]));
    const termMap = new Map(terms.map(t => [t.id, t]));

    return subjects
      .map(s => {
        const term = termMap.get(s.term_id);
        if (!term) return null;
        const course = courseMap.get(term.course_id);
        if (!course) return null;
        const branch = term.branch_id ? branchMap.get(term.branch_id) : null;
        return {
          id: s.id,
          name: s.name,
          term_id: s.term_id,
          termName: term.name,
          courseId: course.id,
          courseCode: course.code,
          courseName: course.name,
          branchId: branch?.id ?? null,
          branchName: branch?.name ?? null,
        };
      })
      .filter(Boolean) as SubjectEntry[];
  }, [courses, branches, terms, subjects]);

  const availableTerms = useMemo(() => {
    if (selectedCourseId === 'all') return terms;
    return terms.filter(t => t.course_id === selectedCourseId);
  }, [terms, selectedCourseId]);

  const filteredSubjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedSubjects.filter(item => {
      if (selectedCourseId !== 'all' && item.courseId !== selectedCourseId) return false;
      if (selectedTermId !== 'all' && item.term_id !== selectedTermId) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q)
        || item.courseName.toLowerCase().includes(q)
        || item.termName.toLowerCase().includes(q)
        || (item.branchName || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedSubjects, selectedCourseId, selectedTermId, query]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(nav);
    } finally {
      setSigningOut(false);
    }
  };

  const buildOrderHref = (subject?: SubjectEntry | null) => {
    const params = new URLSearchParams();
    if (subject) {
      params.set('course', subject.courseId);
      if (subject.branchId) params.set('branch', subject.branchId);
      params.set('term', subject.term_id);
      params.set('subject', subject.id);
    }
    if (selectedTypeId) {
      params.set('manual', selectedTypeId);
    }
    const qs = params.toString();
    return `/app/orders/new${qs ? `?${qs}` : ''}`;
  };

  return (
    <StudentConsoleShell
      title="Explore Manuals"
      subtitle="Browse live courses, subjects, and handwritten manual formats"
      searchQuery={query}
      onSearchChange={setQuery}
      searchPlaceholder="Search subjects, courses, terms…"
      onSignOut={() => void handleSignOut()}
      signingOut={signingOut}
      headerAction={
        <Link className="button button-small" to="/app/orders/new">
          Create order <ArrowUpRight size={15} />
        </Link>
      }
    >
      {/* Mobile Search Bar (visible < md where header search collapses) */}
      <div className="relative md:hidden">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92978F] pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search subjects, B.Pharm, D.Pharm, B.Tech…"
          className="echo-console-search w-full text-[14px]"
        />
      </div>

      {/* Filters Card */}
      <section className="rounded-[16px] bg-[#171817] border border-[#343834] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B6F20D]">
              ACADEMIC CATALOGUE
            </span>
            <h2 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0 mt-0.5">
              Filter by Course &amp; Term
            </h2>
          </div>
          {textPageRate !== null && (
            <span className="px-3 py-1 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#D7FF81] font-mono-code text-[12px] font-semibold">
              Indicative ₹{textPageRate.toFixed(2)}/page
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => { setSelectedCourseId('all'); setSelectedTermId('all'); }}
            className={`min-h-[44px] px-4 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              selectedCourseId === 'all'
                ? 'bg-[#B6F20D] text-[#141F00]'
                : 'bg-[#222522] border border-[#343834] text-[#C8CDC4] hover:border-[#B6F20D]'
            }`}
          >
            All Courses ({courses.length})
          </button>
          {courses.map(course => (
            <button
              key={course.id}
              type="button"
              onClick={() => { setSelectedCourseId(course.id); setSelectedTermId('all'); }}
              className={`min-h-[44px] px-4 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                selectedCourseId === course.id
                  ? 'bg-[#B6F20D] text-[#141F00]'
                  : 'bg-[#222522] border border-[#343834] text-[#C8CDC4] hover:border-[#B6F20D]'
              }`}
            >
              {course.name}
            </button>
          ))}
        </div>

        {availableTerms.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedTermId('all')}
              className={`min-h-[38px] px-3 rounded-full text-[12px] font-semibold whitespace-nowrap cursor-pointer ${
                selectedTermId === 'all'
                  ? 'bg-[#263500] text-[#D7FF81] border border-[#B6F20D]/40'
                  : 'bg-[#0A0A0A] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0]'
              }`}
            >
              All Semesters / Years
            </button>
            {availableTerms.slice(0, 12).map(term => (
              <button
                key={term.id}
                type="button"
                onClick={() => setSelectedTermId(term.id)}
                className={`min-h-[38px] px-3 rounded-full text-[12px] font-semibold whitespace-nowrap cursor-pointer ${
                  selectedTermId === term.id
                    ? 'bg-[#263500] text-[#D7FF81] border border-[#B6F20D]/40'
                    : 'bg-[#0A0A0A] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0]'
                }`}
              >
                {term.name}
              </button>
            ))}
          </div>
        )}
      </section>

      {loadError && (
        <div className="inline-message inline-message-error flex items-center justify-between gap-3" role="alert">
          <span>{loadError}</span>
          <button type="button" className="subtle-button" onClick={() => void loadCatalogue()}>Retry</button>
        </div>
      )}

      {/* Manual Formats Configured in Database */}
      {manualTypes.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0">Supported Manual Formats</h2>
            <span className="text-[12px] text-[#92978F]">{manualTypes.length} active formats</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {manualTypes.map(mt => (
              <Link
                key={mt.id}
                to={`/app/orders/new?manual=${encodeURIComponent(mt.id)}`}
                className="p-4 rounded-[16px] bg-[#171817] border border-[#343834] hover:border-[#B6F20D] transition-colors flex items-center justify-between gap-3 no-underline min-h-[72px]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[10px] bg-[#263500] text-[#B6F20D] flex items-center justify-center shrink-0">
                    <FileText size={18} />
                  </span>
                  <div className="min-w-0">
                    <b className="text-[14px] text-[#F5F5F0] block truncate">{mt.name}</b>
                    <small className="text-[12px] text-[#92978F]">Handwritten academic execution</small>
                  </div>
                </div>
                <ArrowUpRight size={17} className="text-[#92978F] shrink-0" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Subjects Catalogue */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0">
            Subjects ({filteredSubjects.length})
          </h2>
          <Link to="/app/orders/new" className="text-[12px] font-semibold text-[#B6F20D] no-underline hover:underline">
            Request custom subject →
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-28 rounded-[16px] bg-[#171817] border border-[#343834] animate-pulse"
              />
            ))}
          </div>
        ) : filteredSubjects.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredSubjects.map(subject => (
              <Link
                key={subject.id}
                to={`/app/explore/${encodeURIComponent(subject.id)}`}
                className="text-left p-4 rounded-[16px] bg-[#171817] border border-[#343834] hover:border-[#B6F20D] transition-colors flex flex-col justify-between gap-3 cursor-pointer min-h-[112px] no-underline"
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[#D7FF81] text-[11px] font-semibold">
                    {subject.courseName}
                  </span>
                  <BookOpen size={16} className="text-[#92978F] shrink-0" />
                </div>
                <div>
                  <h3 className="font-headline text-[15px] font-bold text-[#F5F5F0] m-0">
                    {subject.name}
                  </h3>
                  <p className="text-[12px] text-[#92978F] m-0 mt-1">
                    {subject.branchName ? `${subject.branchName} · ` : ''}{subject.termName}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="rounded-[16px] bg-[#171817] border border-[#343834] p-7 text-center flex flex-col items-center gap-3">
            <span className="w-12 h-12 rounded-full bg-[#222522] border border-[#343834] flex items-center justify-center text-[#B6F20D]">
              {query.trim() ? <Compass size={22} /> : <Sparkles size={22} />}
            </span>
            <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
              {query.trim() ? `No subjects matching “${query.trim()}”` : 'Custom subject ordering is open'}
            </h3>
            <p className="text-[13px] text-[#92978F] max-w-[440px] m-0">
              {query.trim()
                ? 'Try clearing your search filter, or enter your subject manually inside the 5-step order request form.'
                : 'No prefilled subjects matched this filter yet. You can enter any subject directly when creating a new manual request.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => { setQuery(''); setSelectedCourseId('all'); setSelectedTermId('all'); }}
                  className="subtle-button"
                >
                  Clear filters
                </button>
              )}
              <Link className="button" to="/app/orders/new">
                Create custom manual request <ArrowUpRight size={16} />
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Manual Details Bottom/Modal Sheet */}
      {selectedSubject && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="fixed inset-0 bg-black/75"
            aria-hidden="true"
            onClick={() => setSelectedSubject(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-sheet-title"
            className="relative z-10 w-full sm:max-w-[480px] rounded-t-[24px] sm:rounded-[20px] bg-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col gap-4 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B6F20D]">
                  {selectedSubject.courseName} · {selectedSubject.termName}
                </span>
                <h2 id="manual-sheet-title" className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0 mt-1">
                  {selectedSubject.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSubject(null)}
                aria-label="Close manual details"
                className="w-11 h-11 rounded-[12px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-[12px] bg-[#222522] border border-[#343834]">
                <small className="text-[11px] text-[#92978F] block">Indicative rate</small>
                <b className="font-mono-code text-[15px] text-[#F5F5F0]">
                  {textPageRate !== null ? `₹${textPageRate.toFixed(2)} / page` : 'Confirmed by quote'}
                </b>
              </div>
              <div className="p-3 rounded-[12px] bg-[#222522] border border-[#343834]">
                <small className="text-[11px] text-[#92978F] block">Handover security</small>
                <b className="text-[13px] text-[#D7FF81] flex items-center gap-1.5">
                  <GraduationCap size={14} /> 4-Stage QR/OTP
                </b>
              </div>
            </div>

            {manualTypes.length > 0 && (
              <div className="flex flex-col gap-2">
                <label htmlFor="sheet-manual-type" className="text-[12px] font-semibold text-[#C8CDC4]">
                  Select manual format
                </label>
                <select
                  id="sheet-manual-type"
                  value={selectedTypeId}
                  onChange={e => setSelectedTypeId(e.target.value)}
                  className="min-h-[44px] rounded-[12px] bg-[#0A0A0A] border border-[#343834] px-3 text-[14px] text-[#F5F5F0]"
                >
                  {manualTypes.map(mt => (
                    <option key={mt.id} value={mt.id}>{mt.name}</option>
                  ))}
                </select>
              </div>
            )}

            <p className="text-[12px] text-[#92978F] m-0 leading-relaxed">
              Your blank physical manual is collected on campus by an assigned ECHO Runner, written by a verified writer after you approve the quote, and returned with OTP/QR confirmation.
            </p>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedSubject(null)}
                className="subtle-button flex-1"
              >
                Close
              </button>
              <Link
                to={buildOrderHref(selectedSubject)}
                className="button flex-[2]"
              >
                Start order for subject <ArrowUpRight size={16} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </StudentConsoleShell>
  );
}
