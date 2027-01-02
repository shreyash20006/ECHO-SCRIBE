import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { App as CapApp } from '@capacitor/app';
import { applyNativeSystemBars, isNativeApp } from '../lib/nativeBridge';
import { supabase } from '../lib/supabase';
import {
  DEFAULT_GLOBAL_THEME_CONFIG,
  buildThemeCssVariables,
  getSystemBarConfig,
  readGlobalThemeSync,
  sanitizeGlobalThemeConfig,
  writeGlobalThemeSync,
  type GlobalThemeConfig,
} from '../lib/themeCore.js';

type ThemeMutationResult = {
  ok: boolean;
  message: string;
  config?: GlobalThemeConfig;
};

type ThemeContextValue = {
  config: GlobalThemeConfig;
  effectiveConfig: GlobalThemeConfig;
  previewConfig: GlobalThemeConfig | null;
  resolvedTheme: 'dark' | 'light';
  isPreviewing: boolean;
  setPreviewConfig: (draft: GlobalThemeConfig | null) => void;
  clearPreview: () => void;
  refreshGlobalTheme: () => Promise<void>;
  publishGlobalTheme: (draft: GlobalThemeConfig, changeNote: string) => Promise<ThemeMutationResult>;
  rollbackGlobalTheme: (targetVersion: number, changeNote?: string) => Promise<ThemeMutationResult>;
};

const ThemeContext = createContext<ThemeContextValue>({
  config: DEFAULT_GLOBAL_THEME_CONFIG,
  effectiveConfig: DEFAULT_GLOBAL_THEME_CONFIG,
  previewConfig: null,
  resolvedTheme: 'dark',
  isPreviewing: false,
  setPreviewConfig: () => {},
  clearPreview: () => {},
  refreshGlobalTheme: async () => {},
  publishGlobalTheme: async () => ({ ok: false, message: 'Theme service unavailable.' }),
  rollbackGlobalTheme: async () => ({ ok: false, message: 'Theme service unavailable.' }),
});

function applyDocumentTheme(cfg: GlobalThemeConfig): void {
  if (typeof document === 'undefined') return;
  const clean = sanitizeGlobalThemeConfig(cfg);
  const barConfig = getSystemBarConfig(clean.mode, clean.backgroundColor);
  const root = document.documentElement;
  const vars = buildThemeCssVariables(clean);

  root.dataset.theme = clean.mode;
  root.dataset.radius = clean.borderRadius;
  root.dataset.density = clean.layoutDensity;
  root.dataset.typography = clean.typographyScale;
  root.dataset.navStyle = clean.navStyle;
  root.dataset.mobileNavStyle = clean.mobileNavStyle;
  root.classList.toggle('dark', clean.mode === 'dark');
  root.style.colorScheme = clean.mode;
  root.style.backgroundColor = barConfig.backgroundColor;

  for (const [prop, val] of Object.entries(vars)) {
    root.style.setProperty(prop, val);
  }

  if (document.body) {
    document.body.style.backgroundColor = barConfig.backgroundColor;
  }

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', barConfig.themeColor);
  }
}

