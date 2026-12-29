import { useEffect, useState } from 'react';
import {
  getPostLoginLandingOption,
  persistDevLandingOverride,
  type PostLoginLandingOption,
} from '../lib/postLoginLanding';

const OPTIONS: PostLoginLandingOption[] = ['A', 'B', 'C'];

export function PostLoginLandingSwitcher() {
  const [option, setOption] = useState<PostLoginLandingOption>(() => getPostLoginLandingOption());

  useEffect(() => {
    setOption(getPostLoginLandingOption());
  }, []);

  if (!import.meta.env.DEV) return null;

  return (
    <div className="echo-landing-switcher" role="group" aria-label="Dev post-login landing switcher">
      <span>Landing</span>
      {OPTIONS.map(item => (
        <button
          key={item}
          type="button"
          className={item === option ? 'is-active' : undefined}
          aria-pressed={item === option}
          onClick={() => {
            persistDevLandingOverride(item);
            setOption(item);
          }}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
