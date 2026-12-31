export type ThemeId =
  | 'pitch-dark'
  | 'daylight-minimal'
  | 'carbon-telemetry'
  | 'midnight-turf'
  | 'championship-gold';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  isDark: boolean;
  themeColor: string;
  swatches: [string, string, string];
}

export const THEME_STORAGE_KEY = 'apex_pitch_verified_v5_theme';
const LEGACY_DARK_KEY = 'apex_pitch_verified_v5_theme_dark';

export const APP_THEMES: ThemeDefinition[] = [
  {
    id: 'pitch-dark',
    name: 'Pitch Dark',
    subtitle: 'OLED charcoal · Emerald & red',
    isDark: true,
    themeColor: '#08090C',
    swatches: ['#08090C', '#10B981', '#E10600'],
  },
  {
    id: 'daylight-minimal',
    name: 'Daylight Minimal',
    subtitle: 'Crisp slate · High contrast light',
    isDark: false,
    themeColor: '#F1F5F9',
    swatches: ['#F1F5F9', '#059669', '#0F172A'],
  },
  {
    id: 'carbon-telemetry',
    name: 'Carbon Telemetry',
    subtitle: 'F1 matte carbon · Crimson & amber',
    isDark: true,
    themeColor: '#0B0A0A',
    swatches: ['#141213', '#E10600', '#F59E0B'],
  },
  {
    id: 'midnight-turf',
    name: 'Midnight Turf',
    subtitle: 'Deep navy slate · Pitch emerald & cyan',
    isDark: true,
    themeColor: '#071018',
    swatches: ['#0D1926', '#10B981', '#38BDF8'],
  },
  {
    id: 'championship-gold',
    name: 'Championship Gold',
    subtitle: 'Obsidian · Metallic podium gold',
    isDark: true,
    themeColor: '#0A0906',
    swatches: ['#13110C', '#D4AF37', '#F59E0B'],
  },
];

export const DEFAULT_THEME_ID: ThemeId = 'pitch-dark';

const VALID_THEME_IDS = new Set<ThemeId>(APP_THEMES.map((t) => t.id));

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && VALID_THEME_IDS.has(val as ThemeId);
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return APP_THEMES.find((t) => t.id === id) || APP_THEMES[0];
}

export function getStoredThemeId(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME_ID;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) {
      const cleaned = raw.replace(/^"|"$/g, '');
      if (isValidThemeId(cleaned)) return cleaned;
    }
    const legacy = window.localStorage.getItem(LEGACY_DARK_KEY);
    if (legacy === 'false') return 'daylight-minimal';
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_THEME_ID;
}

export function saveThemeId(id: ThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Applies `data-theme`, `.dark`/`.light`, `color-scheme`, and `<meta name="theme-color">`
 * synchronously to guarantee zero flash and matched Android/iOS PWA status bars.
 */
export function applyTheme(id: ThemeId): void {
  if (typeof document === 'undefined') return;
  const theme = getThemeDefinition(id);
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.classList.toggle('dark', theme.isDark);
  root.classList.toggle('light', !theme.isDark);
  root.style.colorScheme = theme.isDark ? 'dark' : 'light';

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = theme.themeColor;
}
