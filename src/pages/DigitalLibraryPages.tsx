import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Briefcase,
  Check,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  Filter,
  GraduationCap,
  Lock,
  Pill,
  Scale,
  Search,
  Sparkles,
  Stethoscope,
  Upload,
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

const STREAM_ICONS: Record<string, typeof BookOpen> = {
  pharmacy: Pill,
  engineering: Cpu,
  medical: Stethoscope,
  management: Briefcase,
  law: Scale,
  competitive: GraduationCap,
};

function LibrarySubNav({ activeTab }: { activeTab: 'home' | 'browse' | 'streams' | 'free' | 'premium' | 'my' }) {
  return (
    <nav className="finance-tabs" aria-label="Digital Library Sections" style={{ marginBottom: '28px' }}>
      <Link to="/library" className={activeTab === 'home' ? 'active' : ''}>
        Home
      </Link>
      <Link to="/library/browse" className={activeTab === 'browse' ? 'active' : ''}>
        Browse Catalog
      </Link>
      <Link to="/library/browse?filter=free" className={activeTab === 'free' ? 'active' : ''}>
        Free Notes
      </Link>
      <Link to="/library/browse?filter=premium" className={activeTab === 'premium' ? 'active' : ''}>
        Premium Material
      </Link>
      <Link to="/library/my-library" className={activeTab === 'my' ? 'active' : ''}>
        My Saved Library
      </Link>
    </nav>
  );
}

export function LibraryLandingPage() {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [streams, setStreams] = useState<LibraryStream[]>([]);
  const [recentResources, setRecentResources] = useState<LibraryResource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const [sData, rData] = await Promise.all([
        fetchLibraryStreams(),
        fetchLibraryResources({ sortBy: 'latest' }),
      ]);
      setStreams(sData);
      setRecentResources(rData.slice(0, 6));
      setLoading(false);
    }
    void loadData();
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/library/browse?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  return (
    <div className="section-wrap page-frame">
      <LibrarySubNav activeTab="home" />

      {/* HERO SECTION */}
      <section className="hero" style={{ minHeight: 'auto', paddingBottom: '48px' }}>
        <div>
          <div className="eyebrow">
            <span className="pulse" /> ECHO SCRIBE DIGITAL LIBRARY
          </div>
          <h1>
            Your Knowledge.<br />
            <span>One Library.</span>
          </h1>
          <p className="hero-lede">
            Academic resources, notes, previous year question papers, and study material across multiple disciplines.
          </p>

          <form onSubmit={handleSearchSubmit} style={{ marginTop: '24px', display: 'flex', gap: '10px', maxWidth: '520px' }}>
            <div className="field" style={{ flex: 1 }}>
              <input
                type="text"
                className="input-field"
                placeholder="Search subject, course, or notes..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
            </div>
            <button type="submit" className="button">
              Search <Search size={16} />
            </button>
          </form>

          <div className="hero-actions" style={{ marginTop: '20px' }}>
            <Link to="/library/browse" className="button button-small">
              Browse All Resources <ArrowRight size={16} />
            </Link>
            <Link to="/library/my-library" className="subtle-button">
              View Saved Material
            </Link>
          </div>
        </div>
      </section>

      {/* POPULAR ACADEMIC STREAMS */}
      <section className="section-block" style={{ paddingTop: '40px' }}>
        <div className="section-heading">
          <div>
            <span className="eyebrow">ACADEMIC DISCIPLINES</span>
            <h2>Explore Streams</h2>
          </div>
        </div>

        <div className="category-grid">
          {streams.map(stream => {
            const Icon = STREAM_ICONS[stream.slug] || BookOpen;
            return (
              <Link
                key={stream.id}
                to={`/library/stream/${stream.slug}`}
                className="category-card"
                style={{ cursor: 'pointer' }}
              >
                <div className="category-head">
                  <span>DISCIPLINE</span>
                  <span className="pill">OFFICIAL</span>
                </div>
                <div className="category-icon">
                  <Icon size={24} />
                </div>
                <h3>{stream.title}</h3>
                <p>{stream.description}</p>
                <span className="text-link" style={{ marginTop: '16px' }}>
                  Explore Stream <ArrowUpRight size={14} />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* RECENTLY ADDED RESOURCES */}
      <section className="dashboard-list" style={{ marginTop: '40px' }}>
        <div className="list-heading">
          <h2>Recently Added Material</h2>
          <Link to="/library/browse">View All &rarr;</Link>
        </div>

        {recentResources.length === 0 ? (
          <p className="empty-state">No academic resources published yet. Real PDFs &amp; Drive links will appear here once added by Admin.</p>
        ) : (
          recentResources.map(res => (
            <article className="activity-row" key={res.id}>
              <div>
                <b>{res.title}</b>
                <small>
                  {res.stream_slug.toUpperCase()} &middot; {res.subject_name} &middot; Sem {res.semester} &middot; By {res.author_name}
                </small>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span className="pill">{res.is_premium ? 'PREMIUM' : 'FREE'}</span>
                <Link to={`/library/resource/${res.id}`} className="button button-small">
                  View <Eye size={14} />
                </Link>
              </div>
            </article>
          ))
        )}
      </section>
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
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [bookmarkedResources, setBookmarkedResources] = useState<LibraryResource[]>([]);

  useEffect(() => {
    async function load() {
      if (!user) return;
      const ids = await fetchUserBookmarks(user.id);
      setBookmarkedIds(ids);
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
