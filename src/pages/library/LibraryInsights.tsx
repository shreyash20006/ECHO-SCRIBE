import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { fetchLibraryResources, fetchUserBookmarks, type LibraryResource } from '../../lib/digitalLibrary';
import { CountUp, GrowingBar, LibraryScreen } from './LibraryMotion';
import { readLibraryPrefs } from './libraryPrefs';

export function LibraryInsightsPage() {
  const prefs = readLibraryPrefs();
  const semester = prefs?.semester;
  const { user } = useAuth();
  const userId = user?.id;
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!semester) return;
    let active = true;
    async function load() {
      setLoading(true);
      const [rows, bookmarks] = await Promise.all([
        fetchLibraryResources({ semester }),
        userId ? fetchUserBookmarks(userId) : Promise.resolve([]),
      ]);
      if (!active) return;
      setResources(rows);
      setSavedIds(bookmarks);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [semester, userId]);

  const subjects = useMemo(() => {
    const map = new Map<string, { total: number; saved: number }>();
    for (const resource of resources) {
      const current = map.get(resource.subject_name) ?? { total: 0, saved: 0 };
      current.total += 1;
      if (savedIds.includes(resource.id)) current.saved += 1;
      map.set(resource.subject_name, current);
    }
    return [...map.entries()].map(([name, counts]) => ({ name, ...counts }));
  }, [resources, savedIds]);

  const savedInSemester = resources.filter(resource => savedIds.includes(resource.id)).length;
  const progress = resources.length === 0 ? 0 : Math.round((savedInSemester / resources.length) * 100);
  const studyHours = 0;

  if (!prefs) return <Navigate to="/library/onboarding" replace />;

  return (
    <LibraryScreen>
      <p className="echo-library-kicker">Insights</p>
      <h1>Semester {prefs.semester}</h1>
      <p className="echo-library-muted" style={{ margin: '10px 0 16px' }}>
        Numbers below use published catalog rows, saved bookmarks, and recorded study sessions only.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <article className="echo-library-card echo-library-stat">
          <b><CountUp value={studyHours} /></b>
          <span>Study hours recorded</span>
        </article>
        <article className="echo-library-card echo-library-stat">
          <b><CountUp value={progress} suffix="%" /></b>
          <span>Syllabus progress</span>
        </article>
      </div>

      <article className="echo-library-card" style={{ marginTop: 12 }}>
        <p className="echo-library-kicker">Study hours</p>
        <p className="echo-library-muted" style={{ margin: 0 }}>
          The library database has no study-session records, so study hours stay at 0. Daily goal is {prefs.dailyGoalMinutes} min.
        </p>
      </article>

      <article className="echo-library-card" style={{ marginTop: 12 }}>
        <p className="echo-library-kicker">Resources by subject</p>
        {loading ? (
          <p className="echo-library-muted">Loading catalog…</p>
        ) : subjects.length === 0 ? (
          <p className="echo-library-muted" style={{ margin: 0 }}>
            No published resources for this semester, so the chart stays empty.
          </p>
        ) : (
          <div className="echo-library-bars">
            {subjects.map(subject => {
              const max = Math.max(...subjects.map(item => item.total), 1);
              return (
                <div key={subject.name} className="echo-library-bar-row">
                  <div className="echo-library-bar-meta">
                    <span>{subject.name}</span>
                    <span>{subject.saved}/{subject.total} saved</span>
                  </div>
                  <GrowingBar percent={(subject.total / max) * 100} />
                </div>
              );
            })}
          </div>
        )}
      </article>
    </LibraryScreen>
  );
}
