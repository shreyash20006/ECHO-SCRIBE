import { useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { LibraryScreen } from './LibraryMotion';
import { readLibraryPrefs, writeLibraryPrefs } from './libraryPrefs';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const GOAL_MIN = 15;
const GOAL_MAX = 180;
const GOAL_STEP = 15;

export function LibraryIndexRedirect() {
  return <Navigate to={readLibraryPrefs() ? '/library/home' : '/library/onboarding'} replace />;
}

export function LibraryOnboardingPage() {
  const navigate = useNavigate();
  const existing = readLibraryPrefs();
  const [step, setStep] = useState<1 | 2>(1);
  const [semester, setSemester] = useState(existing?.semester ?? 1);
  const [goal, setGoal] = useState(existing?.dailyGoalMinutes ?? 45);
  const ticks = useMemo(() => Array.from({ length: 25 }, (_, index) => index), []);
  const filledTick = Math.round(((goal - GOAL_MIN) / (GOAL_MAX - GOAL_MIN)) * (ticks.length - 1));

  const finish = () => {
    writeLibraryPrefs({ semester, dailyGoalMinutes: goal });
    navigate('/library/home');
  };

  return (
    <LibraryScreen>
      <p className="echo-library-kicker">ECHO Library</p>
      {step === 1 ? (
        <>
          <h1>Which semester are you in?</h1>
          <p className="echo-library-muted" style={{ margin: '12px 0 20px' }}>
            Home will show published resources for this semester only.
          </p>
          <div className="echo-library-semester-grid" role="listbox" aria-label="Semester">
            {SEMESTERS.map(value => (
              <button
                key={value}
                type="button"
                className={semester === value ? 'is-active' : undefined}
                aria-selected={semester === value}
                onClick={() => setSemester(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 24 }}>
            <button type="button" className="echo-library-primary" onClick={() => setStep(2)}>
              Continue
            </button>
          </div>
        </>
      ) : (
        <>
          <h1>Daily study goal</h1>
          <p className="echo-library-muted" style={{ margin: '12px 0 8px' }}>
            Slide the ruler to set how long you want to study each day.
          </p>
          <div className="echo-library-card" style={{ marginTop: 18 }}>
            <div className="echo-library-goal">{goal}</div>
            <p className="echo-library-muted">minutes / day</p>
            <div className="echo-library-ruler">
              <div className="echo-library-ruler-track" aria-hidden="true">
                <div className="echo-library-ruler-ticks">
                  {ticks.map(tick => (
                    <i
                      key={tick}
                      className={tick <= filledTick ? 'is-filled' : undefined}
                      style={{ height: tick % 4 === 0 ? 36 : 18 }}
                    />
                  ))}
                </div>
              </div>
              <input
                type="range"
                min={GOAL_MIN}
                max={GOAL_MAX}
                step={GOAL_STEP}
                value={goal}
                aria-label="Daily study goal in minutes"
                onChange={event => setGoal(Number(event.target.value))}
              />
              <div className="echo-library-bar-meta">
                <span>{GOAL_MIN} min</span>
                <span>{GOAL_MAX} min</span>
              </div>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 10, marginTop: 24 }}>
            <button type="button" className="echo-library-primary" onClick={finish}>
              Open library
            </button>
            <button type="button" className="echo-library-secondary" onClick={() => setStep(1)}>
              Back
            </button>
          </div>
        </>
      )}
    </LibraryScreen>
  );
}
