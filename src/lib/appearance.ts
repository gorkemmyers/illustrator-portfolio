import { getCollection, type CollectionEntry } from 'astro:content';

export type AppearanceData = CollectionEntry<'appearance'>['data'];
export type GridAppearanceSettings = AppearanceData['home'];
export type ProjectAppearanceSettings = AppearanceData['project'];
export type GeneralAppearanceSettings = AppearanceData['general'];
export type FontTheme = GeneralAppearanceSettings['fontTheme'];

export const DEFAULT_GRID_SETTINGS: GridAppearanceSettings = {
  columns: 4,
  gap: 'none',
  margin: 'none',
  titles: 'hover',
  flatBottom: true,
  wideSpan: true,
  sort: 'newest',
};

export const DEFAULT_APPEARANCE: AppearanceData = {
  home: { ...DEFAULT_GRID_SETTINGS },
  category: {
    useHomeSettings: true,
    showDescription: true,
    custom: { ...DEFAULT_GRID_SETTINGS },
  },
  project: {
    galleryLayout: 'stack',
    galleryWidth: 'wide',
    galleryGap: 'thin',
    showPrevNext: true,
  },
  general: {
    fontTheme: 'comic',
    colorTheme: 'light',
    accentColor: '',
    logoSize: 'medium',
    menuLayout: 'beside',
    motion: 'subtle',
  },
  splash: {
    enabled: false,
    text: '',
    subtitle: '',
    enterLabel: '',
    frequency: 'session',
  },
};

export async function getAppearance(): Promise<AppearanceData> {
  const entries = await getCollection('appearance');
  if (!entries.length) return DEFAULT_APPEARANCE;
  const raw = entries[0].data;
  return {
    home: { ...DEFAULT_GRID_SETTINGS, ...raw.home },
    category: {
      useHomeSettings: raw.category?.useHomeSettings ?? true,
      showDescription: raw.category?.showDescription ?? true,
      custom: { ...DEFAULT_GRID_SETTINGS, ...raw.category?.custom },
    },
    project: { ...DEFAULT_APPEARANCE.project, ...raw.project },
    general: { ...DEFAULT_APPEARANCE.general, ...raw.general },
    splash: { ...DEFAULT_APPEARANCE.splash, ...raw.splash },
  };
}

export function getEffectiveCategoryGrid(appearance: AppearanceData): GridAppearanceSettings {
  return appearance.category.useHomeSettings ? appearance.home : appearance.category.custom;
}

/**
 * Maps desktop column count (2–6) to responsive breakpoints:
 * [desktop >=1024, tablet 768–1023, small-tablet 480–767, phone <480]
 */
export function getResponsiveColumnMap(desktopCols: number): [number, number, number, number] {
  switch (desktopCols) {
    case 6:
      return [6, 4, 3, 2];
    case 5:
      return [5, 4, 3, 2];
    case 3:
      return [3, 2, 2, 1];
    case 2:
      return [2, 2, 1, 1];
    case 4:
    default:
      return [4, 3, 2, 1];
  }
}

export function getGridGapPx(gap: GridAppearanceSettings['gap']): number {
  switch (gap) {
    case 'thin':
      return 8;
    case 'normal':
      return 16;
    case 'wide':
      return 32;
    case 'none':
    default:
      return 0;
  }
}

export function getGridMarginCss(margin: GridAppearanceSettings['margin']): string {
  switch (margin) {
    case 'narrow':
      return 'clamp(16px, 2.5vw, 35px)';
    case 'wide':
      return 'clamp(20px, 6vw, 96px)';
    case 'none':
    default:
      return '0px';
  }
}

export function getProjectGapPx(gap: ProjectAppearanceSettings['galleryGap']): number {
  switch (gap) {
    case 'none':
      return 0;
    case 'normal':
      return 48;
    case 'thin':
    default:
      return 24;
  }
}

/**
 * Sanitizes an accent color hex value; returns empty string when unset or invalid.
 */
export function normalizeAccentColor(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}
