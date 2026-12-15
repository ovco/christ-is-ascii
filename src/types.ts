export type PresetCategory = 'paintings' | 'engravings' | 'icons' | 'symbols' | 'custom';

export type ProceduralSymbolId =
  | 'chi-rho'
  | 'jerusalem-cross'
  | 'sacred-heart'
  | 'rose-window'
  | 'ichthys'
  | 'orthodox-cross'
  | 'alpha-omega'
  | 'ihs-christogram'
  | 'inri-titulus'
  | 'celtic-high-cross'
  | 'maltese-cross'
  | 'cross-pattee'
  | 'cross-fleury'
  | 'tau-cross'
  | 'anchor-cross'
  | 'patriarchal-cross'
  | 'papal-cross'
  | 'canterbury-cross'
  | 'brigid-cross'
  | 'saltire-cross'
  | 'triquetra'
  | 'shield-trinity'
  | 'crown-of-thorns'
  | 'chalice-host'
  | 'descending-dove'
  | 'keys-of-peter'
  | 'agnus-dei'
  | 'burning-bush'
  | 'menorah-lampstand'
  | 'star-of-bethlehem'
  | 'chartres-labyrinth'
  | 'vesica-mandorla'
  | 'gothic-lancet'
  | 'luther-rose';

export type DitherMode = 'bayer4' | 'bayer8' | 'blue-noise' | 'halftone' | 'quantized';

export type GlyphSetId =
  | 'micro-ascii'
  | 'serif-roman'
  | 'code-mono'
  | 'latin-caps'
  | 'dense-ascii'
  | 'marathon-tech'
  | 'swiss-block'
  | 'sacred-micro';

export type PaletteId = 'tau-ceti' | 'traxus' | 'sekiguchi' | 'uesc' | 'sanctum' | 'aureate';

export type ThemeMode = 'dark' | 'light';

export type ForceMode =
  | 'ripple'
  | 'tide'
  | 'wake'
  | 'scan-beam'
  | 'harmonic'
  | 'caustic'
  | 'incense'
  | 'navier'
  | 'aurora'
  | 'rain'
  | 'ink-bloom'
  | 'flip'
  | 'magnetic'
  | 'vortex'
  | 'shockwave'
  | 'crumble';

export type BrushShape = 'circle' | 'cross' | 'diamond' | 'bar';

export interface PresetItem {
  id: string;
  code: string;
  title: string;
  subtitle?: string;
  artist: string;
  year: string;
  category: PresetCategory;
  license: string;
  attribution?: string;
  aspectRatio: number;
  src?: string;
  proceduralId?: ProceduralSymbolId;
  thumbSrc?: string;
  defaultPalette?: PaletteId;
  defaultForce?: ForceMode;
}

export interface PaletteVariant {
  isLight: boolean;
  bg: string;
  surface: string;
  mid: string;
  ink: string;
  accent: string;
  hot: string;
  bgRgb: [number, number, number];
  midRgb: [number, number, number];
  inkRgb: [number, number, number];
  accentRgb: [number, number, number];
  hotRgb: [number, number, number];
}

export interface PaletteFamily {
  id: PaletteId;
  name: string;
  tag: string;
  dark: PaletteVariant;
  light: PaletteVariant;
}

export interface PaletteDef extends PaletteVariant {
  id: PaletteId;
  name: string;
  tag: string;
}

