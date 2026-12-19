export type RoundnessMode = 'sharp' | 'medium' | 'rounded';
export type CardStyleMode = 'bordered' | 'shadow' | 'flat';

export interface ThemeConfig {
  presetId: string;
  fontPairId: string;
  roundness: RoundnessMode;
  cardStyle: CardStyleMode;
  customPrimary?: string;
  customAccent?: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  isDark?: boolean;
  primary: string;
  primaryHover: string;
  primarySoft: string;
  primaryContrast: string;
  accent: string;
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  heading: string;
  muted: string;
  border: string;
  footerBg: string;
  footerText: string;
}

export interface FontPair {
  id: string;
  name: string;
  sample: string;
  display: string;
  sans: string;
}

export const THEME_CACHE_KEY = 'albazar_theme_cache';

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  presetId: 'al-bazar-green',
  fontPairId: 'jakarta-bengali',
  roundness: 'medium',
  cardStyle: 'bordered',
  customPrimary: '#0A673A',
  customAccent: '#146B30',
};

export const FONT_PAIRS: FontPair[] = [
  {
    id: 'jakarta-bengali',
    name: 'System UI + Bangla fallback',
    sample: 'Balanced bilingual system fonts',
    display: '"Segoe UI", "Nirmala UI", "Vrinda", system-ui, sans-serif',
    sans: '"Segoe UI", "Nirmala UI", "Vrinda", system-ui, sans-serif',
  },
  {
    id: 'hind-siliguri',
    name: 'Bangla-first system fonts',
    sample: 'বাংলা পাঠযোগ্যতা অগ্রাধিকার',
    display: '"Nirmala UI", "Vrinda", "Segoe UI", system-ui, sans-serif',
    sans: '"Nirmala UI", "Vrinda", "Segoe UI", system-ui, sans-serif',
  },
  {
    id: 'dm-noto-bengali',
    name: 'Compact system fonts',
    sample: 'Compact bilingual interface',
    display: '"Arial", "Nirmala UI", "Vrinda", sans-serif',
    sans: '"Arial", "Nirmala UI", "Vrinda", sans-serif',
  },
  {
    id: 'manrope-bengali',
    name: 'Classic system fonts',
    sample: 'Clear, familiar typography',
    display: '"Tahoma", "Nirmala UI", "Vrinda", sans-serif',
    sans: '"Tahoma", "Nirmala UI", "Vrinda", sans-serif',
  },
];

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'al-bazar-green',
    name: 'Al Bazar Green',
    description: 'Signature green & charcoal palette sampled from the Al Bazar logo.',
    primary: '#0A673A',
    primaryHover: '#08522E',
    primarySoft: '#ECFDF5',
    primaryContrast: '#FFFFFF',
    accent: '#146B30',
    bg: '#FFFFFF',
    surface: '#F7F8FA',
    surfaceAlt: '#EEF1F4',
    text: '#34373C',
    heading: '#1D2024',
    muted: '#58575C',
    border: '#E2E5EA',
    footerBg: '#1E2226',
    footerText: '#E6E9EE',
  },
  {
    id: 'fresh-orange',
    name: 'Fresh Orange',
    description: 'Warm, lively citrus accent paired with crisp ivory surfaces.',
    primary: '#EA580C',
    primaryHover: '#C2410C',
    primarySoft: '#FFF7ED',
    primaryContrast: '#FFFFFF',
    accent: '#D97706',
    bg: '#FFFFFF',
    surface: '#FAF8F6',
    surfaceAlt: '#F4EFE9',
    text: '#292524',
    heading: '#1C1917',
    muted: '#6B6560',
    border: '#E7E2DC',
    footerBg: '#1F1B18',
    footerText: '#EFEAE4',
  },
  {
    id: 'ocean-blue',
    name: 'Ocean Blue',
    description: 'Clean coastal blue for high-clarity pantry & household shopping.',
    primary: '#0284C7',
    primaryHover: '#0369A1',
    primarySoft: '#F0F9FF',
    primaryContrast: '#FFFFFF',
    accent: '#0F766E',
    bg: '#FFFFFF',
    surface: '#F8FAFC',
    surfaceAlt: '#EFF4F8',
    text: '#1E293B',
    heading: '#0F172A',
    muted: '#5E6C80',
    border: '#E2E8F0',
    footerBg: '#16202E',
    footerText: '#E2E8F0',
  },
  {
    id: 'berry-red',
    name: 'Berry Red',
    description: 'Warm spice-market crimson with soft cream product cards.',
    primary: '#BE123C',
    primaryHover: '#9F1239',
    primarySoft: '#FFF1F2',
    primaryContrast: '#FFFFFF',
    accent: '#D97706',
    bg: '#FFFFFF',
    surface: '#FDF8F8',
    surfaceAlt: '#F8EEEE',
    text: '#2D2325',
    heading: '#1F1719',
    muted: '#6D5C60',
    border: '#EADDDD',
    footerBg: '#24181B',
    footerText: '#F5EAEC',
  },
  {
    id: 'royal-purple',
    name: 'Royal Purple',
    description: 'Refined plum accent paired with calm stone surfaces.',
    primary: '#6D28D9',
    primaryHover: '#5B21B6',
    primarySoft: '#F5F3FF',
    primaryContrast: '#FFFFFF',
    accent: '#059669',
    bg: '#FFFFFF',
    surface: '#FAF9FC',
    surfaceAlt: '#F2EFF9',
    text: '#272433',
    heading: '#1A1726',
    muted: '#645E73',
    border: '#E6E2F0',
    footerBg: '#1D192B',
    footerText: '#ECE9F5',
  },
  {
    id: 'slate-minimal',
    name: 'Slate Minimal',
    description: 'Monochrome charcoal & crisp white editorial grocery layout.',
    primary: '#18181B',
    primaryHover: '#27272A',
    primaryContrast: '#FFFFFF',
    primarySoft: '#F4F4F5',
    accent: '#3F3F46',
    bg: '#FFFFFF',
    surface: '#FAFAFA',
    surfaceAlt: '#F2F2F4',
    text: '#27272A',
    heading: '#09090B',
    muted: '#6B6B74',
    border: '#E4E4E7',
    footerBg: '#121215',
    footerText: '#E4E4E7',
  },
  {
    id: 'soft-night',
    name: 'Soft Night (Dark)',
    description: 'Gentle dark slate theme with comfortable emerald contrast.',
    isDark: true,
    primary: '#22C55E',
    primaryHover: '#16A34A',
    primarySoft: '#132D20',
    primaryContrast: '#052E16',
    accent: '#F59E0B',
    bg: '#11161A',
    surface: '#181F25',
    surfaceAlt: '#212A31',
    text: '#E2E8F0',
    heading: '#F8FAFC',
    muted: '#94A3B8',
    border: '#2A353E',
    footerBg: '#0B0F12',
    footerText: '#D8E0E8',
  },
];

