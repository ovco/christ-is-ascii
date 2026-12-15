import type { BrushShape, DitherMode, ForceMode } from '../types';

export const MAX_SHOCKWAVES = 4;
export const SHOCKWAVE_LIFETIME_SEC = 3.8;
export const IMAGE_CONTAIN_PADDING = 0.04;
export const WAVE_BASE_SPEED_CELLS_PER_60HZ = 0.46;
export const WAVE_CFL_LIMIT_SQ = 0.42;

export interface GridLayout {
  cols: number;
  rows: number;
  cellCount: number;
  cellPx: number;
  gridOriginX: number;
  gridOriginY: number;
  simWidth: number;
  simHeight: number;
}

export interface NormalizedImageRect {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface ShockwaveSlot {
  normX: number;
  normY: number;
  age: number;
  strength: number;
}

export interface SourceToneBounds {
  blackFloor: number;
  whiteCeil: number;
}

let toneSampleCanvas: HTMLCanvasElement | null = null;
let toneSampleCtx: CanvasRenderingContext2D | null = null;

/**
 * Computes photographic per-image [blackFloor, whiteCeil] tone bounds via a fast
 * 64x64 luminance histogram (< 0.3 ms on source load).
 *
 * Detects dominant dark museum-scan canvas plateaus (e.g. Velázquez's ~0.13 backdrop
 * or Caravaggio's ~0.08 wall) so obsidian voids stay spotless while compressed dark
 * Baroque highlights (e.g. p98 ~ 0.45) expand cleanly across the full tonal ramp
 * without over-clipping bright portraits, engravings, or light-theme lithographs.
 */
export function computeSourceToneBoundsFromPixels(
  pixels: Uint8ClampedArray
): SourceToneBounds {
  const BINS = 64;
  const hist = new Uint32Array(BINS);
  let total = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a <= 12) continue;
    const inv = a / (255 * 255);
    const luma =
      (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) * inv;
    const bin = Math.min(BINS - 1, Math.max(0, Math.floor(luma * BINS)));
    hist[bin]++;
    total++;
  }

  if (total < 16) {
    return { blackFloor: 0, whiteCeil: 1 };
  }

  const percentile = (frac: number): number => {
    const target = frac * total;
    let acc = 0;
    for (let b = 0; b < BINS; b++) {
      acc += hist[b];
      if (acc >= target) {
        return (b + 0.5) / BINS;
      }
    }
    return 1;
  };

  const p03 = percentile(0.03);
  const p985 = percentile(0.985);

  // Detect dominant dark-backdrop plateau inside [0.00 .. 0.1875] (bins 0..11)
  let peakBin = 0;
  let peakPairCount = 0;
  for (let b = 0; b <= 10; b++) {
    const pair = hist[b] + hist[b + 1];
    if (pair > peakPairCount) {
      peakPairCount = pair;
      peakBin = b;
    }
  }
  const peakFrac = peakPairCount / total;

  let blackFloor: number;
  if (peakFrac >= 0.2) {
    let floorBin = peakBin + 2;
    // For very dominant uniform dark canvases (e.g. Velázquez ~42%), include the thin
    // upper backdrop shoulder bin without encroaching on broad mid-shadow figures.
    if (
      peakFrac >= 0.35 &&
      floorBin < 11 &&
      hist[floorBin] > 0.02 * total &&
      hist[floorBin] < 0.15 * total
    ) {
      floorBin += 1;
    }
    blackFloor = Math.min(0.175, Math.max(0, floorBin / BINS));
  } else {
    blackFloor = Math.min(0.2, Math.max(0, p03));
  }

  const minCeil = Math.max(blackFloor + 0.25, 0.38);
  const whiteCeil = Math.min(1, Math.max(minCeil, p985));

  return { blackFloor, whiteCeil };
}

export function computeSourceToneBounds(
  source: ImageBitmap | HTMLCanvasElement
): SourceToneBounds {
  if (typeof document === 'undefined') {
    return { blackFloor: 0, whiteCeil: 1 };
  }
  if (!toneSampleCanvas) {
    toneSampleCanvas = document.createElement('canvas');
    toneSampleCanvas.width = 64;
    toneSampleCanvas.height = 64;
    toneSampleCtx = toneSampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!toneSampleCtx) {
    return { blackFloor: 0, whiteCeil: 1 };
  }
  toneSampleCtx.clearRect(0, 0, 64, 64);
  toneSampleCtx.drawImage(source, 0, 0, 64, 64);
  const data = toneSampleCtx.getImageData(0, 0, 64, 64).data;
  return computeSourceToneBoundsFromPixels(data);
}

