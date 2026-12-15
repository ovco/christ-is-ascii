import type { PaletteDef, PaletteFamily, PaletteId, PaletteVariant, ThemeMode } from '../types';

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const value =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = Number.parseInt(value, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return [
    Math.round(r * 10000) / 10000,
    Math.round(g * 10000) / 10000,
    Math.round(b * 10000) / 10000,
  ];
}

function defineVariant(config: {
  isLight: boolean;
  bg: string;
  surface: string;
  mid: string;
  ink: string;
  accent: string;
  hot: string;
}): PaletteVariant {
  return {
    ...config,
    bgRgb: hexToRgb(config.bg),
    midRgb: hexToRgb(config.mid),
    inkRgb: hexToRgb(config.ink),
    accentRgb: hexToRgb(config.accent),
    hotRgb: hexToRgb(config.hot),
  };
}

function resolvePaletteDef(family: PaletteFamily, themeMode: ThemeMode): PaletteDef {
  const variant = themeMode === 'light' ? family.light : family.dark;
  return {
    id: family.id,
    name: family.name,
    tag: family.tag,
    ...variant,
  };
}

export const PALETTE_FAMILIES: PaletteFamily[] = [
  {
    id: 'tau-ceti',
    name: 'TAU CETI // LIME',
    tag: 'LIME',
    dark: defineVariant({
      isLight: false,
      bg: '#090A0C',
      surface: '#121417',
      mid: '#3A3F47',
      ink: '#EBEAE4',
      accent: '#C0FE04',
      hot: '#00E5FF',
    }),
    light: defineVariant({
      isLight: true,
      bg: '#F3F2EC',
      surface: '#E7E6DF',
      mid: '#979B94',
      ink: '#0E1012',
      accent: '#5A9400',
      hot: '#007C99',
    }),
  },
  {
    id: 'traxus',
    name: 'TRAXUS // VERMILION',
    tag: 'VERMILION',
    dark: defineVariant({
      isLight: false,
      bg: '#0D0E10',
      surface: '#16181B',
      mid: '#3E3A38',
      ink: '#F4F3EE',
      accent: '#FF3B1D',
      hot: '#C0FE04',
    }),
    light: defineVariant({
      isLight: true,
      bg: '#F5F2EC',
      surface: '#EAE5DC',
      mid: '#9C948E',
      ink: '#111010',
      accent: '#D92B0F',
      hot: '#4C8200',
    }),
  },
  {
    id: 'sekiguchi',
    name: 'SEKIGUCHI // COBALT',
    tag: 'COBALT',
    dark: defineVariant({
      isLight: false,
      bg: '#0A0C12',
      surface: '#121622',
      mid: '#343D54',
      ink: '#EDF0F7',
      accent: '#3B6BFF',
      hot: '#FF4D2E',
    }),
    light: defineVariant({
      isLight: true,
      bg: '#F2F1EC',
      surface: '#E5E3DC',
      mid: '#9197A3',
      ink: '#0E1012',
      accent: '#1E4BFF',
      hot: '#E63216',
    }),
  },
  {
    id: 'uesc',
    name: 'UESC // CYAN',
    tag: 'CYAN',
    dark: defineVariant({
      isLight: false,
      bg: '#070B14',
      surface: '#0F1626',
      mid: '#273A5C',
      ink: '#E6F0FF',
      accent: '#00E5FF',
      hot: '#3B82FF',
    }),
    light: defineVariant({
      isLight: true,
      bg: '#EEF3F7',
      surface: '#DFE8F0',
      mid: '#879BB0',
      ink: '#0B1320',
      accent: '#007A99',
      hot: '#1A52CC',
    }),
  },
  {
    id: 'sanctum',
    name: 'SANCTUM // VIOLET',
    tag: 'VIOLET',
    dark: defineVariant({
      isLight: false,
      bg: '#0A0810',
      surface: '#13101E',
      mid: '#3B3152',
      ink: '#ECE6F6',
      accent: '#A855F7',
      hot: '#C0FE04',
    }),
    light: defineVariant({
      isLight: true,
      bg: '#F4F1F8',
      surface: '#E8E2F0',
      mid: '#958BA6',
      ink: '#130E1F',
      accent: '#7C2AE8',
      hot: '#4B8500',
    }),
  },
  {
    id: 'aureate',
    name: 'ICON // AUREATE',
    tag: 'AUREATE',
    dark: defineVariant({
      isLight: false,
      bg: '#0B0A08',
      surface: '#16130F',
      mid: '#4A3F2B',
      ink: '#F5EFE0',
      accent: '#E6B83C',
      hot: '#E04324',
    }),
    light: defineVariant({
      isLight: true,
      bg: '#F6F2E7',
      surface: '#EAE2D0',
      mid: '#A19378',
      ink: '#16120B',
      accent: '#A87608',
      hot: '#B82912',
    }),
  },
];

export const PALETTE_FAMILY_MAP: Record<PaletteId, PaletteFamily> = {
  'tau-ceti': PALETTE_FAMILIES[0],
  traxus: PALETTE_FAMILIES[1],
  sekiguchi: PALETTE_FAMILIES[2],
  uesc: PALETTE_FAMILIES[3],
  sanctum: PALETTE_FAMILIES[4],
  aureate: PALETTE_FAMILIES[5],
};

const DARK_PALETTES: PaletteDef[] = PALETTE_FAMILIES.map((f) => resolvePaletteDef(f, 'dark'));
const LIGHT_PALETTES: PaletteDef[] = PALETTE_FAMILIES.map((f) => resolvePaletteDef(f, 'light'));

const DARK_PALETTE_MAP: Record<PaletteId, PaletteDef> = {
  'tau-ceti': DARK_PALETTES[0],
  traxus: DARK_PALETTES[1],
  sekiguchi: DARK_PALETTES[2],
  uesc: DARK_PALETTES[3],
  sanctum: DARK_PALETTES[4],
  aureate: DARK_PALETTES[5],
};

const LIGHT_PALETTE_MAP: Record<PaletteId, PaletteDef> = {
  'tau-ceti': LIGHT_PALETTES[0],
  traxus: LIGHT_PALETTES[1],
  sekiguchi: LIGHT_PALETTES[2],
  uesc: LIGHT_PALETTES[3],
  sanctum: LIGHT_PALETTES[4],
  aureate: LIGHT_PALETTES[5],
};

/** Resolved dark palette set exported for backwards compatibility. */
export const PALETTES: PaletteDef[] = DARK_PALETTES;

export const PALETTE_MAP: Record<PaletteId, PaletteDef> = DARK_PALETTE_MAP;

export function getPalette(id: PaletteId, themeMode: ThemeMode = 'dark'): PaletteDef {
  const map = themeMode === 'light' ? LIGHT_PALETTE_MAP : DARK_PALETTE_MAP;
  return map[id] ?? (themeMode === 'light' ? LIGHT_PALETTES[0] : DARK_PALETTES[0]);
}

export function getPalettesForTheme(themeMode: ThemeMode): PaletteDef[] {
  return themeMode === 'light' ? LIGHT_PALETTES : DARK_PALETTES;
}
