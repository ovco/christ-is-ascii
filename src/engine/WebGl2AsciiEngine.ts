import { DEFAULT_CONFIG } from '../config/defaults';
import { getPalette } from '../config/palettes';
import type { AsciiConfig, EngineTelemetry, IAsciiEngine, PointerState } from '../types';
import {
  adjustCameraZoom,
  brushShapeToIndex,
  clearMagneticTiltPointer,
  computeContainRect,
  computeGridLayout,
  computeRainDropPosition,
  computeSourceToneBoundsFromPixels,
  computeWaveSubsteps,
  createInitialCameraZoom,
  createInitialMagneticTilt,
  createInitialShockwaves,
  ditherModeToIndex,
  evalBlueNoiseMultiScale,
  FLUID_GRID_H,
  FLUID_GRID_W,
  forceModeToIndex,
  getMagneticTiltDeg,
  isFluidSolverMode,
  isMagneticTiltInputActive,
  MAX_SHOCKWAVES,
  resetCameraZoom,
  SHOCKWAVE_LIFETIME_SEC,
  stepCameraZoom,
  stepMagneticTilt,
  updateMagneticTiltPointer,
  type CameraZoomState,
  type GridLayout,
  type MagneticTiltState,
  type ShockwaveSlot,
  type SourceToneBounds,
} from './engineMath';
import { estimateImageDepth, sampleDepthBilinear, type DepthMap } from './depthEstimator';
import { ATLAS_SLOTS, buildGlyphAtlas } from './glyphAtlas';
import { WebGlFluidSolver } from './WebGlFluidSolver';

const MAX_WEBGL2_CELLS = 16000;
const INSTANCE_FLOATS = 16; // 4 x vec4 per active cell
const INSTANCE_STRIDE_BYTES = INSTANCE_FLOATS * 4;
const ANALYSIS_MAX_DIM = 768;
const TAU = Math.PI * 2;

const AMBIENT_DROP_POINTS: readonly [number, number][] = [
  [0.5, 0.44],
  [0.42, 0.52],
  [0.58, 0.47],
  [0.48, 0.56],
];

const BAYER4 = new Float32Array([
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
]);

const BAYER8 = new Float32Array([
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
]);

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aTransform;   // xy = 2D world center (px), z = rot (rad), w = quad size (px)
layout(location = 1) in vec4 aColorAlpha;  // rgb = cell color, a = alpha
layout(location = 2) in vec4 aGlyphChroma; // x = slot, yz = local chroma shift, w = isLight
layout(location = 3) in vec4 aRelief;      // x = depth, y = visHeight, z = inImage (0/1), w = crestBlend (0..1)

uniform vec2 uSimSize;
uniform vec4 uTilt; // .xyz = tiltX (pitch), tiltY (yaw), tiltZ (roll), .w = zoomScale

out vec2 vLocalUv;
out vec2 vChromaShift;
out vec3 vColor;
out float vAlpha;
out float vSlot;
out float vIsLight;

const vec2 CORNERS[6] = vec2[6](
  vec2(-0.5, -0.5), vec2( 0.5, -0.5), vec2(-0.5,  0.5),
  vec2(-0.5,  0.5), vec2( 0.5, -0.5), vec2( 0.5,  0.5)
);

const vec2 UVS[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0)
);

void main() {
  // Expressive fluid & kinetic displacement + organic curl micro-tilt (per-mode clamped in physics)
  vec2 corner = CORNERS[gl_VertexID];
  float safeRot = clamp(aTransform.z, -0.58, 0.58);
  float c = cos(safeRot);
  float s = sin(safeRot);
  vec2 rotCorner = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c);

  // Always-On Architectural Telephoto 3D Depth-Mapped Perspective (baseCamDist = 9.5, focalScale = 9.5)
  vec2 safeSim = max(uSimSize, vec2(1.0));
  vec2 halfSim = safeSim * 0.5;
  float invHalfH = 1.0 / max(halfSim.y, 1.0);
  vec2 p2 = vec2((aTransform.x - halfSim.x) * invHalfH, -(aTransform.y - halfSim.y) * invHalfH);
  float depth = aRelief.x;
  float z = (depth - 0.50) * 0.42 + clamp(aRelief.y, -0.5, 0.8) * 0.09;

  // Exact R_z(tiltZ) * R_x(tiltX) * R_y(tiltY) — 1:1 parity with render.wgsl
  float cy = cos(uTilt.y);
  float sy = sin(uTilt.y);
  vec3 p1 = vec3(p2.x * cy + z * sy, p2.y, -p2.x * sy + z * cy);

  float cx = cos(uTilt.x);
  float sx = sin(uTilt.x);
  vec3 p2r = vec3(p1.x, p1.y * cx - p1.z * sx, p1.y * sx + p1.z * cx);

  float cz = cos(uTilt.z);
  float sz = sin(uTilt.z);
  vec3 rotP = vec3(p2r.x * cz - p2r.y * sz, p2r.x * sz + p2r.y * cz, p2r.z);

  float zoomScale = max(uTilt.w, 0.5);
  float effCamDist = 9.5 / zoomScale;
  float persp = 9.5 / max(effCamDist - rotP.z, 1.5);

  vec2 finalCenter = vec2(
    halfSim.x + rotP.x * persp * halfSim.y,
    halfSim.y - rotP.y * persp * halfSim.y
  );
  float finalQuadSize = aTransform.w * persp;
  vec2 worldPos = finalCenter + rotCorner * finalQuadSize;
  vec2 ndc = vec2(
    (worldPos.x / safeSim.x) * 2.0 - 1.0,
    1.0 - (worldPos.y / safeSim.y) * 2.0
  );

  // Gentle always-on sculptural depth-relief sheen (smooth telephoto lighting, zero pop)
  vec3 finalColor = aColorAlpha.rgb;
  if (aRelief.z > 0.5) {
    float reliefSheen = clamp((depth - 0.50) * 0.08 + (persp / zoomScale - 1.0) * 0.45, -0.06, 0.09);
    float sheenMul = aGlyphChroma.w > 0.5 ? (1.0 - reliefSheen * 0.45) : (1.0 + reliefSheen);
    float sheenWeight = 1.0 - clamp(aRelief.w, 0.0, 1.0);
    finalColor = clamp(finalColor * mix(1.0, sheenMul, sheenWeight), vec3(0.0), vec3(1.0));
  }

  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocalUv = UVS[gl_VertexID];
  vChromaShift = aGlyphChroma.yz;
  vColor = finalColor;
  vAlpha = aColorAlpha.a;
  vSlot = aGlyphChroma.x;
  vIsLight = aGlyphChroma.w;
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform sampler2D uGlyphAtlas;
uniform float uAtlasSlots;
uniform float uSmoothFilter;

in vec2 vLocalUv;
in vec2 vChromaShift;
in vec3 vColor;
in float vAlpha;
in float vSlot;
in float vIsLight;

out vec4 fragColor;

float sampleGlyphTap(float snapped, vec2 uv) {
  vec2 cUv = clamp(uv, vec2(0.008), vec2(0.992));
  vec2 atlasUv = vec2((snapped + cUv.x) / uAtlasSlots, cUv.y);
  return texture(uGlyphAtlas, atlasUv).a;
}

float sampleGlyph(float slot, vec2 uv, float pxFootprint) {
  if (uv.x <= 0.004 || uv.x >= 0.996 || uv.y <= 0.004 || uv.y >= 0.996) {
    return 0.0;
  }
  float snapped = floor(slot + 0.5);
  if (uSmoothFilter > 0.5 && pxFootprint > 0.05) {
    float d = clamp(pxFootprint * 0.25, 0.012, 0.06);
    float a0 = sampleGlyphTap(snapped, uv + vec2(-d, -d));
    float a1 = sampleGlyphTap(snapped, uv + vec2( d, -d));
    float a2 = sampleGlyphTap(snapped, uv + vec2(-d,  d));
    float a3 = sampleGlyphTap(snapped, uv + vec2( d,  d));
    return clamp((a0 + a1 + a2 + a3) * 0.275, 0.0, 1.0);
  }
  return sampleGlyphTap(snapped, uv);
}