export function ditherModeToIndex(mode: DitherMode): number {
  switch (mode) {
    case 'bayer4':
      return 0;
    case 'bayer8':
      return 1;
    case 'blue-noise':
      return 2;
    case 'halftone':
      return 3;
    case 'quantized':
      return 4;
  }
}

function fractNum(x: number): number {
  return x - Math.floor(x);
}

function ditherHash22X(px: number, py: number): number {
  let p3x = fractNum(px * 0.1031);
  let p3y = fractNum(py * 0.1030);
  let p3z = fractNum(px * 0.0973);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fractNum((p3x + p3y) * p3z) * 2 - 1;
}

function ditherHash22Y(px: number, py: number): number {
  let p3x = fractNum(px * 0.1031);
  let p3y = fractNum(py * 0.1030);
  let p3z = fractNum(px * 0.0973);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fractNum((p3x + p3z) * p3y) * 2 - 1;
}

function ditherGnoise2D(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const wx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const wy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const fm1x = fx - 1;
  const fm1y = fy - 1;

  const n00 = ditherHash22X(ix, iy) * fx + ditherHash22Y(ix, iy) * fy;
  const n10 = ditherHash22X(ix + 1, iy) * fm1x + ditherHash22Y(ix + 1, iy) * fy;
  const n01 = ditherHash22X(ix, iy + 1) * fx + ditherHash22Y(ix, iy + 1) * fm1y;
  const n11 = ditherHash22X(ix + 1, iy + 1) * fm1x + ditherHash22Y(ix + 1, iy + 1) * fm1y;

  const top = n00 + (n10 - n00) * wx;
  const bot = n01 + (n11 - n01) * wx;
  return (top + (bot - top) * wy) * 1.35;
}

/**
 * 4-scale Golden-Angle phase-decorrelated IGN blue noise (1:1 parity with analyze.wgsl).
 * Breaks IGN's macro/meso diagonal lattice via cross-warped circle rotations (37°, 113°, 197°, 263°)
 * while preserving exact Uniform[0, 1) marginal distribution, crisp stipple, and zero wrap seams.
 */
export function evalBlueNoiseMultiScale(col: number, row: number): number {
  const ign0 = fractNum(52.9829189 * fractNum(col * 0.06711056 + row * 0.00583715));

  const p0x = col / 31.0;
  const p0y = row / 31.0;
  const n0 = ditherGnoise2D(
    p0x * 0.7986355 - p0y * 0.601815 + 3.17,
    p0x * 0.601815 + p0y * 0.7986355 - 5.41
  );

  const p1x = col / 12.7 + n0 * 0.52;
  const p1y = row / 12.7 - n0 * 0.41;
  const n1 = ditherGnoise2D(
    -p1x * 0.3907311 - p1y * 0.9205049 + 17.31,
    p1x * 0.9205049 - p1y * 0.3907311 + 9.17
  );

  const p2x = col / 5.3 + n1 * 0.36;
  const p2y = row / 5.3 + n0 * 0.28;
  const n2 = ditherGnoise2D(
    -p2x * 0.9563048 + p2y * 0.2923717 - 11.43,
    -p2x * 0.2923717 - p2y * 0.9563048 + 27.61
  );

  const p3x = col / 2.9 + n2 * 0.24;
  const p3y = row / 2.9 - n1 * 0.22;
  const n3 = ditherGnoise2D(
    -p3x * 0.1218693 + p3y * 0.9925462 + 31.17,
    -p3x * 0.9925462 - p3y * 0.1218693 - 19.83
  );

  return fractNum(ign0 + n0 * 1.24 + n1 * 0.64 + n2 * 0.24 + n3 * 0.07);
}