export interface AsciiConfig {
  /** Base glyph cell size in CSS pixels (6..24). */
  cellSize: number;
  ditherMode: DitherMode;
  glyphSet: GlyphSetId;
  paletteId: PaletteId;
  /** Active palette light/dark state ('dark' obsidian chiaroscuro | 'light' archival paper lithograph). */
  themeMode: ThemeMode;
  /** Blend of original artwork RGB into glyph ink (0..1). */
  sourceChroma: number;
  /** Sobel directional edge override strength (0..1). */
  edgeStrength: number;
  /** Luminance contrast multiplier (0.5..2.2). */
  contrast: number;
  /** Luminance brightness offset (-0.4..0.4). */
  brightness: number;
  invert: boolean;
  /** Nearest-neighbor vs linear glyph atlas sampling. */
  nearestFilter: boolean;
  forceMode: ForceMode;
  /** Normalized brush/ripple radius relative to min viewport dimension (0.06..0.45). */
  forceRadius: number;
  /** Fluid wave & luminance intensity multiplier (0.05..2.6). */
  forceStrength: number;
  /** 2D fluid wave propagation speed multiplier (0.3..2.2). */
  waveSpeed: number;
  /** Fluidity / viscous retention factor (0.64..0.97). */
  damping: number;
  /** Multi-octave fBm & curl-noise organic turbulence factor (0..1). */
  turbulence: number;
  /** Tasteful bounded fluid flow displacement factor (0..1). */
  displacement: number;
  /** Harmonic wave-crest micrographic tonal shimmer intensity (0..1). */
  shimmerIntensity: number;
  /** Slope-aligned RGB chromatic prism sheen on illuminated wave crests (0..1). */
  chromaSplit: number;
  /** Subtle contemplative ambient ripples/tides when idle. */
  ambientMotion: boolean;
  /** Brush footprint edge hardness (0 = soft feather, 1 = crisp architectural edge). */
  brushHardness: number;
  /** Brush & emitted ripple footprint shape. */
  brushShape: BrushShape;
  /** Cross brush proportion: 0 = equilateral Greek '+', 1 = elongated Christian/Latin cross. */
  crossProportion: number;
  /** Cross brush arm half-thickness relative to brush radius (0.08..0.55). */
  crossThickness: number;
}

export interface PointerState {
  /** Normalized horizontal coordinate [0..1] across viewport canvas. */
  x: number;
  /** Normalized vertical coordinate [0..1] across viewport canvas. */
  y: number;
  /** Normalized horizontal velocity. */
  vx: number;
  /** Normalized vertical velocity. */
  vy: number;
  active: boolean;
  down: boolean;
}

export interface TiltInput {
  /** Pitch target input in [-1..1] (W = +1, S = -1). */
  pitch: number;
  /** Yaw target input in [-1..1] (D = +1, A = -1). */
  yaw: number;
}

export interface EngineTelemetry {
  backend: 'webgpu' | 'webgl2';
  adapterName: string;
  fps: number;
  cols: number;
  rows: number;
  cellCount: number;
  activeEnergy: number;
  /** Current 3D magnetic perspective tilt angles in degrees (always returns smoothly to 0, 0, 0). */
  tiltDeg: { x: number; y: number; z: number };
  /** True while WASD or click-drag is actively driving 3D perspective tilt. */
  tiltActive: boolean;
  /** Current telephoto dolly zoom scale (0.76..1.34, default 1.00). */
  zoomScale: number;
}

export type ExportAspect = 'native' | '1:1' | '4:5' | '16:9' | '9:16';

export type ExportResolution = '1x' | '2x' | '4k';

export interface OverlayMeta {
  title: string;
  artist: string;
  year: string;
  code: string;
  attribution?: string;
  paletteName: string;
  ditherLabel: string;
  forceLabel: string;
  backend: 'webgpu' | 'webgl2';
  cellCount: number;
  fps?: number;
  recordingTimeSec?: number;
  isRecording?: boolean;
  isLight?: boolean;
  accentHex: string;
  inkHex: string;
  bgHex: string;
}

export interface IAsciiEngine {
  readonly backend: 'webgpu' | 'webgl2';
  readonly adapterName: string;
  init(canvas: HTMLCanvasElement): Promise<void>;
  /** Must re-render synchronously in the same tick to avoid cleared-buffer flicker. */
  resize(width: number, height: number, dpr: number): void;
  setSourceImage(source: ImageBitmap | HTMLCanvasElement): void;
  setConfig(config: AsciiConfig): void;
  setPointer(pointer: PointerState): void;
  setTiltInput(input: { pitch: number; yaw: number }): void;
  /** Adjusts telephoto dolly log-zoom delta (positive pulls in, negative pulls back). */
  adjustZoom(delta: number): void;
  /** Smoothly returns telephoto camera dolly back to 1.00x rest. */
  resetZoom(): void;
  spawnShockwave(normX: number, normY: number, strength?: number): void;
  reform(): void;
  setFrameHook(
    hook: ((canvas: HTMLCanvasElement, dt: number, elapsed: number) => void) | null
  ): void;
  start(): void;
  stop(): void;
  getTelemetry(): EngineTelemetry;
  /** Renders an exact crisp high-res frame via offscreen GPU texture/readback without blank swapchain bugs. */
  renderSnapshot(width: number, height: number): Promise<ImageData>;
  dispose(): void;
}

export interface ModeOption<T extends string> {
  id: T;
  label: string;
  shortLabel: string;
  code: string;
  description: string;
}

export interface SliderRange {
  min: number;
  max: number;
  step: number;
}