function normalizeHex(hex: string): string | null {
  const clean = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const num = parseInt(hex.slice(1), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixHex(hexA: string, hexB: string, weightA: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightA));
  return rgbToHex(r1 * w + r2 * (1 - w), g1 * w + g2 * (1 - w), b1 * w + b2 * (1 - w));
}

function getReadableContrast(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.42 ? '#111827' : '#FFFFFF';
}

export function parseThemeConfig(raw?: string | null): ThemeConfig {
  if (!raw) return {...DEFAULT_THEME_CONFIG};
  try {
    const parsed = JSON.parse(raw);
    return {
      presetId:
        THEME_PRESETS.some((p) => p.id === parsed?.presetId)
          ? parsed.presetId
          : DEFAULT_THEME_CONFIG.presetId,
      fontPairId:
        FONT_PAIRS.some((f) => f.id === parsed?.fontPairId)
          ? parsed.fontPairId
          : DEFAULT_THEME_CONFIG.fontPairId,
      roundness:
        parsed?.roundness === 'sharp' ||
        parsed?.roundness === 'medium' ||
        parsed?.roundness === 'rounded'
          ? parsed.roundness
          : DEFAULT_THEME_CONFIG.roundness,
      cardStyle:
        parsed?.cardStyle === 'bordered' ||
        parsed?.cardStyle === 'shadow' ||
        parsed?.cardStyle === 'flat'
          ? parsed.cardStyle
          : DEFAULT_THEME_CONFIG.cardStyle,
      customPrimary: normalizeHex(parsed?.customPrimary || '') || undefined,
      customAccent: normalizeHex(parsed?.customAccent || '') || undefined,
    };
  } catch {
    return {...DEFAULT_THEME_CONFIG};
  }
}

