import { Check, MonitorSmartphone, Moon, Sun } from 'lucide-react';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import type { ThemePreference } from '../lib/themeCore.js';
import { useTheme } from '../theme/ThemeProvider';

const OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  description: string;
  previewClass: string;
  Icon: typeof Sun;
}> = [
  {
    id: 'light',
    label: 'Light',
    description: 'Warm paper & crisp high-contrast ink',
    previewClass: 'theme-swatch-light',
    Icon: Sun,
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Matte charcoal & high-visibility neon lime',
    previewClass: 'theme-swatch-dark',
    Icon: Moon,
  },
  {
    id: 'system',
    label: 'System Default',
    description: 'Matches your device appearance automatically',
    previewClass: 'theme-swatch-system',
    Icon: MonitorSmartphone,
  },
];

export function ThemeSelector() {
  const { preference, resolvedTheme, setPreference } = useTheme();

  const handleSelect = (next: ThemePreference) => {
    void triggerNativeHaptic('light');
    setPreference(next);
  };

  return (
    <section id="appearance" className="dashboard-list theme-selector-section" aria-labelledby="appearance-heading">
      <div className="list-heading">
        <div>
          <span className="eyebrow">APPEARANCE / DISPLAY</span>
          <h2 id="appearance-heading">Theme &amp; appearance</h2>
        </div>
        <span className="pill">{resolvedTheme === 'dark' ? 'ACTIVE · DARK' : 'ACTIVE · LIGHT'}</span>
      </div>

      <p>
        Switch instantly between Light Mode, Dark Mode, or System Default across all ECHO SCRIBE portals. Your choice is saved on this device.
      </p>

      <div className="theme-options-grid" role="radiogroup" aria-label="Theme preference">
        {OPTIONS.map(({ id, label, description, previewClass, Icon }) => {
          const selected = preference === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={selected ? 'theme-option-card active' : 'theme-option-card'}
              onClick={() => handleSelect(id)}
            >
              <div className={`theme-swatch ${previewClass}`} aria-hidden="true">
                <span className="theme-swatch-bar" />
                <span className="theme-swatch-block" />
              </div>
              <div className="theme-option-body">
                <div className="theme-option-head">
                  <span className="theme-option-title">
                    <Icon size={16} aria-hidden="true" />
                    <b>{label}</b>
                  </span>
                  {selected && (
                    <span className="theme-selected-badge" aria-hidden="true">
                      <Check size={13} />
                    </span>
                  )}
                </div>
                <small>
                  {id === 'system'
                    ? `${description} (currently ${resolvedTheme})`
                    : description}
                </small>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
