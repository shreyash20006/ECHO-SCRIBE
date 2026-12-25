import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Briefcase,
  Cpu,
  ExternalLink,
  Eye,
  GraduationCap,
  Pill,
  Scale,
  Search,
  Stethoscope,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import {
  fetchLibraryCourses,
  fetchLibraryResourceById,
  fetchLibraryResources,
  fetchLibraryStreams,
  fetchUserBookmarks,
  toggleResourceBookmark,
  validateExternalResourceUrl,
  type LibraryCourse,
  type LibraryResource,
  type LibraryStream,
} from '../lib/digitalLibrary';
import './digital-library.css';

const STREAM_ICONS: Record<string, typeof BookOpen> = {
  pharmacy: Pill,
  engineering: Cpu,
  medical: Stethoscope,
  management: Briefcase,
  law: Scale,
  competitive: GraduationCap,
};

const FALLBACK_STREAMS: Array<{ slug: string; title: string; description: string }> = [
  { slug: 'pharmacy', title: 'Pharmacy', description: 'B.Pharm / D.Pharm / M.Pharm' },
  { slug: 'engineering', title: 'Engineering', description: 'B.Tech / B.E. / Diploma / M.Tech' },
  { slug: 'medical', title: 'Medical & Allied Health', description: 'MBBS / Nursing / BDS / Allied Health' },
  { slug: 'management', title: 'Management & Commerce', description: 'BBA / MBA / B.Com' },
  { slug: 'law', title: 'Law', description: 'LLB / BA LLB' },
  { slug: 'competitive', title: 'Competitive Exams', description: 'GATE / GPAT / NEET / CAT' },
];

function LibrarySubNav({ activeTab }: { activeTab: 'home' | 'browse' | 'streams' | 'free' | 'premium' | 'my' }) {
  return (
    <div className="echo-lib-subnav">
      <div className="echo-lib-subnav-inner">
        <Link to="/library" className="echo-lib-brand" aria-label="ECHO SCRIBE Digital Library">
          <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="echo-lib-logo-mark" />
          <span className="echo-lib-logo-text">ECHO <b>SCRIBE</b></span>
        </Link>
        <nav className="echo-lib-links" aria-label="Digital Library Sections">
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
              return (
                <Link
                  key={stream.id}
                  to={`/library/stream/${stream.slug}`}
                  className="echo-lib-card"
                >
                  <div className="echo-lib-card-row">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span>0{i + 1}</span>
                      <Icon size={15} />
                    </span>
                    <u>&rarr;</u>
                  </div>
                  <div>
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
            <option value="medical">Medical</option>
            <option value="management">Commerce &amp; Mgmt</option>
            <option value="law">Law</option>
            <option value="competitive">Competitive Exams</option>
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
          <p className="empty-state">No resources match your filters. Try clearing search filters.</p>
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
  const { streamSlug } = useParams<{ streamSlug: string }>();
  const [courses, setCourses] = useState<LibraryCourse[]>([]);
  const [resources, setResources] = useState<LibraryResource[]>([]);

  useEffect(() => {
    async function load() {
      if (!streamSlug) return;
      const [cData, rData] = await Promise.all([
        fetchLibraryCourses(streamSlug),
        fetchLibraryResources({ streamSlug }),
      ]);
      setCourses(cData);
      setResources(rData);
    }
    void load();
  }, [streamSlug]);

  return (
    <div className="section-wrap page-frame">
      <LibrarySubNav activeTab="streams" />

      <div className="eyebrow">ACADEMIC STREAM</div>
      <h1 style={{ textTransform: 'uppercase' }}>
        {streamSlug} <span>Hub</span>
      </h1>

      <div className="dashboard-list" style={{ marginTop: '24px' }}>
        <div className="eyebrow">COURSES IN THIS STREAM</div>
        <div className="category-grid" style={{ marginTop: '14px' }}>
          {courses.map(c => (
            <Link key={c.id} to={`/library/course/${c.slug}`} className="category-card">
              <h3>{c.title}</h3>
              <p>Duration: {c.duration_years} Years &middot; Code: {c.code}</p>
              <span className="text-link">Explore Course Notes &rarr;</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="dashboard-list" style={{ marginTop: '40px' }}>
        <h2>Stream Resources ({resources.length})</h2>
        {resources.length === 0 ? (
          <p className="empty-state">No published resources in this stream yet.</p>
        ) : (
          resources.map(res => (
            <article className="activity-row" key={res.id}>
              <div>
                <b>{res.title}</b>
                <small>{res.subject_name} &middot; Sem {res.semester}</small>
              </div>
              <Link to={`/library/resource/${res.id}`} className="button button-small">
                Open <Eye size={14} />
              </Link>
            </article>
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
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!resourceId) return;
      setLoading(true);
      const res = await fetchLibraryResourceById(resourceId);
      setResource(res);
      if (res && user) {
        const bookmarks = await fetchUserBookmarks(user.id);
        setIsBookmarked(bookmarks.includes(res.id));
      }
      setLoading(false);
    }
    void load();
  }, [resourceId, user]);

  const handleBookmarkToggle = async () => {
    if (!user || !resource) return;
    const newState = await toggleResourceBookmark(user.id, resource.id, isBookmarked);
    setIsBookmarked(newState);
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

  const linkValidation = validateExternalResourceUrl(resource.file_url);

  return (
    <div className="section-wrap page-frame">
      <LibrarySubNav activeTab="browse" />

      <div className="eyebrow">{resource.stream_slug.toUpperCase()} &middot; {resource.course_slug.toUpperCase()} &middot; SEM {resource.semester}</div>
      <h1>{resource.title}</h1>
      <p className="page-intro">{resource.description || 'Verified academic study material provided by ECHO SCRIBE.'}</p>

      <div className="dashboard-list" style={{ marginTop: '24px', maxWidth: '640px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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

        {/* EMBED OR PREVIEW */}
        <div style={{ marginTop: '20px', padding: '16px', background: '#171817', borderRadius: '12px', border: '1px solid #343834' }}>
          {linkValidation.embedUrl ? (
            <iframe
              src={linkValidation.embedUrl}
              title={resource.title}
              style={{ width: '100%', height: '420px', border: 'none', borderRadius: '8px' }}
            />
          ) : (
            <p style={{ fontSize: '13px', color: '#92978F' }}>Preview is available directly at the source provider.</p>
          )}

          <div style={{ marginTop: '16px', display: 'flex', gap: '12px' }}>
            <a
              href={resource.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="button w-full"
              style={{ justifyContent: 'center' }}
            >
              Open / Download Resource <ExternalLink size={16} />
            </a>
          </div>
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