export function forceModeToIndex(mode: ForceMode): number {
  switch (mode) {
    case 'ripple':
      return 0;
    case 'tide':
      return 1;
    case 'wake':
      return 2;
    case 'scan-beam':
      return 3;
    case 'harmonic':
      return 4;
    case 'caustic':
      return 5;
    case 'incense':
      return 6;
    case 'navier':
      return 7;
    case 'aurora':
      return 8;
    case 'rain':
      return 9;
    case 'ink-bloom':
      return 10;
    case 'flip':
      return 11;
    case 'magnetic':
      return 12;
    case 'vortex':
      return 13;
    case 'shockwave':
      return 14;
    case 'crumble':
      return 15;
  }
}

/**
 * Computes a well-distributed quasi-random raindrop position (R2 low-discrepancy sequence),
 * either across the artwork interior or clustered organically around an active pointer.
 */
export function computeRainDropPosition(
  index: number,
  pointerActive: boolean,
  pointerX: number,
  pointerY: number,
  forceRadius: number
): [number, number] {
  const gx = (index * 0.7548776662 + 0.19) % 1;
  const gy = (index * 0.5698402909 + 0.37) % 1;
  if (pointerActive) {
    const angle = gx * Math.PI * 2;
    const spread = Math.sqrt(gy) * Math.max(0.08, forceRadius * 1.35);
    const x = Math.min(0.95, Math.max(0.05, pointerX + Math.cos(angle) * spread));
    const y = Math.min(0.95, Math.max(0.05, pointerY + Math.sin(angle) * spread));
    return [x, y];
  }
  return [0.15 + gx * 0.7, 0.14 + gy * 0.72];
}

export const FLUID_GRID_W = 128;
export const FLUID_GRID_H = 96;
export const FLUID_GRID_CELLS = FLUID_GRID_W * FLUID_GRID_H;

export function isFluidSolverMode(mode: ForceMode): boolean {
  return (
    mode === 'navier' ||
    mode === 'flip' ||
    mode === 'wake' ||
    mode === 'incense' ||
    mode === 'ink-bloom'
  );
}

export function brushShapeToIndex(shape: BrushShape): number {
  switch (shape) {
    case 'circle':
      return 0;
    case 'cross':
      return 1;
    case 'diamond':
      return 2;
    case 'bar':
      return 3;
  }
}

/**
 * Computes the adaptive CFL-safe number of 2D wave-equation substeps for a given
 * frame dt and waveSpeed multiplier so (c * subDt60)^2 stays strictly below 0.42.
 */
export function computeWaveSubsteps(dt: number, waveSpeed: number): number {
  const safeSpeed = Math.min(2.2, Math.max(0.3, waveSpeed));
  const dt60 = Math.min(2.0, Math.max(0.08, dt * 60));
  const courant = WAVE_BASE_SPEED_CELLS_PER_60HZ * safeSpeed * dt60;
  // Target per-substep Courant <= 0.58 => C^2 <= 0.336 (< 0.42 hard clamp in shader)
  return Math.max(1, Math.min(4, Math.ceil(courant / 0.58)));
}

/**
 * Computes a centered integer-cell micrographic grid layout fitted within simWidth x simHeight,
 * respecting an adaptive maximum cell budget while keeping cell geometry square.
 */
export function computeGridLayout(
  simWidth: number,
  simHeight: number,
  targetCellPx: number,
  maxCells: number
): GridLayout {
  const safeW = Math.max(1, Math.round(simWidth));
  const safeH = Math.max(1, Math.round(simHeight));
  let cellPx = Math.max(4, Math.round(targetCellPx));

  let cols = Math.max(1, Math.floor(safeW / cellPx));
  let rows = Math.max(1, Math.floor(safeH / cellPx));

  if (cols * rows > maxCells) {
    const scale = Math.sqrt((cols * rows) / maxCells);
    cellPx = Math.max(cellPx + 1, Math.ceil(cellPx * scale));
    cols = Math.max(1, Math.floor(safeW / cellPx));
    rows = Math.max(1, Math.floor(safeH / cellPx));
  }

  const gridW = cols * cellPx;
  const gridH = rows * cellPx;
  const gridOriginX = (safeW - gridW) * 0.5;
  const gridOriginY = (safeH - gridH) * 0.5;

  return {
    cols,
    rows,
    cellCount: cols * rows,
    cellPx,
    gridOriginX,
    gridOriginY,
    simWidth: safeW,
    simHeight: safeH,
  };
}

