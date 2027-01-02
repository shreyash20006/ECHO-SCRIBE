import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  Cpu,
  ExternalLink,
  Eye,
  Lock,
  Pill,
  Search,
  ShoppingBag,
  Stethoscope,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import {
  fetchLibraryCourses,
  fetchLibraryResourceById,
  fetchLibraryResources,
  fetchLibraryStreams,
  fetchUserBookmarks,
  requestLibraryResourceAccess,
  toggleResourceBookmark,
  type LibraryCourse,
  type LibraryResource,
  type LibraryResourceAccess,
  type LibraryStream,
} from '../lib/digitalLibrary';
import {
  getSubjectExternalLinks,
  LIBRARY_SYLLABI,
  STREAM_PORTALS,
} from '../lib/librarySyllabi';
import { useHideOnScroll } from '../lib/useHideOnScroll';
import './digital-library.css';

const STREAM_ICONS: Record<string, typeof BookOpen> = {
  pharmacy: Pill,
  engineering: Cpu,
  medical: Stethoscope,
};

const STREAM_IMAGES: Record<string, string> = {
  pharmacy: '/library/pharmacy-card.jpg',
  engineering: '/library/engineering-card.jpg',
  medical: '/library/medical-card.jpg',
};

const FALLBACK_STREAMS: Array<{ slug: string; title: string; description: string }> = [
  { slug: 'pharmacy', title: 'Pharmacy', description: 'B.Pharm (PCI Syllabus) · RTMNU & DBATU' },
  { slug: 'engineering', title: 'Engineering', description: 'B.Tech · RTMNU & DBATU' },
  { slug: 'medical', title: 'Medical & Allied Health', description: 'B.Sc. Nursing & BPT (MUHS / INC)' },
];

function LibrarySubNav({ activeTab }: { activeTab: 'home' | 'browse' | 'streams' | 'free' | 'premium' | 'my' }) {
  const headerHidden = useHideOnScroll(activeTab);
  return (
    <div className="echo-lib-subnav" data-header-hidden={headerHidden ? 'true' : 'false'}>
      <div className="echo-lib-subnav-inner">
        <Link to="/" className="echo-lib-brand" aria-label="ECHO SCRIBE Home">
          <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="echo-lib-logo-mark" />
          <span className="echo-lib-logo-text">ECHO <b>SCRIBE</b></span>
        </Link>
        <nav className="echo-lib-links" aria-label="Digital Library Sections">
          <Link to="/">
            Home
          </Link>
          <Link to="/library" className={activeTab === 'home' ? 'active' : ''}>
            Digital Library
          </Link>
          <Link to="/library/browse" className={activeTab === 'browse' ? 'active' : ''}>
            Browse Resources
          </Link>
          <Link to="/library/browse?filter=free" className={activeTab === 'free' ? 'active' : ''}>
            Free Notes
          </Link>
          <Link to="/library/browse?filter=premium" className={activeTab === 'premium' ? 'active' : ''}>
            Premium
          </Link>
          <Link to="/library/store">
            Notes Store
          </Link>
          <Link to="/library/my-library" className={activeTab === 'my' ? 'active' : ''}>
            My Saved
          </Link>
        </nav>
      </div>
    </div>
  );
}

