import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import {
  fetchLibraryResourceById,
  fetchUserBookmarks,
  toggleResourceBookmark,
  validateExternalResourceUrl,
  type LibraryResource,
} from '../../lib/digitalLibrary';
import { LibraryScreen } from './LibraryMotion';

export function LibraryResourceDetailPage() {
  const { resourceId } = useParams<{ resourceId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [resource, setResource] = useState<LibraryResource | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!resourceId) return;
      setLoading(true);
      const row = await fetchLibraryResourceById(resourceId);
      if (!active) return;
      setResource(row);
      if (row && user) {
        const bookmarks = await fetchUserBookmarks(user.id);
        if (active) setSaved(bookmarks.includes(row.id));
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [resourceId, user]);

  const save = async () => {
    if (!resource) return;
    if (!user) {
      navigate(`/login?next=/library/resource/${resource.id}`);
      return;
    }
    const next = await toggleResourceBookmark(user.id, resource.id, saved);
    setSaved(next);
  };

  if (loading) {
    return (
      <LibraryScreen>
        <div className="echo-library-card echo-library-empty">Loading resource…</div>
      </LibraryScreen>
    );
  }

  if (!resource) {
    return (
      <LibraryScreen>
        <div className="echo-library-card echo-library-empty">
          <h1 style={{ fontSize: 28 }}>Resource not found</h1>
          <p className="echo-library-muted">This item is not in the published catalog.</p>
          <Link to="/library/home" className="echo-library-primary" style={{ marginTop: 16 }}>Back to home</Link>
        </div>
      </LibraryScreen>
    );
  }

  const premiumLocked = Boolean(resource.is_premium && Number(resource.price_paise || 0) > 0 && !resource.file_url);
  const needsSignIn = !resource.file_url && !premiumLocked;
  const preview = resource.file_url ? validateExternalResourceUrl(resource.file_url) : null;

  return (
    <LibraryScreen>
      <div className="echo-library-top">
        <Link to="/library/home">Back</Link>
        <span className="echo-library-kicker" style={{ margin: 0 }}>Semester {resource.semester}</span>
      </div>
      <h1>{resource.title}</h1>
      <p className="echo-library-muted" style={{ margin: '10px 0 16px' }}>
        {resource.description || 'Published catalog resource.'}
      </p>

      <div style={{ display: 'grid', gap: 10 }}>
        <article className="echo-library-card">
          <p className="echo-library-kicker">Subject</p>
          <h2 style={{ margin: 0, fontSize: 22 }}>{resource.subject_name}</h2>
        </article>
        <article className="echo-library-card">
          <p className="echo-library-kicker">Details</p>
          <p className="echo-library-muted" style={{ margin: 0 }}>
            {resource.course_slug.toUpperCase()} · {resource.resource_type.replaceAll('_', ' ')} · {resource.author_name}
          </p>
        </article>
        <article className="echo-library-card">
          <p className="echo-library-kicker">Access</p>
          <p className="echo-library-muted" style={{ margin: 0 }}>
            {premiumLocked
              ? 'This premium file stays locked until it is unlocked from the Notes Store.'
              : needsSignIn
                ? 'Sign in to open this published file. The public catalog hides file links until you are signed in.'
                : `${resource.download_count} recorded opens · ${resource.hosting_provider.replaceAll('_', ' ')}`}
          </p>
        </article>
        {preview?.embedUrl && (
          <article className="echo-library-card" style={{ padding: 8 }}>
            <iframe
              src={preview.embedUrl}
              title={resource.title}
              style={{ width: '100%', height: 280, border: 0, borderRadius: 12 }}
            />
          </article>
        )}
      </div>

      <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
        <button type="button" className="echo-library-secondary" onClick={() => void save()}>
          {saved ? 'Saved in My Library' : 'Save to My Library'}
        </button>
        {premiumLocked ? (
          <Link to="/library/store" className="echo-library-primary">Unlock in Notes Store</Link>
        ) : needsSignIn ? (
          <Link to={`/login?next=/library/resource/${resource.id}`} className="echo-library-primary">Sign in to Start Reading</Link>
        ) : (
          <a className="echo-library-primary" href={resource.file_url!} target="_blank" rel="noopener noreferrer">
            Start Reading
          </a>
        )}
      </div>
    </LibraryScreen>
  );
}