/**
 * Computes aspect-preserving contain fit rectangle in normalized [0..1] viewport coordinates
 * with subtle symmetric gallery padding so artworks never stretch or clip.
 */
export function computeContainRect(
  simWidth: number,
  simHeight: number,
  imgWidth: number,
  imgHeight: number,
  padFrac = IMAGE_CONTAIN_PADDING
): NormalizedImageRect {
  const safeSimW = Math.max(1, simWidth);
  const safeSimH = Math.max(1, simHeight);
  const safeImgW = Math.max(1, imgWidth);
  const safeImgH = Math.max(1, imgHeight);

  const availW = safeSimW * (1 - 2 * padFrac);
  const availH = safeSimH * (1 - 2 * padFrac);
  const imgAspect = safeImgW / safeImgH;
  const availAspect = availW / availH;

  let fitW: number;
  let fitH: number;
  if (imgAspect > availAspect) {
    fitW = availW;
    fitH = availW / imgAspect;
  } else {
    fitH = availH;
    fitW = availH * imgAspect;
  }

  const fitX = (safeSimW - fitW) * 0.5;
  const fitY = (safeSimH - fitH) * 0.5;

  return {
    minX: fitX / safeSimW,
    minY: fitY / safeSimH,
    width: fitW / safeSimW,
    height: fitH / safeSimH,
  };
}

export function createInitialShockwaves(): ShockwaveSlot[] {
  return Array.from({ length: MAX_SHOCKWAVES }, () => ({
    normX: 0.5,
    normY: 0.5,
    age: 99,
    strength: 0,
  }));
}

export const TELEPHOTO_BASE_CAM_DIST = 9.5;
export const TELEPHOTO_FOCAL_SCALE = 9.5;
export const TELEPHOTO_ZOOM_MIN = 0.76;
export const TELEPHOTO_ZOOM_MAX = 1.34;
export const TELEPHOTO_LOG_ZOOM_MIN = Math.log(TELEPHOTO_ZOOM_MIN);
export const TELEPHOTO_LOG_ZOOM_MAX = Math.log(TELEPHOTO_ZOOM_MAX);
export const TELEPHOTO_ZOOM_DAMPING = 11.0;

export interface CameraZoomState {
  targetLogZoom: number;
  currentLogZoom: number;
  scale: number;
}

export function createInitialCameraZoom(): CameraZoomState {
  return {
    targetLogZoom: 0,
    currentLogZoom: 0,
    scale: 1,
  };
}

/**
 * Adjusts the telephoto camera dolly target in log-zoom space, clamped cleanly
 * within [0.76x .. 1.34x] (positive delta pulls camera in, negative pulls back).
 */
export function adjustCameraZoom(state: CameraZoomState, delta: number): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  state.targetLogZoom = Math.min(
    TELEPHOTO_LOG_ZOOM_MAX,
    Math.max(TELEPHOTO_LOG_ZOOM_MIN, state.targetLogZoom + delta)
  );
}

/**
 * Resets the telephoto camera dolly target smoothly back to 1.00x (logZoom = 0).
 */
export function resetCameraZoom(state: CameraZoomState): void {
  state.targetLogZoom = 0;
}

/**
 * Integrates exponential-damped telephoto dolly optics (1 - exp(-11 * dt)) so both
 * stepped mouse wheels and continuous trackpads glide without overshoot.
 */
export function stepCameraZoom(state: CameraZoomState, dt: number): void {
  const safeDt = Math.min(Math.max(dt, 0.0005), 0.033);
  const alpha = 1 - Math.exp(-TELEPHOTO_ZOOM_DAMPING * safeDt);
  state.currentLogZoom += (state.targetLogZoom - state.currentLogZoom) * alpha;
  if (Math.abs(state.targetLogZoom - state.currentLogZoom) < 1e-4) {
    state.currentLogZoom = state.targetLogZoom;
  }
  state.scale = Math.abs(state.currentLogZoom) < 1e-5 ? 1 : Math.exp(state.currentLogZoom);
}

export interface MagneticTiltState {
  inputPitch: number;
  inputYaw: number;
  pointerActive: boolean;
  pointerDown: boolean;
  pointerX: number;
  pointerY: number;
  dragAnchorX: number;
  dragAnchorY: number;
  dragVelX: number;
  dragVelY: number;
  tiltX: number;
  tiltY: number;
  tiltZ: number;
  velX: number;
  velY: number;
  velZ: number;
}