export function LibraryLandingPage() {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [streams, setStreams] = useState<LibraryStream[]>([]);
  const [recentResources, setRecentResources] = useState<LibraryResource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadData() {
      setLoading(true);
      const [sData, rData] = await Promise.all([
        fetchLibraryStreams(),
        fetchLibraryResources({ sortBy: 'latest' }),
      ]);
      if (!active) return;
      setStreams(sData);
      setRecentResources(rData.slice(0, 6));
      setLoading(false);
    }
    void loadData();
    return () => { active = false; };
  }, []);

  const displayStreams = streams.length > 0 ? streams : FALLBACK_STREAMS.map((f, idx) => ({
    id: f.slug,
    slug: f.slug,
    title: f.title,
    description: f.description,
    icon_name: 'BookOpen',
    display_order: idx + 1,
    is_active: true,
  }));

  const suggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return displayStreams.slice(0, 4).map(s => ({ label: s.title, meta: 'Discipline', to: `/library/stream/${s.slug}` }));
    const streamMatches = displayStreams
      .filter(s => s.title.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q))
      .slice(0, 3)
      .map(s => ({ label: s.title, meta: 'Discipline', to: `/library/stream/${s.slug}` }));
    const resMatches = recentResources
      .filter(r => r.title.toLowerCase().includes(q) || r.subject_name.toLowerCase().includes(q))
      .slice(0, 3)
      .map(r => ({ label: r.title, meta: r.subject_name, to: `/library/resource/${r.id}` }));
    return [...streamMatches, ...resMatches];
  }, [displayStreams, recentResources, searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/library/browse?q=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      navigate('/library/browse');
    }
  };

  return (
    <div className="echo-lib-page">
      <LibrarySubNav activeTab="home" />

      <section className="echo-lib-hero-band">
        <div className="echo-lib-wrap echo-lib-hero">
          <div>
            <p className="echo-lib-eye echo-lib-in">
              <span className="echo-lib-eye-dot" aria-hidden="true" />
              ECHO SCRIBE / DIGITAL LIBRARY
            </p>
            <h1>
              <span className="echo-lib-in" style={{ animationDelay: '0.08s' }}>Your Knowledge.</span>
              <span className="echo-lib-in" style={{ animationDelay: '0.2s' }}><em>One Library.</em></span>
            </h1>
            <p className="echo-lib-sub echo-lib-in" style={{ animationDelay: '0.32s' }}>
              Discover academic resources, handwritten notes, study materials and learning resources across multiple disciplines.
            </p>
            <div className="echo-lib-cta-row echo-lib-in" style={{ animationDelay: '0.44s' }}>
              <a className="echo-lib-btn p" href="#browse">Explore Library &rarr;</a>
              <Link className="echo-lib-btn" to="/library/browse">Browse Subjects</Link>
              <Link className="echo-lib-btn" to="/library/my-library">My Saved</Link>
            </div>
          </div>
          <div className="echo-lib-art echo-lib-in" style={{ animationDelay: '0.48s' }} aria-hidden="true">
            <div className="echo-lib-doc d1"><small>Engineering</small><i className="h" /><i /><i /><i /></div>
            <div className="echo-lib-doc d2"><small>Law</small><i className="h" /><i /><i /><i /></div>
            <div className="echo-lib-doc d3"><small>Pharmacy</small><i className="h" /><i /><i /><i /><i /><i /></div>
          </div>
        </div>
      </section>

      <div className="echo-lib-wrap">
        <form className="echo-lib-search" onSubmit={handleSearchSubmit}>
          <div className="echo-lib-search-row">
            <Search size={18} className="echo-lib-search-icon" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search library"
              placeholder="Search notes, subjects, courses or resources..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            <button type="submit" className="echo-lib-search-btn">Search</button>
          </div>
          <div className="echo-lib-drop">
            {suggestions.length > 0 ? (
              suggestions.map(item => (
                <Link key={item.to} to={item.to} className="echo-lib-drop-item">
                  <span>{item.label}</span>
                  <small style={{ opacity: 0.6 }}>{item.meta} &rarr;</small>
                </Link>
              ))
            ) : (
              <span>Press Enter to search the full library for &ldquo;{searchQuery}&rdquo;.</span>
            )}
          </div>
        </form>

        <section className="echo-lib-section" id="browse">
          <h2>Explore by Discipline</h2>
          <p className="echo-lib-lead">Find the resources that move your academic journey forward.</p>
          <div className="echo-lib-grid" style={{ marginTop: '30px' }}>
            {displayStreams.map((stream, i) => {
              const Icon = STREAM_ICONS[stream.slug] || BookOpen;
              const bgImg = STREAM_IMAGES[stream.slug];
              return (
                <Link
                  key={stream.id}
                  to={`/library/stream/${stream.slug}`}
                  className="echo-lib-card"
                >
                  {bgImg && (
                    <>
                      <img src={bgImg} alt="" className="echo-lib-card-art" loading="lazy" decoding="async" />
                      <span className="echo-lib-card-scrim" aria-hidden="true" />
                    </>
                  )}
                  <div className="echo-lib-card-row">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span>0{i + 1}</span>
                      <Icon size={15} />
                    </span>
                    <u>&rarr;</u>
                  </div>
                  <div className="echo-lib-card-body">
                    <h3>{stream.title}</h3>
                    <p>{stream.description}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="echo-lib-section" id="recent">
          <div className="echo-lib-section-head">
            <div>
              <h2>Recently Added</h2>
              <p className="echo-lib-lead">Latest notes, PYQs &amp; study material published by ECHO SCRIBE.</p>
            </div>
            <Link to="/library/browse" className="echo-lib-btn">View All <ArrowRight size={15} /></Link>
          </div>

          {loading ? (
            <div className="echo-lib-grid">
              {[0, 1, 2].map(n => (
                <div className="echo-lib-sk" key={n}>
                  <div />
                  <div />
                  <div style={{ width: '60%' }} />
                </div>
              ))}
            </div>
          ) : recentResources.length === 0 ? (
            <div className="echo-lib-empty">
              No academic resources published yet. Real PDFs &amp; Drive links will appear here as soon as Admin adds them.
            </div>
          ) : (
            <div className="echo-lib-grid">
              {recentResources.map(res => (
                <Link to={`/library/resource/${res.id}`} key={res.id} className="echo-lib-res-card">
                  <div className="echo-lib-res-head">
                    <span className="echo-lib-badge">{res.is_premium ? 'PREMIUM' : 'FREE'}</span>
                    <small>{res.stream_slug.toUpperCase()} &middot; Sem {res.semester}</small>
                  </div>
                  <div>
                    <h3>{res.title}</h3>
                    <small>{res.subject_name} &middot; By {res.author_name}</small>
                  </div>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#b6f20d', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    Open Resource <Eye size={14} />
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function LibraryBrowsePage() {
  const [searchParams] = useSearchParams();
  const filterType = searchParams.get('filter');
  const initialSearch = searchParams.get('q') || '';

  const [search, setSearch] = useState(initialSearch);
  const [streamSlug, setStreamSlug] = useState('all');
  const [semester, setSemester] = useState<number | 'all'>('all');
  const [isPremiumOnly, setIsPremiumOnly] = useState(filterType === 'premium');
  const [isFreeOnly, setIsFreeOnly] = useState(filterType === 'free');
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const res = await fetchLibraryResources({
        streamSlug: streamSlug !== 'all' ? streamSlug : undefined,
        semester: semester !== 'all' ? semester : undefined,
        isPremium: isPremiumOnly ? true : isFreeOnly ? false : undefined,
        searchQuery: search,
      });
      setResources(res);
      setLoading(false);
    }
    void load();
  }, [search, streamSlug, semester, isPremiumOnly, isFreeOnly]);

  return (
    <div className="section-wrap page-frame">
      <LibrarySubNav activeTab="browse" />

      <div className="eyebrow">CATALOG BROWSER</div>
      <h1>Browse <span>Resources</span></h1>

      {/* FILTER BAR */}
      <div className="dashboard-list" style={{ marginTop: '20px' }}>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="input-field"
            placeholder="Search by title, subject, or author..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ maxWidth: '320px' }}
          />
          <select
            className="input-field"
            value={streamSlug}
            onChange={e => setStreamSlug(e.target.value)}
            style={{ maxWidth: '180px' }}
          >
            <option value="all">All Disciplines</option>
            <option value="pharmacy">Pharmacy</option>
            <option value="engineering">Engineering</option>
            <option value="medical">Medical &amp; Allied Health</option>
          </select>
          <select
            className="input-field"
            value={semester}
            onChange={e => setSemester(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            style={{ maxWidth: '140px' }}
          >
            <option value="all">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
              <option key={s} value={s}>Sem {s}</option>
            ))}
          </select>
          <button
            type="button"
            className={isFreeOnly ? 'button button-small' : 'subtle-button'}
            onClick={() => { setIsFreeOnly(!isFreeOnly); setIsPremiumOnly(false); }}
          >
            Free Only
          </button>
          <button
            type="button"
            className={isPremiumOnly ? 'button button-small' : 'subtle-button'}
            onClick={() => { setIsPremiumOnly(!isPremiumOnly); setIsFreeOnly(false); }}
          >
            Premium Only
          </button>
        </div>
      </div>

      {/* RESULTS GRID */}
      <div className="dashboard-list" style={{ marginTop: '30px' }}>
        {loading ? (
          <p className="finance-empty">Loading academic catalog...</p>
        ) : resources.length === 0 ? (
          <p className="empty-state">
            {search.trim() || streamSlug || semester || isFreeOnly || isPremiumOnly
              ? 'No resources match your filters. Try clearing search filters.'
              : 'New verified notes & PYQs are being uploaded. Browse our semester subject guides or check the Notes Store in the meantime.'}
          </p>
        ) : (
          resources.map(res => (
            <article className="activity-row" key={res.id}>
              <div>
                <b>{res.title}</b>
                <small>
                  {res.stream_slug.toUpperCase()} &middot; {res.subject_name} &middot; Sem {res.semester} &middot; Author: {res.author_name}
                </small>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span className="pill">{res.is_premium ? 'PREMIUM' : 'FREE'}</span>
                <Link to={`/library/resource/${res.id}`} className="button button-small">
                  Open Material <Eye size={14} />
                </Link>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}

export function LibraryStreamPage() {
  const { streamSlug, courseSlug } = useParams<{ streamSlug?: string; courseSlug?: string }>();
  const [courses, setCourses] = useState<LibraryCourse[]>([]);
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [uniFilter, setUniFilter] = useState<'all' | 'RTMNU' | 'DBATU'>('all');
  const [semFilter, setSemFilter] = useState<number | 'all'>('all');
  const [subjectSearch, setSubjectSearch] = useState('');

  const resolvedStreamSlug = useMemo(() => {
    if (streamSlug) return streamSlug;
    if (courseSlug === 'bpharm') return 'pharmacy';
    if (courseSlug === 'btech') return 'engineering';
    if (courseSlug === 'bsc-nursing' || courseSlug === 'bpt') return 'medical';
    return 'pharmacy';
  }, [streamSlug, courseSlug]);

  useEffect(() => {
    async function load() {
      const [cData, rData] = await Promise.all([
        fetchLibraryCourses(resolvedStreamSlug),
        fetchLibraryResources({ streamSlug: resolvedStreamSlug }),
      ]);
      setCourses(cData);
      setResources(rData);
    }
    void load();
  }, [resolvedStreamSlug]);

  const matchingSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    return LIBRARY_SYLLABI.filter(sub => {
      if (courseSlug ? sub.courseSlug !== courseSlug : sub.streamSlug !== resolvedStreamSlug) return false;
      if (uniFilter !== 'all') {
        if (sub.university === 'RTMNU & DBATU') {
          // Matches both RTMNU and DBATU
        } else if (sub.university !== uniFilter) {
          return false;
        }
      }
      if (semFilter !== 'all' && sub.semester !== semFilter) return false;
      if (q && !`${sub.name} ${sub.code || ''} ${sub.university}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [resolvedStreamSlug, courseSlug, uniFilter, semFilter, subjectSearch]);

  const availableSemesters = useMemo(() => {
    const base = LIBRARY_SYLLABI.filter(sub =>
      courseSlug ? sub.courseSlug === courseSlug : sub.streamSlug === resolvedStreamSlug,
    );
    return Array.from(new Set(base.map(s => s.semester))).sort((a, b) => a - b);
  }, [resolvedStreamSlug, courseSlug]);

  const groupedBySem = useMemo(() => {
    const map = new Map<number, typeof matchingSubjects>();
    for (const sub of matchingSubjects) {
      const list = map.get(sub.semester) || [];
      list.push(sub);
      map.set(sub.semester, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [matchingSubjects]);

  const hasRtmDbatu = resolvedStreamSlug === 'pharmacy' || resolvedStreamSlug === 'engineering';
  const portals = STREAM_PORTALS[resolvedStreamSlug as keyof typeof STREAM_PORTALS] || [];
  const headingTitle = courseSlug
    ? courseSlug.replace(/-/g, ' ').toUpperCase()
    : resolvedStreamSlug.toUpperCase();

  return (
    <div className="echo-lib-page">
      <LibrarySubNav activeTab="streams" />

      <section className="echo-lib-hero-band">
        <div className="echo-lib-wrap" style={{ paddingTop: 44, paddingBottom: 48 }}>
          <p className="echo-lib-eye">
            <span className="echo-lib-eye-dot" aria-hidden="true" />
            ECHO SCRIBE / {resolvedStreamSlug.toUpperCase()} SYLLABUS
          </p>
          <h1 style={{ fontSize: 'clamp(36px, 5.5vw, 62px)', margin: 0 }}>
            {headingTitle} <em>Subjects &amp; PYQs.</em>
          </h1>
          <p className="echo-lib-sub" style={{ marginBottom: 0 }}>
            {hasRtmDbatu
              ? 'Semester-wise subjects mapped for RTMNU & DBATU. Click View Notes, PYQs, or Manuals on any subject to jump straight to verified study portals or exact university results.'
              : 'Semester-wise curriculum subjects. Click View Notes, PYQs, or Syllabus on any subject to jump straight to curated external resources.'}
          </p>
        </div>
      </section>

      <div className="echo-lib-wrap" style={{ paddingTop: 32 }}>
        {portals.length > 0 && (
          <section className="echo-lib-portals" aria-label="Trusted university study portals">
            <div className="echo-lib-portals-head">
              <h3>Quick University &amp; Notes Portals</h3>
              <span>Opens in a new tab</span>
            </div>
            <div className="echo-lib-portals-grid">
              {portals.map(portal => (
                <a
                  key={portal.name}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="echo-lib-portal-item"
                >
                  <div className="echo-lib-portal-top">
                    <span className="echo-lib-uni-pill">{portal.tag}</span>
                    <ExternalLink size={14} aria-hidden="true" />
                  </div>
                  <b>{portal.name}</b>
                  <small>{portal.description}</small>
                </a>
              ))}
            </div>
          </section>
        )}
        {courses.length > 0 && (
          <div className="echo-lib-filter-bar" style={{ marginTop: 0 }}>
            <Link
              to={`/library/stream/${resolvedStreamSlug}`}
              className={`echo-lib-chip${!courseSlug ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
            >
              All Courses
            </Link>
            {courses.map(c => (
              <Link
                key={c.id}
                to={`/library/course/${c.slug}`}
                className={`echo-lib-chip${courseSlug === c.slug ? ' is-active' : ''}`}
                style={{ textDecoration: 'none' }}
              >
                {c.title}
              </Link>
            ))}
          </div>
        )}

        {/* University & Semester Filters */}
        <div className="echo-lib-filter-bar">
          {hasRtmDbatu && (
            <>
              {(['all', 'RTMNU', 'DBATU'] as const).map(u => (
                <button
                  key={u}
                  type="button"
                  className={`echo-lib-chip${uniFilter === u ? ' is-active' : ''}`}
                  onClick={() => setUniFilter(u)}
                >
                  {u === 'all' ? 'All Universities' : u}
                </button>
              ))}
            </>
          )}
          <input
            type="search"
            placeholder="Filter subject name or code..."
            value={subjectSearch}
            onChange={e => setSubjectSearch(e.target.value)}
            style={{
              flex: '1 1 220px',
              maxWidth: 320,
              background: '#191919',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 99,
              color: '#F5F5F0',
              padding: '9px 16px',
              fontSize: 13.5,
              outline: 'none',
            }}
          />
        </div>

        <div className="echo-lib-filter-bar" style={{ marginTop: 0 }}>
          <button
            type="button"
            className={`echo-lib-chip${semFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => setSemFilter('all')}
          >
            All Semesters
          </button>
          {availableSemesters.map(sem => (
            <button
              key={sem}
              type="button"
              className={`echo-lib-chip${semFilter === sem ? ' is-active' : ''}`}
              onClick={() => setSemFilter(sem)}
            >
              Sem {sem}
            </button>
          ))}
        </div>

        {/* Semester-wise Subjects Grid */}
        {groupedBySem.length === 0 ? (
          <div className="echo-lib-empty">No subjects matched your current filter. Try clearing search or selecting All Universities.</div>
        ) : (
          groupedBySem.map(([sem, subjects]) => (
            <section key={sem} className="echo-lib-sem-group">
              <div className="echo-lib-sem-head">
                <h3>Semester {sem}</h3>
                <span>{subjects.length} subjects</span>
              </div>
              <div className="echo-lib-subject-grid">
                {subjects.map(sub => {
                  const matchedRes = resources.filter(r =>
                    r.semester === sub.semester &&
                    r.subject_name.toLowerCase().includes(sub.name.toLowerCase().split('(')[0].trim().slice(0, 14)),
                  );
                  const notesRes = matchedRes.find(r => r.resource_type === 'handwritten_notes' || r.resource_type === 'typed_notes' || r.resource_type === 'revision_notes');
                  const pyqRes = matchedRes.find(r => r.resource_type === 'pyq');
                  const manualRes = matchedRes.find(r => r.resource_type === 'lab_record');
                  const ext = getSubjectExternalLinks(sub);

                  return (
                    <article key={`${sub.courseSlug}-${sub.university}-${sub.semester}-${sub.name}`} className="echo-lib-subject-card">
                      <div className="echo-lib-subject-top">
                        <span className="echo-lib-uni-pill">{sub.university}</span>
                        {sub.code && <span className="echo-lib-code-tag">{sub.code}</span>}
                      </div>
                      <h4>{sub.name}</h4>
                      <div className="echo-lib-pill-row">
                        {notesRes ? (
                          <Link to={`/library/resource/${notesRes.id}`} className="echo-lib-live-pill">Notes · Open &rarr;</Link>
                        ) : (
                          <a href={ext.notesUrl} target="_blank" rel="noopener noreferrer" className="echo-lib-ext-pill is-notes">
                            {ext.notesLabel} <ExternalLink size={11} aria-hidden="true" />
                          </a>
                        )}
                        {pyqRes ? (
                          <Link to={`/library/resource/${pyqRes.id}`} className="echo-lib-live-pill">PYQs · Open &rarr;</Link>
                        ) : (
                          <a href={ext.pyqUrl} target="_blank" rel="noopener noreferrer" className="echo-lib-ext-pill">
                            View PYQs <ExternalLink size={11} aria-hidden="true" />
                          </a>
                        )}
                        {manualRes ? (
                          <Link to={`/library/resource/${manualRes.id}`} className="echo-lib-live-pill">Manuals · Open &rarr;</Link>
                        ) : (
                          <a href={ext.manualUrl} target="_blank" rel="noopener noreferrer" className="echo-lib-ext-pill">
                            Lab / PDF <ExternalLink size={11} aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

export function LibraryResourceDetailPage() {
  const { resourceId } = useParams<{ resourceId: string }>();
  const { user } = useAuth();
  const [resource, setResource] = useState<LibraryResource | null>(null);
  const [access, setAccess] = useState<LibraryResourceAccess | null>(null);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [buyBusy, setBuyBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!resourceId) return;
      setLoading(true);
      const [res, accessRes] = await Promise.all([
        fetchLibraryResourceById(resourceId),
        requestLibraryResourceAccess(resourceId),
      ]);
      if (!active) return;
      setResource(res);
      setAccess(accessRes);
      if (res && user) {
        const bookmarks = await fetchUserBookmarks(user.id);
        if (active) setIsBookmarked(bookmarks.includes(res.id));
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [resourceId, user]);

  const handleBookmarkToggle = async () => {
    if (!user || !resource) {
      setNotice('Sign in to save resources to your library.');
      return;
    }
    const newState = await toggleResourceBookmark(user.id, resource.id, isBookmarked);
    setIsBookmarked(newState);
  };

  const handleBuy = async () => {
    if (!supabase || !user || !resource || buyBusy) return;
    setBuyBusy(true);
    setNotice('');
    try {
      const { error } = await supabase.rpc('purchase_library_resource_with_wallet', { p_resource_id: resource.id });
      if (error) {
        setNotice(error.message || 'Could not complete wallet purchase.');
        return;
      }
      const nextAccess = await requestLibraryResourceAccess(resource.id);
      setAccess(nextAccess);
      setNotice('Unlocked! Your PDF is ready below.');
    } finally {
      setBuyBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="section-wrap page-frame">
        <p>Loading resource details...</p>
      </div>
    );
  }

  if (!resource) {
    return (
      <div className="section-wrap page-frame">
        <h2>Resource Not Found</h2>
        <p>The requested academic resource does not exist or has been unpublished.</p>
        <Link to="/library/browse" className="button button-small">Back to Library</Link>
      </div>
    );
  }

  const priceRs = Math.round(Number(resource.price_paise || 0) / 100);
  const authorizedUrl = access?.can_access ? access.file_url || '' : '';
  const authorizedEmbed = access?.can_access ? access.embed_url || '' : '';

  return (
    <div className="section-wrap page-frame">
      <LibrarySubNav activeTab="browse" />

      <div className="eyebrow">{resource.stream_slug.toUpperCase()} &middot; {resource.course_slug.toUpperCase()} &middot; SEM {resource.semester}</div>
      <h1>{resource.title}</h1>
      <p className="page-intro">{resource.description || 'Verified academic study material provided by ECHO SCRIBE.'}</p>

      {notice && (
        <div className="inline-message" role="status" style={{ maxWidth: '640px', marginTop: '14px' }}>
          <span>{notice}</span>
          <button type="button" className="subtle-button" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      <div className="dashboard-list" style={{ marginTop: '24px', maxWidth: '640px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div>
            <b>Subject: {resource.subject_name}</b>
            <small style={{ display: 'block', color: '#92978F' }}>Author: {resource.author_name} &middot; Provider: {resource.hosting_provider}</small>
          </div>
          <button
            type="button"
            className="subtle-button"
            onClick={() => void handleBookmarkToggle()}
          >
            <BookMarked size={16} /> {isBookmarked ? 'Saved in My Library' : 'Save to My Library'}
          </button>
        </div>

        {/* SERVER-AUTHORIZED EMBED / DOWNLOAD OR PURCHASE GATE */}
        <div style={{ marginTop: '20px', padding: '16px', background: '#171817', borderRadius: '12px', border: '1px solid #343834' }}>
          {access?.can_access && authorizedUrl ? (
            <>
              {authorizedEmbed ? (
                <iframe
                  src={authorizedEmbed}
                  title={resource.title}
                  style={{ width: '100%', height: '420px', border: 'none', borderRadius: '8px' }}
                />
              ) : (
                <p style={{ fontSize: '13px', color: '#92978F' }}>Preview is available directly at the source provider.</p>
              )}

              <div style={{ marginTop: '16px', display: 'flex', gap: '12px', flexDirection: 'column' }}>
                <a
                  href={authorizedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button w-full"
                  style={{ justifyContent: 'center' }}
                >
                  Open / Download Resource <ExternalLink size={16} />
                </a>
                {access.expires_in && (
                  <small style={{ color: '#92978F', textAlign: 'center' }}>
                    Secure link expires in {Math.round(access.expires_in / 60)} minutes. Refresh page to renew.
                  </small>
                )}
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center', textAlign: 'center', padding: '20px 10px' }}>
              <Lock size={28} style={{ color: '#B6F20D' }} />
              <b style={{ fontSize: '16px', color: '#F5F5F0' }}>
                {resource.is_premium && priceRs > 0 ? `Premium Study Material · ₹${priceRs}` : 'Access Locked'}
              </b>
              <p style={{ fontSize: '13px', color: '#92978F', margin: 0, maxWidth: '420px' }}>
                This file is protected server-side. Only buyers, the uploader, and authorized admins can open or download it.
              </p>
              {user ? (
                <button type="button" className="button" disabled={buyBusy} onClick={() => void handleBuy()}>
                  <ShoppingBag size={16} /> {buyBusy ? 'Unlocking…' : `Buy with Echo Wallet · ₹${priceRs}`}
                </button>
              ) : (
                <Link to={`/login?next=${encodeURIComponent(`/library/resource/${resource.id}`)}`} className="button">
                  <Lock size={15} /> Sign in to Buy (₹{priceRs})
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function MyLibraryPage() {
  const { user } = useAuth();
  const [bookmarkedResources, setBookmarkedResources] = useState<LibraryResource[]>([]);

  useEffect(() => {
    async function load() {
      if (!user) return;
      const ids = await fetchUserBookmarks(user.id);
      if (ids.length > 0) {
        const allRes = await fetchLibraryResources({});
        setBookmarkedResources(allRes.filter(r => ids.includes(r.id)));
      }
    }
    void load();
  }, [user]);

  return (
    <div className="section-wrap page-frame">
      <LibrarySubNav activeTab="my" />

      <div className="eyebrow">MY SAVED LIBRARY</div>
      <h1>Saved <span>Materials</span></h1>

      <div className="dashboard-list" style={{ marginTop: '24px' }}>
        {bookmarkedResources.length === 0 ? (
          <p className="empty-state">You have not bookmarked any notes yet. Browse the catalog to save notes for quick revision.</p>
        ) : (
          bookmarkedResources.map(res => (
            <article className="activity-row" key={res.id}>
              <div>
                <b>{res.title}</b>
                <small>{res.subject_name} &middot; Sem {res.semester}</small>
              </div>
              <Link to={`/library/resource/${res.id}`} className="button button-small">
                Open Note <Eye size={14} />
              </Link>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
