import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { fetchLibraryResources, fetchUserBookmarks, type LibraryResource } from '../../lib/digitalLibrary';
import { CountUp, LibraryScreen } from './LibraryMotion';
import { matchesLibraryFilter, readLibraryPrefs, type LibraryFilter } from './libraryPrefs';

const FILTERS: Array<{ id: LibraryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'notes', label: 'Notes' },
  { id: 'pyq', label: 'PYQ' },
  { id: 'video', label: 'Video' },
];

export function LibraryHomePage() {
  const prefs = readLibraryPrefs();
  const semester = prefs?.semester;
  const { user } = useAuth();
  const userId = user?.id;
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [savedCount, setSavedCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!semester) return;
    let active = true;
    async function load() {
      setLoading(true);
      const [rows, bookmarks] = await Promise.all([
        fetchLibraryResources({ semester, sortBy: 'latest' }),
        userId ? fetchUserBookmarks(userId) : Promise.resolve([]),
      ]);
      if (!active) return;
      setResources(rows);
      setSavedCount(bookmarks.length);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [semester, userId]);

  const visible = useMemo(
    () => resources.filter(resource => matchesLibraryFilter(resource.resource_type, resource.file_url, filter)),
    [filter, resources],
  );
  const subjectCount = useMemo(() => new Set(resources.map(resource => resource.subject_name)).size, [resources]);

  if (!prefs) return <Navigate to="/library/onboarding" replace />;

  return (
    <LibraryScreen>
      <div className="echo-library-top">
        <p className="echo-library-kicker" style={{ margin: 0 }}>ECHO Library</p>
        <Link to="/library/onboarding">Semester {prefs.semester}</Link>
      </div>
      <h1>Semester {prefs.semester}</h1>
      <p className="echo-library-muted" style={{ margin: '10px 0 16px' }}>
        Daily goal {prefs.dailyGoalMinutes} min. Resources below come from the published catalog.
      </p>

      <div className="echo-library-tabs" role="tablist" aria-label="Resource type">
        {FILTERS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={filter === item.id ? 'is-active' : undefined}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, margin: '14px 0' }}>
        <article className="echo-library-card echo-library-stat">
          <b><CountUp value={resources.length} /></b>
          <span>Published resources</span>
        </article>
        <article className="echo-library-card echo-library-stat">
          <b><CountUp value={subjectCount} /></b>
          <span>Subjects in catalog</span>
        </article>
        <article className="echo-library-card echo-library-stat">
          <b><CountUp value={visible.length} /></b>
          <span>Showing now</span>
        </article>
        <article className="echo-library-card echo-library-stat">
          <b><CountUp value={savedCount} /></b>
          <span>Saved resources</span>
        </article>
      </div>

      <div className="echo-library-list">
        {loading ? (
          <div className="echo-library-card echo-library-empty">Loading catalog…</div>
        ) : visible.length === 0 ? (
          <div className="echo-library-card echo-library-empty">
            <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>No resources yet</h2>
            <p className="echo-library-muted">
              The published catalog has no {filter === 'all' ? '' : `${filter} `}items for semester {prefs.semester}.
            </p>
          </div>
        ) : (
          visible.map(resource => (
            <Link key={resource.id} to={`/library/resource/${resource.id}`} className="echo-library-card echo-library-resource">
              <span className="echo-library-chip">{resource.resource_type.replaceAll('_', ' ')}</span>
              <b>{resource.title}</b>
              <span className="echo-library-muted">{resource.subject_name} · Sem {resource.semester}</span>
            </Link>
          ))
        )}
      </div>
    </LibraryScreen>
  );
}