export function computeThemeVars(config: ThemeConfig): Record<string, string> {
  const preset =
    THEME_PRESETS.find((p) => p.id === config.presetId) || THEME_PRESETS[0];
  const fontPair =
    FONT_PAIRS.find((f) => f.id === config.fontPairId) || FONT_PAIRS[0];

  const customPrimary = normalizeHex(config.customPrimary || '');
  const primary = customPrimary || preset.primary;
  const primaryHover = customPrimary
    ? mixHex(customPrimary, preset.isDark ? '#FFFFFF' : '#000000', 0.82)
    : preset.primaryHover;
  const primarySoft = customPrimary
    ? mixHex(customPrimary, preset.bg, preset.isDark ? 0.18 : 0.09)
    : preset.primarySoft;
  const primaryContrast = customPrimary
    ? getReadableContrast(customPrimary)
    : preset.primaryContrast;

  const customAccent = normalizeHex(config.customAccent || '');
  const accent = customAccent || preset.accent;

  const roundnessMap: Record<
    RoundnessMode,
    {card: string; btn: string; input: string}
  > = {
    sharp: {card: '4px', btn: '4px', input: '4px'},
    medium: {card: '12px', btn: '8px', input: '8px'},
    rounded: {card: '20px', btn: '9999px', input: '12px'},
  };
  const r = roundnessMap[config.roundness] || roundnessMap.medium;

  const cardStyleMap: Record<CardStyleMode, {borderW: string; shadow: string}> = {
    bordered: {borderW: '1px', shadow: 'none'},
    shadow: {
      borderW: '1px',
      shadow: preset.isDark
        ? '0 8px 24px -6px rgb(0 0 0 / 0.45)'
        : '0 8px 22px -8px rgb(15 23 42 / 0.12)',
    },
    flat: {borderW: '0px', shadow: 'none'},
  };
  const cs = cardStyleMap[config.cardStyle] || cardStyleMap.bordered;

  return {
    '--ab-primary': primary,
    '--ab-primary-hover': primaryHover,
    '--ab-primary-soft': primarySoft,
    '--ab-primary-contrast': primaryContrast,
    '--ab-accent': accent,
    '--ab-bg': preset.bg,
    '--ab-surface': preset.surface,
    '--ab-surface-alt': preset.surfaceAlt,
    '--ab-text': preset.text,
    '--ab-heading': preset.heading,
    '--ab-muted': preset.muted,
    '--ab-border': preset.border,
    '--ab-footer-bg': preset.footerBg,
    '--ab-footer-text': preset.footerText,
    '--ab-radius-card': r.card,
    '--ab-radius-btn': r.btn,
    '--ab-radius-input': r.input,
    '--ab-card-border-width': cs.borderW,
    '--ab-card-shadow': cs.shadow,
    '--ab-font-display': fontPair.display,
    '--ab-font-sans': fontPair.sans,
  };
}

export function applyThemeToDocument(
  config: ThemeConfig,
  persistCache = true
): void {
  const vars = computeThemeVars(config);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }
  if (persistCache) {
    try {
      localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(vars));
    } catch {
      // ignore storage failure
    }
  }
}
