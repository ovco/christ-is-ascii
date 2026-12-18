import type {
  AsciiConfig,
  BrushShape,
  DitherMode,
  ExportAspect,
  ExportResolution,
  ForceMode,
  GlyphSetId,
  ModeOption,
  SliderRange,
} from '../types';

export const DEFAULT_PRESET_ID = 'sinai-christ-pantocrator';

// Matches CSS @media (max-width: 1024px) in src/index.css exactly
export const COMPACT_BREAKPOINT_PX = 1024;
export const COMPACT_VIEWPORT_QUERY = `(max-width: ${COMPACT_BREAKPOINT_PX}px)`;

export function isCompactViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(COMPACT_VIEWPORT_QUERY).matches;
  }
  return window.innerWidth <= COMPACT_BREAKPOINT_PX;
}

export const DEFAULT_CONFIG: AsciiConfig = {
  cellSize: 6,
  ditherMode: 'bayer8',
  glyphSet: 'micro-ascii',
  paletteId: 'tau-ceti',
  themeMode: 'dark',
  sourceChroma: 0.72,
  edgeStrength: 0.12,
  contrast: 1.08,
  brightness: 0.08,
  invert: false,
  nearestFilter: false,
  forceMode: 'shockwave',
  forceRadius: 0.14,
  forceStrength: 0.1,
  waveSpeed: 1.0,
  damping: 0.72,
  turbulence: 0.3,
  displacement: 0.2,
  shimmerIntensity: 0.35,
  chromaSplit: 0.38,
  ambientMotion: false,
  brushHardness: 0.3,
  brushShape: 'cross',
  crossProportion: 0.72,
  crossThickness: 0.1,
};

export const CONFIG_RANGES: Record<
  | 'cellSize'
  | 'sourceChroma'
  | 'edgeStrength'
  | 'contrast'
  | 'brightness'
  | 'forceRadius'
  | 'forceStrength'
  | 'waveSpeed'
  | 'damping'
  | 'turbulence'
  | 'displacement'
  | 'shimmerIntensity'
  | 'chromaSplit'
  | 'brushHardness'
  | 'crossProportion'
  | 'crossThickness',
  SliderRange
> = {
  cellSize: { min: 4, max: 22, step: 1 },
  sourceChroma: { min: 0, max: 1, step: 0.01 },
  edgeStrength: { min: 0, max: 1, step: 0.01 },
  contrast: { min: 0.5, max: 2.2, step: 0.02 },
  brightness: { min: -0.4, max: 0.4, step: 0.01 },
  forceRadius: { min: 0.06, max: 0.45, step: 0.01 },
  forceStrength: { min: 0.1, max: 2.6, step: 0.05 },
  waveSpeed: { min: 0.3, max: 2.2, step: 0.05 },
  damping: { min: 0.65, max: 0.97, step: 0.01 },
  turbulence: { min: 0, max: 1, step: 0.01 },
  displacement: { min: 0, max: 1, step: 0.01 },
  shimmerIntensity: { min: 0, max: 1, step: 0.01 },
  chromaSplit: { min: 0, max: 1, step: 0.01 },
  brushHardness: { min: 0, max: 1, step: 0.01 },
  crossProportion: { min: 0, max: 1, step: 0.01 },
  crossThickness: { min: 0.08, max: 0.55, step: 0.01 },
};

export const DITHER_MODES: readonly ModeOption<DitherMode>[] = [
  {
    id: 'bayer8',
    label: 'Bayer 8×8',
    shortLabel: 'BAYER 8',
    code: 'D-01',
    description: '64-level ordered crosshatch tuned for chiaroscuro paintings and fine engravings.',
  },
  {
    id: 'bayer4',
    label: 'Bayer 4×4',
    shortLabel: 'BAYER 4',
    code: 'D-02',
    description: 'Punchy 16-level graphic matrix with crisp retro industrial rhythm.',
  },
  {
    id: 'blue-noise',
    label: 'Blue Noise',
    shortLabel: 'IGN NOISE',
    code: 'D-03',
    description: 'High-frequency interleaved stipple for smooth organic shading without banding.',
  },
  {
    id: 'halftone',
    label: 'Halftone 45°',
    shortLabel: 'HALFTONE',
    code: 'D-04',
    description: 'Rotated print-screen diamond threshold inspired by Swiss silkscreen plates.',
  },
  {
    id: 'quantized',
    label: 'Quantized',
    shortLabel: 'CONTOUR',
    code: 'D-05',
    description: 'Hard-edged tonal steps with zero dither noise for stark poster contours.',
  },
] as const;

