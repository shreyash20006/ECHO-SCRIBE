import { useEffect, useState } from 'react';
import {
  getPostLoginLandingOption,
  persistDevLandingOverride,
  type PostLoginLandingOption,
} from '../lib/postLoginLanding';
import './echo-landing-switcher.css';

const OPTIONS: PostLoginLandingOption[] = ['A', 'B', 'C'];

export function PostLoginLandingSwitcher() {
  const [option, setOption] = useState<PostLoginLandingOption>(() => getPostLoginLandingOption());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOption(getPostLoginLandingOption());
  }, []);

  if (!import.meta.env.DEV) return null;

  return (
    <div className={`echo-landing-switcher${open ? ' is-open' : ''}`} role="group" aria-label="Dev post-login landing switcher">
      <button
        type="button"
        className="echo-landing-switcher-toggle"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        Landing {option}
      </button>
      {open && OPTIONS.map(item => (
        <button
          key={item}
          type="button"
          className={item === option ? 'is-active' : undefined}
          aria-pressed={item === option}
          onClick={() => {
            persistDevLandingOverride(item);
            setOption(item);
            setOpen(false);
          }}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
