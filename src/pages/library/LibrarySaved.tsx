import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { fetchLibraryResourcesByIds, fetchUserBookmarks, type LibraryResource } from '../../lib/digitalLibrary';
import { LibraryScreen } from './LibraryMotion';
import { readLibraryPrefs } from './libraryPrefs';

export function LibraryMyLibraryPage() {
  const prefs = readLibraryPrefs();
  const { user } = useAuth();
  const userId = user?.id;
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!userId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const ids = await fetchUserBookmarks(userId);
      const rows = await fetchLibraryResourcesByIds(ids);
      if (!active) return;
      setResources(rows);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [userId]);

  if (!prefs) return <Navigate to="/library/onboarding" replace />;

  return (
    <LibraryScreen>
      <p className="echo-library-kicker">My Library</p>
      <h1>Saved resources</h1>
      <div className="echo-library-list" style={{ marginTop: 16 }}>
        {!user ? (
          <div className="echo-library-card echo-library-empty">
            <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>Sign in to save notes</h2>
            <p className="echo-library-muted">Saved resources stay attached to your ECHO account.</p>
            <Link to="/login?next=/library/my-library" className="echo-library-primary" style={{ marginTop: 16 }}>Sign in</Link>
          </div>
        ) : loading ? (
          <div className="echo-library-card echo-library-empty">Loading saved resources…</div>
        ) : resources.length === 0 ? (
          <div className="echo-library-card echo-library-empty">
            <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>Nothing saved yet</h2>
            <p className="echo-library-muted">Open a catalog resource and tap Save to My Library.</p>
            <Link to="/library/home" className="echo-library-primary" style={{ marginTop: 16 }}>Browse semester {prefs.semester}</Link>
          </div>
        ) : (
          resources.map(resource => (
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
