import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Eye,
  History,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  ACCENT_SWATCHES,
  DARK_THEME_PRESET,
  LIGHT_THEME_PRESET,
  VALID_BORDER_RADII,
  VALID_LAYOUT_DENSITIES,
  VALID_MOBILE_NAV_STYLES,
  VALID_NAV_STYLES,
  VALID_TYPOGRAPHY_SCALES,
  sanitizeGlobalThemeConfig,
  sanitizeHexColor,
  type GlobalThemeConfig,
} from '../lib/themeCore.js';
import { useTheme } from '../theme/ThemeProvider';

interface ThemeRevisionRow {
  id: string;
  version: number;
  previous_version: number | null;
  action_type: 'seed' | 'publish' | 'rollback';
  restored_from_version: number | null;
  change_note: string;
  config: Record<string, unknown>;
  actor_id: string | null;
  actor_email: string;
  created_at: string;
}

export function AdminDesignControlPanel() {
  const {
    config,
    isPreviewing,
    setPreviewConfig,
    clearPreview,
    publishGlobalTheme,
    rollbackGlobalTheme,
    refreshGlobalTheme,
  } = useTheme();

  const [draft, setDraft] = useState<GlobalThemeConfig>(() => sanitizeGlobalThemeConfig(config));
  const [changeNote, setChangeNote] = useState('');
  const [revisions, setRevisions] = useState<ThemeRevisionRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusError, setStatusError] = useState('');

  useEffect(() => {
    if (!isPreviewing) {
      setDraft(sanitizeGlobalThemeConfig(config));
    }
  }, [config, isPreviewing]);

  useEffect(() => () => clearPreview(), [clearPreview]);

  const loadHistory = useCallback(async () => {
    if (!supabase) {
      setHistoryLoading(false);
      return;
    }
    setHistoryLoading(true);
    const { data, error } = await supabase
      .from('global_theme_revisions')
      .select('id,version,previous_version,action_type,restored_from_version,change_note,config,actor_id,actor_email,created_at')
      .order('version', { ascending: false })
      .limit(20);

    if (!error && data) {
      setRevisions(data as ThemeRevisionRow[]);
    }
    setHistoryLoading(false);
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const updateField = <K extends keyof GlobalThemeConfig>(key: K, value: GlobalThemeConfig[K]) => {
    setDraft(prev => {
      const next = { ...prev, [key]: value };
      if (isPreviewing) {
        setPreviewConfig(next);
      }
      return next;
    });
  };

  const applyModePreset = (mode: 'dark' | 'light') => {
    const preset = mode === 'light' ? LIGHT_THEME_PRESET : DARK_THEME_PRESET;
    setDraft(prev => {
      const next = sanitizeGlobalThemeConfig({ ...prev, ...preset });
      if (isPreviewing) {
        setPreviewConfig(next);
      }
      return next;
    });
  };

  const togglePreview = () => {
    setStatusError('');
    if (isPreviewing) {
      clearPreview();
      setStatusMessage('Preview discarded. Displaying published theme.');
    } else {
      setPreviewConfig(draft);
      setStatusMessage('Live preview active in your browser only. Publish to roll out globally.');
    }
  };

  const handleResetDraft = () => {
    clearPreview();
    setDraft(sanitizeGlobalThemeConfig(config));
    setChangeNote('');
    setStatusError('');
    setStatusMessage('Draft reset to active published configuration.');
  };

  const handlePublish = async () => {
    setBusy(true);
    setStatusMessage('');
    setStatusError('');
    const result = await publishGlobalTheme(draft, changeNote);
    setBusy(false);
    if (!result.ok) {
      setStatusError(result.message);
      void refreshGlobalTheme();
      return;
    }
    setChangeNote('');
    setStatusMessage(result.message);
    await loadHistory();
  };

  const handleRollback = async (targetVersion: number) => {
    setBusy(true);
    setStatusMessage('');
    setStatusError('');
    const result = await rollbackGlobalTheme(targetVersion, `Rolled back to v${targetVersion} via Admin Control`);
    setBusy(false);
    if (!result.ok) {
      setStatusError(result.message);
      return;
    }
    if (result.config) {
      setDraft(result.config);
    }
    setStatusMessage(result.message);
    await loadHistory();
  };

  const colorFields: Array<{ key: keyof GlobalThemeConfig; label: string; hint: string }> = [
    { key: 'accentColor', label: 'Brand Accent', hint: 'Primary CTAs & active indicators (#B6F20D default)' },
    { key: 'backgroundColor', label: 'Page Background', hint: 'App & website canvas (#0A0A0A default)' },
    { key: 'surfaceColor', label: 'Surface Panel', hint: 'Sidebars, cards & modals (#171817 default)' },
    { key: 'cardColor', label: 'Elevated Card', hint: 'Nested summary tiles (#222522 default)' },
    { key: 'textPrimary', label: 'Primary Text', hint: 'Headings & key labels (#F5F5F0 default)' },
    { key: 'textSecondary', label: 'Secondary Text', hint: 'Metadata & subtitles (#92978F default)' },
    { key: 'borderColor', label: 'Outline Border', hint: 'Card borders & dividers (#343834 default)' },
  ];

  return (
    <section className="dashboard-list flex flex-col gap-5" aria-labelledby="admin-design-control-heading">
      <div className="admin-section-heading flex-wrap">
        <div className="min-w-0">
          <span className="eyebrow">GLOBAL APPEARANCE / VERSIONED DESIGN SYSTEM</span>
          <h2 id="admin-design-control-heading">Centralized Theme &amp; Branding Control</h2>
          <p className="text-[13px] text-[#92978F] m-0 mt-1">
            Published settings apply immediately across Web, Student, Writer, Runner, Checkout, and Android WebView without rebuilding.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="pill pill-success">PUBLISHED · v{config.version}</span>
          {isPreviewing && <span className="pill">PREVIEWING DRAFT</span>}
        </div>
      </div>

      {statusMessage && (
        <div className="inline-message" role="status">
          <span>{statusMessage}</span>
          <button type="button" className="subtle-button" onClick={() => setStatusMessage('')}>
            <X size={14} /> Dismiss
          </button>
        </div>
      )}
      {statusError && (
        <div className="inline-message" role="alert">
          <span>{statusError}</span>
          <button type="button" className="subtle-button" onClick={() => setStatusError('')}>
            <X size={14} /> Dismiss
          </button>
        </div>
      )}

      {/* Mode + Quick Swatches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3 min-w-0">
          <span className="text-[12px] font-semibold text-[#F5F5F0] flex items-center gap-1.5">
            <Palette size={15} className="text-[#B6F20D]" /> Base Theme Mode
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(['dark', 'light'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => applyModePreset(mode)}
                className={
                  draft.mode === mode
                    ? 'min-h-[44px] px-3 rounded-[10px] bg-[#263500] border border-[#B6F20D] text-[#D7FF81] text-[13px] font-bold flex items-center justify-center gap-1.5 cursor-pointer'
                    : 'min-h-[44px] px-3 rounded-[10px] bg-[#171817] border border-[#343834] text-[#92978F] text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer'
                }
              >
                {draft.mode === mode && <Check size={14} />}
                <span>{mode === 'dark' ? 'Premium Dark' : 'Warm Light'}</span>
              </button>
            ))}
          </div>

          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#92978F] block mb-2">
              Quick Accent Swatches
            </span>
            <div className="flex flex-wrap gap-2">
              {ACCENT_SWATCHES.map(hex => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => updateField('accentColor', hex)}
                  aria-label={`Set accent color ${hex}`}
                  className={`w-9 h-9 rounded-full border-2 cursor-pointer transition-transform ${
                    draft.accentColor.toUpperCase() === hex ? 'border-[#F5F5F0] scale-110' : 'border-[#343834]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Layout, Radius, Typography & Navigation */}
        <div className="lg:col-span-7 p-4 rounded-[14px] bg-[#222522] border border-[#343834] grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          <label className="field">
            <span>Border Radius</span>
            <select
              value={draft.borderRadius}
              onChange={e => updateField('borderRadius', e.target.value as GlobalThemeConfig['borderRadius'])}
            >
              {VALID_BORDER_RADII.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Typography Scale</span>
            <select
              value={draft.typographyScale}
              onChange={e => updateField('typographyScale', e.target.value as GlobalThemeConfig['typographyScale'])}
            >
              {VALID_TYPOGRAPHY_SCALES.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Layout Density</span>
            <select
              value={draft.layoutDensity}
              onChange={e => updateField('layoutDensity', e.target.value as GlobalThemeConfig['layoutDensity'])}
            >
              {VALID_LAYOUT_DENSITIES.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Sidebar &amp; Nav Style</span>
            <select
              value={draft.navStyle}
              onChange={e => updateField('navStyle', e.target.value as GlobalThemeConfig['navStyle'])}
            >
              {VALID_NAV_STYLES.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Mobile Bottom Nav</span>
            <select
              value={draft.mobileNavStyle}
              onChange={e => updateField('mobileNavStyle', e.target.value as GlobalThemeConfig['mobileNavStyle'])}
            >
              {VALID_MOBILE_NAV_STYLES.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Portal Branding Tagline</span>
            <input
              type="text"
              maxLength={80}
              value={draft.portalTagline}
              onChange={e => updateField('portalTagline', e.target.value)}
            />
          </label>
        </div>
      </div>

      {/* Validated Hex Color Tokens */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {colorFields.map(({ key, label, hint }) => {
          const val = String(draft[key] || '');
          return (
            <div key={key} className="p-3 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#F5F5F0]">{label}</span>
                <input
                  type="color"
                  aria-label={`${label} picker`}
                  value={sanitizeHexColor(val, '#B6F20D')}
                  onChange={e => updateField(key, e.target.value.toUpperCase() as never)}
                  className="w-8 h-7 p-0 border border-[#343834] rounded-[6px] bg-transparent cursor-pointer"
                />
              </div>
              <input
                type="text"
                maxLength={7}
                aria-label={`${label} hex code`}
                value={val}
                onChange={e => updateField(key, e.target.value.toUpperCase() as never)}
                className="font-mono-code text-[12px]"
              />
              <small className="text-[11px] text-[#92978F]">{hint}</small>
            </div>
          );
        })}
      </div>

      {/* Publish Controls */}
      <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3">
        <label className="field">
          <span>Release / Change Note (recorded in immutable audit history)</span>
          <input
            type="text"
            maxLength={240}
            placeholder="e.g., Boost contrast on mobile dark surfaces"
            value={changeNote}
            onChange={e => setChangeNote(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className="subtle-button" disabled={busy} onClick={togglePreview}>
            <Eye size={15} /> {isPreviewing ? 'Exit Preview' : 'Preview Before Publishing'}
          </button>
          <button type="button" className="subtle-button" disabled={busy} onClick={handleResetDraft}>
            <RotateCcw size={15} /> Reset Draft
          </button>
          <button type="button" className="button button-small" disabled={busy} onClick={() => void handlePublish()}>
            <Save size={15} /> {busy ? 'Publishing…' : `Publish Global Theme (v${config.version + 1})`}
          </button>
        </div>
      </div>

      {/* Version History & Rollback */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[13px] font-semibold text-[#F5F5F0] flex items-center gap-2">
            <History size={16} className="text-[#B6F20D]" /> Theme Version History &amp; Rollback
          </span>
          <button type="button" className="subtle-button" disabled={historyLoading} onClick={() => void loadHistory()}>
            <RefreshCw size={14} /> Refresh History
          </button>
        </div>

        {revisions.length > 0 ? (
          <div className="flex flex-col gap-2">
            {revisions.map(rev => (
              <article
                key={rev.id}
                className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="font-mono-code text-[12px] font-bold text-[#B6F20D]">v{rev.version}</span>
                    <span className="pill">{rev.action_type.toUpperCase()}</span>
                    {rev.version === config.version && (
                      <span className="pill pill-success">
                        <Sparkles size={11} /> LIVE
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-[#F5F5F0] m-0 [overflow-wrap:anywhere]">
                    {rev.change_note || 'Global appearance update'}
                  </p>
                  <small className="text-[11px] text-[#92978F] block mt-0.5 [overflow-wrap:anywhere]">
                    Admin: {rev.actor_email || rev.actor_id || 'system'} · {new Date(rev.created_at).toLocaleString('en-IN')}
                  </small>
                </div>
                {rev.version !== config.version && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRollback(rev.version)}
                    className="subtle-button shrink-0"
                  >
                    <RotateCcw size={14} /> Rollback to v{rev.version}
                  </button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-[#92978F] m-0">
            {historyLoading
              ? 'Loading theme revision history…'
              : 'No published theme revisions recorded yet (run migration 20261218210000 to enable database persistence).'}
          </p>
        )}
      </div>
    </section>
  );
}