void main() {
  float pxFootprint = max(fwidth(vLocalUv.x), fwidth(vLocalUv.y));
  float shiftSq = dot(vChromaShift, vChromaShift);
  if (shiftSq < 0.000004) {
    float cov = sampleGlyph(vSlot, vLocalUv, pxFootprint);
    if (cov < 0.02) discard;
    fragColor = vec4(vColor, cov * vAlpha);
    return;
  }

  float covR = sampleGlyph(vSlot, vLocalUv + vChromaShift, pxFootprint);
  float covG = sampleGlyph(vSlot, vLocalUv, pxFootprint);
  float covB = sampleGlyph(vSlot, vLocalUv - vChromaShift, pxFootprint);
  float maxCov = max(covR, max(covG, covB));
  if (maxCov < 0.02) discard;

  float core = min(covR, min(covG, covB));
  float fringeR = max(0.0, covR - core);
  float fringeG = max(0.0, covG - core);
  float fringeB = max(0.0, covB - core);

  vec3 rCol = vIsLight > 0.5 ? vec3(0.92, 0.18, 0.14) : vec3(1.0, 0.24, 0.16);
  vec3 bCol = vIsLight > 0.5 ? vec3(0.12, 0.34, 0.94) : vec3(0.06, 0.88, 1.0);
  float wSum = core + fringeG + fringeR + fringeB;
  vec3 finalRgb = (vColor * (core + fringeG) + rCol * fringeR + bCol * fringeB) / max(wSum, 0.001);

  fragColor = vec4(finalRgb, maxCov * vAlpha);
}
`;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Deterministic per-cell hash, Golden-Angle rotated fBm (37°, 113°, 197°), two-stage domain-warped fBm & curl (zero-alloc)
function hash11(n: number): number {
  let p = fract((n + 19.73) * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

function hash21(px: number, py: number): number {
  let p3x = fract(px * 0.1031);
  let p3y = fract(py * 0.1031);
  let p3z = fract(px * 0.1031);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fract((p3x + p3y) * p3z);
}

function hash22X(px: number, py: number): number {
  let p3x = fract(px * 0.1031);
  let p3y = fract(py * 0.1030);
  let p3z = fract(px * 0.0973);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fract((p3x + p3y) * p3z) * 2 - 1;
}

function hash22Y(px: number, py: number): number {
  let p3x = fract(px * 0.1031);
  let p3y = fract(py * 0.1030);
  let p3z = fract(px * 0.0973);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fract((p3x + p3z) * p3y) * 2 - 1;
}

function gnoiseGrad2D(px: number, py: number, out: [number, number, number]): void {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const fx2 = fx * fx;
  const fy2 = fy * fy;
  const wx = fx2 * fx * (fx * (fx * 6 - 15) + 10);
  const wy = fy2 * fy * (fy * (fy * 6 - 15) + 10);
  const fm1x = fx - 1;
  const fm1y = fy - 1;
  const dwx = 30 * fx2 * fm1x * fm1x;
  const dwy = 30 * fy2 * fm1y * fm1y;

  const g00x = hash22X(ix, iy);
  const g00y = hash22Y(ix, iy);
  const g10x = hash22X(ix + 1, iy);
  const g10y = hash22Y(ix + 1, iy);
  const g01x = hash22X(ix, iy + 1);
  const g01y = hash22Y(ix, iy + 1);
  const g11x = hash22X(ix + 1, iy + 1);
  const g11y = hash22Y(ix + 1, iy + 1);

  const n00 = g00x * fx + g00y * fy;
  const n10 = g10x * fm1x + g10y * fy;
  const n01 = g01x * fx + g01y * fm1y;
  const n11 = g11x * fm1x + g11y * fm1y;

  const k0 = n00;
  const k1 = n10 - n00;
  const k2 = n01 - n00;
  const k3 = n00 - n10 - n01 + n11;

  const val = k0 + k1 * wx + k2 * wy + k3 * wx * wy;
  const gMixX = mix(mix(g00x, g10x, wx), mix(g01x, g11x, wx), wy);
  const gMixY = mix(mix(g00y, g10y, wx), mix(g01y, g11y, wx), wy);

  out[0] = val * 1.35;
  out[1] = (gMixX + dwx * (k1 + k3 * wy)) * 1.35;
  out[2] = (gMixY + dwy * (k2 + k3 * wx)) * 1.35;
}

const NOISE_SCRATCH_A: [number, number, number] = [0, 0, 0];

interface MultiNoiseOut {
  val: number;
  macro: number;
  meso: number;
  micro: number;
  fine: number;
  gx: number;
  gy: number;
  cx: number;
  cy: number;
  subCx: number;
  subCy: number;
  vort: number;
}

function createMultiNoiseOut(): MultiNoiseOut {
  return {
    val: 0,
    macro: 0,
    meso: 0,
    micro: 0,
    fine: 0,
    gx: 0,
    gy: 0,
    cx: 0,
    cy: 0,
    subCx: 0,
    subCy: 0,
    vort: 0,
  };
}

// Unified 4-scale recursively cross-warped Golden-Angle noise & divergence-free curl cascade (zero-alloc, 1:1 with physics.wgsl)
// (37°, 113°, 197°, 263° | scales 0.36x, 1.00x, 2.63x, 6.19x | drifts 0.17x, 0.43x, 0.89x, 1.57x)
function evalMultiNoise(px: number, py: number, t: number, out: MultiNoiseOut): void {
  // Tier 0 — Macro (0.36x, 37°, drift 0.17x)
  const m0x = px * 0.36;
  const m0y = py * 0.36;
  gnoiseGrad2D(
    m0x * 0.7986355 - m0y * 0.601815 + 0.14416 * t,
    m0x * 0.601815 + m0y * 0.7986355 - 0.09008 * t,
    NOISE_SCRATCH_A
  );
  const macro = NOISE_SCRATCH_A[0];
  const g0x = NOISE_SCRATCH_A[1] * 0.7986355 + NOISE_SCRATCH_A[2] * 0.601815;
  const g0y = -NOISE_SCRATCH_A[1] * 0.601815 + NOISE_SCRATCH_A[2] * 0.7986355;

  // Tier 1 — Meso (1.00x, 113°, drift 0.43x), domain-warped by Macro gradient
  const p1x = px + g0x * 0.62;
  const p1y = py + g0y * 0.62;
  gnoiseGrad2D(
    -p1x * 0.3907311 - p1y * 0.9205049 + 17.31 - 0.26475 * t,
    p1x * 0.9205049 - p1y * 0.3907311 + 9.17 + 0.33884 * t,
    NOISE_SCRATCH_A
  );
  const meso = NOISE_SCRATCH_A[0];
  const g1x = -NOISE_SCRATCH_A[1] * 0.3907311 + NOISE_SCRATCH_A[2] * 0.9205049;
  const g1y = -NOISE_SCRATCH_A[1] * 0.9205049 - NOISE_SCRATCH_A[2] * 0.3907311;

  // Tier 2 — Micro (2.63x, 197°, brisk counter-drift 0.89x), domain-warped by Macro + Meso
  const p2x = px * 2.63 + g0x * 0.72 + g1x * 0.54;
  const p2y = py * 2.63 + g0y * 0.72 + g1y * 0.54;
  gnoiseGrad2D(
    -p2x * 0.9563048 + p2y * 0.2923717 - 11.43 - 0.67168 * t,
    -p2x * 0.2923717 - p2y * 0.9563048 + 27.61 - 0.58393 * t,
    NOISE_SCRATCH_A
  );
  const micro = NOISE_SCRATCH_A[0];
  const g2x = -NOISE_SCRATCH_A[1] * 0.9563048 - NOISE_SCRATCH_A[2] * 0.2923717;
  const g2y = NOISE_SCRATCH_A[1] * 0.2923717 - NOISE_SCRATCH_A[2] * 0.9563048;

  // Tier 3 — Hyper-Fine (6.19x, 263°, fast shimmer drift 1.57x), domain-warped by Meso + Micro
  const p3x = px * 6.19 + g1x * 0.68 + g2x * 0.48;
  const p3y = py * 6.19 + g1y * 0.68 + g2y * 0.48;
  gnoiseGrad2D(
    -p3x * 0.1218693 + p3y * 0.9925462 + 31.17 + 0.73712 * t,
    -p3x * 0.9925462 - p3y * 0.1218693 - 19.83 + 1.38615 * t,
    NOISE_SCRATCH_A
  );
  const fine = NOISE_SCRATCH_A[0];
  const g3x = -NOISE_SCRATCH_A[1] * 0.1218693 - NOISE_SCRATCH_A[2] * 0.9925462;
  const g3y = NOISE_SCRATCH_A[1] * 0.9925462 - NOISE_SCRATCH_A[2] * 0.1218693;

  const gx = g0x * 0.56 + g1x * 0.46 + g2x * 0.26 + g3x * 0.12;
  const gy = g0y * 0.56 + g1y * 0.46 + g2y * 0.26 + g3y * 0.12;
  const subGx = g2x * 0.68 + g3x * 0.42;
  const subGy = g2y * 0.68 + g3y * 0.42;

  out.val = macro * 0.44 + meso * 0.30 + micro * 0.17 + fine * 0.09;
  out.macro = macro;
  out.meso = meso;
  out.micro = micro;
  out.fine = fine;
  out.gx = gx;
  out.gy = gy;
  out.cx = gy;
  out.cy = -gx;
  out.subCx = subGy;
  out.subCy = -subGx;
  out.vort = macro * 0.26 + meso * 0.42 + micro * 0.52 + fine * 0.34;
}

// 3-scale aperiodic 1D drift driver (1:1 parity with physics.wgsl)
function driftNoise(t: number, seed: number): number {
  gnoiseGrad2D(t * 0.21 + seed, seed * 1.73, NOISE_SCRATCH_A);
  const n0 = NOISE_SCRATCH_A[0];
  gnoiseGrad2D(t * 0.57 - seed * 0.61, seed * 3.11 + 7.4, NOISE_SCRATCH_A);
  const n1 = NOISE_SCRATCH_A[0];
  gnoiseGrad2D(t * 1.31 + seed * 1.19, seed * 5.07 - 4.2, NOISE_SCRATCH_A);
  const n2 = NOISE_SCRATCH_A[0];
  return clamp(n0 * 0.58 + n1 * 0.29 + n2 * 0.13, -1, 1);
}

// 4-scale differentially sheared marbling cascade for W-14 Vortex (1:1 parity with physics.wgsl)
function evalShearedMarbling(
  relX: number,
  relY: number,
  baseShear: number,
  vT: number,
  hardness: number,
  out: [number, number]
): void {
  const c0 = Math.cos(baseShear);
  const s0 = Math.sin(baseShear);
  const p0x = (relX * c0 - relY * s0) * 0.42;
  const p0y = (relX * s0 + relY * c0) * 0.42;
  gnoiseGrad2D(
    p0x * 0.7986355 - p0y * 0.601815 + 0.14416 * vT,
    p0x * 0.601815 + p0y * 0.7986355 - 0.09008 * vT,
    NOISE_SCRATCH_A
  );
  const v0 = NOISE_SCRATCH_A[0];
  const g0x = NOISE_SCRATCH_A[1] * 0.7986355 + NOISE_SCRATCH_A[2] * 0.601815;
  const g0y = -NOISE_SCRATCH_A[1] * 0.601815 + NOISE_SCRATCH_A[2] * 0.7986355;

  const a1 = baseShear * 1.18;
  const c1 = Math.cos(a1);
  const s1 = Math.sin(a1);
  const p1x = (relX * c1 - relY * s1) * 1.12 + g0x * 0.56;
  const p1y = (relX * s1 + relY * c1) * 1.12 + g0y * 0.56;
  gnoiseGrad2D(
    -p1x * 0.3907311 - p1y * 0.9205049 + 17.31 - 0.26475 * vT,
    p1x * 0.9205049 - p1y * 0.3907311 + 9.17 + 0.33884 * vT,
    NOISE_SCRATCH_A
  );
  const v1 = NOISE_SCRATCH_A[0];
  const g1x = -NOISE_SCRATCH_A[1] * 0.3907311 + NOISE_SCRATCH_A[2] * 0.9205049;
  const g1y = -NOISE_SCRATCH_A[1] * 0.9205049 - NOISE_SCRATCH_A[2] * 0.3907311;

  const a2 = baseShear * 1.38;
  const c2 = Math.cos(a2);
  const s2 = Math.sin(a2);
  const p2x = (relX * c2 - relY * s2) * 2.78 + g0x * 0.64 + g1x * 0.5;
  const p2y = (relX * s2 + relY * c2) * 2.78 + g0y * 0.64 + g1y * 0.5;
  gnoiseGrad2D(
    -p2x * 0.9563048 + p2y * 0.2923717 - 11.43 - 0.67168 * vT,
    -p2x * 0.2923717 - p2y * 0.9563048 + 27.61 - 0.58393 * vT,
    NOISE_SCRATCH_A
  );
  const v2 = NOISE_SCRATCH_A[0];
  const g2x = -NOISE_SCRATCH_A[1] * 0.9563048 - NOISE_SCRATCH_A[2] * 0.2923717;
  const g2y = NOISE_SCRATCH_A[1] * 0.2923717 - NOISE_SCRATCH_A[2] * 0.9563048;

  const a3 = baseShear * 1.62;
  const c3 = Math.cos(a3);
  const s3 = Math.sin(a3);
  const p3x = (relX * c3 - relY * s3) * 6.35 + g1x * 0.6 + g2x * 0.44;
  const p3y = (relX * s3 + relY * c3) * 6.35 + g1y * 0.6 + g2y * 0.44;
  gnoiseGrad2D(
    -p3x * 0.1218693 + p3y * 0.9925462 + 31.17 + 0.73712 * vT,
    -p3x * 0.9925462 - p3y * 0.1218693 - 19.83 + 1.38615 * vT,
    NOISE_SCRATCH_A
  );
  const v3 = NOISE_SCRATCH_A[0];

  const filVal = v0 * 0.42 + v1 * 0.31 + v2 * 0.18 + v3 * 0.09;
  const stExp = mix(1.8, 3.8, hardness);
  const stMacro = Math.pow(Math.max(1 - clamp(Math.abs(v0) * 1.42, 0, 1), 0.0001), stExp * 0.8);
  const stMeso = Math.pow(Math.max(1 - clamp(Math.abs(v1) * 1.56, 0, 1), 0.0001), stExp);
  const stMicro = Math.pow(Math.max(1 - clamp(Math.abs(v2) * 1.68, 0, 1), 0.0001), stExp * 1.12);
  const stFine = Math.pow(Math.max(1 - clamp(Math.abs(v3) * 1.78, 0, 1), 0.0001), stExp * 1.22);
  out[0] = filVal;
  out[1] = clamp(stMacro * 0.36 + stMeso * 0.44 + stMicro * 0.3 + stFine * 0.16 + stMeso * stMicro * 0.28, 0, 1.35);
}

function evalRainLayer(
  hx: number,
  hy: number,
  tilePx: number,
  cosA: number,
  sinA: number,
  seedX: number,
  seedY: number,
  timeScaled: number,
  sMacro: number,
  sMeso: number,
  sMicro: number,
  sFine: number,
  turb: number,
  hardness: number,
  shapeIdx: number,
  crossProp: number,
  crossThick: number,
  normScratch: [number, number],
  out: [number, number, number, number]
): void {
  const rx = hx * cosA - hy * sinA;
  const ry = hx * sinA + hy * cosA;
  const tpx = rx / tilePx + seedX;
  const tpy = ry / tilePx + seedY;
  const tidX = Math.floor(tpx);
  const tidY = Math.floor(tpy);
  const locX = tpx - tidX;
  const locY = tpy - tidY;

  const h1 = hash21(tidX + seedX * 17.3, tidY + seedY * 17.3);
  const h2 = hash21(tidX * 1.43 + 23.7 + seedX * 7.1, tidY * 1.43 + 11.9 + seedY * 7.1);
  const h3 = hash21(tidX * 0.79 + 41.3 + seedX * 13.3, tidY * 0.79 + 31.7 + seedY * 13.3);
  const h4 = hash21(tidX * 1.19 + 7.9 + seedX * 5.7, tidY * 1.19 + 53.1 + seedY * 5.7);

  if (h4 < 0.24) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return;
  }

  const dropCx = 0.24 + h1 * 0.52;
  const dropCy = 0.24 + h2 * 0.52;
  const rate = 0.34 + h3 * 0.44;
  const life = fract(timeScaled * rate + h1 * 2.3 + h2 * 1.7 + h4 * 3.1);
  const sizeScale = 0.45 + 0.85 * fract(h4 * 3.7 + h3 * 1.3);
  const ringR = (0.02 + life * 0.22) * sizeScale;

  const dRotX = (locX - dropCx) * tilePx;
  const dRotY = (locY - dropCy) * tilePx;
  const dVecX = dRotX * cosA + dRotY * sinA;
  const dVecY = -dRotX * sinA + dRotY * cosA;
  const ringRPx = Math.max(ringR * tilePx, 4.0);
  const ringWidth = mix(0.24, 0.055, hardness);
  const band = Math.max(tilePx * ringWidth * 0.28, 3.2);
  const shearScale = life * turb * band * 0.65;
  const dShX = dVecX + sMacro * shearScale;
  const dShY = dVecY + sMeso * 0.5 * shearScale;
  const surfWarp = sMacro * 0.28 + sMeso * 0.36 + sMicro * 0.25 + sFine * 0.11;
  const sdPx = ringSignedDistPx(dShX, dShY, ringRPx, shapeIdx, crossProp, crossThick) + surfWarp * turb * band * 0.95;
  const off = sdPx / band;

  if (Math.abs(off) > 2.8) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return;
  }

  const fade = Math.sin(life * Math.PI) * Math.exp(-life * 2.25) * (0.65 + 0.35 * sizeScale);
  const env = Math.exp(-(off * off)) * fade;
  const wave = Math.cos(clamp(off, -2.4, 2.4) * 1.7) * env;
  brushNormal(dShX, dShY, ringRPx, shapeIdx, crossProp, crossThick, normScratch);
  out[0] = wave;
  out[1] = env;
  out[2] = normScratch[0] * wave;
  out[3] = normScratch[1] * wave;
}

function sdBox2D(qx: number, qy: number, bx: number, by: number): number {
  const dx = Math.abs(qx) - bx;
  const dy = Math.abs(qy) - by;
  const mx = dx > 0 ? dx : 0;
  const my = dy > 0 ? dy : 0;
  const inner = dx > dy ? dx : dy;
  return Math.hypot(mx, my) + (inner < 0 ? inner : 0);
}

function crossSdf(dx: number, dy: number, r: number, crossProp: number, crossThick: number): number {
  const safeR = Math.max(r, 1);
  const px = dx / safeR;
  const py = dy / safeR;
  const k = clamp(crossProp, 0, 1);
  const t = clamp(crossThick, 0.08, 0.55);
  const yTop = mix(-1.0, -0.82, k);
  const yBot = mix(1.0, 1.38, k);
  const yMidV = 0.5 * (yTop + yBot);
  const hV = 0.5 * (yBot - yTop);
  const sdV = sdBox2D(px, py - yMidV, t, hV);

  const yBar = mix(0.0, -0.34, k);
  const wH = mix(1.0, 0.88, k);
  const sdH = sdBox2D(px, py - yBar, wH, t);
  return sdV < sdH ? sdV : sdH;
}

function brushDist(
  dx: number,
  dy: number,
  radius: number,
  shapeIdx: number,
  hardness: number,
  crossProp: number,
  crossThick: number
): number {
  const r = Math.max(radius, 1);
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (shapeIdx === 1) {
    const sd = crossSdf(dx, dy, r, crossProp, crossThick);
    const t = clamp(crossThick, 0.08, 0.55);
    if (sd <= 0) {
      return clamp(1 + sd / Math.max(t, 0.08), 0, 1);
    }
    const featherDist = sd / mix(0.68, 0.04, clamp(hardness, 0, 1));
    return 1 + featherDist;
  }
  if (shapeIdx === 2) {
    return (ax + ay) / (r * 1.25);
  }
  if (shapeIdx === 3) {
    const bx = ax / (r * 1.45);
    const by = ay / (r * 0.22);
    return bx > by ? bx : by;
  }
  return Math.hypot(dx, dy) / r;
}

function brushMask(d: number, hardness: number): number {
  const h = clamp(hardness, 0, 1);
  const softMask = Math.exp(-(d * d) * 2.6) * (1 - smoothstep(0.95, 1.45, d));
  const inner = h * h * 0.9;
  const hardMask = 1 - smoothstep(inner, 1, d);
  const blend = h > 0.0001 ? Math.pow(h, 0.72) : 0;
  return mix(softMask, hardMask, blend);
}

function ringSignedDistPx(
  dx: number,
  dy: number,
  waveR: number,
  shapeIdx: number,
  crossProp: number,
  crossThick: number
): number {
  const r = Math.max(waveR, 1);
  if (shapeIdx === 1) {
    return crossSdf(dx, dy, r, crossProp, crossThick) * r;
  }
  if (shapeIdx === 2) {
    return (Math.abs(dx) + Math.abs(dy)) / 1.25 - r;
  }
  if (shapeIdx === 3) {
    const bx = Math.abs(dx) / (r * 1.45);
    const by = Math.abs(dy) / (r * 0.22);
    return ((bx > by ? bx : by) - 1) * r;
  }
  return Math.hypot(dx, dy) - r;
}

function brushNormal(
  dx: number,
  dy: number,
  radius: number,
  shapeIdx: number,
  crossProp: number,
  crossThick: number,
  out: [number, number]
): void {
  if (shapeIdx === 0) {
    const d = Math.hypot(dx, dy);
    if (d > 0.001) {
      out[0] = dx / d;
      out[1] = dy / d;
    } else {
      out[0] = 1;
      out[1] = 0;
    }
    return;
  }
  const eps = Math.max(radius * 0.02, 1.5);
  const gx =
    ringSignedDistPx(dx + eps, dy, radius, shapeIdx, crossProp, crossThick) -
    ringSignedDistPx(dx - eps, dy, radius, shapeIdx, crossProp, crossThick);
  const gy =
    ringSignedDistPx(dx, dy + eps, radius, shapeIdx, crossProp, crossThick) -
    ringSignedDistPx(dx, dy - eps, radius, shapeIdx, crossProp, crossThick);
  const gl = Math.hypot(gx, gy);
  if (gl > 0.0001) {
    out[0] = gx / gl;
    out[1] = gy / gl;
  } else {
    out[0] = 0;
    out[1] = 0;
  }
}

function applyToneCurve(
  rawLuma: number,
  contrast: number,
  brightness: number,
  effectiveInvert: boolean,
  blackFloor: number,
  whiteCeil: number
): number {
  const span = Math.max(whiteCeil - blackFloor, 0.22);
  const normLuma = clamp((rawLuma - blackFloor) / span, 0, 1);

  if (effectiveInvert) {
    const whiteGate = smoothstep(0.012, 0.042, 1 - normLuma);
    const invRaw = Math.pow(Math.max(1 - normLuma, 0.0001), 0.78);
    const litho = clamp((invRaw - 0.5) * contrast + 0.5 - brightness * 0.45, 0, 1);
    return litho * whiteGate;
  }

  const blackGate = smoothstep(0.008, 0.032, normLuma);
  const lifted = Math.pow(Math.max(normLuma, 0.0001), 0.64);
  const linear = (lifted - 0.5) * contrast + 0.5 + brightness;
  const softHi =
    linear > 0.72 ? 0.72 + 0.28 * Math.tanh((linear - 0.72) / 0.34) : linear;
  return clamp(softHi, 0, 1) * blackGate;
}

function quantizeDitherLevel(luma: number, col: number, row: number, modeIdx: number): number {
  if (luma < 0.018) return 0;

  if (modeIdx === 0) {
    // BAYER 4x4: Bold retro 2-bit matrix across 2 intervals (0, 7, 15)
    const bayer4 = (BAYER4[((row & 3) << 2) | (col & 3)] + 0.5) / 16;
    const q = clamp(Math.floor(luma * 2 + bayer4), 0, 2);
    return q >= 2 ? 15 : q >= 1 ? 7 : 0;
  }
  if (modeIdx === 1) {
    // BAYER 8x8: Woven architectural crosshatch across 4 intervals (0, 4, 8, 11, 15)
    const bayer8 = (BAYER8[((row & 7) << 3) | (col & 7)] + 0.5) / 64;
    const q = clamp(Math.floor(luma * 4 + bayer8), 0, 4);
    return Math.floor(q * (15 / 4) + 0.5);
  }
  if (modeIdx === 2) {
    // BLUE NOISE: 4-scale Golden-Angle phase-decorrelated aquatint / mezzotint stipple (0, 5, 10, 15)
    const bn = evalBlueNoiseMultiScale(col, row);
    const q = clamp(Math.floor(luma * 3 + bn), 0, 3);
    return q * 5;
  }
  if (modeIdx === 3) {
    // HALFTONE 45°: Multi-cell 45°-rotated circular rosette screen (period 4.4 cells -> 0, 8, 15)
    const rotX = (col + row) * 0.70710678;
    const rotY = (col - row) * 0.70710678;
    const fx = fract(rotX / 4.4) - 0.5;
    const fy = fract(rotY / 4.4) - 0.5;
    const dotDist = clamp(Math.hypot(fx, fy) * 1.48, 0.001, 0.999);
    const dotThresh = 1 - dotDist;
    const q = clamp(Math.floor(luma * 2 + dotThresh), 0, 2);
    return q >= 2 ? 15 : q >= 1 ? 8 : 0;
  }
  // QUANTIZED: Hard Swiss 5-band topographic posterization (zero spatial noise)
  const q = Math.floor(clamp(luma, 0, 0.999) * 5);
  return Math.floor(q * (15 / 4) + 0.5);
}

interface AnalyzedCells {
  homeX: Float32Array;
  homeY: Float32Array;
  baseLuma: Float32Array;
  ditheredLevel: Uint8Array;
  edgeMag: Float32Array;
  edgeDirIdx: Uint8Array;
  srcR: Float32Array;
  srcG: Float32Array;
  srcB: Float32Array;
  depth: Float32Array;
  inImage: Uint8Array;
}

export class WebGl2AsciiEngine implements IAsciiEngine {
  readonly backend = 'webgl2' as const;
  private _adapterName = 'WebGL2 Fallback';

  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private instanceBuffer: WebGLBuffer | null = null;
  private glyphTexture: WebGLTexture | null = null;

  private uSimSizeLoc: WebGLUniformLocation | null = null;
  private uTiltLoc: WebGLUniformLocation | null = null;
  private uGlyphAtlasLoc: WebGLUniformLocation | null = null;
  private uAtlasSlotsLoc: WebGLUniformLocation | null = null;
  private uSmoothFilterLoc: WebGLUniformLocation | null = null;

  private sourcePixels: Uint8ClampedArray | null = null;
  private depthMap: DepthMap | null = null;
  private sourceSampleW = 2;
  private sourceSampleH = 2;
  private sourceOrigW = 2;
  private sourceOrigH = 2;
  private sourceToneBounds: SourceToneBounds = { blackFloor: 0, whiteCeil: 1 };
  private analysisCanvas: HTMLCanvasElement | null = null;
  private analysisCtx: CanvasRenderingContext2D | null = null;

  private config: AsciiConfig;
  private layout: GridLayout = {
    cols: 1,
    rows: 1,
    cellCount: 1,
    cellPx: 10,
    gridOriginX: 0,
    gridOriginY: 0,
    simWidth: 1,
    simHeight: 1,
  };
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;

  // Base cell arrays
  private base: AnalyzedCells = this.allocBaseArrays(1);

  // Double-buffered 2D shallow-water heightfield state arrays
  private heightPrev = new Float32Array(1);
  private heightNext = new Float32Array(1);
  private velPrev = new Float32Array(1);
  private velNext = new Float32Array(1);
  private slopeX = new Float32Array(1);
  private slopeY = new Float32Array(1);
  private energy = new Float32Array(1);
  private scale = new Float32Array(1).fill(1);
  private visHeight = new Float32Array(1);
  private wake = new Float32Array(1);
  private dispX = new Float32Array(1);
  private dispY = new Float32Array(1);
  private rot = new Float32Array(1);
  private vorticity = new Float32Array(1);

  private instanceData = new Float32Array(INSTANCE_FLOATS);
  private allocatedCapacity = 1;
  private allocatedCols = 0;
  private allocatedRows = 0;
  private activeInstanceCount = 0;

  private pointer: PointerState = {
    x: 0.5,
    y: 0.5,
    vx: 0,
    vy: 0,
    active: false,
    down: false,
  };
  private prevPointerX = 0.5;
  private prevPointerY = 0.5;
  private rawPointerX = 0.5;
  private rawPointerY = 0.5;
  private prevPointerActive = false;
  private smoothedVelPxX = 0;
  private smoothedVelPxY = 0;

  private shockwaves: ShockwaveSlot[] = createInitialShockwaves();
  private tilt: MagneticTiltState = createInitialMagneticTilt();
  private zoom: CameraZoomState = createInitialCameraZoom();
  private reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private shockwaveWriteIdx = 0;
  private lastDragShockX = -10;
  private lastDragShockY = -10;
  private lastDragShockTime = -10;
  private ambientShockTimer = 0;
  private ambientDropIdx = 0;

  private analyzeDirty = true;
  private reformPending = false;
  private reformLockTimer = 0;
  private isRunning = false;
  private rafId: number | null = null;
  private lastFrameTimeMs = 0;
  private elapsed = 0;
  private emaFps = 60;
  private activeEnergyEstimate = 0;

  private frameHook: ((canvas: HTMLCanvasElement, dt: number, elapsed: number) => void) | null = null;
  private fluidSolver = new WebGlFluidSolver();
  private disposed = false;

  constructor(initialConfig?: AsciiConfig) {
    this.config = { ...(initialConfig ?? DEFAULT_CONFIG) };
  }

  get adapterName(): string {
    return this._adapterName;
  }

  private allocBaseArrays(count: number): AnalyzedCells {
    const n = Math.max(1, count);
    return {
      homeX: new Float32Array(n),
      homeY: new Float32Array(n),
      baseLuma: new Float32Array(n),
      ditheredLevel: new Uint8Array(n),
      edgeMag: new Float32Array(n),
      edgeDirIdx: new Uint8Array(n),
      srcR: new Float32Array(n),
      srcG: new Float32Array(n),
      srcB: new Float32Array(n),
      depth: new Float32Array(n),
      inImage: new Uint8Array(n),
    };
  }

  async init(canvas: HTMLCanvasElement): Promise<void> {
    if (this.disposed) {
      throw new Error('Cannot initialize a disposed WebGl2AsciiEngine.');
    }

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      throw new Error('WebGL2 is unavailable in this browser.');
    }

    this.canvas = canvas;
    this.gl = gl;

    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim().length > 0) {
        this._adapterName = unmasked.trim();
      }
    } else {
      const renderer = gl.getParameter(gl.RENDERER);
      if (typeof renderer === 'string' && renderer.trim().length > 0) {
        this._adapterName = renderer.trim();
      }
    }

    this.analysisCanvas = document.createElement('canvas');
    this.analysisCtx = this.analysisCanvas.getContext('2d', { willReadFrequently: true });

    this.initGlResources(gl);

    const rect = canvas.getBoundingClientRect();
    const initDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2.0);
    const initW = Math.max(1, Math.round(rect.width || canvas.width / initDpr || 640));
    const initH = Math.max(1, Math.round(rect.height || canvas.height / initDpr || 480));
    this.resize(initW, initH, initDpr);
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create WebGL2 shader.');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader) ?? 'unknown error';
      gl.deleteShader(shader);
      throw new Error(`WebGL2 shader compile failed: ${info}`);
    }
    return shader;
  }

  private initGlResources(gl: WebGL2RenderingContext): void {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);

    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create WebGL2 program.');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) ?? 'unknown error';
      gl.deleteProgram(prog);
      throw new Error(`WebGL2 program link failed: ${info}`);
    }

    this.program = prog;
    this.uSimSizeLoc = gl.getUniformLocation(prog, 'uSimSize');
    this.uTiltLoc = gl.getUniformLocation(prog, 'uTilt');
    this.uGlyphAtlasLoc = gl.getUniformLocation(prog, 'uGlyphAtlas');
    this.uAtlasSlotsLoc = gl.getUniformLocation(prog, 'uAtlasSlots');
    this.uSmoothFilterLoc = gl.getUniformLocation(prog, 'uSmoothFilter');

    this.vao = gl.createVertexArray();
    this.instanceBuffer = gl.createBuffer();
    this.bindVaoAttributes(gl, this.vao, this.instanceBuffer);

    this.glyphTexture = gl.createTexture();
    this.uploadGlyphAtlas(this.config.glyphSet);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    this.fluidSolver.init(gl);
  }

  private bindVaoAttributes(
    gl: WebGL2RenderingContext,
    vao: WebGLVertexArrayObject | null,
    buffer: WebGLBuffer | null
  ): void {
    if (!vao || !buffer) return;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, 0);
    gl.vertexAttribDivisor(0, 1);

    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, 16);
    gl.vertexAttribDivisor(1, 1);

    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, 32);
    gl.vertexAttribDivisor(2, 1);

    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, 48);
    gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);
  }

  private uploadGlyphAtlas(glyphSet: AsciiConfig['glyphSet']): void {
    const gl = this.gl;
    if (!gl || !this.glyphTexture || this.disposed) return;

    const atlasCanvas = buildGlyphAtlas(glyphSet);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    this.applyGlyphFilter();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private applyGlyphFilter(): void {
    const gl = this.gl;
    if (!gl || !this.glyphTexture) return;
    const filter = this.config.nearestFilter ? gl.NEAREST : gl.LINEAR;
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  }

  private ensureCellCapacity(cellCount: number, cols: number, rows: number): void {
    const safeCount = Math.max(1, cellCount);
    if (
      safeCount !== this.allocatedCapacity ||
      cols !== this.allocatedCols ||
      rows !== this.allocatedRows
    ) {
      this.base = this.allocBaseArrays(safeCount);
      this.heightPrev = new Float32Array(safeCount);
      this.heightNext = new Float32Array(safeCount);
      this.velPrev = new Float32Array(safeCount);
      this.velNext = new Float32Array(safeCount);
      this.slopeX = new Float32Array(safeCount);
      this.slopeY = new Float32Array(safeCount);
      this.energy = new Float32Array(safeCount);
      this.scale = new Float32Array(safeCount).fill(1);
      this.visHeight = new Float32Array(safeCount);
      this.wake = new Float32Array(safeCount);
      this.dispX = new Float32Array(safeCount);
      this.dispY = new Float32Array(safeCount);
      this.rot = new Float32Array(safeCount);
      this.vorticity = new Float32Array(safeCount);
      this.instanceData = new Float32Array(safeCount * INSTANCE_FLOATS);
      this.allocatedCapacity = safeCount;
      this.allocatedCols = cols;
      this.allocatedRows = rows;

      if (this.gl && this.instanceBuffer) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.instanceBuffer);
        this.gl.bufferData(this.gl.ARRAY_BUFFER, this.instanceData.byteLength, this.gl.DYNAMIC_DRAW);
      }
    }
  }

  private sampleSourceRgb(u: number, v: number, outRgb: [number, number, number]): void {
    const pixels = this.sourcePixels;
    if (!pixels) {
      outRgb[0] = 0;
      outRgb[1] = 0;
      outRgb[2] = 0;
      return;
    }

    const w = this.sourceSampleW;
    const h = this.sourceSampleH;
    const fx = clamp(u, 0.001, 0.999) * (w - 1);
    const fy = clamp(v, 0.001, 0.999) * (h - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const i00 = (y0 * w + x0) * 4;
    const i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4;
    const i11 = (y1 * w + x1) * 4;

    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;

    const a = (pixels[i00 + 3] * w00 + pixels[i10 + 3] * w10 + pixels[i01 + 3] * w01 + pixels[i11 + 3] * w11) / 255;
    const inv255 = a / 255;
    const r = (pixels[i00] * w00 + pixels[i10] * w10 + pixels[i01] * w01 + pixels[i11] * w11) * inv255;
    const g = (pixels[i00 + 1] * w00 + pixels[i10 + 1] * w10 + pixels[i01 + 1] * w01 + pixels[i11 + 1] * w11) * inv255;
    const b = (pixels[i00 + 2] * w00 + pixels[i10 + 2] * w10 + pixels[i01 + 2] * w01 + pixels[i11 + 2] * w11) * inv255;

    outRgb[0] = clamp(r, 0, 1);
    outRgb[1] = clamp(g, 0, 1);
    outRgb[2] = clamp(b, 0, 1);
  }

  private sampleSourceBilinear(
    u: number,
    v: number,
    outRgb: [number, number, number],
    effectiveInvert: boolean
  ): number {
    this.sampleSourceRgb(u, v, outRgb);
    const rawLuma = 0.2126 * outRgb[0] + 0.7152 * outRgb[1] + 0.0722 * outRgb[2];
    return applyToneCurve(
      rawLuma,
      this.config.contrast,
      this.config.brightness,
      effectiveInvert,
      this.sourceToneBounds.blackFloor,
      this.sourceToneBounds.whiteCeil
    );
  }

  private runAnalysis(layout: GridLayout, out: AnalyzedCells): void {
    const rect = computeContainRect(
      layout.simWidth,
      layout.simHeight,
      this.sourceOrigW,
      this.sourceOrigH
    );

    const modeIdx = ditherModeToIndex(this.config.ditherMode);
    const effectiveInvert =
      Boolean(this.config.invert) !==
      Boolean(getPalette(this.config.paletteId, this.config.themeMode).isLight);

    const safeRectW = Math.max(0.0001, rect.width);
    const safeRectH = Math.max(0.0001, rect.height);
    const stepU = layout.cellPx / Math.max(1, layout.simWidth * safeRectW);
    const stepV = layout.cellPx / Math.max(1, layout.simHeight * safeRectH);
    const qStepU = stepU * 0.25;
    const qStepV = stepV * 0.25;

    const tmpRgb: [number, number, number] = [0, 0, 0];

    let idx = 0;
    for (let row = 0; row < layout.rows; row++) {
      const hy = layout.gridOriginY + (row + 0.5) * layout.cellPx;
      const ny = hy / layout.simHeight;
      const v = (ny - rect.minY) / safeRectH;

      for (let col = 0; col < layout.cols; col++) {
        const hx = layout.gridOriginX + (col + 0.5) * layout.cellPx;
        const nx = hx / layout.simWidth;
        const u = (nx - rect.minX) / safeRectW;

        out.homeX[idx] = hx;
        out.homeY[idx] = hy;

        if (u < 0 || u > 1 || v < 0 || v > 1 || !this.sourcePixels) {
          out.baseLuma[idx] = 0;
          out.ditheredLevel[idx] = 0;
          out.edgeMag[idx] = 0;
          out.edgeDirIdx[idx] = 0;
          out.srcR[idx] = 0;
          out.srcG[idx] = 0;
          out.srcB[idx] = 0;
          out.depth[idx] = 0;
          out.inImage[idx] = 0;
          idx++;
          continue;
        }

        // 4-tap box supersample matching analyze.wgsl for crisp anti-aliased cell color & luminance
        this.sampleSourceRgb(u - qStepU, v - qStepV, tmpRgb);
        let sumR = tmpRgb[0], sumG = tmpRgb[1], sumB = tmpRgb[2];
        this.sampleSourceRgb(u + qStepU, v - qStepV, tmpRgb);
        sumR += tmpRgb[0]; sumG += tmpRgb[1]; sumB += tmpRgb[2];
        this.sampleSourceRgb(u - qStepU, v + qStepV, tmpRgb);
        sumR += tmpRgb[0]; sumG += tmpRgb[1]; sumB += tmpRgb[2];
        this.sampleSourceRgb(u + qStepU, v + qStepV, tmpRgb);
        const avgR = (sumR + tmpRgb[0]) * 0.25;
        const avgG = (sumG + tmpRgb[1]) * 0.25;
        const avgB = (sumB + tmpRgb[2]) * 0.25;

        const rawLuma = 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB;
        const luma = applyToneCurve(
          rawLuma,
          this.config.contrast,
          this.config.brightness,
          effectiveInvert,
          this.sourceToneBounds.blackFloor,
          this.sourceToneBounds.whiteCeil
        );

        out.srcR[idx] = avgR;
        out.srcG[idx] = avgG;
        out.srcB[idx] = avgB;
        out.depth[idx] = sampleDepthBilinear(this.depthMap, u, v);
        out.baseLuma[idx] = luma;
        out.inImage[idx] = 1;

        // 3x3 Sobel neighborhood on shadow-lifted perceptual luminance
        const tl = this.sampleSourceBilinear(u - stepU, v - stepV, tmpRgb, effectiveInvert);
        const tc = this.sampleSourceBilinear(u, v - stepV, tmpRgb, effectiveInvert);
        const tr = this.sampleSourceBilinear(u + stepU, v - stepV, tmpRgb, effectiveInvert);
        const ml = this.sampleSourceBilinear(u - stepU, v, tmpRgb, effectiveInvert);
        const mr = this.sampleSourceBilinear(u + stepU, v, tmpRgb, effectiveInvert);
        const bl = this.sampleSourceBilinear(u - stepU, v + stepV, tmpRgb, effectiveInvert);
        const bc = this.sampleSourceBilinear(u, v + stepV, tmpRgb, effectiveInvert);
        const br = this.sampleSourceBilinear(u + stepU, v + stepV, tmpRgb, effectiveInvert);

        const gx = -tl + tr + 2 * (-ml + mr) + (-bl + br);
        const gy = -tl - 2 * tc - tr + (bl + 2 * bc + br);
        out.edgeMag[idx] = Math.hypot(gx, gy) * 0.65;

        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        if (angle >= Math.PI * 0.125 && angle < Math.PI * 0.375) {
          out.edgeDirIdx[idx] = 2;
        } else if (angle >= Math.PI * 0.375 && angle < Math.PI * 0.625) {
          out.edgeDirIdx[idx] = 1;
        } else if (angle >= Math.PI * 0.625 && angle < Math.PI * 0.875) {
          out.edgeDirIdx[idx] = 3;
        } else {
          out.edgeDirIdx[idx] = 0;
        }

        out.ditheredLevel[idx] = quantizeDitherLevel(luma, col, row, modeIdx);

        idx++;
      }
    }
  }

  private stepPhysics(dt: number): void {
    const substeps = computeWaveSubsteps(dt, this.config.waveSpeed);
    const subDt = dt / substeps;
    const reformActive = this.reformPending || this.reformLockTimer > 0;
    this.reformPending = false;

    if (
      isFluidSolverMode(this.config.forceMode) ||
      (reformActive && this.fluidSolver.hasActiveEnergy())
    ) {
      if (this.config.forceMode === 'flip' && !reformActive) {
        this.fluidSolver.uploadFlipP2G(
          this.base.homeX,
          this.base.homeY,
          this.dispX,
          this.dispY,
          this.slopeX,
          this.slopeY,
          this.layout.cellCount,
          this.layout.simWidth,
          this.layout.simHeight
        );
      }
      this.fluidSolver.step({
        dt,
        elapsed: this.elapsed,
        simWidth: this.layout.simWidth,
        simHeight: this.layout.simHeight,
        modeIdx: forceModeToIndex(this.config.forceMode),
        brushShapeIdx: brushShapeToIndex(this.config.brushShape),
        pointerX: this.pointer.x,
        pointerY: this.pointer.y,
        pointerVelPxX: this.smoothedVelPxX,
        pointerVelPxY: this.smoothedVelPxY,
        pointerActive: this.pointer.active,
        pointerDown: this.pointer.down,
        reformActive,
        ambientMotion: this.config.ambientMotion,
        forceRadius: this.config.forceRadius,
        forceStrength: this.config.forceStrength,
        waveSpeed: this.config.waveSpeed,
        damping: this.config.damping,
        turbulence: this.config.turbulence,
        brushHardness: this.config.brushHardness,
        crossProportion: this.config.crossProportion,
        crossThickness: this.config.crossThickness,
        shocks: this.shockwaves,
      });
    }

    for (let s = 0; s < substeps; s++) {
      this.stepWaveSubstep(subDt, reformActive);
    }
  }

  private stepWaveSubstep(dt: number, reformActive: boolean): void {
    const cols = Math.max(1, this.layout.cols);
    const rows = Math.max(1, this.layout.rows);
    const count = this.layout.cellCount;
    const simW = Math.max(1, this.layout.simWidth);
    const simH = Math.max(1, this.layout.simHeight);
    const simMax = Math.max(simW, simH);
    const simMin = Math.max(1, Math.min(simW, simH));
    const cellPx = this.layout.cellPx;
    const radius = Math.max(24, this.config.forceRadius * simMin);
    const strength = clamp(this.config.forceStrength, 0.05, 3.0);
    const strCurve = clamp(0.48 * Math.pow(Math.max(strength, 0.01) * 10, 0.36), 0.22, 1.55);
    const waveSpeedParam = clamp(this.config.waveSpeed, 0.3, 2.2);
    const hardness = clamp(this.config.brushHardness, 0, 1);
    const turbParam = clamp(this.config.turbulence, 0, 1);
    const dispParam = clamp(this.config.displacement, 0, 1);
    const crossProp = clamp(this.config.crossProportion, 0, 1);
    const crossThick = clamp(this.config.crossThickness, 0.08, 0.55);
    const shapeIdx = brushShapeToIndex(this.config.brushShape);
    const modeIdx = forceModeToIndex(this.config.forceMode);
    const t = this.elapsed;

    const safeDt = clamp(dt, 0.0005, 0.033);
    const dt60 = clamp(safeDt * 60, 0.08, 1.25);

    const waveC = 0.46 * waveSpeedParam;
    const maxC = Math.sqrt(0.42) / dt60;
    const safeC = Math.min(waveC, maxC);
    const c2 = safeC * safeC;

    const fluidT = clamp((this.config.damping - 0.64) / 0.33, 0, 1);
    const velDamp60 = mix(0.915, 0.99, fluidT > 0.0001 ? Math.pow(fluidT, 0.82) : 0);
    const interiorVelDamp = Math.pow(velDamp60, dt60);
    const hDamp = Math.pow(mix(0.972, 0.996, fluidT), dt60);
    const wakeDecay = Math.pow(mix(0.91, 0.982, fluidT), dt60);
    const riseRate = 1 - Math.pow(0.62, dt60);
    const fallRate = 1 - Math.pow(0.87, dt60);
    const baseChaseRate = 1 - Math.pow(mix(0.68, 0.82, fluidT), dt60);
    const baseReturnRate = 1 - Math.pow(mix(0.84, 0.945, fluidT), dt60);
    const vortBlend = Math.min(1, dt60 * 0.22);
    const rotBlend = Math.min(1, dt60 * 0.24);
    const calmH = Math.pow(0.74, dt60);
    const calmV = Math.pow(0.66, dt60);
    const calmDisp = Math.pow(0.66, dt60);
    const scaleBlend = Math.min(1, dt60 * 0.25);

    const baseMaxDispPx = cellPx * (0.45 + dispParam * 5.8);
    const kineticScale =
      modeIdx === 14
        ? 1.65
        : modeIdx === 13
          ? 1.55
          : modeIdx === 12
            ? 1.45
            : modeIdx === 7
              ? 1.35
              : 1.0;
    const maxDispPx = baseMaxDispPx * kineticScale;
    const dispEase = dispParam * (0.55 + 0.45 * dispParam);
    const modeGainMul = modeIdx >= 12 || modeIdx === 7 ? 1.28 : 1.0;
    const rotLimit = modeIdx === 13 ? 0.55 : modeIdx === 7 ? 0.34 : modeIdx === 12 ? 0.28 : 0.24;
    const rotSens = modeIdx === 13 ? 0.52 : 0.32;
    const maxScaleCap = modeIdx === 14 ? 1.22 : 1.08;
    const isShockMode = modeIdx === 14;
    const isFluidBacked = modeIdx === 2 || modeIdx === 6 || modeIdx === 7 || modeIdx === 10;

    const noiseScale = 9.5 / simMin;
    const noiseAdvect = 0.032 / Math.max(cellPx, 1);
    const noiseTime = t * (0.48 + 0.28 * waveSpeedParam);
    const gridToPxX = simW / FLUID_GRID_W;
    const gridToPxY = simH / FLUID_GRID_H;

    let activeShockCount = 0;
    const activeShockIndices: number[] = [];
    if (!reformActive && !isFluidBacked) {
      for (let s = 0; s < MAX_SHOCKWAVES; s++) {
        const sw = this.shockwaves[s];
        if (sw.strength > 0.001 && sw.age >= 0 && sw.age < SHOCKWAVE_LIFETIME_SEC) {
          activeShockIndices[activeShockCount++] = s;
        }
      }
    }

    const ptrPxX = this.pointer.x * simW;
    const ptrPxY = this.pointer.y * simH;
    const ptrActive = this.pointer.active;
    const ptrDown = this.pointer.down;
    const pressBoost = ptrDown ? 1.42 : 1.0;
    const ptrSpeed = Math.hypot(this.smoothedVelPxX, this.smoothedVelPxY);
    const velDirX = ptrSpeed > 8 ? this.smoothedVelPxX / ptrSpeed : 1;
    const velDirY = ptrSpeed > 8 ? this.smoothedVelPxY / ptrSpeed : 0;
    const strokeDirX = ptrSpeed > 6 ? this.smoothedVelPxX / ptrSpeed : 0;
    const strokeDirY = ptrSpeed > 6 ? this.smoothedVelPxY / ptrSpeed : 0;
    const ambient = this.config.ambientMotion;

    const ringSpeed = simMax * (isShockMode ? 0.4 : 0.26) * (0.45 + 0.55 * waveSpeedParam);
    const ringWidth = mix(0.28, 0.045, hardness);
    const bandPx = Math.max(radius * ringWidth, cellPx * 1.45);
    const minRingR = Math.max(radius * 0.2, cellPx * 2.0);
    const maxTravel = Math.max(radius * (isShockMode ? 4.8 : 4.2), simMin * 0.28);

    // Precompute Light Sweep diffraction slit parameters
    const beamAxisX = shapeIdx === 3 ? 0 : 0.95 / Math.hypot(0.95, 0.31);
    const beamAxisY = shapeIdx === 3 ? 1 : 0.31 / Math.hypot(0.95, 0.31);
    const crossAxisX = -beamAxisY;
    const crossAxisY = beamAxisX;
    const beamSpan = Math.abs(simW * beamAxisX) + Math.abs(simH * beamAxisY);
    const autoBeamFrac = fract(t * 0.11 * (0.45 + 0.55 * waveSpeedParam)) * 1.28 - 0.14;
    const beamCenter = ptrActive
      ? ptrPxX * beamAxisX + ptrPxY * beamAxisY
      : autoBeamFrac * beamSpan;
    const slitW = Math.max(mix(radius * 0.22, radius * 0.045, hardness), cellPx * 1.35);
    const showCrossBeam = (ptrActive && ptrDown) || shapeIdx === 1;
    const crossSpan = Math.abs(simW * crossAxisX) + Math.abs(simH * crossAxisY);
    const crossCenter = ptrActive
      ? ptrPxX * crossAxisX + ptrPxY * crossAxisY
      : simW * 0.5 * crossAxisX + simH * 0.5 * crossAxisY + driftNoise(t * waveSpeedParam, 11.3) * crossSpan * 0.07;

    // Precompute Harmonic golden-ratio sources (aperiodic multi-scale drift)
    const srcAX = simW * (0.49 + 0.05 * driftNoise(t * waveSpeedParam, 1.7));
    const srcAY = simH * (0.48 + 0.04 * driftNoise(t * waveSpeedParam, 5.3));
    const srcBX = ptrActive ? ptrPxX : simW * (0.51 + 0.20 * driftNoise(t * waveSpeedParam, 9.1));
    const srcBY = ptrActive ? ptrPxY : simH * (0.48 + 0.16 * driftNoise(t * waveSpeedParam, 13.7));
    const harmWaveLen = Math.max(radius * 0.85, cellPx * 5.5);
    const harmFocalA = Math.max(radius * 3.8, simMin * 0.42);
    const harmFocalB = Math.max(radius * 3.2, simMin * 0.36);
    const harmNodalExp = mix(2.2, 4.8, hardness);

    // Precompute Caustic constants
    const causticSpeed = t * 0.38 * waveSpeedParam;
    const causticScale = 6.2 / Math.max(radius * 1.4, simMin * 0.14);
    const causticExp = mix(2.5, 5.2, hardness);

    // Precompute Aurora constants
    const auroraTime = t * 0.38 * waveSpeedParam;
    const auroraScaleX = 5.6 / Math.max(radius * 2.2, simMin * 0.24);
    const auroraScaleY = 2.1 / simMin;
    const auroraExp = mix(2.1, 4.6, hardness);

    // Precompute Rain constants (4 layers spanning 1.39x, 1.00x, 0.69x, 0.43x)
    const rainTilePx = Math.max(radius * 1.25, cellPx * 11.0);
    const rainTileFinePx = Math.max(rainTilePx * 0.43, cellPx * 5.2);
    const rainTime = t * waveSpeedParam;

    // Precompute Magnetic / Vortex aperiodic ambient centers
    const magAmbX = simW * (0.5 + 0.16 * driftNoise(t * waveSpeedParam, 2.3));
    const magAmbY = simH * (0.48 + 0.12 * driftNoise(t * waveSpeedParam, 6.7));
    const magAmbR = Math.max(radius * 1.45, simMin * 0.16);
    const magPolarity = driftNoise(t * waveSpeedParam * 1.35, 14.9);

    const vtxAmbX = simW * (0.5 + 0.10 * driftNoise(t * waveSpeedParam, 4.1));
    const vtxAmbY = simH * (0.48 + 0.08 * driftNoise(t * waveSpeedParam, 8.3));
    const vtxAmbR = Math.max(radius * 1.7, simMin * 0.2);

    // Precompute FLIP constants
    const flipViscous = Math.pow(mix(0.925, 0.986, fluidT), dt60);
    const flipTetherK = mix(5.8, 1.95, fluidT) * (0.72 + 0.5 * (1 - dispParam));
    const maxFlipDisp = cellPx * (0.85 + dispParam * 8.4);
    const flipCalmR = Math.pow(0.64, dt60);
    const flipCalmEn = Math.pow(0.68, dt60);
    const flipIdlePull = Math.pow(0.88, dt60);
    const flipRiseRate = 1 - Math.pow(0.6, dt60);
    const flipFallRate = 1 - Math.pow(0.86, dt60);
    const flipHDecay = Math.pow(0.82, dt60);
    const flipVDecay = Math.pow(0.78, dt60);
    const flipRotBlend = Math.min(1, dt60 * 0.26);

    // Precompute Crumble constants
    const crumbleFloorY = simH - cellPx * 0.55;
    const crumbleCeilY = cellPx * 0.55;
    const crumbleMinX = cellPx * 0.55;
    const crumbleMaxX = simW - cellPx * 0.55;
    const crumbleAirDrag = Math.pow(0.986, dt60);
    const crumbleRestDecay = Math.pow(0.76, dt60);
    const calmCrumble = Math.pow(0.62, dt60);
    const calmDropV = Math.pow(0.6, dt60);
    const calmCrumbleRot = Math.pow(0.66, dt60);
    const calmCrumbleEn = Math.pow(0.72, dt60);

    const { homeX, homeY, edgeMag, inImage } = this.base;
    const hPrev = this.heightPrev;
    const hNext = this.heightNext;
    const vPrev = this.velPrev;
    const vNext = this.velNext;

    const normScratch: [number, number] = [1, 0];
    const normScratchA: [number, number] = [1, 0];
    const normScratchB: [number, number] = [1, 0];
    const mnScratch: MultiNoiseOut = createMultiNoiseOut();
    const modeMnScratch: MultiNoiseOut = createMultiNoiseOut();
    const marbScratch: [number, number] = [0, 0];
    const fluidScratch: [number, number, number, number] = [0, 0, 0, 0];
    const velPrevScratch: [number, number] = [0, 0];
    const rainScratch1: [number, number, number, number] = [0, 0, 0, 0];
    const rainScratch2: [number, number, number, number] = [0, 0, 0, 0];
    const rainScratch3: [number, number, number, number] = [0, 0, 0, 0];
    const rainScratch4: [number, number, number, number] = [0, 0, 0, 0];

    const alwaysFlowMode =
      modeIdx === 3 ||
      modeIdx === 4 ||
      modeIdx === 5 ||
      modeIdx === 6 ||
      modeIdx === 7 ||
      modeIdx === 8 ||
      modeIdx === 9 ||
      modeIdx === 10;

    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.min((i / cols) | 0, rows - 1);
      const hx = homeX[i];
      const hy = homeY[i];
      const prevDx = this.dispX[i];
      const prevDy = this.dispY[i];
      const cellMass = 0.72 + 0.56 * hash11(i);
      const invMass = 1 / cellMass;

      // Dedicated W-12 FLIP Mode (Genuine Bridson Hybrid PIC/FLIP coupling with WebGL2 FBO solver!)
      if (modeIdx === 11) {
        if (reformActive) {
          const cDx = prevDx * flipCalmR;
          const cDy = prevDy * flipCalmR;
          const cSx = this.slopeX[i] * flipCalmR;
          const cSy = this.slopeY[i] * flipCalmR;
          const cRot = this.rot[i] * flipCalmR;
          const cEn = this.energy[i] * flipCalmEn;
          if (
            Math.hypot(cDx, cDy) < 0.015 &&
            Math.hypot(cSx, cSy) < 0.001 &&
            cEn < 0.002 &&
            Math.abs(cRot) < 0.001
          ) {
            hNext[i] = 0;
            vNext[i] = 0;
            this.slopeX[i] = 0;
            this.slopeY[i] = 0;
            this.energy[i] = 0;
            this.scale[i] = 1;
            this.visHeight[i] = 0;
            this.wake[i] = 0;
            this.dispX[i] = 0;
            this.dispY[i] = 0;
            this.rot[i] = 0;
            this.vorticity[i] = 0;
          } else {
            hNext[i] = hPrev[i] * flipCalmR;
            vNext[i] = vPrev[i] * flipCalmR;
            this.slopeX[i] = cSx;
            this.slopeY[i] = cSy;
            this.energy[i] = cEn;
            this.scale[i] = 1;
            this.visHeight[i] = 0;
            this.wake[i] = 0;
            this.dispX[i] = cDx;
            this.dispY[i] = cDy;
            this.rot[i] = cRot;
            this.vorticity[i] *= flipCalmR;
          }
          continue;
        }

        const su = clamp((hx + prevDx) / simW, 0, 1);
        const sv = clamp((hy + prevDy) / simH, 0, 1);
        this.fluidSolver.sampleField(su, sv, fluidScratch);
        this.fluidSolver.sampleVelPrev(su, sv, velPrevScratch);

        const vGridNewX = fluidScratch[0] * gridToPxX;
        const vGridNewY = fluidScratch[1] * gridToPxY;
        const vGridOldX = velPrevScratch[0] * gridToPxX;
        const vGridOldY = velPrevScratch[1] * gridToPxY;
        const fluidDye = fluidScratch[2];
        const fluidCurl = fluidScratch[3];

        const prevDispLen = Math.hypot(prevDx, prevDy);
        const rFrac = clamp(prevDispLen / Math.max(maxFlipDisp, 0.001), 0, 1.25);
        const rDirX = prevDispLen > 0.0001 ? prevDx / prevDispLen : 0;
        const rDirY = prevDispLen > 0.0001 ? prevDy / prevDispLen : 0;
        const advScale = (0.34 + dispEase * 1.45) * (0.8 + 0.2 * invMass);

        // Classic Bridson Hybrid PIC/FLIP update (flipRatio = 0.86)
        const vPartPrevX = this.slopeX[i] * 320;
        const vPartPrevY = this.slopeY[i] * 320;
        const vFlipX = vPartPrevX + (vGridNewX - vGridOldX);
        const vFlipY = vPartPrevY + (vGridNewY - vGridOldY);
        const massGain = 0.94 + 0.06 * invMass;
        const cushionK = flipTetherK * (1 + 1.8 * rFrac * rFrac);
        const tetherStep = Math.min(cushionK * safeDt * 6.0, 0.32 / Math.max(safeDt * advScale, 0.001));

        let vPartX = (mix(vGridNewX, vFlipX, 0.86) * massGain - prevDx * tetherStep) * flipViscous;
        let vPartY = (mix(vGridNewY, vFlipY, 0.86) * massGain - prevDy * tetherStep) * flipViscous;

        // Sub-grid multi-scale Kolmogorov curl turbulence (micro 2.63x + fine 6.19x below 128x96 Eulerian grid)
        // Strictly gated by active particle motion, turbParam, and outer boundary cushion fade
        const gridSpd = Math.hypot(vGridNewX, vGridNewY);
        const preSpeedPx = Math.hypot(vPartX, vPartY);
        const flipActiveGate = smoothstep(3.0, 52.0, preSpeedPx + gridSpd * 0.8 + fluidDye * 28.0);
        const curlBoundaryFade = 1.0 - smoothstep(0.65, 0.98, rFrac);
        let flipBaseVort = 0;
        if (turbParam > 0.005 && flipActiveGate > 0.001) {
          evalMultiNoise(
            hx * noiseScale + prevDx * noiseAdvect,
            hy * noiseScale + prevDy * noiseAdvect,
            noiseTime,
            mnScratch
          );
          if (curlBoundaryFade > 0.001) {
            const subGridGain =
              (38.0 + 135.0 * turbParam) * (0.45 + 0.55 * strCurve) * flipActiveGate * curlBoundaryFade * invMass;
            const subStep = subGridGain * safeDt * 5.5;
            vPartX += mnScratch.subCx * subStep;
            vPartY += mnScratch.subCy * subStep;
          }
          flipBaseVort = mnScratch.vort;
        }

        // C1-smooth Lagrangian radial soft cushion: smoothly brake only outward radial velocity near maxFlipDisp
        if (prevDispLen > 0.0001) {
          const vRad = vPartX * rDirX + vPartY * rDirY;
          if (vRad > 0) {
            const vTanX = vPartX - rDirX * vRad;
            const vTanY = vPartY - rDirY * vRad;
            const outBrake = 1.0 - smoothstep(0.58, 0.98, rFrac);
            vPartX = vTanX + rDirX * (vRad * outBrake);
            vPartY = vTanY + rDirY * (vRad * outBrake);
          }
        }

        // Smooth isotropic radial speed ceiling (860 px/s, well within +/-896 px/s slope storage)
        const softSpeedStart = 720.0;
        const maxSpeedPx = 860.0;
        const rawSpd = Math.hypot(vPartX, vPartY);
        if (rawSpd > softSpeedStart) {
          const speedSpan = maxSpeedPx - softSpeedStart;
          const cappedSpd = softSpeedStart + speedSpan * Math.tanh((rawSpd - softSpeedStart) / speedSpan);
          const scaleSpd = cappedSpd / Math.max(rawSpd, 0.0001);
          vPartX *= scaleSpd;
          vPartY *= scaleSpd;
        }

        let nextDx = prevDx + vPartX * safeDt * advScale;
        let nextDy = prevDy + vPartY * safeDt * advScale;

        // Monotonic continuous safety wall (zero backward jump) with outward radial velocity projection
        const dLen = Math.hypot(nextDx, nextDy);
        if (dLen > maxFlipDisp) {
          const invLen = 1 / Math.max(dLen, 0.0001);
          const nDirX = nextDx * invLen;
          const nDirY = nextDy * invLen;
          nextDx = nDirX * maxFlipDisp;
          nextDy = nDirY * maxFlipDisp;
          const outV = vPartX * nDirX + vPartY * nDirY;
          if (outV > 0) {
            vPartX -= nDirX * outV;
            vPartY -= nDirY * outV;
          }
        }

        // C1-smooth idle return blend so resting particles glide gracefully home with zero sudden cliff
        const partSpd = Math.hypot(vPartX, vPartY);
        const restBlend = (1.0 - smoothstep(0.8, 10.0, gridSpd)) * (1.0 - smoothstep(1.2, 14.0, partSpd));
        const idleMul = mix(1.0, flipIdlePull, restBlend);
        nextDx *= idleMul;
        nextDy *= idleMul;

        const slipSx = clamp(vPartX / 320, -2.8, 2.8);
        const slipSy = clamp(vPartY / 320, -2.8, 2.8);
        const vortTarget = clamp(fluidCurl * 0.16 + flipBaseVort * turbParam * 0.42 * flipActiveGate, -2.5, 2.5);
        const nextVort = this.vorticity[i] + (vortTarget - this.vorticity[i]) * flipRotBlend;
        const targetRot = clamp(
          nextVort * (0.14 + dispParam * 0.24) * clamp(partSpd / 120, 0, 1),
          -0.38,
          0.38
        );
        const nextRot = this.rot[i] + (targetRot - this.rot[i]) * flipRotBlend;
        const targetVisH = clamp(fluidDye * 0.36 + fluidCurl * 0.04, -0.95, 1.15);
        const targetEn = clamp((partSpd / 260) * 0.72 + fluidDye * 0.56 + Math.abs(fluidCurl) * 0.055, 0, 1.42);
        const prevEn = this.energy[i];
        const nextEn = prevEn + (targetEn - prevEn) * (targetEn > prevEn ? flipRiseRate : flipFallRate);
        const prevSc = this.scale[i] < 0.5 ? 1 : this.scale[i];
        const nextSc = clamp(
          prevSc + (1 + clamp(targetVisH, -0.25, 0.45) * 0.12 - prevSc) * scaleBlend,
          0.94,
          1.08
        );

        if (
          Math.hypot(nextDx, nextDy) < 0.015 &&
          Math.hypot(slipSx, slipSy) < 0.002 &&
          nextEn < 0.002 &&
          Math.abs(nextRot) < 0.001
        ) {
          hNext[i] = 0;
          vNext[i] = 0;
          this.slopeX[i] = 0;
          this.slopeY[i] = 0;
          this.energy[i] = 0;
          this.scale[i] = 1;
          this.visHeight[i] = 0;
          this.wake[i] = 0;
          this.dispX[i] = 0;
          this.dispY[i] = 0;
          this.rot[i] = 0;
          this.vorticity[i] = 0;
        } else {
          hNext[i] = hPrev[i] * flipHDecay;
          vNext[i] = vPrev[i] * flipVDecay;
          this.slopeX[i] = slipSx;
          this.slopeY[i] = slipSy;
          this.energy[i] = nextEn;
          this.scale[i] = nextSc;
          this.visHeight[i] = targetVisH;
          this.wake[i] = clamp(fluidDye * 0.5, 0, 1);
          this.dispX[i] = nextDx;
          this.dispY[i] = nextDy;
          this.rot[i] = nextRot;
          this.vorticity[i] = nextVort;
        }
        continue;
      }

      const colL = col > 0 ? col - 1 : 0;
      const colR = col + 1 < cols ? col + 1 : cols - 1;
      const rowU = row > 0 ? row - 1 : 0;
      const rowD = row + 1 < rows ? row + 1 : rows - 1;

      const rowOff = row * cols;
      const rowUOff = rowU * cols;
      const rowDOff = rowD * cols;

      const hC = hPrev[i];
      const hL = hPrev[rowOff + colL];
      const hR = hPrev[rowOff + colR];
      const hU = hPrev[rowUOff + col];
      const hD = hPrev[rowDOff + col];
      const hUL = hPrev[rowUOff + colL];
      const hUR = hPrev[rowUOff + colR];
      const hDL = hPrev[rowDOff + colL];
      const hDR = hPrev[rowDOff + colR];

      const avg8 = (hL + hR + hU + hD) * 0.2 + (hUL + hUR + hDL + hDR) * 0.05;
      const lap = avg8 - hC;
      const pdeSlopeX = ((hR - hL) * 2 + (hUR - hUL) + (hDR - hDL)) * 0.125;
      const pdeSlopeY = ((hD - hU) * 2 + (hDL - hUL) + (hDR - hUR)) * 0.125;

      const distEdge = Math.min(Math.min(col, cols - 1 - col), Math.min(row, rows - 1 - row));
      const velDamp =
        distEdge >= 4
          ? interiorVelDamp
          : Math.pow(velDamp60 * mix(0.92, 1.0, smoothstep(0, 4, distEdge)), dt60);

      const dx = hx - ptrPxX;
      const dy = hy - ptrPxY;

      const nearPtr = ptrActive && Math.abs(dx) < radius * 4.2 && Math.abs(dy) < radius * 4.2;
      const needsMultiNoise =
        !reformActive &&
        (alwaysFlowMode ||
          (ambient && (modeIdx === 0 || modeIdx === 1 || modeIdx === 2 || modeIdx === 12 || modeIdx === 13)) ||
          (modeIdx === 2 && this.fluidSolver.hasActiveEnergy()) ||
          nearPtr ||
          activeShockCount > 0 ||
          this.energy[i] > 0.004 ||
          this.wake[i] > 0.004 ||
          Math.abs(hC) > 0.002 ||
          Math.abs(prevDx) > 0.01 ||
          Math.abs(prevDy) > 0.01);

      let nMacro = 0;
      let nMeso = 0;
      let nMicro = 0;
      let nFine = 0;
      let mnGradX = 0;
      let mnGradY = 0;
      let curlX = 0;
      let curlY = 0;
      let subCurlX = 0;
      let subCurlY = 0;
      let baseVort = 0;
      if (needsMultiNoise) {
        evalMultiNoise(
          hx * noiseScale + prevDx * noiseAdvect,
          hy * noiseScale + prevDy * noiseAdvect,
          noiseTime,
          mnScratch
        );
        nMacro = mnScratch.macro;
        nMeso = mnScratch.meso;
        nMicro = mnScratch.micro;
        nFine = mnScratch.fine;
        mnGradX = mnScratch.gx;
        mnGradY = mnScratch.gy;
        curlX = mnScratch.cx;
        curlY = mnScratch.cy;
        subCurlX = mnScratch.subCx;
        subCurlY = mnScratch.subCy;
        baseVort = mnScratch.vort;
      }

      const brushWarp = nMacro * 0.42 + nMeso * 0.32 + nMicro * 0.18 + nFine * 0.08;
      const rawBrushD = ptrActive
        ? brushDist(dx, dy, radius, shapeIdx, hardness, crossProp, crossThick)
        : 99;
      const dBrush = Math.max(0, rawBrushD + brushWarp * turbParam * 0.26);
      const bMask = ptrActive ? brushMask(dBrush, hardness) : 0;

      let pdeForce = 0;
      let overlayH = 0;
      let overlaySlopeX = 0;
      let overlaySlopeY = 0;
      let overlayEnergy = 0;
      let modeFlowX = 0;
      let modeFlowY = 0;
      let modeVort = 0;
      let blastScaleBoost = 0;
      let nextWake = this.wake[i] * wakeDecay;

      // Dedicated W-16 CRUMBLE Mode
      if (modeIdx === 15) {
        if (reformActive) {
          const cDx = prevDx * calmCrumble;
          const cDy = prevDy * calmCrumble;
          const cSx = this.slopeX[i] * calmDropV;
          const cSy = this.slopeY[i] * calmDropV;
          const cRot = this.rot[i] * calmCrumbleRot;
          const cEn = this.energy[i] * calmCrumbleEn;
          const cH = hC * calmH;
          const cV = vPrev[i] * calmV;
          const cVort = this.vorticity[i] * calmH;
          const prevSc = this.scale[i] < 0.5 ? 1.0 : this.scale[i];
          const cSc = prevSc + (1.0 - prevSc) * Math.min(1, dt60 * 0.35);

          if (
            Math.hypot(cDx, cDy) < 0.015 &&
            Math.hypot(cSx, cSy) < 0.001 &&
            Math.abs(cRot) < 0.001 &&
            cEn < 0.002 &&
            Math.abs(cH) < 0.0005
          ) {
            hNext[i] = 0;
            vNext[i] = 0;
            this.slopeX[i] = 0;
            this.slopeY[i] = 0;
            this.energy[i] = 0;
            this.scale[i] = 1.0;
            this.visHeight[i] = 0;
            this.wake[i] = 0;
            this.dispX[i] = 0;
            this.dispY[i] = 0;
            this.rot[i] = 0;
            this.vorticity[i] = 0;
          } else {
            hNext[i] = cH;
            vNext[i] = cV;
            this.slopeX[i] = cSx;
            this.slopeY[i] = cSy;
            this.energy[i] = cEn;
            this.scale[i] = cSc;
            this.visHeight[i] = 0;
            this.wake[i] = 0;
            this.dispX[i] = cDx;
            this.dispY[i] = cDy;
            this.rot[i] = cRot;
            this.vorticity[i] = cVort;
          }
          continue;
        }

        const fractureField = nMacro * 0.34 + nMeso * 0.28 + nMicro * 0.18 + nFine * 0.08;
        const softEdgeNoise =
          ((cellMass - 1.0) * 0.62 + fractureField * (0.28 + 0.42 * turbParam)) * (1.0 - hardness) * 0.46;
        let fractureHit = ptrActive && bMask + softEdgeNoise > 0.16 && bMask > 0.04 && inImage[i] !== 0;
        let swKickX = 0;
        let swKickY = 0;
        if (inImage[i] !== 0 && activeShockCount > 0) {
          for (let ai = 0; ai < activeShockCount; ai++) {
            const sw = this.shockwaves[activeShockIndices[ai]];
            if (sw.strength > 0.35 && sw.age >= 0 && sw.age < 0.22) {
              const sdx = hx - sw.normX * simW;
              const sdy = hy - sw.normY * simH;
              const dropD = Math.max(
                0,
                brushDist(sdx, sdy, radius * (0.95 + sw.age * 2.2), shapeIdx, hardness, crossProp, crossThick) +
                  brushWarp * turbParam * 0.24
              );
              const dropM = brushMask(dropD, hardness);
              if (dropM + softEdgeNoise > 0.18 && dropM > 0.05) {
                fractureHit = true;
                brushNormal(sdx, sdy, radius, shapeIdx, crossProp, crossThick, normScratch);
                swKickX += normScratch[0] * dropM * sw.strength;
                swKickY += normScratch[1] * dropM * sw.strength;
              }
            }
          }
        }

        let cWake = this.wake[i];
        let cDx = prevDx;
        let cDy = prevDy;
        let cRot = this.rot[i];
        let dropVx = this.slopeX[i] * 500;
        let dropVy = this.slopeY[i] * 500;
        let cEn = this.energy[i];

        if (cWake > 0.001 || fractureHit) {
          if (fractureHit) {
            if (cWake <= 0.28) {
              cWake = 1.0;
              const ft = Math.floor(t * 5);
              const hrX = hash22X(hx * 0.31 + ft, hy * 0.31 + 3.7);
              const hrY = hash22Y(hx * 0.31 + ft, hy * 0.31 + 3.7);
              let pkX = 0;
              let pkY = 0;
              if (ptrActive && bMask > 0.04) {
                brushNormal(dx, dy, radius, shapeIdx, crossProp, crossThick, normScratch);
                const pm = (75 + 130 * dispParam) * pressBoost * strCurve;
                pkX = normScratch[0] * pm + this.smoothedVelPxX * 0.24;
                pkY = normScratch[1] * pm + this.smoothedVelPxY * 0.24;
              }
              const sm = (105 + 145 * dispParam) * strCurve;
              const cm = (70 + turbParam * 140) * invMass;
              const rm = 48 + turbParam * 90;
              dropVx = clamp((pkX + swKickX * sm) * invMass + curlX * cm + hrX * rm, -760, 760);
              dropVy = clamp(
                (pkY + swKickY * sm) * invMass + curlY * cm + hrY * rm - 52 * pressBoost * invMass,
                -760,
                760
              );
            } else if (ptrActive && bMask > 0.06) {
              dropVx += (this.smoothedVelPxX * 0.32 + curlX * (115 + turbParam * 175)) * bMask * invMass * safeDt;
              dropVy += (this.smoothedVelPxY * 0.32 + curlY * (115 + turbParam * 175)) * bMask * invMass * safeDt;
              if (ptrDown && cWake < 0.82) cWake = 0.82;
            }
          }

          cWake = Math.max(0, cWake - safeDt / (2.9 + 0.55 * cellMass));

          if (cWake > 0.28) {
            const grav = 840 * (0.65 + 0.35 * waveSpeedParam) * (0.78 + 0.22 * cellMass);
            const airScale = (0.42 + dispParam * 0.72) * invMass;
            const airTx = (curlX * (140 + turbParam * 390) + subCurlX * (55 + turbParam * 145)) * airScale;
            const airTy = (curlY * (140 + turbParam * 390) + subCurlY * (55 + turbParam * 145)) * airScale;
            dropVx = clamp((dropVx + airTx * safeDt) * crumbleAirDrag, -1400, 1400);
            dropVy = clamp((dropVy + (grav + airTy) * safeDt) * crumbleAirDrag, -1400, 1400);
            cDx += dropVx * safeDt;
            cDy += dropVy * safeDt;

            let bounceFlash = 0;
            if (hy + cDy > crumbleFloorY) {
              cDy = crumbleFloorY - hy;
              if (dropVy > 0) {
                bounceFlash = clamp(dropVy / 480, 0, 0.44);
                dropVy = -dropVy * (0.38 + 0.14 * invMass);
                dropVx *= 0.76;
                if (Math.abs(dropVy) < 28) dropVy = 0;
              }
            } else if (hy + cDy < crumbleCeilY) {
              cDy = crumbleCeilY - hy;
              if (dropVy < 0) dropVy = -dropVy * 0.45;
            }

            if (hx + cDx < crumbleMinX) {
              cDx = crumbleMinX - hx;
              if (dropVx < 0) dropVx = -dropVx * 0.45;
            } else if (hx + cDx > crumbleMaxX) {
              cDx = crumbleMaxX - hx;
              if (dropVx > 0) dropVx = -dropVx * 0.45;
            }

            const spinSign = hash21(hx * 0.13, hy * 0.13) > 0.5 ? 1 : -1;
            const speed = Math.hypot(dropVx, dropVy);
            const speedFactor = clamp(speed / 220, 0.06, 1.4);
            cRot = clamp(
              cRot +
                (spinSign * (0.5 + turbParam * 0.9) * speedFactor * invMass + baseVort * 1.1 + nFine * turbParam * 0.35) *
                  safeDt,
              -0.55,
              0.55
            );

            const speedGlow = clamp(speed / 680, 0, 0.65);
            const breakFlash = smoothstep(0.84, 1.0, cWake) * 0.5;
            const targetEn = clamp(0.14 + speedGlow + breakFlash + bounceFlash, 0, 1.15);
            cEn = clamp(cEn + (targetEn - cEn) * Math.min(1, dt60 * 0.28), 0, 1.35);
          } else {
            const healT = clamp(1 - cWake / 0.28, 0, 1);
            const healRate = 1 - Math.pow(mix(0.86, 0.62, healT), dt60);
            cDx += (0 - cDx) * healRate;
            cDy += (0 - cDy) * healRate;
            const vDec = Math.pow(0.74, dt60);
            dropVx *= vDec;
            dropVy *= vDec;
            cRot += (0 - cRot) * healRate;
            const healGlow = Math.sin(healT * Math.PI) * 0.44;
            cEn = clamp(cEn + (healGlow - cEn) * Math.min(1, dt60 * 0.24), 0, 1.2);
            if (cWake <= 0.001) {
              cWake = 0;
              dropVx = 0;
              dropVy = 0;
            }
          }

          const prevSc = this.scale[i] < 0.5 ? 1.0 : this.scale[i];
          const targetSc = 1.0 + smoothstep(0.82, 1.0, cWake) * 0.05;
          hNext[i] = hC * Math.pow(0.84, dt60);
          vNext[i] = vPrev[i] * Math.pow(0.8, dt60);
          this.slopeX[i] = clamp(dropVx / 500, -3.6, 3.6);
          this.slopeY[i] = clamp(dropVy / 500, -3.6, 3.6);
          this.energy[i] = cEn;
          this.scale[i] = clamp(prevSc + (targetSc - prevSc) * scaleBlend, 0.94, 1.08);
          this.visHeight[i] = 0;
          this.wake[i] = cWake;
          this.dispX[i] = cDx;
          this.dispY[i] = cDy;
          this.rot[i] = cRot;
          this.vorticity[i] = baseVort * 0.5;
        } else {
          cDx *= crumbleRestDecay;
          cDy *= crumbleRestDecay;
          dropVx *= crumbleRestDecay;
          dropVy *= crumbleRestDecay;
          cRot *= crumbleRestDecay;
          cEn *= crumbleRestDecay;
          const cH = hC * crumbleRestDecay;
          const cV = vPrev[i] * crumbleRestDecay;
          const sxOut = clamp(dropVx / 500, -1.2, 1.2);
          const syOut = clamp(dropVy / 500, -1.2, 1.2);
          if (
            Math.hypot(cDx, cDy) < 0.015 &&
            Math.hypot(sxOut, syOut) < 0.001 &&
            Math.abs(cRot) < 0.001 &&
            cEn < 0.002 &&
            Math.abs(cH) < 0.0005
          ) {
            hNext[i] = 0;
            vNext[i] = 0;
            this.slopeX[i] = 0;
            this.slopeY[i] = 0;
            this.energy[i] = 0;
            this.scale[i] = 1.0;
            this.visHeight[i] = 0;
            this.wake[i] = 0;
            this.dispX[i] = 0;
            this.dispY[i] = 0;
            this.rot[i] = 0;
            this.vorticity[i] = 0;
          } else {
            hNext[i] = cH;
            vNext[i] = cV;
            this.slopeX[i] = sxOut;
            this.slopeY[i] = syOut;
            this.energy[i] = cEn;
            this.scale[i] = 1.0;
            this.visHeight[i] = 0;
            this.wake[i] = 0;
            this.dispX[i] = cDx;
            this.dispY[i] = cDy;
            this.rot[i] = cRot;
            this.vorticity[i] = 0;
          }
        }
        continue;
      }

      if (!reformActive) {
        // 1. Global 4-slot optical dispersion ring buffer (Hardness-coupled ringWidth & radius decay)
        for (let ai = 0; ai < activeShockCount; ai++) {
          const sw = this.shockwaves[activeShockIndices[ai]];
          const sdx = hx - sw.normX * simW;
          const sdy = hy - sw.normY * simH;

          if (sw.age < 0.14) {
            const dropD = Math.max(
              0,
              brushDist(sdx, sdy, radius * 0.55, shapeIdx, hardness, crossProp, crossThick) +
                brushWarp * turbParam * 0.22
            );
            const dropMask = brushMask(dropD, hardness);
            pdeForce += dropMask * (1 - sw.age / 0.14) * sw.strength * (isShockMode ? 0.3 : 0.24) * strCurve;
          }

          const waveR = minRingR + sw.age * ringSpeed;
          const radialDecay = Math.exp(-Math.pow(Math.max(waveR / maxTravel, 0.0001), 1.55) * 1.32);
          const timeDecay = Math.exp(-sw.age * (isShockMode ? 0.62 : 0.76));
          const fade = radialDecay * timeDecay * sw.strength;

          if (fade > 0.005) {
            const radialWarp = nMacro * 0.4 + nMeso * 0.32 + nMicro * 0.19 + nFine * 0.09;
            const ringWarpPx =
              (radialWarp * turbParam * (isShockMode ? 0.76 : 0.58) +
                (isShockMode ? (curlX * 0.24 + nFine * 0.16) * turbParam : nFine * turbParam * 0.1)) *
              bandPx;
            const sdPx = ringSignedDistPx(sdx, sdy, waveR, shapeIdx, crossProp, crossThick) + ringWarpPx;
            const ringOff = sdPx / bandPx;

            if (Math.abs(ringOff) < 3.4) {
              const ringGauss = Math.exp(-(ringOff * ringOff));
              const ringCrisp = 1 - smoothstep(0.32, 1.02, Math.abs(ringOff));
              const ringEnv = mix(ringGauss, ringCrisp, hardness * 0.78);
              const amp = ringEnv * fade;
              const clampedOff = clamp(ringOff, -2.6, 2.6);
              const ringWave = Math.cos(clampedOff * 1.55) * amp;
              brushNormal(sdx, sdy, waveR, shapeIdx, crossProp, crossThick, normScratch);
              const dWave =
                (-1.55 * Math.sin(clampedOff * 1.55) -
                  2.0 * clampedOff * Math.cos(clampedOff * 1.55)) *
                amp;
              const massMul = 0.78 + 0.22 * invMass;

              if (isShockMode) {
                let secWave = 0;
                let secEnv = 0;
                if (waveR > bandPx * 2.1) {
                  const secBand = Math.max(bandPx * 0.76, cellPx * 1.25);
                  const secOff = (sdPx + bandPx * (1.75 + (nMeso * 0.14 + nMicro * 0.1) * turbParam)) / secBand;
                  if (Math.abs(secOff) < 2.6) {
                    secEnv = Math.exp(-(secOff * secOff)) * fade * 0.42;
                    secWave = -Math.cos(clamp(secOff, -2.4, 2.4) * 1.85) * secEnv;
                  }
                }
                const totalWave = ringWave + secWave;
                const totalAmp = amp + secEnv * 0.65;
                const sMag = clamp((dWave * 0.5 + amp * 0.38 - secWave * 0.28) * strCurve, -1.25, 1.25);
                const blastPush = clamp((amp * 1.32 + totalWave * 0.82) * strCurve * massMul, -2.1, 2.3);
                const shockCScale = totalAmp * strCurve * massMul;
                const shockCx = curlX * (0.48 + turbParam * 0.85) + subCurlX * (turbParam * 0.3);
                const shockCy = curlY * (0.48 + turbParam * 0.85) + subCurlY * (turbParam * 0.3);
                pdeForce += totalWave * 0.088 * strCurve;
                overlayH += (amp * 0.42 + totalWave * 0.34) * strCurve;
                overlaySlopeX += normScratch[0] * sMag;
                overlaySlopeY += normScratch[1] * sMag;
                overlayEnergy += (amp * 0.88 + secEnv * 0.44) * (0.58 + 0.42 * strCurve);
                nextWake = clamp(nextWake + amp * dt60 * 0.22 * strCurve, 0, 1);
                modeFlowX += normScratch[0] * blastPush + shockCx * shockCScale;
                modeFlowY += normScratch[1] * blastPush + shockCy * shockCScale;
                modeVort += (baseVort * 0.88 + totalWave * 0.42 + (nMicro * 0.18 + nFine * 0.12) * turbParam) * totalAmp;
                const sb = amp * 0.16 * Math.min(strCurve, 1.25);
                if (sb > blastScaleBoost) blastScaleBoost = sb;
              } else {
                const sMag = clamp(dWave * 0.38 * strCurve, -0.95, 0.95);
                const fMag = clamp(ringWave * 0.88 * strCurve * massMul, -1.25, 1.25);
                const ringCScale = amp * strCurve * massMul;
                const ringCx = curlX * (0.34 + turbParam * 0.56) + subCurlX * (turbParam * 0.2);
                const ringCy = curlY * (0.34 + turbParam * 0.56) + subCurlY * (turbParam * 0.2);
                pdeForce += ringWave * 0.062 * strCurve;
                overlayH += ringWave * 0.38 * strCurve;
                overlaySlopeX += normScratch[0] * sMag;
                overlaySlopeY += normScratch[1] * sMag;
                overlayEnergy += amp * 0.68 * (0.52 + 0.48 * strCurve);
                modeFlowX += normScratch[0] * fMag + ringCx * ringCScale;
                modeFlowY += normScratch[1] * fMag + ringCy * ringCScale;
                modeVort += (baseVort * 0.58 + nMicro * turbParam * 0.16) * amp;
              }
            }
          }
        }

        // 2. Mode-specific refined optical, Navier-Stokes & kinetic behaviors (W-01 .. W-15)
        if (modeIdx === 0) {
          // W-01 WATER RIPPLE
          if (ptrActive && bMask > 0.001) {
            brushNormal(dx, dy, radius, shapeIdx, crossProp, crossThick, normScratch);
            const moveDrive = clamp(ptrSpeed / 280, 0, 1.85);
            const hoverBreath =
              (Math.sin(t * 3.1 * waveSpeedParam + nMacro * 2.2 + nMeso * 1.4) * 0.65 +
                Math.sin(t * 5.7 * waveSpeedParam + nMicro * 3.1 + nFine * 1.8) * 0.35) *
              (ptrDown ? 0.2 : 0.09);
            pdeForce += (-moveDrive * 0.32 * pressBoost + hoverBreath) * bMask * strCurve;
            overlayEnergy += bMask * (0.14 + 0.28 * moveDrive) * pressBoost * strCurve;

            const massMul = 0.78 + 0.22 * invMass;
            const phaseWarp = (nMacro * 0.46 + nMeso * 0.32 + nMicro * 0.16 + nFine * 0.06) * turbParam * 2.5;
            const waveArg = dBrush * 4.6 - t * 4.0 * waveSpeedParam + phaseWarp;
            const radMul = Math.sin(waveArg) * (0.38 + 0.34 * moveDrive);
            const carryMul = 0.54 * moveDrive;
            const eddyBase = 0.55 + 0.45 * moveDrive;
            const eddyX = (curlX * (0.44 + 0.64 * turbParam) + subCurlX * (0.18 * turbParam)) * eddyBase;
            const eddyY = (curlY * (0.44 + 0.64 * turbParam) + subCurlY * (0.18 * turbParam)) * eddyBase;
            const fScale = bMask * pressBoost * strCurve * 0.8 * massMul;
            modeFlowX += (normScratch[0] * radMul + strokeDirX * carryMul + eddyX) * fScale;
            modeFlowY += (normScratch[1] * radMul + strokeDirY * carryMul + eddyY) * fScale;

            const slMul = Math.cos(waveArg) * 0.24;
            const slScale = bMask * pressBoost * strCurve;
            overlaySlopeX += (normScratch[0] * slMul + strokeDirX * (0.18 * moveDrive)) * slScale;
            overlaySlopeY += (normScratch[1] * slMul + strokeDirY * (0.18 * moveDrive)) * slScale;
            modeVort += baseVort * bMask * (0.52 + 0.5 * moveDrive) * pressBoost;
          }
        } else if (modeIdx === 1) {
          // W-02 RADIAL TIDE
          if (ptrActive) {
            const wideR = radius * 1.95;
            const sdNorm = ringSignedDistPx(dx, dy, radius, shapeIdx, crossProp, crossThick) / radius;
            const tideWarp = (nMacro * 0.44 + nMeso * 0.34 + nMicro * 0.16 + nFine * 0.06) * turbParam * 0.18;
            const dWide = Math.max(0, (1 + sdNorm) * (radius / wideR) + tideWarp);
            const env =
              Math.exp(-(dWide * dWide) * mix(1.42, 1.05, hardness)) *
              (1 - smoothstep(1.35, 2.05, dWide));
            if (env > 0.004) {
              brushNormal(dx, dy, radius, shapeIdx, crossProp, crossThick, normScratch);
              const phase =
                dWide * 11.5 - t * 3.6 * waveSpeedParam + (nMeso * 0.42 + nMicro * 0.28 + nFine * 0.12) * turbParam * 1.1;
              const crestArg = Math.abs(Math.sin(phase * 0.5)) / Math.max(ringWidth * 1.65, 0.075);
              const crestSharp = Math.exp(-(crestArg * crestArg)) * env;
              const tideWave = Math.sin(phase) * env;
              const tideDeriv = Math.cos(phase) * env * mix(0.7, 1.35, hardness);

              pdeForce += tideWave * 0.08 * strCurve * pressBoost;
              overlayH += (tideWave * 0.24 + crestSharp * 0.28) * strCurve * pressBoost;
              overlaySlopeX += normScratch[0] * tideDeriv * 0.36 * strCurve * pressBoost;
              overlaySlopeY += normScratch[1] * tideDeriv * 0.36 * strCurve * pressBoost;
              overlayEnergy += (crestSharp * 0.78 + bMask * 0.18) * strCurve * pressBoost;
              const massMul = 0.84 + 0.16 * invMass;
              const tCx = (curlX * (0.28 + turbParam * 0.5) + subCurlX * (turbParam * 0.2)) * env;
              const tCy = (curlY * (0.28 + turbParam * 0.5) + subCurlY * (turbParam * 0.2)) * env;
              modeFlowX += (normScratch[0] * tideDeriv * 0.74 + tCx) * strCurve * pressBoost * massMul;
              modeFlowY += (normScratch[1] * tideDeriv * 0.74 + tCy) * strCurve * pressBoost * massMul;
              modeVort += (tideWave * 0.45 + baseVort * 0.5) * env * pressBoost;
            }
          }
        } else if (modeIdx === 2) {
          // W-03 SILK WAKE (coupled to live WebGL2 FBO Navier-Stokes solver + sub-grid multi-scale curl!)
          this.fluidSolver.sampleField(
            clamp((hx + prevDx * 0.5) / simW, 0, 1),
            clamp((hy + prevDy * 0.5) / simH, 0, 1),
            fluidScratch
          );
          const fVx = fluidScratch[0] * gridToPxX;
          const fVy = fluidScratch[1] * gridToPxY;
          const fSpd = Math.hypot(fVx, fVy);
          const fDye = fluidScratch[2];
          const fCurl = fluidScratch[3];

          if (fSpd > 0.8 || fDye > 0.006) {
            const invSpd = 1 / Math.max(fSpd, 1);
            const speedGain = clamp(fSpd / 145, 0, 1.8);
            overlayH += (fDye * 0.28 + fCurl * 0.03) * strCurve;
            overlaySlopeX += (fVx * invSpd * speedGain * 0.38 + curlX * fDye * 0.14) * strCurve;
            overlaySlopeY += (fVy * invSpd * speedGain * 0.38 + curlY * fDye * 0.14) * strCurve;
            overlayEnergy += clamp(fDye * 0.62 + speedGain * 0.38, 0, 1.25);
            const flowDiv = Math.max(cellPx * 18, 32);
            const fGain = (0.95 + 0.35 * strCurve) / flowDiv;
            const silkSub = fDye * turbParam * 0.26 * strCurve;
            modeFlowX += fVx * fGain + subCurlX * silkSub;
            modeFlowY += fVy * fGain + subCurlY * silkSub;
            modeVort += fCurl * 0.18 + baseVort * fDye * turbParam * 0.24;
          }
          if (ptrActive && bMask > 0.002) {
            const speedNorm = clamp(ptrSpeed / 320, 0, 2.0);
            const along = dx * velDirX + dy * velDirY;
            const bowWave = -Math.sin(clamp(along / Math.max(radius * 0.45, 12), -Math.PI, Math.PI)) * bMask;
            pdeForce += bowWave * (0.12 + 0.18 * speedNorm) * strCurve * pressBoost;
            nextWake = clamp(
              nextWake + bMask * (0.14 + 0.34 * speedNorm) * pressBoost * dt60 * 0.26 * strCurve,
              0,
              1
            );
          }
        } else if (modeIdx === 3) {
          // W-04 LIGHT SWEEP: cathedral diffraction slit + macro/meso atmospheric haze + micro/fine dust-mote shimmer
          const slitWarp = (nMacro * 0.45 + nMeso * 0.33 + nMicro * 0.16 + nFine * 0.06) * turbParam * slitW * 0.38;
          const dBeam = hx * beamAxisX + hy * beamAxisY - beamCenter + slitWarp;
          const bDistNorm = Math.abs(dBeam) / slitW;
          const slitCore = Math.exp(-(bDistNorm * bDistNorm) * mix(1.35, 2.8, hardness));
          const wakeFall =
            Math.exp(-Math.max(-dBeam, 0) / Math.max(slitW * 3.8, 16)) *
            smoothstep(slitW * 0.5, -slitW * 0.3, dBeam);
          const diffraction =
            Math.cos(clamp(dBeam / Math.max(slitW * 0.65, 2), -3.2, 3.2) * 2.2) *
            Math.exp(-(bDistNorm * bDistNorm) * 0.45);
          const atmHaze = clamp(0.58 + 0.26 * nMacro + 0.16 * nMeso, 0.25, 1.15);
          const dustMote =
            Math.pow(clamp(0.5 + 0.5 * (nMicro * 0.45 + nFine * 0.55), 0.0001, 1), 3.6) * (0.2 + 0.45 * turbParam);
          const beamEnv = clamp(
            slitCore * (0.94 + dustMote * 0.45) + wakeFall * 0.3 * atmHaze + (slitCore + wakeFall) * dustMote * 0.26,
            0,
            1.22
          );

          let crossEnv = 0;
          let dCross = 0;
          if (showCrossBeam) {
            const crossWarp = (nMacro * 0.38 - nMeso * 0.34 + nMicro * 0.2 - nFine * 0.08) * turbParam * slitW * 0.38;
            dCross = hx * crossAxisX + hy * crossAxisY - crossCenter + crossWarp;
            const cDistNorm = Math.abs(dCross) / slitW;
            crossEnv = Math.exp(-(cDistNorm * cDistNorm) * mix(1.35, 2.8, hardness)) * (ptrDown ? 0.88 : 0.58);
          }

          const totalBeam = Math.max(beamEnv, crossEnv);
          if (totalBeam > 0.003) {
            pdeForce += diffraction * slitCore * 0.09 * strCurve;
            const contourBoost = 1 + clamp(edgeMag[i], 0, 1.2) * 0.85;
            overlayH += (totalBeam * 0.36 + diffraction * 0.14) * strCurve;
            const bs = -clamp(dBeam / slitW, -2.2, 2.2) * slitCore * 0.38 * strCurve;
            overlaySlopeX += beamAxisX * bs;
            overlaySlopeY += beamAxisY * bs;
            const curlB = totalBeam * (0.22 + turbParam * 0.44) * strCurve;
            modeFlowX += beamAxisX * bs * 2.4 + curlX * curlB;
            modeFlowY += beamAxisY * bs * 2.4 + curlY * curlB;
            if (crossEnv > 0.005) {
              const cs = -clamp(dCross / slitW, -2.2, 2.2) * crossEnv * 0.32 * strCurve;
              overlaySlopeX += crossAxisX * cs;
              overlaySlopeY += crossAxisY * cs;
              modeFlowX += crossAxisX * cs * 2.1;
              modeFlowY += crossAxisY * cs * 2.1;
            }
            overlayEnergy +=
              (slitCore * 0.72 + wakeFall * 0.24 + crossEnv * 0.62 + dustMote * (slitCore + wakeFall * 0.6) * 0.25) *
              contourBoost *
              strCurve;
            nextWake = Math.max(nextWake, slitCore * 0.28 * strCurve);
            modeVort += (diffraction * 0.42 + baseVort * 0.38) * totalBeam;
          }
        } else if (modeIdx === 4) {
          // W-05 HARMONIC: golden-ratio cymatic nodal filaments with distinct multi-scale channel warps
          const dAx = hx - srcAX;
          const dAy = hy - srcAY;
          const dBx = hx - srcBX;
          const dBy = hy - srcBY;
          const wlB = harmWaveLen * 1.618;
          const warpA = nMacro * 0.44 + nMeso * 0.3 - nMicro * 0.18 + nFine * 0.08;
          const warpB = -nMacro * 0.28 + nMeso * 0.4 + nMicro * 0.22 - nFine * 0.1;
          const dA =
            ringSignedDistPx(dAx, dAy, harmWaveLen, shapeIdx, crossProp, crossThick) / harmWaveLen +
            1 +
            warpA * (0.24 + turbParam * 0.44);
          const dB =
            ringSignedDistPx(dBx, dBy, wlB, shapeIdx, crossProp, crossThick) / wlB +
            1 +
            warpB * (0.24 + turbParam * 0.44);
          brushNormal(dAx, dAy, harmWaveLen, shapeIdx, crossProp, crossThick, normScratchA);
          brushNormal(dBx, dBy, wlB, shapeIdx, crossProp, crossThick, normScratchB);

          const focalEnv = Math.max(
            Math.exp(-Math.hypot(dAx, dAy) / harmFocalA),
            Math.exp(-Math.hypot(dBx, dBy) / harmFocalB)
          );
          const phA = dA * TAU - t * 2.2 * waveSpeedParam;
          const phB = dB * TAU - t * 1.618 * 1.36 * waveSpeedParam + 1.13;
          const interference = (Math.sin(phA) * 0.56 + Math.sin(phB) * 0.44) * focalEnv;
          const nodal =
            Math.pow(Math.max(1 - clamp(Math.abs(interference) * 1.4, 0, 1), 0.0001), harmNodalExp) *
            focalEnv *
            (0.92 + 0.16 * nFine * turbParam);
          const crest = smoothstep(0.18, 0.88, Math.abs(interference)) * 0.45 + nodal * 0.65;
          const cA = Math.cos(phA) * 0.56;
          const cB = Math.cos(phB) * 0.44;
          const gIntX = (normScratchA[0] * cA + normScratchB[0] * cB) * focalEnv * 0.28;
          const gIntY = (normScratchA[1] * cA + normScratchB[1] * cB) * focalEnv * 0.28;
          const ptrBoost = ptrActive ? bMask * 0.26 * pressBoost : 0;

          if (ptrActive && bMask > 0.001) {
            pdeForce += interference * bMask * 0.1 * strCurve * pressBoost;
          }
          overlayH += interference * 0.34 * strCurve;
          overlaySlopeX += gIntX * strCurve;
          overlaySlopeY += gIntY * strCurve;
          overlayEnergy += (crest * 0.58 + ptrBoost) * strCurve;
          const curlH = crest * (0.24 + turbParam * 0.44);
          modeFlowX += (gIntX * 2.4 + curlX * curlH) * strCurve;
          modeFlowY += (gIntY * 2.4 + curlY * curlH) * strCurve;
          modeVort += (interference * 0.55 + baseVort * 0.4) * crest;
        } else if (modeIdx === 5) {
          // W-06 CAUSTIC DRIFT: 4 recursively cross-warped refractive ridge scales (macro beams + meso web + micro intersections + fine glints)
          const cMul = 0.34 + turbParam * 0.58;
          const cPx = hx * causticScale + curlX * cMul + mnGradX * (0.14 * turbParam);
          const cPy = hy * causticScale + curlY * cMul + mnGradY * (0.14 * turbParam);
          evalMultiNoise(cPx, cPy, causticSpeed, modeMnScratch);

          const rMacro = 1 - clamp(Math.abs(modeMnScratch.macro + nMacro * 0.16) * 1.45, 0, 1);
          const rMeso = 1 - clamp(Math.abs(modeMnScratch.meso + modeMnScratch.macro * 0.24) * 1.65, 0, 1);
          const rMicro = 1 - clamp(Math.abs(modeMnScratch.micro - modeMnScratch.meso * 0.22 + nMicro * 0.14) * 1.78, 0, 1);
          const rFine = 1 - clamp(Math.abs(modeMnScratch.fine + modeMnScratch.micro * 0.2) * 1.9, 0, 1);

          const filMacro = Math.pow(Math.max(rMacro, 0.0001), causticExp * 0.78);
          const filMeso = Math.pow(Math.max(rMeso, 0.0001), causticExp);
          const filMicro = Math.pow(Math.max(rMicro, 0.0001), causticExp * 1.12);
          const filFine = Math.pow(Math.max(rFine, 0.0001), causticExp * 1.24);

          const lensWeb = filMacro * 0.42 + filMeso * 0.54 + filMicro * 0.34 + filFine * 0.18;
          const caustNodes = filMacro * filMeso * 0.55 + filMeso * filMicro * 0.65 + filMicro * filFine * 0.58;
          const filaments = clamp(lensWeb + caustNodes, 0, 1.42);

          const ptrFocus = ptrActive ? bMask * (ptrDown ? 0.92 : 0.55) : 0;
          const gradGain = 0.42 + filaments * 0.95;
          const cGradX = (modeMnScratch.gx * 0.32 + modeMnScratch.cx * 0.2 + curlX * 0.16) * gradGain;
          const cGradY = (modeMnScratch.gy * 0.32 + modeMnScratch.cy * 0.2 + curlY * 0.16) * gradGain;

          overlayH += (modeMnScratch.val * 0.22 + filaments * 0.38) * (0.65 + ptrFocus * 0.55) * strCurve;
          overlaySlopeX += cGradX * (0.72 + ptrFocus * 0.78) * strCurve;
          overlaySlopeY += cGradY * (0.72 + ptrFocus * 0.78) * strCurve;
          overlayEnergy += (filaments * 0.68 + ptrFocus * (0.24 + filaments * 0.48)) * strCurve;
          const curlC = (0.22 + turbParam * 0.45) * (0.35 + filaments * 0.85 + ptrFocus * 0.4);
          modeFlowX += (cGradX * (2.6 + ptrFocus * 1.6) + (curlX * 0.55 + modeMnScratch.cx * 0.45) * curlC) * strCurve;
          modeFlowY += (cGradY * (2.6 + ptrFocus * 1.6) + (curlY * 0.55 + modeMnScratch.cy * 0.45) * curlC) * strCurve;
          modeVort += (modeMnScratch.vort * 0.58 + baseVort * 0.42) * (0.4 + filaments * 0.6);

          if (ptrActive && bMask > 0.001) {
            const moveDrive = clamp(ptrSpeed / 360, 0, 1.45);
            pdeForce += (-moveDrive * 0.2 + filaments * 0.1) * bMask * strCurve;
          }
        } else if (modeIdx === 6) {
          // W-07 INCENSE PLUME: buoyant Navier-Stokes smoke + 4-scale rising smoke cascade (billow + whorl + wisps + fine grain)
          this.fluidSolver.sampleField(
            clamp((hx + prevDx * 0.6) / simW, 0, 1),
            clamp((hy + prevDy * 0.6) / simH, 0, 1),
            fluidScratch
          );
          const fVx = fluidScratch[0] * gridToPxX;
          const fVy = fluidScratch[1] * gridToPxY;
          const fSpd = Math.hypot(fVx, fVy);
          const fDye = fluidScratch[2];
          const fCurl = fluidScratch[3];

          if (fDye > 0.004 || fSpd > 1.2) {
            evalMultiNoise(
              hx * (8.2 / simMin) + prevDx * 0.02,
              hy * (8.2 / simMin) + prevDy * 0.02 + t * 0.62 * waveSpeedParam,
              t * 0.36 * waveSpeedParam,
              modeMnScratch
            );
            const billow = clamp(0.58 + 0.42 * modeMnScratch.macro, 0, 1);
            const whorl = clamp(0.55 + 0.5 * modeMnScratch.meso, 0, 1);
            const wispT = Math.pow(clamp(1 - Math.abs(modeMnScratch.micro) * 1.35, 0.0001, 1), 1.65);
            const grain = clamp(0.52 + 0.48 * modeMnScratch.fine, 0, 1);

            const smokeMod = 0.48 + 0.52 * clamp(billow * 0.42 + whorl * 0.32 + wispT * 0.24 + grain * 0.14, 0, 1.25);
            const smokeInt = clamp(fDye * smokeMod, 0, 1.48);
            const invSpd = 1 / Math.max(fSpd, 1);
            const velScale = clamp(fSpd / 130, 0, 1.6);
            const mixCx = curlX * 0.45 + modeMnScratch.cx * 0.55;
            const mixCy = curlY * 0.45 + modeMnScratch.cy * 0.55;

            pdeForce += modeMnScratch.val * smokeInt * 0.065 * strCurve;
            overlayH += (smokeInt * 0.36 + (modeMnScratch.meso * 0.12 + wispT * 0.14) * smokeInt) * strCurve;
            overlaySlopeX += (fVx * invSpd * velScale * 0.34 + mixCx * smokeInt * 0.19) * strCurve;
            overlaySlopeY += (fVy * invSpd * velScale * 0.34 + mixCy * smokeInt * 0.19) * strCurve;
            overlayEnergy +=
              (smokeInt * 0.72 + Math.abs(fCurl) * 0.04 * smokeInt + wispT * fDye * 0.14) * (0.65 + 0.35 * strCurve);
            const fGain = (0.85 + 0.4 * strCurve) / Math.max(cellPx * 15, 28);
            const curlInc = smokeInt * (0.28 + turbParam * 0.52);
            modeFlowX += fVx * fGain + mixCx * curlInc;
            modeFlowY += fVy * fGain + mixCy * curlInc;
            modeVort += fCurl * 0.22 + (modeMnScratch.vort * 0.62 + baseVort * 0.38) * smokeInt * 0.48;
          }
        } else if (modeIdx === 7) {
          // W-08 NAVIER: real WebGL2 FBO Incompressible Navier-Stokes velocity, vorticity & sub-grid multi-scale curl!
          this.fluidSolver.sampleField(
            clamp((hx + prevDx * 0.65) / simW, 0, 1),
            clamp((hy + prevDy * 0.65) / simH, 0, 1),
            fluidScratch
          );
          const fVx = fluidScratch[0] * gridToPxX;
          const fVy = fluidScratch[1] * gridToPxY;
          const fSpd = Math.hypot(fVx, fVy);
          const fDye = fluidScratch[2];
          const fCurl = fluidScratch[3];

          if (fSpd > 0.8 || fDye > 0.004 || Math.abs(fCurl) > 0.05) {
            const invSpd = 1 / Math.max(fSpd, 1);
            const dirX = fVx * invSpd;
            const dirY = fVy * invSpd;
            const speedNorm = clamp(fSpd / 140, 0, 1.85);
            const curlSheen = clamp(Math.abs(fCurl) * 0.12, 0, 1);
            const curlSlip = clamp(fCurl * 0.06, -0.45, 0.45);
            const massMul = 0.82 + 0.18 * invMass;
            const navActive = smoothstep(0.05, 0.75, speedNorm + fDye);

            pdeForce += clamp(fCurl * 0.025, -0.18, 0.18) * strCurve;
            overlayH += (fDye * 0.36 + fCurl * 0.045) * (0.65 + 0.35 * strCurve);
            overlaySlopeX += dirX * speedNorm * 0.46 - dirY * curlSlip;
            overlaySlopeY += dirY * speedNorm * 0.46 + dirX * curlSlip;
            overlayEnergy += clamp(fDye * 0.64 + speedNorm * 0.42 + curlSheen * 0.34, 0, 1.38);
            const fGain = (0.9 + 0.45 * strCurve) / Math.max(cellPx * 13.5, 24);
            const navSub = navActive * turbParam * 0.42 * strCurve;
            modeFlowX += (fVx * fGain + subCurlX * navSub) * massMul;
            modeFlowY += (fVy * fGain + subCurlY * navSub) * massMul;
            modeVort += fCurl * 0.26 + baseVort * navActive * turbParam * 0.34;
          }
        } else if (modeIdx === 8) {
          // W-09 AURORA VEIL: 4 anisotropic cross-warped curtain scales (macro sheet + meso ribbons + micro striations + fine shimmer)
          const cosA = 0.96;
          const sinA = 0.28;
          const rx = hx * cosA + hy * sinA;
          const ry = -hx * sinA + hy * cosA;
          const aurWarp = 0.65 + turbParam * 0.75;
          const aurX = rx * auroraScaleX + (nMacro * 0.38 + nMeso * 0.18) * aurWarp - auroraTime * 0.32;
          const aurY = ry * auroraScaleY + nMacro * 0.14 * aurWarp + auroraTime * 0.21;
          evalMultiNoise(aurX, aurY, auroraTime, modeMnScratch);

          const rSheet = 1 - clamp(Math.abs(modeMnScratch.macro) * 1.38, 0, 1);
          const rRibbon = 1 - clamp(Math.abs(modeMnScratch.meso + modeMnScratch.macro * 0.28) * 1.58, 0, 1);
          const rStria = 1 - clamp(Math.abs(modeMnScratch.micro + nMicro * 0.24) * 1.72, 0, 1);
          const rShimmer = 1 - clamp(Math.abs(modeMnScratch.fine - nFine * 0.26) * 1.85, 0, 1);

          const foldSheet = Math.pow(Math.max(rSheet, 0.0001), auroraExp * 0.72);
          const foldRibbon = Math.pow(Math.max(rRibbon, 0.0001), auroraExp);
          const foldStria = Math.pow(Math.max(rStria, 0.0001), auroraExp * 1.08 + 0.3);
          const foldShimmer = Math.pow(Math.max(rShimmer, 0.0001), auroraExp * 1.18 + 0.5);

          const normY = clamp(hy / simH, 0, 1);
          const veilPhase = clamp(normY * Math.PI + modeMnScratch.macro * 0.32 + modeMnScratch.meso * 0.16, 0.01, Math.PI - 0.01);
          const veilEnv = 0.26 + 0.74 * Math.pow(Math.max(Math.sin(veilPhase), 0.0001), 0.9);
          const ptrPart = ptrActive ? bMask * pressBoost : 0;
          const curtainStack =
            foldSheet * 0.38 +
            foldRibbon * 0.52 +
            foldStria * (0.28 + 0.38 * foldRibbon) +
            foldShimmer * (0.14 + 0.32 * foldStria);
          const ribbon = clamp(curtainStack * veilEnv + ptrPart * 0.32, 0, 1.45);

          if (ptrActive && bMask > 0.001) {
            pdeForce += modeMnScratch.val * bMask * 0.11 * strCurve * pressBoost;
          }
          overlayH += (modeMnScratch.val * 0.28 + ribbon * 0.24) * strCurve;
          overlaySlopeX += (cosA * modeMnScratch.gx * 0.24 + sinA * (ribbon * 0.26 + modeMnScratch.gy * 0.08)) * strCurve;
          overlaySlopeY += (sinA * modeMnScratch.gx * 0.24 - cosA * (ribbon * 0.26 + modeMnScratch.gy * 0.08)) * strCurve;
          overlayEnergy += ribbon * 0.68 * strCurve;
          const curlA = (0.32 + turbParam * 0.56) * ribbon;
          modeFlowX += (sinA * ribbon * 0.95 + cosA * modeMnScratch.gx * 0.48 + (curlX * 0.6 + modeMnScratch.cx * 0.4) * curlA) * strCurve;
          modeFlowY += (-cosA * ribbon * 0.95 + sinA * modeMnScratch.gx * 0.48 + (curlY * 0.6 + modeMnScratch.cy * 0.4) * curlA) * strCurve;
          modeVort += (modeMnScratch.vort * 0.68 + baseVort * 0.32) * veilEnv;
        } else if (modeIdx === 9) {
          // W-10 RAIN DROPS: 4 Golden-Angle rotated irrational-scale droplet layers (1.39x, 1.00x, 0.69x, 0.43x) + multi-scale patter
          evalRainLayer(
            hx, hy, rainTilePx, 0.9205049, 0.3907311, 0.13, 0.29, rainTime,
            nMacro, nMeso, nMicro, nFine, turbParam, hardness, shapeIdx, crossProp, crossThick, normScratch, rainScratch1
          );
          evalRainLayer(
            hx, hy, rainTilePx * 0.69, -0.3255682, 0.9455186, 4.71, 2.37, rainTime * 1.23 + 3.1,
            nMacro, nMeso, nMicro, nFine, turbParam, hardness, shapeIdx, crossProp, crossThick, normScratch, rainScratch2
          );
          evalRainLayer(
            hx, hy, rainTilePx * 1.39, -0.9743701, 0.2249511, -3.19, 6.41, rainTime * 0.81 + 7.9,
            nMacro, nMeso, nMicro, nFine, turbParam, hardness, shapeIdx, crossProp, crossThick, normScratch, rainScratch3
          );
          evalRainLayer(
            hx, hy, rainTileFinePx, -0.4848096, -0.8746197, 8.53, -4.91, rainTime * 1.61 + 11.7,
            nMacro, nMeso, nMicro, nFine, turbParam, hardness, shapeIdx, crossProp, crossThick, normScratch, rainScratch4
          );

          const ptrFocus = ptrActive ? bMask * pressBoost : 0;
          const rainGain = (0.56 + ptrFocus * 0.84) * strCurve;
          const rainWave = (rainScratch1[0] + rainScratch2[0] * 0.74 + rainScratch3[0] * 0.86 + rainScratch4[0] * 0.54) * rainGain;
          const rainEnv = (rainScratch1[1] + rainScratch2[1] * 0.74 + rainScratch3[1] * 0.86 + rainScratch4[1] * 0.54) * rainGain;
          const rainNx = (rainScratch1[2] + rainScratch2[2] * 0.74 + rainScratch3[2] * 0.86 + rainScratch4[2] * 0.54) * rainGain;
          const rainNy = (rainScratch1[3] + rainScratch2[3] * 0.74 + rainScratch3[3] * 0.86 + rainScratch4[3] * 0.54) * rainGain;

          if (rainEnv > 0.002) {
            pdeForce += rainWave * 0.11 * strCurve;
            overlayH += rainWave * 0.38;
            overlaySlopeX += rainNx * 0.42;
            overlaySlopeY += rainNy * 0.42;
            overlayEnergy += rainEnv * 0.68;
            const curlR = rainEnv * (0.24 + turbParam * 0.46);
            modeFlowX += rainNx * 1.18 + curlX * curlR;
            modeFlowY += rainNy * 1.18 + 0.22 * rainEnv + curlY * curlR;
            modeVort += (rainWave * 0.5 + baseVort * 0.42) * rainEnv;
          }
          if (ptrActive && bMask > 0.001) {
            const pMeso = Math.sin(t * 4.3 * waveSpeedParam + nMeso * 4.2 + nMacro * 1.9) * 0.44;
            const pMicro = Math.sin(t * 7.9 * waveSpeedParam + nMicro * 5.1 - nMeso * 2.3) * 0.36;
            const pFine = Math.sin(t * 13.7 * waveSpeedParam + nFine * 6.4 + nMicro * 2.7) * 0.2;
            const patter = (pMeso + pMicro + pFine) * bMask;
            pdeForce += patter * 0.12 * strCurve * pressBoost;
            overlayEnergy += bMask * 0.18 * pressBoost * strCurve;
          }
        } else if (modeIdx === 10) {
          // W-11 INK BLOOM: Navier-Stokes diffusion + 4-scale capillary cascade (blotch + tendrils + micro fingers + paper-tooth grain)
          this.fluidSolver.sampleField(
            clamp((hx + prevDx * 0.6) / simW, 0, 1),
            clamp((hy + prevDy * 0.6) / simH, 0, 1),
            fluidScratch
          );
          const fVx = fluidScratch[0] * gridToPxX;
          const fVy = fluidScratch[1] * gridToPxY;
          const fSpd = Math.hypot(fVx, fVy);
          const fDye = fluidScratch[2];
          const fCurl = fluidScratch[3];

          if (fDye > 0.004 || fSpd > 1.0) {
            const inkAdv = 0.025 / Math.max(cellPx, 1);
            evalMultiNoise(
              hx * (8.5 / simMin) + prevDx * inkAdv,
              hy * (8.5 / simMin) + prevDy * inkAdv,
              t * 0.3 * waveSpeedParam,
              modeMnScratch
            );
            const blotchEnv = clamp(0.56 + 0.44 * modeMnScratch.macro, 0, 1);
            const mesoTendril = Math.pow(clamp(0.54 + 0.54 * modeMnScratch.meso, 0.0001, 1), mix(1.25, 2.2, hardness));
            const microFinger = Math.pow(clamp(0.52 + 0.56 * modeMnScratch.micro, 0.0001, 1), mix(1.45, 2.6, hardness));
            const paperGrain = clamp(0.5 + 0.5 * (modeMnScratch.fine * 0.7 + nFine * 0.3), 0, 1);

            const capillary = blotchEnv * (0.42 + 0.42 * mesoTendril + 0.24 * microFinger) * (0.82 + 0.36 * paperGrain);
            const massMul = 0.78 + 0.22 * invMass;
            const bloomInt = clamp(fDye * (0.48 + 0.74 * capillary), 0, 1.45);
            const invSpd = 1 / Math.max(fSpd, 1);
            const fr = (fDye - (0.34 + modeMnScratch.meso * 0.07 + modeMnScratch.micro * 0.04)) * 4.4;
            const frontRidge = Math.exp(-(fr * fr)) * smoothstep(0.02, 0.25, fDye) * (0.72 + 0.52 * microFinger);

            pdeForce += (frontRidge * 0.12 + modeMnScratch.val * bloomInt * 0.06) * strCurve;
            overlayH += (modeMnScratch.val * bloomInt * 0.3 + frontRidge * 0.26) * strCurve;
            const vScale = clamp(fSpd / 135, 0, 1.4) * 0.36;
            overlaySlopeX += fVx * invSpd * vScale + modeMnScratch.gx * bloomInt * 0.18;
            overlaySlopeY += fVy * invSpd * vScale + modeMnScratch.gy * bloomInt * 0.18;
            overlayEnergy += (bloomInt * 0.62 + frontRidge * 0.38) * (0.65 + 0.35 * strCurve);
            const fGain = (0.85 + 0.4 * strCurve) / Math.max(cellPx * 15, 28);
            const curlInk = (0.38 + turbParam * 0.65) * bloomInt;
            modeFlowX += (fVx * fGain + (curlX * 0.55 + modeMnScratch.cx * 0.45) * curlInk) * massMul;
            modeFlowY += (fVy * fGain + (curlY * 0.55 + modeMnScratch.cy * 0.45) * curlInk) * massMul;
            modeVort += fCurl * 0.2 + modeMnScratch.vort * bloomInt * 0.78;
          }
        } else if (modeIdx === 12) {
          // W-13 MAGNETIC: 4-scale ferrofluid ridges & micro-spikes + multi-scale curl deflection
          if (ptrActive || ambient) {
            const ridgeMacro = 1 - clamp(Math.abs(nMacro) * 1.35, 0, 1);
            const ridgeMeso = 1 - clamp(Math.abs(nMeso + nMacro * 0.25) * 1.55, 0, 1);
            const spikeMicro = Math.pow(
              Math.max(1 - clamp(Math.abs(nMicro - nMeso * 0.22) * 1.72, 0, 1), 0.0001),
              mix(1.6, 3.0, hardness)
            );
            const spikeFine = Math.pow(
              Math.max(1 - clamp(Math.abs(nFine + nMicro * 0.2) * 1.85, 0, 1), 0.0001),
              mix(1.8, 3.4, hardness)
            );
            const ferroRidge = ridgeMacro * 0.34 + ridgeMeso * 0.34 + spikeMicro * 0.22 + spikeFine * 0.16;
            const ferroStriation = 0.68 + 0.56 * ferroRidge + (nMacro * 0.1 + nFine * 0.08);

            if (ptrActive) {
              const magR = radius * 1.55;
              const dMag = Math.max(
                0,
                brushDist(dx, dy, magR, shapeIdx, hardness, crossProp, crossThick) + brushWarp * turbParam * 0.22
              );
              const magMask = brushMask(dMag, hardness);
              const magEnv = mix(Math.exp(-(dMag * dMag) * 1.55), magMask, 0.55);
              if (magMask > 0.002 || magEnv > 0.004) {
                brushNormal(dx, dy, radius, shapeIdx, crossProp, crossThick, normScratch);
                const moveDrive = clamp(ptrSpeed / 320, 0, 1.8);
                const massMul = 0.74 + 0.26 * invMass;
                const curlFx = (curlX * (0.44 + turbParam * 0.82) + subCurlX * (turbParam * 0.28)) * magEnv;
                const curlFy = (curlY * (0.44 + turbParam * 0.82) + subCurlY * (turbParam * 0.28)) * magEnv;
                if (ptrDown) {
                  const well = (dMag / (0.28 + dMag * dMag)) * Math.exp(-(dMag * dMag) * 0.78) * (0.45 + 0.55 * magMask);
                  pdeForce -= well * 0.14 * strCurve * pressBoost;
                  overlayH -= well * 0.34 * strCurve;
                  overlaySlopeX += (-normScratch[0] * well * 0.42 + mnGradX * ferroRidge * well * 0.14) * strCurve;
                  overlaySlopeY += (-normScratch[1] * well * 0.42 + mnGradY * ferroRidge * well * 0.14) * strCurve;
                  overlayEnergy += (well * (0.62 + 0.2 * ferroRidge) + magMask * 0.22) * strCurve * pressBoost;
                  modeFlowX += (-normScratch[0] * well * 2.15 * ferroStriation + curlFx * 1.1) * massMul * strCurve * pressBoost;
                  modeFlowY += (-normScratch[1] * well * 2.15 * ferroStriation + curlFy * 1.1) * massMul * strCurve * pressBoost;
                  modeVort += baseVort * (well + magEnv * 0.45) * 1.05;
                } else {
                  const coreSoft = smoothstep(0, 0.26, dMag);
                  const repelMag = (0.35 + 0.65 * coreSoft) * magEnv * ferroStriation;
                  pdeForce += repelMag * 0.13 * strCurve;
                  overlayH += repelMag * 0.32 * strCurve;
                  overlaySlopeX += (normScratch[0] * repelMag * 0.38 + mnGradX * ferroRidge * magEnv * 0.12) * strCurve;
                  overlaySlopeY += (normScratch[1] * repelMag * 0.38 + mnGradY * ferroRidge * magEnv * 0.12) * strCurve;
                  overlayEnergy += (repelMag * 0.56 + ferroRidge * magEnv * 0.16 + magMask * 0.2 * moveDrive) * strCurve;
                  modeFlowX += (normScratch[0] * repelMag * 1.82 + strokeDirX * 0.4 * moveDrive * magMask + curlFx) * massMul * strCurve;
                  modeFlowY += (normScratch[1] * repelMag * 1.82 + strokeDirY * 0.4 * moveDrive * magMask + curlFy) * massMul * strCurve;
                  modeVort += baseVort * repelMag * 0.9;
                }
                nextWake = clamp(nextWake + magEnv * dt60 * 0.1 * strCurve, 0, 1);
              }
            } else {
              const pdx = hx - magAmbX;
              const pdy = hy - magAmbY;
              const dP = Math.max(
                0,
                brushDist(pdx, pdy, magAmbR, shapeIdx, hardness, crossProp, crossThick) + brushWarp * turbParam * 0.22
              );
              const pEnv = brushMask(dP, hardness);
              if (pEnv > 0.005) {
                brushNormal(pdx, pdy, magAmbR, shapeIdx, crossProp, crossThick, normScratch);
                const pMag = smoothstep(0, 0.3, dP) * pEnv * 0.72 * ferroStriation;
                overlayH += magPolarity * pMag * 0.2 * strCurve;
                overlaySlopeX += (normScratch[0] * magPolarity * pMag * 0.24 + mnGradX * ferroRidge * pEnv * 0.1) * strCurve;
                overlaySlopeY += (normScratch[1] * magPolarity * pMag * 0.24 + mnGradY * ferroRidge * pEnv * 0.1) * strCurve;
                overlayEnergy += pEnv * (0.3 + 0.14 * ferroRidge) * strCurve;
                const ambCx = (curlX * (0.32 + turbParam * 0.52) + subCurlX * (turbParam * 0.2)) * pEnv;
                const ambCy = (curlY * (0.32 + turbParam * 0.52) + subCurlY * (turbParam * 0.2)) * pEnv;
                const massMul = 0.8 + 0.2 * invMass;
                modeFlowX += (normScratch[0] * magPolarity * pMag * 1.15 + ambCx) * strCurve * massMul;
                modeFlowY += (normScratch[1] * magPolarity * pMag * 1.15 + ambCy) * strCurve * massMul;
                modeVort += baseVort * pEnv * 0.72;
              }
            }
          }
        } else if (modeIdx === 13) {
          // W-14 VORTEX: 4 differentially sheared marbling scales (macro fold + meso ribbons + micro filaments + fine grain)
          const spinSign = ptrDown ? -1 : 1;
          const vBoost = ptrDown ? 1.48 : 1.0;

          if (ptrActive) {
            const vortexR = radius * 1.85;
            const dV = Math.max(
              0,
              brushDist(dx, dy, vortexR, shapeIdx, hardness, crossProp, crossThick) + brushWarp * turbParam * 0.2
            );
            const vMask = brushMask(dV, hardness);
            const vEnv = mix(Math.exp(-(dV * dV) * 1.05), vMask, 0.5);
            if (vEnv > 0.004) {
              brushNormal(dx, dy, radius, shapeIdx, crossProp, crossThick, normScratch);
              const orbital = (dV / (0.26 + dV * dV)) * Math.exp(-(dV * dV) * mix(0.95, 0.65, hardness)) * (0.45 + 0.55 * vMask);
              const tDirX = -normScratch[1] * spinSign;
              const tDirY = normScratch[0] * spinSign;
              const cent = smoothstep(0.16, 0.95, dV) * vEnv * 0.45;

              const baseShear = spinSign * orbital * (3.0 + 2.2 * turbParam) - t * 0.48 * waveSpeedParam;
              const invVR = 1 / Math.max(vortexR * 0.42, 18);
              evalShearedMarbling(dx * invVR, dy * invVR, baseShear, t * 0.28 * waveSpeedParam, hardness, marbScratch);
              const filV = marbScratch[0];
              const strata = marbScratch[1] * vEnv;
              const massMul = 0.76 + 0.24 * invMass;

              pdeForce += filV * orbital * 0.12 * strCurve * vBoost;
              overlayH += (filV * 0.28 + strata * 0.28) * vEnv * strCurve * vBoost;
              overlaySlopeX += (tDirX * (orbital * 0.46 + strata * 0.22) - normScratch[0] * vEnv * 0.15) * strCurve * vBoost;
              overlaySlopeY += (tDirY * (orbital * 0.46 + strata * 0.22) - normScratch[1] * vEnv * 0.15) * strCurve * vBoost;
              overlayEnergy += (orbital * 0.44 + strata * 0.58) * strCurve * vBoost;
              nextWake = clamp(nextWake + orbital * dt60 * 0.14 * strCurve * vBoost, 0, 1);

              const vCx = (curlX * (0.5 + turbParam * 0.88) + subCurlX * (turbParam * 0.26)) * vEnv;
              const vCy = (curlY * (0.5 + turbParam * 0.88) + subCurlY * (turbParam * 0.26)) * vEnv;
              const orbGain = orbital * 2.25 * (0.75 + 0.45 * strata);
              modeFlowX += (tDirX * orbGain - normScratch[0] * cent + vCx) * strCurve * vBoost * massMul;
              modeFlowY += (tDirY * orbGain - normScratch[1] * cent + vCy) * strCurve * vBoost * massMul;
              modeVort += spinSign * (orbital * 2.2 + filV * vEnv * 0.72) * vBoost;
            }
          } else if (ambient) {
            const dvx = hx - vtxAmbX;
            const dvy = hy - vtxAmbY;
            const dV = Math.max(
              0,
              brushDist(dvx, dvy, vtxAmbR, shapeIdx, hardness, crossProp, crossThick) + brushWarp * turbParam * 0.2
            );
            const vEnv = Math.exp(-(dV * dV) * 1.02);
            if (vEnv > 0.004) {
              brushNormal(dvx, dvy, vtxAmbR, shapeIdx, crossProp, crossThick, normScratch);
              const orbital = (dV / (0.28 + dV * dV)) * Math.exp(-(dV * dV) * 0.85);
              const tDirX = -normScratch[1];
              const tDirY = normScratch[0];
              const baseShear = orbital * (2.6 + 1.6 * turbParam) - t * 0.4 * waveSpeedParam;
              const invVR = 1 / Math.max(vtxAmbR * 0.44, 18);
              evalShearedMarbling(dvx * invVR, dvy * invVR, baseShear, t * 0.22 * waveSpeedParam, hardness, marbScratch);
              const filVal = marbScratch[0];
              const strata = marbScratch[1] * vEnv;

              overlayH += (filVal * 0.22 + strata * 0.2) * strCurve;
              overlaySlopeX += tDirX * orbital * 0.34 * strCurve;
              overlaySlopeY += tDirY * orbital * 0.34 * strCurve;
              overlayEnergy += (orbital * 0.38 + strata * 0.42) * strCurve;
              const vCx = (curlX * (0.38 + turbParam * 0.64) + subCurlX * (turbParam * 0.2)) * vEnv;
              const vCy = (curlY * (0.38 + turbParam * 0.64) + subCurlY * (turbParam * 0.2)) * vEnv;
              const massMul = 0.8 + 0.2 * invMass;
              modeFlowX += (tDirX * orbital * 1.65 - normScratch[0] * vEnv * 0.24 + vCx) * strCurve * massMul;
              modeFlowY += (tDirY * orbital * 1.65 - normScratch[1] * vEnv * 0.24 + vCy) * strCurve * massMul;
              modeVort += orbital * 1.75 + filVal * vEnv * 0.48;
            }
          }
        } else if (modeIdx === 14) {
          // W-15 SHOCKWAVE: refined optical pressure dimple + multi-scale turbulent wake
          if (ptrActive && bMask > 0.002) {
            brushNormal(dx, dy, radius, shapeIdx, crossProp, crossThick, normScratch);
            const moveDrive = clamp(ptrSpeed / 260, 0, 1.85);
            const massMul = 0.78 + 0.22 * invMass;
            const dimple = bMask * (0.28 + 0.62 * moveDrive) * pressBoost;
            const shockWarp = (nMacro * 0.4 + nMeso * 0.32 + nMicro * 0.2 + nFine * 0.08) * turbParam * 2.2;
            const microRing =
              Math.sin(dBrush * 3.8 - t * 4.5 * waveSpeedParam + shockWarp) *
              bMask *
              (0.25 + 0.75 * moveDrive);
            pdeForce += microRing * 0.18 * strCurve * pressBoost;
            overlayH += microRing * 0.26 * strCurve * pressBoost;
            overlaySlopeX += (normScratch[0] * dimple * 0.36 + strokeDirX * moveDrive * bMask * 0.2) * strCurve;
            overlaySlopeY += (normScratch[1] * dimple * 0.36 + strokeDirY * moveDrive * bMask * 0.2) * strCurve;
            overlayEnergy += dimple * 0.56 * strCurve;
            const shockPx = (curlX * (0.34 + turbParam * 0.58) + subCurlX * (turbParam * 0.24)) * bMask;
            const shockPy = (curlY * (0.34 + turbParam * 0.58) + subCurlY * (turbParam * 0.24)) * bMask;
            modeFlowX += (normScratch[0] * (microRing * 0.65 + dimple * 0.52) + shockPx) * strCurve * pressBoost * massMul;
            modeFlowY += (normScratch[1] * (microRing * 0.65 + dimple * 0.52) + shockPy) * strCurve * pressBoost * massMul;
            modeVort += baseVort * dimple * 0.72;
            const sb = dimple * 0.1;
            if (sb > blastScaleBoost) blastScaleBoost = sb;
          }
        }

        if (ambient && inImage[i] !== 0 && (modeIdx === 0 || modeIdx === 1)) {
          overlayH += (nMacro * 0.52 + nMeso * 0.3 + nMicro * 0.13 + nFine * 0.05) * 0.06;
          overlaySlopeX += mnGradX * 0.024;
          overlaySlopeY += mnGradY * 0.024;
        }
      }

      // 3. Symplectic 2D wave integration
      const safeForce = clamp(pdeForce, -0.55, 0.55);
      let nextV = (vPrev[i] + (c2 * lap - 0.008 * hC + safeForce) * dt60) * velDamp;
      let nextH = (hC + nextV * dt60) * hDamp;
      nextV = clamp(nextV, -1.8, 1.8);
      nextH = clamp(nextH, -1.25, 1.25);

      let combSlopeX = pdeSlopeX * 1.45 + overlaySlopeX;
      let combSlopeY = pdeSlopeY * 1.45 + overlaySlopeY;
      let visH = clamp(nextH + overlayH, -1.25, 1.25);

      const pdeSlopeMag = Math.hypot(pdeSlopeX, pdeSlopeY);
      const pdeEnergy = Math.max(0, nextH) * 0.78 + pdeSlopeMag * 1.32 + Math.abs(nextV) * 0.58;
      const targetEnergy = clamp(pdeEnergy + overlayEnergy + nextWake * 0.68, 0, 1.45);
      const prevEn = this.energy[i];
      const eBlend = targetEnergy > prevEn ? riseRate : fallRate;
      let nextEn = clamp(prevEn + (targetEnergy - prevEn) * eBlend, 0, 1.45);

      const safeSx = clamp(combSlopeX, -1.35, 1.35);
      const safeSy = clamp(combSlopeY, -1.35, 1.35);

      // 4. Bounded fluid & kinetic displacement + organic curl micro-tilt
      const flowAct = smoothstep(0.016, 0.28, nextEn + nextWake * 0.45 + Math.abs(visH) * 0.3);
      const massDisp = 0.86 + 0.14 * invMass;
      const slopeGain = cellPx * (0.12 + dispEase * 4.15) * massDisp;
      const curlGain = cellPx * (0.05 + dispEase * 3.45) * (0.14 + turbParam * 0.92) * flowAct * massDisp;
      const modeGain = cellPx * (0.12 + dispEase * 4.15) * modeGainMul;

      const rawTx = reformActive ? 0 : safeSx * slopeGain + curlX * curlGain + modeFlowX * modeGain;
      const rawTy = reformActive ? 0 : safeSy * slopeGain + curlY * curlGain + modeFlowY * modeGain;
      const rawLen = Math.hypot(rawTx, rawTy);
      let softTx = 0;
      let softTy = 0;
      if (rawLen > 0.0001) {
        const satScale = (maxDispPx * Math.tanh(rawLen / Math.max(maxDispPx, 0.001))) / rawLen;
        softTx = rawTx * satScale;
        softTy = rawTy * satScale;
      }

      const massRate = clamp(invMass, 0.78, 1.28);
      const prevDispLen = Math.hypot(prevDx, prevDy);
      const dispBlend = clamp(
        (rawLen > prevDispLen ? baseChaseRate : baseReturnRate) * (0.84 + 0.16 * massRate),
        0,
        1
      );
      let nextDx = prevDx + (softTx - prevDx) * dispBlend;
      let nextDy = prevDy + (softTy - prevDy) * dispBlend;

      const combinedVort =
        baseVort * (0.28 + 0.72 * turbParam) + modeVort * (0.55 + 0.45 * turbParam) + nFine * turbParam * 0.14;
      const targetVort = reformActive ? 0 : combinedVort * flowAct;
      let nextVort = this.vorticity[i] + (targetVort - this.vorticity[i]) * vortBlend;
      const rawRot = nextVort * (0.18 + dispParam * 0.82) * Math.min(nextEn, 1.2) * rotSens * massDisp;
      const targetRot = rotLimit * Math.tanh(rawRot / Math.max(rotLimit, 0.001));
      let nextRot = clamp(this.rot[i] + (targetRot - this.rot[i]) * rotBlend, -rotLimit, rotLimit);

      if (reformActive) {
        nextH *= calmH;
        nextV *= calmV;
        visH *= calmH;
        combSlopeX *= calmH;
        combSlopeY *= calmH;
        nextEn = prevEn * calmH;
        nextWake *= calmH;
        nextDx *= calmDisp;
        nextDy *= calmDisp;
        nextRot *= calmH;
        nextVort *= calmH;
      }

      const sx = clamp(combSlopeX, -1.35, 1.35);
      const sy = clamp(combSlopeY, -1.35, 1.35);

      const finalDispLen = Math.hypot(nextDx, nextDy);
      if (finalDispLen > maxDispPx) {
        const inv = maxDispPx / finalDispLen;
        nextDx *= inv;
        nextDy *= inv;
      }

      const targetSc = 1.0 + clamp(visH, -0.35, 0.5) * 0.13 + (reformActive ? 0 : blastScaleBoost);
      const prevSc = this.scale[i] < 0.5 ? 1.0 : this.scale[i];
      const nextSc = clamp(prevSc + (targetSc - prevSc) * scaleBlend, 0.94, maxScaleCap);

      if (
        Math.abs(nextH) < 0.0005 &&
        Math.abs(nextV) < 0.0005 &&
        Math.abs(visH) < 0.0005 &&
        nextEn < 0.002 &&
        nextWake < 0.002 &&
        Math.hypot(sx, sy) < 0.001 &&
        finalDispLen < 0.015 &&
        Math.abs(nextRot) < 0.001
      ) {
        hNext[i] = 0;
        vNext[i] = 0;
        this.slopeX[i] = 0;
        this.slopeY[i] = 0;
        this.energy[i] = 0;
        this.scale[i] = 1.0;
        this.visHeight[i] = 0;
        this.wake[i] = 0;
        this.dispX[i] = 0;
        this.dispY[i] = 0;
        this.rot[i] = 0;
        this.vorticity[i] = 0;
      } else {
        hNext[i] = nextH;
        vNext[i] = nextV;
        this.slopeX[i] = sx;
        this.slopeY[i] = sy;
        this.energy[i] = nextEn;
        this.scale[i] = nextSc;
        this.visHeight[i] = visH;
        this.wake[i] = nextWake;
        this.dispX[i] = nextDx;
        this.dispY[i] = nextDy;
        this.rot[i] = nextRot;
        this.vorticity[i] = nextVort;
      }
    }

    this.heightPrev = hNext;
    this.heightNext = hPrev;
    this.velPrev = vNext;
    this.velNext = vPrev;
  }

  private packInstances(
    layout: GridLayout,
    base: AnalyzedCells,
    useLivePhysics: boolean,
    outBuf: Float32Array
  ): number {
    const pal = getPalette(this.config.paletteId, this.config.themeMode);
    const isLight = pal.isLight ? 1 : 0;
    const midR = pal.midRgb[0], midG = pal.midRgb[1], midB = pal.midRgb[2];
    const inkR = pal.inkRgb[0], inkG = pal.inkRgb[1], inkB = pal.inkRgb[2];
    const accR = pal.accentRgb[0], accG = pal.accentRgb[1], accB = pal.accentRgb[2];
    const hotR = pal.hotRgb[0], hotG = pal.hotRgb[1], hotB = pal.hotRgb[2];

    const edgeStrength = this.config.edgeStrength;
    const sourceChroma = this.config.sourceChroma;
    const shimmerIntensity = this.config.shimmerIntensity;
    const chromaSplit = this.config.chromaSplit;
    const dispParam = clamp(this.config.displacement, 0, 1);
    const cellPx = layout.cellPx;
    const modeIdx = forceModeToIndex(this.config.forceMode);
    const baseMaxDisp = cellPx * (0.45 + dispParam * 5.8);
    const maxDispPx =
      modeIdx === 15
        ? Math.max(layout.simWidth, layout.simHeight) * 1.25
        : modeIdx === 11
          ? cellPx * (0.85 + dispParam * 8.4)
          : modeIdx === 14
            ? baseMaxDisp * 1.65
            : modeIdx === 13
              ? baseMaxDisp * 1.55
              : modeIdx === 12
                ? baseMaxDisp * 1.45
                : modeIdx === 7
                  ? baseMaxDisp * 1.35
                  : baseMaxDisp;
    const maxRot =
      modeIdx === 13 || modeIdx === 15
        ? 0.55
        : modeIdx === 11
          ? 0.38
          : modeIdx === 7
            ? 0.34
            : modeIdx === 12
              ? 0.28
              : 0.24;
    const maxSc = modeIdx === 14 ? 1.22 : 1.08;

    let outCount = 0;
    let cursor = 0;
    const count = layout.cellCount;

    for (let i = 0; i < count; i++) {
      const inImg = base.inImage[i] !== 0;
      const level = base.ditheredLevel[i];
      const en = useLivePhysics ? this.energy[i] : 0;
      const isEdge =
        inImg && base.edgeMag[i] * edgeStrength > 0.42 && base.baseLuma[i] > 0.14;

      if (!inImg && en < 0.08) continue;
      if (inImg && level === 0 && !isEdge && en < 0.22) continue;

      let slot = level;
      if (!inImg) {
        slot = clamp(1 + Math.floor(en * 2.0), 1, 3);
      } else if (slot === 0 && !isEdge) {
        slot = 1;
      }

      // Subtle harmonic shimmer along active wave crests (NEVER random scrambling!)
      if (useLivePhysics && inImg && !isEdge && level >= 1 && shimmerIntensity > 0.005) {
        const delta = Math.round(this.visHeight[i] * 2.4 * shimmerIntensity);
        if (delta !== 0) {
          slot = clamp(slot + delta, 1, 15);
        }
      }

      // Sobel directional edges stay 100% razor-sharp
      if (isEdge) {
        slot = 16 + (base.edgeDirIdx[i] & 3);
      }

      const sx = useLivePhysics ? this.slopeX[i] : 0;
      const sy = useLivePhysics ? this.slopeY[i] : 0;
      let offsetX = useLivePhysics ? this.dispX[i] : 0;
      let offsetY = useLivePhysics ? this.dispY[i] : 0;
      const dispLen = Math.hypot(offsetX, offsetY);
      if (dispLen > maxDispPx) {
        const inv = maxDispPx / dispLen;
        offsetX *= inv;
        offsetY *= inv;
      }
      const rotRad = useLivePhysics ? clamp(this.rot[i], -maxRot, maxRot) : 0;
      const sc = useLivePhysics ? (this.scale[i] < 0.5 ? 1 : clamp(this.scale[i], 0.88, maxSc)) : 1;
      const quadSize = cellPx * sc;

      const center2DX = base.homeX[i] + offsetX;
      const center2DY = base.homeY[i] + offsetY;
      const depth = inImg ? base.depth[i] : 0;
      const vh = useLivePhysics ? this.visHeight[i] : 0;
      const slopeLen = Math.hypot(sx, sy);
      const crest = smoothstep(0.22, 0.92, clamp(slopeLen * 1.45 + Math.abs(vh) * 0.55, 0, 1.5));

      let cr: number;
      let cg: number;
      let cb: number;
      let alpha = 1;
      let crestBlend = 0;

      if (!inImg) {
        const eMix = clamp(en * (0.48 + 0.52 * crest), 0, 0.88);
        cr = midR + (accR - midR) * eMix;
        cg = midG + (accG - midG) * eMix;
        cb = midB + (accB - midB) * eMix;
        const eHot = smoothstep(0.88, 1.48, en * crest) * 0.52;
        cr += (hotR - cr) * eHot;
        cg += (hotG - cg) * eHot;
        cb += (hotB - cb) * eHot;
        alpha = smoothstep(0.1, 0.52, en) * (0.28 + 0.24 * crest);
      } else {
        const baseL = clamp(base.baseLuma[i], 0, 1);
        const ditherT = level / 15;
        const effectiveDitherT = isEdge ? Math.max(ditherT, baseL) : ditherT;
        const tL = clamp(mix(baseL, effectiveDitherT, 0.8), 0, 1);

        const sr = base.srcR[i];
        const sg = base.srcG[i];
        const sb = base.srcB[i];

        if (isLight) {
          // Crisp positive lithograph polarity on light themes (zero washout)
          const f = Math.pow(Math.max(tL, 0.0001), 0.48);
          const lMidR = midR * 0.9;
          const lMidG = midG * 0.9;
          const lMidB = midB * 0.9;
          cr = lMidR + (inkR - lMidR) * f;
          cg = lMidG + (inkG - lMidG) * f;
          cb = lMidB + (inkB - lMidB) * f;

          if (sourceChroma > 0.001) {
            const scaleP = mix(0.76, 0.6, tL);
            const tr = clamp(sr * scaleP, 0.03, 0.68);
            const tg = clamp(sg * scaleP, 0.03, 0.68);
            const tb = clamp(sb * scaleP, 0.03, 0.68);
            cr += (tr - cr) * sourceChroma;
            cg += (tg - cg) * sourceChroma;
            cb += (tb - cb) * sourceChroma;
          }
        } else {
          // Eliminate double-darkening while widening figure-ground tonal separation
          const f = Math.pow(Math.max(tL, 0.0001), 0.48);
          const dMidR = Math.min(1, midR * 1.18);
          const dMidG = Math.min(1, midG * 1.18);
          const dMidB = Math.min(1, midB * 1.18);
          cr = dMidR + (inkR - dMidR) * f;
          cg = dMidG + (inkG - dMidG) * f;
          cb = dMidB + (inkB - dMidB) * f;

          if (sourceChroma > 0.001) {
            const peak = Math.max(sr, sg, sb, 0.001);
            const denom = Math.max(peak, 0.24);
            const lumGain = mix(0.32, 1.0, Math.pow(Math.max(tL, 0.0001), 0.55));
            const br = Math.min(1, sr / denom) * lumGain;
            const bg = Math.min(1, sg / denom) * lumGain;
            const bb = Math.min(1, sb / denom) * lumGain;
            cr += (br - cr) * sourceChroma;
            cg += (bg - cg) * sourceChroma;
            cb += (bb - cb) * sourceChroma;
          }
        }

        if (isEdge) {
          cr += (inkR - cr) * 0.34;
          cg += (inkG - cg) * 0.34;
          cb += (inkB - cb) * 0.34;
        }

        // Glassy fine-art refractive crest tint preserving sacred chiaroscuro (zero neon blobs!)
        const tonalWeight = 0.34 + 0.66 * tL;
        const eAcc = smoothstep(0.14, 0.85, en * (0.55 + 0.65 * crest)) * 0.54 * tonalWeight;
        const eHot = smoothstep(0.88, 1.48, en * crest) * 0.68 * tonalWeight;
        crestBlend = clamp(eAcc + eHot, 0, 1);
        cr += (accR - cr) * eAcc;
        cg += (accG - cg) * eAcc;
        cb += (accB - cb) * eAcc;
        cr += (hotR - cr) * eHot;
        cg += (hotG - cg) * eHot;
        cb += (hotB - cb) * eHot;

        if (level === 0 && !isEdge) {
          alpha = smoothstep(0.24, 0.68, en) * (0.24 + 0.18 * crest);
        }
      }

      // Ultra-refined slope-aligned RGB prism dispersion strictly on sharp refractive crests
      let shiftX = 0;
      let shiftY = 0;
      if (useLivePhysics && chromaSplit > 0.001 && en > 0.01 && inImg && (level > 0 || isEdge)) {
        const mag = clamp(en, 0, 1.25) * chromaSplit * 0.055 * smoothstep(0.05, 0.34, slopeLen);
        if (mag > 0.0006 && slopeLen > 0.001) {
          shiftX = (sx / slopeLen) * mag;
          shiftY = (sy / slopeLen) * mag;
        }
      }

      outBuf[cursor] = center2DX;
      outBuf[cursor + 1] = center2DY;
      outBuf[cursor + 2] = rotRad;
      outBuf[cursor + 3] = quadSize;
      outBuf[cursor + 4] = cr;
      outBuf[cursor + 5] = cg;
      outBuf[cursor + 6] = cb;
      outBuf[cursor + 7] = alpha;
      outBuf[cursor + 8] = slot;
      outBuf[cursor + 9] = shiftX;
      outBuf[cursor + 10] = shiftY;
      outBuf[cursor + 11] = isLight;
      outBuf[cursor + 12] = depth;
      outBuf[cursor + 13] = vh;
      outBuf[cursor + 14] = inImg ? 1 : 0;
      outBuf[cursor + 15] = crestBlend;

      cursor += INSTANCE_FLOATS;
      outCount++;
    }

    return outCount;
  }

  private drawInstances(
    simWidth: number,
    simHeight: number,
    viewportW: number,
    viewportH: number,
    vao: WebGLVertexArrayObject | null,
    instanceCount: number
  ): void {
    const gl = this.gl;
    if (!gl || !this.program || !vao || !this.glyphTexture) return;

    const pal = getPalette(this.config.paletteId, this.config.themeMode);
    gl.viewport(0, 0, viewportW, viewportH);
    gl.clearColor(pal.bgRgb[0], pal.bgRgb[1], pal.bgRgb[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (instanceCount <= 0) return;

    gl.useProgram(this.program);
    gl.uniform2f(this.uSimSizeLoc, simWidth, simHeight);
    gl.uniform4f(
      this.uTiltLoc,
      this.tilt.tiltX,
      this.tilt.tiltY,
      this.tilt.tiltZ,
      this.zoom.scale
    );
    gl.uniform1f(this.uAtlasSlotsLoc, ATLAS_SLOTS);
    gl.uniform1f(this.uSmoothFilterLoc, this.config.nearestFilter ? 0.0 : 1.0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTexture);
    gl.uniform1i(this.uGlyphAtlasLoc, 0);

    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, instanceCount);
    gl.bindVertexArray(null);
  }

  private renderLiveScreen(): void {
    const gl = this.gl;
    if (!gl || !this.canvas || !this.instanceBuffer || this.disposed) return;

    if (this.analyzeDirty) {
      this.runAnalysis(this.layout, this.base);
      this.analyzeDirty = false;
    }

    this.activeInstanceCount = this.packInstances(
      this.layout,
      this.base,
      true,
      this.instanceData
    );

    if (this.activeInstanceCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.instanceData.subarray(0, this.activeInstanceCount * INSTANCE_FLOATS)
      );
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.drawInstances(
      this.layout.simWidth,
      this.layout.simHeight,
      this.canvas.width,
      this.canvas.height,
      this.vao,
      this.activeInstanceCount
    );
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.canvas || !this.gl || this.disposed) return;

    this.cssWidth = Math.max(1, Math.round(width));
    this.cssHeight = Math.max(1, Math.round(height));
    this.dpr = Math.min(Math.max(dpr || 1, 1), 2.0);

    const backingW = Math.max(1, Math.round(this.cssWidth * this.dpr));
    const backingH = Math.max(1, Math.round(this.cssHeight * this.dpr));

    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }

    this.layout = computeGridLayout(
      backingW,
      backingH,
      this.config.cellSize * this.dpr,
      MAX_WEBGL2_CELLS
    );

    this.ensureCellCapacity(this.layout.cellCount, this.layout.cols, this.layout.rows);
    this.analyzeDirty = true;

    // Synchronous render in the same tick to prevent cleared-buffer resize flicker
    this.renderLiveScreen();
  }

  setSourceImage(source: ImageBitmap | HTMLCanvasElement): void {
    if (this.disposed || !this.analysisCanvas || !this.analysisCtx) return;

    const origW = Math.max(1, source.width);
    const origH = Math.max(1, source.height);
    this.sourceOrigW = origW;
    this.sourceOrigH = origH;

    const scale = Math.min(1, ANALYSIS_MAX_DIM / Math.max(origW, origH));
    const sampleW = Math.max(2, Math.round(origW * scale));
    const sampleH = Math.max(2, Math.round(origH * scale));

    this.analysisCanvas.width = sampleW;
    this.analysisCanvas.height = sampleH;
    this.analysisCtx.clearRect(0, 0, sampleW, sampleH);
    this.analysisCtx.imageSmoothingEnabled = true;
    this.analysisCtx.imageSmoothingQuality = 'high';
    this.analysisCtx.drawImage(source, 0, 0, sampleW, sampleH);

    const imgData = this.analysisCtx.getImageData(0, 0, sampleW, sampleH);
    this.sourcePixels = imgData.data;
    this.sourceSampleW = sampleW;
    this.sourceSampleH = sampleH;
    this.sourceToneBounds = computeSourceToneBoundsFromPixels(imgData.data);
    this.depthMap = estimateImageDepth(
      source,
      this.sourceToneBounds.blackFloor,
      this.sourceToneBounds.whiteCeil
    );
    this.analyzeDirty = true;

    this.renderLiveScreen();
  }

  setConfig(config: AsciiConfig): void {
    const prev = this.config;
    this.config = { ...config };

    if (!this.gl || this.disposed) return;

    if (prev.glyphSet !== this.config.glyphSet) {
      this.uploadGlyphAtlas(this.config.glyphSet);
    }

    if (prev.nearestFilter !== this.config.nearestFilter) {
      this.applyGlyphFilter();
    }

    const prevIsLight = Boolean(getPalette(prev.paletteId, prev.themeMode).isLight);
    const nextIsLight = Boolean(getPalette(this.config.paletteId, this.config.themeMode).isLight);

    if (prev.forceMode !== this.config.forceMode && this.fluidSolver.hasActiveEnergy()) {
      this.fluidSolver.clear();
    }

    if (prev.cellSize !== this.config.cellSize) {
      this.layout = computeGridLayout(
        this.layout.simWidth,
        this.layout.simHeight,
        this.config.cellSize * this.dpr,
        MAX_WEBGL2_CELLS
      );
      this.ensureCellCapacity(this.layout.cellCount, this.layout.cols, this.layout.rows);
      this.analyzeDirty = true;
    } else if (
      prev.ditherMode !== this.config.ditherMode ||
      prev.contrast !== this.config.contrast ||
      prev.brightness !== this.config.brightness ||
      prev.invert !== this.config.invert ||
      prevIsLight !== nextIsLight
    ) {
      this.analyzeDirty = true;
    }

    if (!this.isRunning) {
      this.renderLiveScreen();
    }
  }

  private screenToSimNorm(normX: number, normY: number): [number, number] {
    const invZoom = 1 / Math.max(this.zoom.scale, 0.5);
    return [0.5 + (normX - 0.5) * invZoom, 0.5 + (normY - 0.5) * invZoom];
  }

  private pushShockwaveSim(simNormX: number, simNormY: number, strength = 1.0): void {
    const slot = this.shockwaves[this.shockwaveWriteIdx];
    slot.normX = clamp(simNormX, -0.25, 1.25);
    slot.normY = clamp(simNormY, -0.25, 1.25);
    slot.age = 0;
    slot.strength = Math.max(0.1, strength);
    this.shockwaveWriteIdx = (this.shockwaveWriteIdx + 1) % MAX_SHOCKWAVES;
    this.activeEnergyEstimate = Math.min(1, this.activeEnergyEstimate + 0.42 * strength);
  }

  setPointer(pointer: PointerState): void {
    this.rawPointerX = pointer.x;
    this.rawPointerY = pointer.y;

    // Feed unzoomed screen coordinates into unified magnetic telephoto hover/drag camera rig
    updateMagneticTiltPointer(
      this.tilt,
      pointer.x,
      pointer.y,
      pointer.vx,
      pointer.vy,
      pointer.active,
      pointer.down
    );

    // Inverse-project pointer around stage center by 1 / zoomScale so fluid ripples land dead-on cursor
    const invZoom = 1 / Math.max(this.zoom.scale, 0.5);
    const adjX = 0.5 + (pointer.x - 0.5) * invZoom;
    const adjY = 0.5 + (pointer.y - 0.5) * invZoom;

    this.pointer = {
      x: adjX,
      y: adjY,
      vx: pointer.vx * invZoom,
      vy: pointer.vy * invZoom,
      active: pointer.active,
      down: pointer.down,
    };

    if (pointer.active) {
      const moved = Math.hypot(
        adjX - this.lastDragShockX,
        adjY - this.lastDragShockY
      );
      if (this.config.forceMode === 'shockwave') {
        if (pointer.down && moved > 0.065 && this.elapsed - this.lastDragShockTime > 0.16) {
          this.pushShockwaveSim(adjX, adjY, 1.25);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        } else if (!pointer.down && moved > 0.11 && this.elapsed - this.lastDragShockTime > 0.24) {
          this.pushShockwaveSim(adjX, adjY, 0.85);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        }
      } else if (pointer.down) {
        if (this.config.forceMode === 'tide' && moved > 0.085 && this.elapsed - this.lastDragShockTime > 0.22) {
          this.pushShockwaveSim(adjX, adjY, 0.72);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        } else if (this.config.forceMode === 'rain' && moved > 0.055 && this.elapsed - this.lastDragShockTime > 0.14) {
          this.pushShockwaveSim(adjX, adjY, 0.56);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        } else if (this.config.forceMode === 'ink-bloom' && moved > 0.11 && this.elapsed - this.lastDragShockTime > 0.34) {
          this.pushShockwaveSim(adjX, adjY, 0.62);
          this.lastDragShockX = adjX;
          this.lastDragShockY = adjY;
          this.lastDragShockTime = this.elapsed;
        }
      }
    }
  }

  setTiltInput(input: { pitch: number; yaw: number }): void {
    this.tilt.inputPitch = clamp(input.pitch, -1, 1);
    this.tilt.inputYaw = clamp(input.yaw, -1, 1);
  }

  adjustZoom(delta: number): void {
    adjustCameraZoom(this.zoom, delta);
  }

  resetZoom(): void {
    resetCameraZoom(this.zoom);
  }

  spawnShockwave(normX: number, normY: number, strength = 1.0): void {
    const [adjX, adjY] = this.screenToSimNorm(normX, normY);
    this.pushShockwaveSim(adjX, adjY, strength);
  }

  reform(): void {
    this.reformPending = true;
    this.reformLockTimer = 0.38;
    this.pointer.active = false;
    this.pointer.down = false;
    this.pointer.vx = 0;
    this.pointer.vy = 0;
    clearMagneticTiltPointer(this.tilt);
    this.prevPointerActive = false;
    this.smoothedVelPxX = 0;
    this.smoothedVelPxY = 0;
    this.ambientShockTimer = 0;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves[i].strength = 0;
      this.shockwaves[i].age = 99;
    }
    this.activeEnergyEstimate *= 0.2;
  }

  setFrameHook(
    hook: ((canvas: HTMLCanvasElement, dt: number, elapsed: number) => void) | null
  ): void {
    this.frameHook = hook;
  }

  start(): void {
    if (this.isRunning || this.disposed) return;
    this.isRunning = true;
    this.lastFrameTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.isRunning = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (nowMs: number): void => {
    if (!this.isRunning || this.disposed || !this.canvas) return;

    const rawDt = Math.max(0.0005, (nowMs - this.lastFrameTimeMs) * 0.001);
    this.lastFrameTimeMs = nowMs;
    const dt = Math.min(rawDt, 0.033);
    this.elapsed += dt;
    if (this.reformLockTimer > 0) {
      this.reformLockTimer = Math.max(0, this.reformLockTimer - dt);
    }

    // Integrate silky telephoto dolly & unified magnetic 3-axis camera spring
    const prevZoom = this.zoom.scale;
    stepCameraZoom(this.zoom, dt);
    if (this.pointer.active && Math.abs(this.zoom.scale - prevZoom) > 1e-6) {
      const [nextX, nextY] = this.screenToSimNorm(this.rawPointerX, this.rawPointerY);
      const shiftX = nextX - this.pointer.x;
      const shiftY = nextY - this.pointer.y;
      this.pointer.x = nextX;
      this.pointer.y = nextY;
      this.prevPointerX += shiftX;
      this.prevPointerY += shiftY;
    }
    stepMagneticTilt(this.tilt, dt, this.reducedMotion);

    const instFps = Math.min(240, 1 / rawDt);
    this.emaFps = this.emaFps * 0.9 + instFps * 0.1;

    if (this.pointer.active) {
      if (this.prevPointerActive) {
        const vx = ((this.pointer.x - this.prevPointerX) * this.layout.simWidth) / dt;
        const vy = ((this.pointer.y - this.prevPointerY) * this.layout.simHeight) / dt;
        this.smoothedVelPxX = this.smoothedVelPxX * 0.55 + clamp(vx, -3600, 3600) * 0.45;
        this.smoothedVelPxY = this.smoothedVelPxY * 0.55 + clamp(vy, -3600, 3600) * 0.45;
      } else {
        this.smoothedVelPxX = 0;
        this.smoothedVelPxY = 0;
      }
      this.prevPointerX = this.pointer.x;
      this.prevPointerY = this.pointer.y;
      this.prevPointerActive = true;
    } else {
      const decay = Math.pow(0.8, dt * 60);
      this.smoothedVelPxX *= decay;
      this.smoothedVelPxY *= decay;
      this.prevPointerActive = false;
    }

    let shockEnergy = 0;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i];
      if (sw.strength > 0) {
        sw.age += dt;
        if (sw.age >= SHOCKWAVE_LIFETIME_SEC) {
          sw.strength = 0;
        } else {
          shockEnergy += sw.strength * Math.exp(-sw.age * 1.4);
        }
      }
    }

    if (this.reformLockTimer <= 0) {
      if (this.config.forceMode === 'rain' && (this.config.ambientMotion || this.pointer.active)) {
        this.ambientShockTimer += dt;
        const rainInterval = this.pointer.down ? 0.24 : this.pointer.active ? 0.38 : 0.56;
        if (this.ambientShockTimer >= rainInterval / Math.max(0.5, this.config.waveSpeed * 0.75 + 0.25)) {
          this.ambientShockTimer = 0;
          const [rx, ry] = computeRainDropPosition(
            this.ambientDropIdx++,
            this.pointer.active,
            this.pointer.x,
            this.pointer.y,
            this.config.forceRadius
          );
          this.pushShockwaveSim(rx, ry, this.pointer.down ? 0.64 : this.pointer.active ? 0.52 : 0.44);
        }
      } else if (this.config.ambientMotion && !this.pointer.down) {
        if (this.config.forceMode === 'tide') {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 2.85) {
            this.ambientShockTimer = 0;
            this.pushShockwaveSim(
              this.pointer.active ? this.pointer.x : 0.5,
              this.pointer.active ? this.pointer.y : 0.48,
              0.58
            );
          }
        } else if (this.config.forceMode === 'ripple' && !this.pointer.active) {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 3.4) {
            this.ambientShockTimer = 0;
            const [dx, dy] = AMBIENT_DROP_POINTS[this.ambientDropIdx % AMBIENT_DROP_POINTS.length];
            this.ambientDropIdx++;
            this.pushShockwaveSim(dx, dy, 0.55);
          }
        } else if (this.config.forceMode === 'ink-bloom' && !this.pointer.active) {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 4.1) {
            this.ambientShockTimer = 0;
            const [dx, dy] = AMBIENT_DROP_POINTS[this.ambientDropIdx % AMBIENT_DROP_POINTS.length];
            this.ambientDropIdx++;
            this.pushShockwaveSim(dx, dy, 0.48);
          }
        } else if (this.config.forceMode === 'shockwave' && !this.pointer.active) {
          this.ambientShockTimer += dt;
          if (this.ambientShockTimer >= 2.2) {
            this.ambientShockTimer = 0;
            const [dx, dy] = AMBIENT_DROP_POINTS[this.ambientDropIdx % AMBIENT_DROP_POINTS.length];
            this.ambientDropIdx++;
            this.pushShockwaveSim(dx, dy, 0.92);
          }
        } else {
          this.ambientShockTimer = 0;
        }
      } else {
        this.ambientShockTimer = 0;
      }
    } else {
      this.ambientShockTimer = 0;
    }

    if (this.analyzeDirty) {
      this.runAnalysis(this.layout, this.base);
      this.analyzeDirty = false;
    }

    this.stepPhysics(dt);

    const speedNorm = Math.min(1, Math.hypot(this.smoothedVelPxX, this.smoothedVelPxY) / 1400);
    let modeBaseline = 0;
    switch (this.config.forceMode) {
      case 'scan-beam':
      case 'aurora':
        modeBaseline = 0.26;
        break;
      case 'harmonic':
      case 'caustic':
      case 'vortex':
        modeBaseline = 0.24;
        break;
      case 'rain':
      case 'flip':
        modeBaseline = 0.22;
        break;
      case 'incense':
      case 'navier':
        modeBaseline = 0.2;
        break;
      case 'ink-bloom':
      case 'shockwave':
        modeBaseline = 0.18;
        break;
      case 'tide':
      case 'magnetic':
        modeBaseline = 0.14;
        break;
      default:
        modeBaseline = 0;
    }
    const ptrEnergy = this.pointer.active
      ? (this.pointer.down ? 0.44 : 0.22) + speedNorm * 0.42
      : 0;
    const targetEnergy =
      this.reformLockTimer > 0
        ? 0
        : Math.min(
            1,
            (ptrEnergy + shockEnergy * 0.62 + modeBaseline) * Math.min(1.4, this.config.forceStrength)
          );
    this.activeEnergyEstimate =
      this.activeEnergyEstimate * Math.pow(0.92, dt * 60) +
      targetEnergy * (1 - Math.pow(0.92, dt * 60));

    this.renderLiveScreen();

    if (this.frameHook) {
      this.frameHook(this.canvas, dt, this.elapsed);
    }

    if (this.isRunning && !this.disposed) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  getTelemetry(): EngineTelemetry {
    return {
      backend: this.backend,
      adapterName: this._adapterName,
      fps: Math.round(this.emaFps),
      cols: this.layout.cols,
      rows: this.layout.rows,
      cellCount: this.layout.cellCount,
      activeEnergy: Math.round(clamp(this.activeEnergyEstimate, 0, 1) * 1000) / 1000,
      tiltDeg: getMagneticTiltDeg(this.tilt),
      tiltActive: isMagneticTiltInputActive(this.tilt),
      zoomScale: Math.round(this.zoom.scale * 1000) / 1000,
    };
  }

  async renderSnapshot(width: number, height: number): Promise<ImageData> {
    const gl = this.gl;
    if (!gl || !this.canvas || this.disposed) {
      throw new Error('WebGl2AsciiEngine is not ready to render a snapshot.');
    }

    const outW = Math.max(2, Math.round(width));
    const outH = Math.max(2, Math.round(height));

    const fbo = gl.createFramebuffer();
    const colorTex = gl.createTexture();
    let tempVao: WebGLVertexArrayObject | null = null;
    let tempVbo: WebGLBuffer | null = null;

    if (!fbo || !colorTex) {
      throw new Error('Failed to allocate offscreen WebGL2 snapshot FBO.');
    }

    try {
      gl.bindTexture(gl.TEXTURE_2D, colorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, outW, outH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);

      const targetAspect = outW / outH;
      const liveAspect = this.layout.simWidth / Math.max(1, this.layout.simHeight);
      const sameAspect = Math.abs(targetAspect - liveAspect) < 0.025;

      if (sameAspect) {
        if (this.analyzeDirty) {
          this.runAnalysis(this.layout, this.base);
          this.analyzeDirty = false;
        }
        this.activeInstanceCount = this.packInstances(
          this.layout,
          this.base,
          true,
          this.instanceData
        );
        if (this.activeInstanceCount > 0 && this.instanceBuffer) {
          gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
          gl.bufferSubData(
            gl.ARRAY_BUFFER,
            0,
            this.instanceData.subarray(0, this.activeInstanceCount * INSTANCE_FLOATS)
          );
        }
        this.drawInstances(
          this.layout.simWidth,
          this.layout.simHeight,
          outW,
          outH,
          this.vao,
          this.activeInstanceCount
        );
      } else {
        const refMinCss = Math.max(320, Math.min(this.cssWidth, this.cssHeight));
        const exportScale = Math.max(1, Math.min(outW, outH) / refMinCss);
        const snapLayout = computeGridLayout(
          outW,
          outH,
          this.config.cellSize * exportScale,
          MAX_WEBGL2_CELLS
        );
        const snapBase = this.allocBaseArrays(snapLayout.cellCount);
        this.runAnalysis(snapLayout, snapBase);

        const snapInstances = new Float32Array(snapLayout.cellCount * INSTANCE_FLOATS);
        const snapCount = this.packInstances(snapLayout, snapBase, false, snapInstances);

        tempVao = gl.createVertexArray();
        tempVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, tempVbo);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          snapInstances.subarray(0, Math.max(1, snapCount) * INSTANCE_FLOATS),
          gl.STATIC_DRAW
        );
        this.bindVaoAttributes(gl, tempVao, tempVbo);

        this.drawInstances(outW, outH, outW, outH, tempVao, snapCount);
      }

      const raw = new Uint8Array(outW * outH * 4);
      gl.readPixels(0, 0, outW, outH, gl.RGBA, gl.UNSIGNED_BYTE, raw);

      // Flip rows vertically (WebGL bottom-left origin -> ImageData top-left origin)
      const flipped = new Uint8ClampedArray(outW * outH * 4);
      const rowLen = outW * 4;
      for (let y = 0; y < outH; y++) {
        const srcStart = (outH - 1 - y) * rowLen;
        flipped.set(raw.subarray(srcStart, srcStart + rowLen), y * rowLen);
      }

      return new ImageData(flipped, outW, outH);
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      if (tempVao) gl.deleteVertexArray(tempVao);
      if (tempVbo) gl.deleteBuffer(tempVbo);
      gl.deleteTexture(colorTex);
      gl.deleteFramebuffer(fbo);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.frameHook = null;

    const gl = this.gl;
    this.fluidSolver.dispose();
    if (gl) {
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.instanceBuffer) gl.deleteBuffer(this.instanceBuffer);
      if (this.glyphTexture) gl.deleteTexture(this.glyphTexture);
      if (this.program) gl.deleteProgram(this.program);
    }

    this.vao = null;
    this.instanceBuffer = null;
    this.glyphTexture = null;
    this.program = null;
    this.gl = null;
    this.canvas = null;
    this.sourcePixels = null;
    this.depthMap = null;
    this.analysisCanvas = null;
    this.analysisCtx = null;
  }
}