const MAGNETIC_WASD_PITCH_RAD = 0.14; // +-8.0 deg
const MAGNETIC_WASD_YAW_RAD = 0.175;  // +-10.0 deg
const MAGNETIC_HOVER_PITCH_RAD = 0.032; // +-1.8 deg subtle telephoto hover parallax
const MAGNETIC_HOVER_YAW_RAD = 0.042;   // +-2.4 deg subtle telephoto hover parallax
const MAGNETIC_DRAG_PITCH_RAD = 0.105;  // +-6.0 deg tactile click-drag pivot
const MAGNETIC_DRAG_YAW_RAD = 0.135;    // +-7.7 deg tactile click-drag pivot
const MAGNETIC_DRAG_OFFSET_PITCH_RAD = 0.034;
const MAGNETIC_DRAG_OFFSET_YAW_RAD = 0.042;
const MAGNETIC_MAX_TOTAL_PITCH_RAD = 0.17; // +-9.7 deg combined envelope
const MAGNETIC_MAX_TOTAL_YAW_RAD = 0.21;   // +-12.0 deg combined envelope
const MAGNETIC_MAX_ROLL_RAD = 0.042;       // +-2.4 deg organic coupled Z-roll
const MAGNETIC_SPRING_K = 36.0;
const MAGNETIC_DAMPING_C = 10.8;
const RAD_TO_DEG = 180 / Math.PI;

export function createInitialMagneticTilt(): MagneticTiltState {
  return {
    inputPitch: 0,
    inputYaw: 0,
    pointerActive: false,
    pointerDown: false,
    pointerX: 0.5,
    pointerY: 0.5,
    dragAnchorX: 0.5,
    dragAnchorY: 0.5,
    dragVelX: 0,
    dragVelY: 0,
    tiltX: 0,
    tiltY: 0,
    tiltZ: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
  };
}

/**
 * Feeds raw screen-space pointer kinematics [0..1] into the unified magnetic camera rig.
 * Captures drag anchor on press so click-drag smoothly combines drag-offset + stage position + velocity lean.
 */
export function updateMagneticTiltPointer(
  state: MagneticTiltState,
  rawX: number,
  rawY: number,
  vx: number,
  vy: number,
  active: boolean,
  down: boolean
): void {
  const clampedX = Math.max(0, Math.min(1, rawX));
  const clampedY = Math.max(0, Math.min(1, rawY));
  const isDown = active && down;

  if (isDown && !state.pointerDown) {
    state.dragAnchorX = clampedX;
    state.dragAnchorY = clampedY;
    state.dragVelX = 0;
    state.dragVelY = 0;
  }

  state.pointerActive = active;
  state.pointerDown = isDown;
  state.pointerX = clampedX;
  state.pointerY = clampedY;

  if (isDown) {
    const cvx = Math.max(-2.5, Math.min(2.5, vx));
    const cvy = Math.max(-2.5, Math.min(2.5, vy));
    state.dragVelX = state.dragVelX * 0.58 + cvx * 0.42;
    state.dragVelY = state.dragVelY * 0.58 + cvy * 0.42;
  }
}

export function clearMagneticTiltPointer(state: MagneticTiltState): void {
  state.pointerActive = false;
  state.pointerDown = false;
  state.dragVelX = 0;
  state.dragVelY = 0;
}

export function isMagneticTiltInputActive(state: MagneticTiltState): boolean {
  return state.inputPitch !== 0 || state.inputYaw !== 0 || state.pointerDown;
}

/**
 * Integrates the unified near-critical damped 3-axis magnetic restoring spring (k=36, c=10.8)
 * combining passive telephoto hover parallax, bolder click-drag pivoting + velocity lean,
 * and additive WASD tilt. Always pulls smoothly back toward (0, 0, 0) at rest.
 */
