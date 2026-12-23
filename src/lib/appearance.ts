import type { AccentPalette, FontPreset, FontScale, ThemeMode, UserAppearancePref } from '../types';

const APPEARANCE_STORAGE_KEY = 'appforge_appearance_v1';
const LEGACY_THEME_KEY = 'appforge_theme';

export const DEFAULT_APPEARANCE: UserAppearancePref = {
  themeMode: 'light',
  accentPalette: 'cobalt',
  fontPreset: 'jakarta',
  fontScale: 'normal',
};

export const ACCENT_PALETTES: Record<
  AccentPalette,
  {
    label: string;
    primary: string;
    hover: string;
    softLight: string;
    softDark: string;
    textLight: string;
    textDark: string;
    gradient: string;
  }
> = {
  cobalt: {
    label: 'Bleu Cobalt',
    primary: '#2563eb',
    hover: '#1d4ed8',
    softLight: '#eff6ff',
    softDark: 'rgba(37, 99, 235, 0.18)',
    textLight: '#1d4ed8',
    textDark: '#93c5fd',
    gradient: 'linear-gradient(135deg, #2563eb, #0ea5e9)',
  },
  emerald: {
    label: 'Émeraude Business',
    primary: '#059669',
    hover: '#047857',
    softLight: '#ecfdf5',
    softDark: 'rgba(5, 150, 105, 0.18)',
    textLight: '#047857',
    textDark: '#6ee7b7',
    gradient: 'linear-gradient(135deg, #059669, #14b8a6)',
  },
  indigo: {
    label: 'Indigo Studio',
    primary: '#4f46e5',
    hover: '#4338ca',
    softLight: '#eef2ff',
    softDark: 'rgba(79, 70, 229, 0.2)',
    textLight: '#4338ca',
    textDark: '#a5b4fc',
    gradient: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
  },
  amber: {
    label: 'Ambre Doré',
    primary: '#d97706',
    hover: '#b45309',
    softLight: '#fffbeb',
    softDark: 'rgba(217, 119, 6, 0.2)',
    textLight: '#b45309',
    textDark: '#fcd34d',
    gradient: 'linear-gradient(135deg, #d97706, #f59e0b)',
  },
  rose: {
    label: 'Rubis Premium',
    primary: '#e11d48',
    hover: '#be123c',
    softLight: '#fff1f2',
    softDark: 'rgba(225, 29, 72, 0.18)',
    textLight: '#be123c',
    textDark: '#fda4af',
    gradient: 'linear-gradient(135deg, #e11d48, #f43f5e)',
  },
};

export const FONT_PRESETS: Record<
  FontPreset,
  {
    label: string;
    subtitle: string;
    bodyFamily: string;
    displayFamily: string;
  }
> = {
  jakarta: {
    label: 'Plus Jakarta Sans',
    subtitle: 'Moderne & structurée (défaut)',
    bodyFamily: '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    displayFamily: '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  manrope: {
    label: 'Manrope',
    subtitle: 'Géométrique & précise',
    bodyFamily: '"Manrope", system-ui, -apple-system, "Segoe UI", sans-serif',
    displayFamily: '"Manrope", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  dm_sans: {
    label: 'DM Sans',
    subtitle: 'Épurée & très lisible',
    bodyFamily: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    displayFamily: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  outfit: {
    label: 'Outfit',
    subtitle: 'Studio SaaS dynamique',
    bodyFamily: '"Outfit", system-ui, -apple-system, "Segoe UI", sans-serif',
    displayFamily: '"Outfit", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  editorial: {
    label: 'Éditorial Direction',
    subtitle: 'Titres Source Serif 4 + Jakarta',
    bodyFamily: '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    displayFamily: '"Source Serif 4", Georgia, serif',
  },
};

export const FONT_SCALES: Record<FontScale, { label: string; rootPx: string }> = {
  compact: { label: 'Compacte', rootPx: '14.5px' },
  normal: { label: 'Normale', rootPx: '16px' },
  large: { label: 'Confort', rootPx: '17px' },
};

export function sanitizeAppearancePref(raw: unknown): UserAppearancePref {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const themeMode: ThemeMode = obj.themeMode === 'dark' ? 'dark' : 'light';
  const accentPalette: AccentPalette = obj.accentPalette && String(obj.accentPalette) in ACCENT_PALETTES
    ? (String(obj.accentPalette) as AccentPalette)
    : DEFAULT_APPEARANCE.accentPalette;
  const fontPreset: FontPreset = obj.fontPreset && String(obj.fontPreset) in FONT_PRESETS
    ? (String(obj.fontPreset) as FontPreset)
    : DEFAULT_APPEARANCE.fontPreset;
  const fontScale: FontScale = obj.fontScale && String(obj.fontScale) in FONT_SCALES
    ? (String(obj.fontScale) as FontScale)
    : DEFAULT_APPEARANCE.fontScale;
  return { themeMode, accentPalette, fontPreset, fontScale };
}

export function loadLocalAppearance(): UserAppearancePref {
  if (typeof localStorage === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (raw) return sanitizeAppearancePref(JSON.parse(raw));
    const legacy = localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy === 'dark') return { ...DEFAULT_APPEARANCE, themeMode: 'dark' };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_APPEARANCE;
}

export function saveLocalAppearance(pref: UserAppearancePref) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(pref));
    localStorage.setItem(LEGACY_THEME_KEY, pref.themeMode);
  } catch {
    // ignore storage errors
  }
}

export function applyAppearanceToDocument(pref: UserAppearancePref) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const dark = pref.themeMode === 'dark';
  root.classList.toggle('dark', dark);

  const palette = ACCENT_PALETTES[pref.accentPalette] || ACCENT_PALETTES.cobalt;
  const font = FONT_PRESETS[pref.fontPreset] || FONT_PRESETS.jakarta;
  const scale = FONT_SCALES[pref.fontScale] || FONT_SCALES.normal;

  root.style.setProperty('--app-font-sans', font.bodyFamily);
  root.style.setProperty('--app-font-display', font.displayFamily);
  root.style.setProperty('--app-accent', palette.primary);
  root.style.setProperty('--app-accent-hover', palette.hover);
  root.style.setProperty('--app-accent-soft', dark ? palette.softDark : palette.softLight);
  root.style.setProperty('--app-accent-text', dark ? palette.textDark : palette.textLight);
  root.style.fontSize = scale.rootPx;
}