export const GLYPH_SETS: readonly ModeOption<GlyphSetId>[] = [
  {
    id: 'micro-ascii',
    label: 'Micro ASCII',
    shortLabel: 'MICRO',
    code: 'G-01',
    description: 'Balanced micrographic pure ASCII character ramp ( .,:;-=+*xX%&$#@) with crisp directional contour strokes.',
  },
  {
    id: 'serif-roman',
    label: 'Serif Roman',
    shortLabel: 'SERIF',
    code: 'G-02',
    description: 'Classical Roman serif character ramp ( .,\':;iltrcvnumW) inspired by Renaissance manuscript plates.',
  },
  {
    id: 'code-mono',
    label: 'Code Mono',
    shortLabel: 'CODE',
    code: 'G-03',
    description: 'Architectural monospace code syntax ramp ( .\':;!/()[]{}=#@) with razor-sharp technical punctuation.',
  },
  {
    id: 'latin-caps',
    label: 'Latin Caps',
    shortLabel: 'LATIN',
    code: 'G-04',
    description: 'Roman epigraphic capital letters ( ·,:ITLVCSAORHEM) evoking carved liturgical stone inscriptions.',
  },
  {
    id: 'dense-ascii',
    label: 'Dense ASCII',
    shortLabel: 'DENSE',
    code: 'G-05',
    description: '16-step pure fine classic ASCII typography ( .~:-+=*vxX%&$#@) with progressive character density and zero solid blocks.',
  },
  {
    id: 'marathon-tech',
    label: 'Marathon Tech',
    shortLabel: 'TECH',
    code: 'G-06',
    description: 'Precision vector micro-dots, crosshairs, ticks, and solid tactical telemetry blocks.',
  },
  {
    id: 'swiss-block',
    label: 'Swiss Block',
    shortLabel: 'SWISS',
    code: 'G-07',
    description: 'Architectural box-drawing hairlines, shade screens, and bold geometric bars.',
  },
  {
    id: 'sacred-micro',
    label: 'Sacred Micro',
    shortLabel: 'SACRED',
    code: 'G-08',
    description: 'Custom vector crosses, Chi-Rho marks, stars, and diamond liturgical micro-glyphs.',
  },
] as const;

export const FORCE_MODES: readonly ModeOption<ForceMode>[] = [
  {
    id: 'ripple',
    label: 'Water Ripple',
    shortLabel: 'RIP',
    code: 'W-01',
    description: 'True 2D shallow-water wave ripples gliding organically across the intact artwork.',
  },
  {
    id: 'tide',
    label: 'Radial Tide',
    shortLabel: 'TID',
    code: 'W-02',
    description: 'Expanding concentric light rings pulsing softly from pointer clicks and glides.',
  },
  {
    id: 'wake',
    label: 'Silk Wake',
    shortLabel: 'WAK',
    code: 'W-03',
    description: 'Smooth laminar fluid trails following pointer movement with luminous curl sheen.',
  },
  {
    id: 'scan-beam',
    label: 'Light Sweep',
    shortLabel: 'SWP',
    code: 'W-04',
    description: 'Architectural light shaft sweeping cleanly across contours and outlines.',
  },
  {
    id: 'harmonic',
    label: 'Harmonic',
    shortLabel: 'HRM',
    code: 'W-05',
    description: 'Tranquil dual-source interference waves shimmering across the matrix.',
  },
  {
    id: 'caustic',
    label: 'Caustic Drift',
    shortLabel: 'CST',
    code: 'W-06',
    description: 'Refracted cathedral water caustics undulating gently over the image.',
  },
  {
    id: 'incense',
    label: 'Incense Plume',
    shortLabel: 'INC',
    code: 'W-07',
    description: 'Rising buoyant smoke curls with multi-octave curl turbulence drifting upward from pointer.',
  },
  {
    id: 'navier',
    label: 'Navier',
    shortLabel: 'NAV',
    code: 'W-08',
    description: 'Real 2D incompressible Navier-Stokes fluid dynamics with vorticity confinement, pressure projection, and optical dye currents.',
  },
  {
    id: 'aurora',
    label: 'Aurora Veil',
    shortLabel: 'AUR',
    code: 'W-09',
    description: 'Flowing luminous vertical and diagonal curtain ribbons driven by domain-warped fluid noise.',
  },
  {
    id: 'rain',
    label: 'Rain Drops',
    shortLabel: 'RAN',
    code: 'W-10',
    description: 'Contemplative multi-point fluid droplets pattering gently across the matrix, focused around pointer.',
  },
  {
    id: 'ink-bloom',
    label: 'Ink Bloom',
    shortLabel: 'INK',
    code: 'W-11',
    description: 'Organic fluid watercolor and ink diffusion blooms unfurling along turbulent noise filaments.',
  },
  {
    id: 'flip',
    label: 'FLIP Fluid',
    shortLabel: 'FLP',
    code: 'W-12',
    description: 'Hybrid PIC/FLIP particle-grid fluid simulation with incompressible pressure-projected glyph flow and lively momentum transfer.',
  },
  {
    id: 'magnetic',
    label: 'Magnetic',
    shortLabel: 'MAG',
    code: 'W-13',
    description: 'Classic radial repel on glide or gravity-well attract on press, sculpted by curl-noise turbulence.',
  },
  {
    id: 'vortex',
    label: 'Vortex',
    shortLabel: 'VTX',
    code: 'W-14',
    description: 'Full kinetic orbital tangential vortex with curl vorticity spin; press to reverse and intensify swirl.',
  },
  {
    id: 'shockwave',
    label: 'Shockwave',
    shortLabel: 'SHK',
    code: 'W-15',
    description: 'High-impact expanding radial blast waves with turbulent wavefront lift and vivid chromatic trails.',
  },
  {
    id: 'crumble',
    label: 'Crumble',
    shortLabel: 'CRM',
    code: 'W-16',
    description: 'Gravity-release crumble with turbulent air drift, floor bounce, and graceful auto-reform.',
  },
] as const;