export function stepMagneticTilt(
  state: MagneticTiltState,
  dt: number,
  reducedMotion = false
): void {
  const safeDt = Math.min(Math.max(dt, 0.0005), 0.033);
  const pitchIn = Math.max(-1, Math.min(1, state.inputPitch));
  const yawIn = Math.max(-1, Math.min(1, state.inputYaw));

  const wasdPitch = pitchIn * MAGNETIC_WASD_PITCH_RAD;
  const wasdYaw = yawIn * MAGNETIC_WASD_YAW_RAD;

  // Exponentially decay transient drag-velocity lean impulse
  const velDecay = Math.pow(0.84, safeDt * 60);
  state.dragVelX *= velDecay;
  state.dragVelY *= velDecay;
  if (!state.pointerDown) {
    state.dragVelX *= velDecay;
    state.dragVelY *= velDecay;
  }

  let pointerPitch = 0;
  let pointerYaw = 0;
  if (state.pointerActive) {
    const cx = (state.pointerX - 0.5) * 2;
    const cy = (state.pointerY - 0.5) * 2;
    if (state.pointerDown) {
      const dxDrag = Math.max(-1, Math.min(1, (state.pointerX - state.dragAnchorX) * 2));
      const dyDrag = Math.max(-1, Math.min(1, (state.pointerY - state.dragAnchorY) * 2));
      const velLeanYaw = Math.max(-0.042, Math.min(0.042, state.dragVelX * 0.022));
      const velLeanPitch = Math.max(-0.034, Math.min(0.034, -state.dragVelY * 0.018));
      pointerYaw = cx * MAGNETIC_DRAG_YAW_RAD + dxDrag * MAGNETIC_DRAG_OFFSET_YAW_RAD + velLeanYaw;
      pointerPitch =
        -cy * MAGNETIC_DRAG_PITCH_RAD - dyDrag * MAGNETIC_DRAG_OFFSET_PITCH_RAD + velLeanPitch;
    } else if (!reducedMotion) {
      pointerYaw = cx * MAGNETIC_HOVER_YAW_RAD;
      pointerPitch = -cy * MAGNETIC_HOVER_PITCH_RAD;
    }
  }

  const targetX = Math.max(
    -MAGNETIC_MAX_TOTAL_PITCH_RAD,
    Math.min(MAGNETIC_MAX_TOTAL_PITCH_RAD, wasdPitch + pointerPitch)
  );
  const targetY = Math.max(
    -MAGNETIC_MAX_TOTAL_YAW_RAD,
    Math.min(MAGNETIC_MAX_TOTAL_YAW_RAD, wasdYaw + pointerYaw)
  );
  const targetZ = Math.max(
    -MAGNETIC_MAX_ROLL_RAD,
    Math.min(MAGNETIC_MAX_ROLL_RAD, -targetY * targetX * 0.65)
  );

  const ax = MAGNETIC_SPRING_K * (targetX - state.tiltX) - MAGNETIC_DAMPING_C * state.velX;
  const ay = MAGNETIC_SPRING_K * (targetY - state.tiltY) - MAGNETIC_DAMPING_C * state.velY;
  const az = MAGNETIC_SPRING_K * (targetZ - state.tiltZ) - MAGNETIC_DAMPING_C * state.velZ;

  state.velX += ax * safeDt;
  state.velY += ay * safeDt;
  state.velZ += az * safeDt;

  state.tiltX += state.velX * safeDt;
  state.tiltY += state.velY * safeDt;
  state.tiltZ += state.velZ * safeDt;

  if (
    Math.abs(targetX) < 1e-6 &&
    Math.abs(targetY) < 1e-6 &&
    Math.abs(targetZ) < 1e-6 &&
    Math.abs(state.tiltX) < 1e-4 &&
    Math.abs(state.tiltY) < 1e-4 &&
    Math.abs(state.tiltZ) < 1e-4 &&
    Math.abs(state.velX) < 1e-4 &&
    Math.abs(state.velY) < 1e-4 &&
    Math.abs(state.velZ) < 1e-4
  ) {
    state.tiltX = 0;
    state.tiltY = 0;
    state.tiltZ = 0;
    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
  }
}

export function getMagneticTiltDeg(state: MagneticTiltState): { x: number; y: number; z: number } {
  return {
    x: Math.round(state.tiltX * RAD_TO_DEG * 10) / 10,
    y: Math.round(state.tiltY * RAD_TO_DEG * 10) / 10,
    z: Math.round(state.tiltZ * RAD_TO_DEG * 10) / 10,
  };
}