const THEME_SELECT_COLUMNS =
  'version,mode,accent_color,background_color,surface_color,card_color,text_primary,text_secondary,border_color,border_radius,typography_scale,layout_density,nav_style,mobile_nav_style,portal_tagline,updated_at';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<GlobalThemeConfig>(() =>
    readGlobalThemeSync(typeof window !== 'undefined' ? window.localStorage : null),
  );
  const [previewConfig, setPreviewState] = useState<GlobalThemeConfig | null>(null);

  const effectiveConfig = useMemo(
    () => (previewConfig ? sanitizeGlobalThemeConfig(previewConfig) : config),
    [config, previewConfig],
  );
  const nativeAppTheme = isNativeApp();
  const displayConfig = nativeAppTheme
    ? sanitizeGlobalThemeConfig({
        ...effectiveConfig,
        mode: 'light',
        accentColor: '#E8B44C',
        backgroundColor: '#F5F5F3',
        surfaceColor: '#FFFFFF',
        cardColor: '#FFFFFF',
        textPrimary: '#141414',
        textSecondary: '#66665F',
        borderColor: '#ECEAE4',
      })
    : effectiveConfig;
  const resolvedTheme: 'dark' | 'light' = displayConfig.mode === 'light' ? 'light' : 'dark';

  const applyPublishedRow = useCallback((row: unknown) => {
    const clean = sanitizeGlobalThemeConfig(row as Partial<GlobalThemeConfig>);
    setConfig(clean);
    if (typeof window !== 'undefined') {
      writeGlobalThemeSync(window.localStorage, clean);
    }
    return clean;
  }, []);

  const refreshGlobalTheme = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('global_theme_settings')
      .select(THEME_SELECT_COLUMNS)
      .eq('id', 1)
      .maybeSingle();

    if (!error && data) {
      applyPublishedRow(data);
    }
  }, [applyPublishedRow]);

  useEffect(() => {
    void refreshGlobalTheme();
  }, [refreshGlobalTheme]);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const channel = client
      .channel('echo-global-theme-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'global_theme_settings', filter: 'id=eq.1' },
        payload => {
          if (payload.new) {
            applyPublishedRow(payload.new);
          } else {
            void refreshGlobalTheme();
          }
        },
      )
      .subscribe();

    let appStateHandle: Promise<{ remove: () => Promise<void> }> | null = null;
    if (isNativeApp()) {
      appStateHandle = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void refreshGlobalTheme();
        }
      });
    }

    return () => {
      void client.removeChannel(channel);
      if (appStateHandle) {
        void appStateHandle.then(handle => handle.remove());
      }
    };
  }, [applyPublishedRow, refreshGlobalTheme]);

  useEffect(() => {
    applyDocumentTheme(displayConfig);
    void applyNativeSystemBars(resolvedTheme);
  }, [displayConfig, resolvedTheme]);

  const setPreviewConfig = useCallback((draft: GlobalThemeConfig | null) => {
    setPreviewState(draft ? sanitizeGlobalThemeConfig(draft) : null);
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewState(null);
  }, []);

  const publishGlobalTheme = useCallback(
    async (draft: GlobalThemeConfig, changeNote: string): Promise<ThemeMutationResult> => {
      if (!supabase) {
        return { ok: false, message: 'Supabase client is unavailable.' };
      }
      const sanitized = sanitizeGlobalThemeConfig(draft);
      const { data, error } = await supabase.rpc('admin_publish_global_theme', {
        p_expected_version: config.version,
        p_config: {
          mode: sanitized.mode,
          accentColor: sanitized.accentColor,
          backgroundColor: sanitized.backgroundColor,
          surfaceColor: sanitized.surfaceColor,
          cardColor: sanitized.cardColor,
          textPrimary: sanitized.textPrimary,
          textSecondary: sanitized.textSecondary,
          borderColor: sanitized.borderColor,
          borderRadius: sanitized.borderRadius,
          typographyScale: sanitized.typographyScale,
          layoutDensity: sanitized.layoutDensity,
          navStyle: sanitized.navStyle,
          mobileNavStyle: sanitized.mobileNavStyle,
          portalTagline: sanitized.portalTagline,
        },
        p_change_note: changeNote.trim() || 'Published global theme update',
      });
      if (error || !data) {
        return { ok: false, message: error?.message || 'Unable to publish theme update.' };
      }
      const updated = applyPublishedRow(data);
      setPreviewState(null);
      return { ok: true, message: `Published global theme v${updated.version}.`, config: updated };
    },
    [applyPublishedRow, config.version],
  );

  const rollbackGlobalTheme = useCallback(
    async (targetVersion: number, changeNote = ''): Promise<ThemeMutationResult> => {
      if (!supabase) {
        return { ok: false, message: 'Supabase client is unavailable.' };
      }
      const { data, error } = await supabase.rpc('admin_rollback_global_theme', {
        p_expected_version: config.version,
        p_target_version: targetVersion,
        p_change_note: changeNote.trim(),
      });
      if (error || !data) {
        return { ok: false, message: error?.message || 'Unable to roll back theme.' };
      }
      const updated = applyPublishedRow(data);
      setPreviewState(null);
      return { ok: true, message: `Rolled back to v${targetVersion} (now active as v${updated.version}).`, config: updated };
    },
    [applyPublishedRow, config.version],
  );

  const value = useMemo(
    () => ({
      config,
      effectiveConfig,
      previewConfig,
      resolvedTheme,
      isPreviewing: Boolean(previewConfig),
      setPreviewConfig,
      clearPreview,
      refreshGlobalTheme,
      publishGlobalTheme,
      rollbackGlobalTheme,
    }),
    [
      clearPreview,
      config,
      effectiveConfig,
      previewConfig,
      publishGlobalTheme,
      refreshGlobalTheme,
      resolvedTheme,
      rollbackGlobalTheme,
      setPreviewConfig,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