export const BRUSH_SHAPES: readonly ModeOption<BrushShape>[] = [
  {
    id: 'circle',
    label: 'Circle',
    shortLabel: 'CIR',
    code: 'S-01',
    description: 'Isotropic circular droplet and concentric water ripple footprint.',
  },
  {
    id: 'cross',
    label: 'Cross',
    shortLabel: 'CRS',
    code: 'S-02',
    description: 'Cruciform orthogonal wave footprint radiating sacred cross crests.',
  },
  {
    id: 'diamond',
    label: 'Diamond',
    shortLabel: 'DMD',
    code: 'S-03',
    description: 'Faceted liturgical diamond wavefront echoing stained-glass geometry.',
  },
  {
    id: 'bar',
    label: 'Wave Bar',
    shortLabel: 'BAR',
    code: 'S-04',
    description: 'Wide architectural linear wavefront gliding smoothly across the matrix.',
  },
] as const;

export const EXPORT_ASPECTS: readonly {
  id: ExportAspect;
  label: string;
  ratio: number | null;
}[] = [
  { id: 'native', label: 'Native', ratio: null },
  { id: '1:1', label: '1:1 Square', ratio: 1 },
  { id: '4:5', label: '4:5 Portrait', ratio: 4 / 5 },
  { id: '16:9', label: '16:9 Wide', ratio: 16 / 9 },
  { id: '9:16', label: '9:16 Vertical', ratio: 9 / 16 },
] as const;

export const EXPORT_RESOLUTIONS: readonly {
  id: ExportResolution;
  label: string;
  longEdgePx: number;
}[] = [
  { id: '1x', label: '1× HD', longEdgePx: 1440 },
  { id: '2x', label: '2× Retina', longEdgePx: 2400 },
  { id: '4k', label: '4K Master', longEdgePx: 3840 },
] as const;

export function getDitherOption(id: DitherMode): ModeOption<DitherMode> {
  return DITHER_MODES.find((m) => m.id === id) ?? DITHER_MODES[0];
}

export function getGlyphSetOption(id: GlyphSetId): ModeOption<GlyphSetId> {
  return GLYPH_SETS.find((g) => g.id === id) ?? GLYPH_SETS[0];
}

export function getForceOption(id: ForceMode): ModeOption<ForceMode> {
  return FORCE_MODES.find((f) => f.id === id) ?? FORCE_MODES[0];
}

export function getBrushShapeOption(id: BrushShape): ModeOption<BrushShape> {
  return BRUSH_SHAPES.find((b) => b.id === id) ?? BRUSH_SHAPES[0];
}

export function getDitherLabel(id: DitherMode): string {
  return getDitherOption(id).label;
}

export function getGlyphSetLabel(id: GlyphSetId): string {
  return getGlyphSetOption(id).label;
}

export function getForceLabel(id: ForceMode): string {
  return getForceOption(id).label;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function getToneMacro(cfg: AsciiConfig): number {
  return clamp01((cfg.brightness + 0.14) / 0.44);
}

export function applyToneMacro(v: number): Partial<AsciiConfig> {
  const t = clamp01(v);
  return {
    brightness: round2(-0.14 + t * 0.44),
    contrast: round2(0.86 + t * 0.44),
  };
}

export function getIntensityMacro(cfg: AsciiConfig): number {
  return clamp01(cfg.displacement);
}

export function applyIntensityMacro(v: number): Partial<AsciiConfig> {
  const t = clamp01(v);
  const forceStrength =
    t <= 0.2
      ? 0.05 + (t / 0.2) * 0.05
      : 0.1 + Math.pow((t - 0.2) / 0.8, 1.35) * 2.5;
  return {
    displacement: round2(t),
    forceStrength: round2(forceStrength),
  };
}

export function getTurbulenceMacro(cfg: AsciiConfig): number {
  return clamp01(cfg.turbulence);
}

export function applyTurbulenceMacro(v: number): Partial<AsciiConfig> {
  const t = clamp01(v);
  return {
    turbulence: round2(t),
    damping: round2(0.64 + t * 0.27),
    waveSpeed: round2(0.85 + t * 0.5),
  };
}

export function getOpticsMacro(cfg: AsciiConfig): number {
  return clamp01(cfg.chromaSplit);
}

export function applyOpticsMacro(v: number): Partial<AsciiConfig> {
  const t = clamp01(v);
  return {
    chromaSplit: round2(t),
    shimmerIntensity: round2(t * 0.92),
  };
}
