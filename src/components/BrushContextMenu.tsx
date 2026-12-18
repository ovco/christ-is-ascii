import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  BRUSH_SHAPES,
  CONFIG_RANGES,
  DEFAULT_CONFIG,
  FORCE_MODES,
  applyIntensityMacro,
  applyTurbulenceMacro,
  getForceOption,
  getIntensityMacro,
  getTurbulenceMacro,
  isCompactViewport,
} from '../config/defaults';
import { getPalette } from '../config/palettes';
import type { AsciiConfig, BrushShape, ForceMode } from '../types';

export interface BrushShapeIconProps {
  shape: BrushShape;
  size?: number;
}

/**
 * Crisp architectural vector icon matching the GPU SDF brush footprints.
 */
export function BrushShapeIcon({ shape, size = 14 }: BrushShapeIconProps) {
  switch (shape) {
    case 'circle':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="8" cy="8" r="2" fill="currentColor" />
        </svg>
      );
    case 'cross':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6.4 2H9.6V6.4H14V9.6H9.6V14H6.4V9.6H2V6.4H6.4V2Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'diamond':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <polygon
            points="8,1.75 14.25,8 8,14.25 1.75,8"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="currentColor"
            fillOpacity="0.28"
          />
        </svg>
      );
    case 'bar':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <rect x="1.5" y="6.2" width="13" height="3.6" fill="currentColor" />
          <line x1="1.5" y1="3.5" x2="14.5" y2="3.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.45" />
          <line x1="1.5" y1="12.5" x2="14.5" y2="12.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.45" />
        </svg>
      );
  }
}

export interface BrushContextMenuProps {
  position: { x: number; y: number } | null;
  config: AsciiConfig;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  isZen: boolean;
  onUpdateConfig: (patch: Partial<AsciiConfig>) => void;
  onClose: () => void;
}

const BRUSH_EFFECT_LABELS: Record<ForceMode, string> = {
  ripple: 'WATER',
  tide: 'TIDE',
  wake: 'WAKE',
  'scan-beam': 'SWEEP',
  harmonic: 'HARMONIC',
  caustic: 'CAUSTIC',
  incense: 'INCENSE',
  navier: 'NAVIER',
  aurora: 'AURORA',
  rain: 'RAIN',
  'ink-bloom': 'BLOOM',
  flip: 'FLIP',
  magnetic: 'MAGNETIC',
  vortex: 'VORTEX',
  shockwave: 'SHOCK',
  crumble: 'CRUMBLE',
};

function formatCrossFormLabel(proportion: number): string {
  if (proportion <= 0.01) return 'EQUIL';
  if (proportion >= 0.99) return 'CHRISTIAN';
  return `${Math.round(proportion * 100)}% CHR`;
}

type DragAxis = 'x' | 'y' | 'xy' | null;
type DragMode = 'brush' | 'cross';

interface PreviewPulse {
  x: number;
  y: number;
  bornAt: number;
  durationMs: number;
  strength: number;
  isClick: boolean;
}

interface DragState {
  pointerId: number;
  mode: DragMode;
  startX: number;
  startY: number;
  startRadius: number;
  startHardness: number;
  lastRadius: number;
  lastHardness: number;
  startCrossProportion: number;
  startCrossThickness: number;
  lastCrossProportion: number;
  lastCrossThickness: number;
  maxTravel: number;
  hasDragged: boolean;
  localX: number;
  localY: number;
}

interface FootprintCache {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  key: string;
}

const MENU_WIDTH = 308;
const ESTIMATED_HEIGHT = 452;
const VIEWPORT_MARGIN = 10;

const STAGE_DEFAULT_W = 286;
const STAGE_DEFAULT_H = 78;
const SIZE_DRAG_PX = 160;
const HARDNESS_DRAG_PX = 110;
const CROSS_FORM_DRAG_PX = 140;
const CROSS_THICK_DRAG_PX = 100;
const CLICK_SLOP_PX = 4;

function turbOffset(x: number, y: number, t: number, turb: number): { dx: number; dy: number } {
  if (turb <= 0.005) return { dx: 0, dy: 0 };
  const amp = turb * 4.4;
  const dx =
    (Math.sin(y * 0.11 + t * 2.3) * 0.6 + Math.cos((x + y) * 0.08 - t * 1.7) * 0.4) * amp;
  const dy =
    (Math.cos(x * 0.09 - t * 2.1) * 0.6 + Math.sin((x - y) * 0.07 + t * 1.9) * 0.4) * amp;
  return { dx, dy };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampAndStep(value: number, min: number, max: number, step: number): number {
  const clamped = clamp(value, min, max);
  const stepped = Math.round((clamped - min) / step) * step + min;
  const bounded = clamp(stepped, min, max);
  return Math.round(bounded * 1000) / 1000;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function rgbToRgba(rgb: [number, number, number], alpha: number): string {
  const a = clamp(alpha, 0, 1);
  return `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${a.toFixed(3)})`;
}

/**
 * Traces the exact GPU SDF brush silhouette matching physics.wgsl / WebGl2AsciiEngine,
 * including parametric Equilateral <-> Christian/Latin cross proportion & arm thickness.
 */
function traceBrushShape(
  ctx: CanvasRenderingContext2D,
  shape: BrushShape,
  cx: number,
  cy: number,
  radius: number,
  maxHalfW = 128,
  crossProportion = 0.65,
  crossThickness = 0.22
): void {
  const r = Math.max(1.2, radius);
  ctx.beginPath();
  switch (shape) {
    case 'circle': {
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      return;
    }
    case 'cross': {
      const k = clamp(crossProportion, 0, 1);
      const t = clamp(crossThickness, 0.08, 0.55);
      const yTop = -1.0 + (-0.82 - -1.0) * k;
      const yBot = 1.0 + (1.38 - 1.0) * k;
      const yBar = 0.0 + (-0.34 - 0.0) * k;
      const wH = 1.0 + (0.88 - 1.0) * k;

      const armHalf = Math.max(1.4, Math.min(t, wH) * r);
      const barHalfW = Math.min(maxHalfW, Math.max(armHalf, wH * r));
      const barTop = (yBar - t) * r;
      const barBot = (yBar + t) * r;
      const topY = Math.min(yTop * r, barTop);
      const botY = Math.max(yBot * r, barBot);

      ctx.moveTo(cx - armHalf, cy + topY);
      ctx.lineTo(cx + armHalf, cy + topY);
      ctx.lineTo(cx + armHalf, cy + barTop);
      ctx.lineTo(cx + barHalfW, cy + barTop);
      ctx.lineTo(cx + barHalfW, cy + barBot);
      ctx.lineTo(cx + armHalf, cy + barBot);
      ctx.lineTo(cx + armHalf, cy + botY);
      ctx.lineTo(cx - armHalf, cy + botY);
      ctx.lineTo(cx - armHalf, cy + barBot);
      ctx.lineTo(cx - barHalfW, cy + barBot);
      ctx.lineTo(cx - barHalfW, cy + barTop);
      ctx.lineTo(cx - armHalf, cy + barTop);
      ctx.closePath();
      return;
    }
    case 'diamond': {
      const dr = Math.max(1.6, r * 1.25);
      ctx.moveTo(cx, cy - dr);
      ctx.lineTo(cx + dr, cy);
      ctx.lineTo(cx, cy + dr);
      ctx.lineTo(cx - dr, cy);
      ctx.closePath();
      return;
    }
    case 'bar': {
      const halfW = Math.min(maxHalfW, Math.max(2.8, r * 1.45));
      const halfH = Math.max(2.2, r * 0.22);
      ctx.rect(cx - halfW, cy - halfH, halfW * 2, halfH * 2);
      return;
    }
  }
}

function sdBox2D(qx: number, qy: number, bx: number, by: number): number {
  const dx = Math.abs(qx) - bx;
  const dy = Math.abs(qy) - by;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0);
}

/**
 * Exact GPU-parity brush distance metric matching physics.wgsl & WebGl2AsciiEngine:
 * Cross uses true center-to-radius outside feathering so Hardness=0% blooms smoothly
 * from center across radius while Hardness=100% cuts razor-sharp at arm edges.
 */
function evalBrushDist(
  dx: number,
  dy: number,
  r: number,
  shape: BrushShape,
  hardness: number,
  crossProportion: number,
  crossThickness: number
): number {
  const rad = Math.max(r, 1.0);
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  switch (shape) {
    case 'cross': {
      const px = dx / rad;
      const py = dy / rad;
      const k = clamp(crossProportion, 0, 1);
      const t = clamp(crossThickness, 0.08, 0.55);
      const yTop = -1.0 + (-0.82 - -1.0) * k;
      const yBot = 1.0 + (1.38 - 1.0) * k;
      const yMidV = 0.5 * (yTop + yBot);
      const hV = 0.5 * (yBot - yTop);
      const sdV = sdBox2D(px, py - yMidV, t, hV);

      const yBar = 0.0 + (-0.34 - 0.0) * k;
      const wH = 1.0 + (0.88 - 1.0) * k;
      const sdH = sdBox2D(px, py - yBar, wH, t);

      const sd = Math.min(sdV, sdH);
      if (sd <= 0.0) {
        return clamp(1.0 + sd / Math.max(t, 0.08), 0.0, 1.0);
      }
      const featherDenom = 0.68 + (0.04 - 0.68) * clamp(hardness, 0, 1);
      return 1.0 + sd / featherDenom;
    }
    case 'diamond':
      return (ax + ay) / (rad * 1.25);
    case 'bar':
      return Math.max(ax / (rad * 1.45), ay / (rad * 0.22));
    case 'circle':
    default:
      return Math.hypot(dx, dy) / rad;
  }
}

/**
 * Exact GPU-parity universal center-to-radius Hardness falloff mask:
 * h=0 -> velvety Gaussian falloff from center d=0 across radius
 * h=1 -> uniform flat-top architectural stamp to 90% radius with crisp cliff at 1.0
 */
function evalBrushMask(d: number, hardness: number): number {
  const h = clamp(hardness, 0, 1);
  const softMask = Math.exp(-d * d * 2.6) * (1.0 - smoothstep(0.95, 1.45, d));
  const inner = h * h * 0.9;
  const hardMask = 1.0 - smoothstep(inner, 1.0, d);
  const blend = Math.pow(h, 0.72);
  return clamp(softMask + (hardMask - softMask) * blend, 0, 1);
}

/**
 * Draws the live GPU-accurate SDF brush footprint with true center-to-radius Hardness falloff,
 * cached onto an offscreen canvas so steady frames incur zero per-pixel recomputation.
 */
function drawFeatheredFootprint(
  ctx: CanvasRenderingContext2D,
  cache: FootprintCache,
  cssW: number,
  cssH: number,
  shape: BrushShape,
  cx: number,
  cy: number,
  r: number,
  hardness: number,
  strengthNorm: number,
  accentRgb: [number, number, number],
  isLight: boolean,
  crossProportion = 0.72,
  crossThickness = 0.1
): void {
  const strengthMul = 0.78 + strengthNorm * 0.36;
  const peakAlpha = clamp((isLight ? 0.42 : 0.5) * (0.76 + hardness * 0.28) * strengthMul, 0.18, 0.78);
  const key = [
    cssW,
    cssH,
    shape,
    r.toFixed(2),
    hardness.toFixed(3),
    peakAlpha.toFixed(3),
    crossProportion.toFixed(3),
    crossThickness.toFixed(3),
    accentRgb[0].toFixed(3),
    accentRgb[1].toFixed(3),
    accentRgb[2].toFixed(3),
  ].join('|');

  if (cache.key !== key) {
    cache.key = key;
    if (cache.canvas.width !== cssW || cache.canvas.height !== cssH) {
      cache.canvas.width = cssW;
      cache.canvas.height = cssH;
    }
    const octx = cache.ctx ?? cache.canvas.getContext('2d');
    cache.ctx = octx;
    if (octx) {
      const img = octx.createImageData(cssW, cssH);
      const data = img.data;
      const ar = Math.round(accentRgb[0] * 255);
      const ag = Math.round(accentRgb[1] * 255);
      const ab = Math.round(accentRgb[2] * 255);

      const boundX = Math.ceil(r * 2.35 + 10);
      const boundY = Math.ceil(r * 2.15 + 10);
      const minX = Math.max(0, Math.floor(cx - boundX));
      const maxX = Math.min(cssW - 1, Math.ceil(cx + boundX));
      const minY = Math.max(0, Math.floor(cy - boundY));
      const maxY = Math.min(cssH - 1, Math.ceil(cy + boundY));

      for (let py = minY; py <= maxY; py++) {
        const dy = py + 0.5 - cy;
        const rowOff = py * cssW;
        for (let px = minX; px <= maxX; px++) {
          const dx = px + 0.5 - cx;
          const d = evalBrushDist(dx, dy, r, shape, hardness, crossProportion, crossThickness);
          if (d >= 1.48) continue;
          const mask = evalBrushMask(d, hardness);
          if (mask <= 0.002) continue;
          const idx = (rowOff + px) * 4;
          data[idx] = ar;
          data[idx + 1] = ag;
          data[idx + 2] = ab;
          data[idx + 3] = Math.round(mask * peakAlpha * 255);
        }
      }
      octx.putImageData(img, 0, 0);
    }
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(cache.canvas, 0, 0, cssW, cssH);
  ctx.restore();
}

/**
 * Renders a subtle, unmistakable signature kinetic field for all 16 ForceModes
 * with live turbulence curl jitter & flow displacement visual modulation.
 */
function drawModeAmbientField(
  ctx: CanvasRenderingContext2D,
  mode: ForceMode,
  shape: BrushShape,
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  hardness: number,
  strengthNorm: number,
  waveSpeed: number,
  turbulence: number,
  displacement: number,
  chromaSplit: number,
  elapsed: number,
  accentRgb: [number, number, number],
  hotRgb: [number, number, number],
  isLight: boolean,
  crossProportion = 0.65,
  crossThickness = 0.22
): void {
  const speed = 0.52 + 0.48 * clamp(waveSpeed, 0.3, 2.2);
  const turb = clamp(turbulence, 0, 1);
  const disp = clamp(displacement, 0, 1);
  const strengthMul = (0.56 + strengthNorm * 0.62) * (0.82 + disp * 0.34);
  const baseAlpha = (isLight ? 0.44 : 0.36) * strengthMul;
  const prismAlpha = baseAlpha * (0.35 + chromaSplit * 0.55);

  ctx.save();
  switch (mode) {
    case 'ripple': {
      // W-01 WATER RIPPLE: gentle concentric shallow-water wave + turbulent curl offset + echo crest
      const cycle = (elapsed * 0.42 * speed) % 1;
      const eased = 1 - Math.pow(1 - cycle, 1.8);
      const env = Math.sin(cycle * Math.PI) * (1 - cycle * 0.48);
      const waveR = r * 0.78 + eased * (40 + disp * 10);
      const j = turbOffset(cx, cy, elapsed * speed, turb * 0.65);

      if (env > 0.01) {
        traceBrushShape(ctx, shape, cx + j.dx, cy + j.dy, waveR, w * 0.48, crossProportion, crossThickness);
        ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * env * 0.9);
        ctx.lineWidth = 2.5 - hardness * 1.3;
        ctx.stroke();

        const echoR = Math.max(4, waveR - (6 + (1 - hardness) * 5));
        traceBrushShape(ctx, shape, cx - j.dx * 0.5, cy - j.dy * 0.5, echoR, w * 0.48, crossProportion, crossThickness);
        ctx.strokeStyle = rgbToRgba(hotRgb, prismAlpha * env * 0.55);
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
      break;
    }

    case 'tide': {
      // W-02 RADIAL TIDE: continuous rhythmic train of 3 concentric shaped tidal rings (hardness-coupled width)
      const count = 3;
      const ringW = 0.85 + (1 - hardness) * 2.4;
      for (let i = 0; i < count; i++) {
        const p = (elapsed * 0.38 * speed + i / count) % 1;
        const ringR = r * 0.52 + p * (44 + disp * 10);
        const fade = Math.sin(p * Math.PI) * (1 - p * 0.45);
        if (fade <= 0.01) continue;
        const j = turbOffset(cx + i * 19, cy - i * 13, elapsed * speed, turb * 0.55);
        traceBrushShape(ctx, shape, cx + j.dx, cy + j.dy, ringR, w * 0.48, crossProportion, crossThickness);
        const col = i === 1 ? hotRgb : accentRgb;
        if (hardness < 0.72) {
          ctx.strokeStyle = rgbToRgba(col, (i === 1 ? prismAlpha : baseAlpha) * fade * (1 - hardness) * 0.34);
          ctx.lineWidth = ringW + 2.4 * (1 - hardness);
          ctx.stroke();
        }
        ctx.strokeStyle = rgbToRgba(col, (i === 1 ? prismAlpha : baseAlpha) * fade * (0.68 + hardness * 0.32));
        ctx.lineWidth = 0.85 + (1 - hardness) * 1.1;
        ctx.stroke();
      }
      break;
    }

    case 'wake': {
      // W-03 SILK WAKE: flowing laminar silk streamlines & luminous trailing bow-wake
      const flowX = ((elapsed * 54 * speed) % (w + 60)) - 30;
      const ribbonOffsets = [-15, 0, 15];
      for (let i = 0; i < ribbonOffsets.length; i++) {
        const yOff = ribbonOffsets[i];
        const isCenter = i === 1;
        ctx.beginPath();
        for (let x = 4; x <= w - 4; x += 6) {
          const dx = (x - cx) / Math.max(18, r * 1.6);
          const deflect =
            Math.exp(-dx * dx * 1.2) *
            (yOff === 0
              ? Math.sin(elapsed * 2.2 * speed) * (2.2 + disp * 2.5)
              : Math.sign(yOff) * (4 + r * 0.14 + disp * 3.5));
          const undulate =
            Math.sin(x * 0.045 - elapsed * 3.1 * speed + i * 1.1) * (1.8 + turb * 3.6);
          const y = cy + yOff + deflect + undulate;
          if (x === 4) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(flowX - 65, 0, flowX + 55, 0);
        const c = isCenter ? accentRgb : hotRgb;
        const a = (isCenter ? baseAlpha : prismAlpha) * (isCenter ? 0.92 : 0.6);
        grad.addColorStop(0, rgbToRgba(c, a * 0.14));
        grad.addColorStop(0.5, rgbToRgba(c, a));
        grad.addColorStop(1, rgbToRgba(c, a * 0.14));
        ctx.strokeStyle = grad;
        ctx.lineWidth = isCenter ? 1.5 : 1.0;
        ctx.stroke();
      }

      const wakeGrad = ctx.createLinearGradient(cx - r * 2.8, cy, cx + r * 0.8, cy);
      wakeGrad.addColorStop(0, rgbToRgba(accentRgb, 0));
      wakeGrad.addColorStop(0.65, rgbToRgba(accentRgb, baseAlpha * 0.34));
      wakeGrad.addColorStop(1, rgbToRgba(accentRgb, 0));
      ctx.fillStyle = wakeGrad;
      ctx.fillRect(cx - r * 2.8, cy - Math.max(6, r * 0.55), r * 3.6, Math.max(12, r * 1.1));
      break;
    }

    case 'scan-beam': {
      // W-04 LIGHT SWEEP: architectural diagonal light shaft
      const frac = ((elapsed * 0.28 * speed) % 1.44) - 0.22;
      const beamHalfW = clamp((1 - hardness) * 14 + 4.5 + r * 0.15 + disp * 4, 4.5, 24);
      const isHoriz = shape === 'bar';
      const j = turbOffset(cx, cy, elapsed * speed, turb * 0.45);

      ctx.save();
      if (isHoriz) {
        const beamY = frac * h + j.dy * 0.5;
        const grad = ctx.createLinearGradient(0, beamY - beamHalfW, 0, beamY + beamHalfW);
        grad.addColorStop(0, rgbToRgba(accentRgb, 0));
        grad.addColorStop(0.5, rgbToRgba(accentRgb, baseAlpha * 0.92));
        grad.addColorStop(1, rgbToRgba(accentRgb, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(0, beamY - beamHalfW, w, beamHalfW * 2);

        ctx.beginPath();
        ctx.moveTo(0, beamY);
        ctx.lineTo(w, beamY);
        ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * (0.7 + hardness * 0.45));
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        const beamX = frac * (w + 36) - 18 + j.dx * 0.5;
        ctx.translate(beamX, cy);
        ctx.rotate(0.31);
        const grad = ctx.createLinearGradient(-beamHalfW, 0, beamHalfW, 0);
        grad.addColorStop(0, rgbToRgba(accentRgb, 0));
        grad.addColorStop(0.5, rgbToRgba(accentRgb, baseAlpha * 0.95));
        grad.addColorStop(1, rgbToRgba(accentRgb, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(-beamHalfW, -h, beamHalfW * 2, h * 2);

        ctx.beginPath();
        ctx.moveTo(0, -h);
        ctx.lineTo(0, h);
        ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * (0.75 + hardness * 0.4));
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      if (shape === 'cross') {
        const crossY = cy + Math.sin(elapsed * 1.1 * speed) * 8;
        const cGrad = ctx.createLinearGradient(0, crossY - beamHalfW * 0.7, 0, crossY + beamHalfW * 0.7);
        cGrad.addColorStop(0, rgbToRgba(hotRgb, 0));
        cGrad.addColorStop(0.5, rgbToRgba(hotRgb, prismAlpha * 0.62));
        cGrad.addColorStop(1, rgbToRgba(hotRgb, 0));
        ctx.fillStyle = cGrad;
        ctx.fillRect(0, crossY - beamHalfW * 0.7, w, beamHalfW * 1.4);
      }
      break;
    }

    case 'harmonic': {
      // W-05 HARMONIC: dual-source interference waves orbiting gently across center
      const orbitX = 28 + Math.sin(elapsed * 0.72 * speed) * (6 + disp * 4);
      const orbitY = Math.cos(elapsed * 0.94 * speed) * (4.5 + turb * 3);
      const sources: Array<{ x: number; y: number; rgb: [number, number, number]; alpha: number; offset: number }> = [
        { x: cx - orbitX, y: cy + orbitY, rgb: accentRgb, alpha: baseAlpha * 0.85, offset: 0 },
        { x: cx + orbitX, y: cy - orbitY, rgb: hotRgb, alpha: prismAlpha * 0.92, offset: 0.35 },
      ];

      for (const src of sources) {
        for (let k = 0; k < 2; k++) {
          const p = (elapsed * 0.44 * speed + src.offset + k * 0.5) % 1;
          const waveR = 6 + p * (r + 34);
          const fade = Math.sin(p * Math.PI) * (1 - p * 0.45);
          if (fade <= 0.01) continue;
          traceBrushShape(ctx, shape, src.x, src.y, waveR, w * 0.46, crossProportion, crossThickness);
          ctx.strokeStyle = rgbToRgba(src.rgb, src.alpha * fade);
          ctx.lineWidth = 1.15;
          ctx.stroke();
        }
        ctx.fillStyle = rgbToRgba(src.rgb, src.alpha * 1.15);
        ctx.fillRect(src.x - 1, src.y - 1, 2, 2);
      }
      break;
    }

    case 'caustic': {
      // W-06 CAUSTIC DRIFT: refracted cathedral water caustic filaments
      const t = elapsed * 1.05 * speed;
      const kScale = 0.032 + (1 - clamp((r - 8) / 19, 0, 1)) * 0.024;
      const strands = 4;
      for (let i = 0; i < strands; i++) {
        const yBase = ((i + 0.65) / strands) * h;
        const isAccent = i % 2 === 0;
        const rgb = isAccent ? accentRgb : hotRgb;
        const alpha = (isAccent ? baseAlpha : prismAlpha) * (0.58 + hardness * 0.38);

        ctx.beginPath();
        for (let x = 0; x <= w; x += 5) {
          const ph1 = x * kScale + t * (0.9 + i * 0.14) + i * 1.55;
          const ph2 = x * kScale * 0.62 - t * 0.72 + yBase * 0.05;
          const y =
            yBase +
            Math.sin(ph1) * (6.5 + disp * 3.5) +
            Math.cos(ph2) * (3.5 + turb * 3.5);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgbToRgba(rgb, alpha);
        ctx.lineWidth = isAccent ? 1.45 - hardness * 0.35 : 1.0;
        ctx.stroke();
      }
      break;
    }

    case 'incense': {
      // W-07 INCENSE PLUME: buoyant rising smoke curls drifting upward with curl turbulence
      const t = elapsed * 1.15 * speed;
      const wisps = 4;
      for (let i = 0; i < wisps; i++) {
        const xBase = cx + (i - 1.5) * (15 + r * 0.25);
        const isAccent = i % 2 === 0;
        const col = isAccent ? accentRgb : hotRgb;
        const alpha = (isAccent ? baseAlpha : prismAlpha) * 0.92;
        const curlAmp = 6 + turb * 12 + disp * 4;

        ctx.beginPath();
        for (let step = 0; step <= 18; step++) {
          const u = step / 18; // 0 = bottom origin, 1 = rising top
          const y = h - 3 - u * (h - 6);
          const sway1 = Math.sin(u * 5.2 - t * (1.7 + i * 0.22) + i * 1.4) * curlAmp * (0.35 + u * 0.85);
          const sway2 = Math.cos(u * 9.5 - t * 2.4 + i * 2.1) * (2.0 + turb * 4.5) * u;
          const x = xBase + sway1 + sway2;
          if (step === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, rgbToRgba(col, alpha * 0.18));
        grad.addColorStop(0.45, rgbToRgba(col, alpha));
        grad.addColorStop(1, rgbToRgba(col, 0));
        ctx.strokeStyle = grad;
        ctx.lineWidth = isAccent ? 2.2 - hardness * 0.8 : 1.3;
        ctx.stroke();

        // Drifting luminous incense mote rising along plume
        const moteU = (elapsed * (0.28 + i * 0.05) * speed + i * 0.27) % 1;
        const moteY = h - 4 - moteU * (h - 8);
        const moteX =
          xBase + Math.sin(moteU * 5.2 - t * (1.7 + i * 0.22) + i * 1.4) * curlAmp * (0.35 + moteU * 0.85);
        ctx.fillStyle = rgbToRgba(col, alpha * Math.sin(moteU * Math.PI) * 1.1);
        ctx.fillRect(moteX - 1, moteY - 1, 2, 2);
      }
      break;
    }

    case 'navier': {
      // W-08 NAVIER: smooth swirling divergence-free Navier-Stokes dipole streamlines & vorticity filaments
      const t = elapsed * 1.15 * speed;
      const lobeSep = 24 + r * 0.45;
      const lobes = [
        { ox: cx - lobeSep, oy: cy - 3, dir: 1, col: accentRgb, alpha: baseAlpha * 0.94 },
        { ox: cx + lobeSep, oy: cy + 3, dir: -1, col: hotRgb, alpha: prismAlpha * 0.96 },
      ];
      for (let l = 0; l < lobes.length; l++) {
        const lobe = lobes[l];
        for (let s = 0; s < 3; s++) {
          const baseAngle = t * lobe.dir * (0.9 + s * 0.12) + (s / 3) * Math.PI * 2;
          ctx.beginPath();
          const steps = 26;
          for (let k = 0; k <= steps; k++) {
            const u = k / steps;
            const rad = 5 + u * (19 + r * 0.52 + disp * 8);
            const theta = baseAngle + lobe.dir * u * (Math.PI * 1.9 + turb * 1.25);
            const curlShift = Math.sin(u * 8.5 - t * 2.1 + s + l * 1.7) * (1.2 + turb * 3.0);
            const px = lobe.ox + Math.cos(theta) * (rad + curlShift);
            const py = lobe.oy + Math.sin(theta) * ((rad + curlShift) * 0.68);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = rgbToRgba(lobe.col, lobe.alpha * (0.58 + (1 - s / 3) * 0.36));
          ctx.lineWidth = s === 0 ? 1.45 : 0.95;
          ctx.stroke();
        }
      }
      // Central laminar shear filament connecting dipole vortices
      ctx.beginPath();
      for (let x = 14; x <= w - 14; x += 6) {
        const nx = (x - cx) / Math.max(24, w * 0.42);
        const shear = Math.sin(nx * Math.PI * 1.4 - t * 1.6) * (6 + turb * 5.5) * Math.exp(-nx * nx * 0.7);
        const y = cy + shear;
        if (x === 14) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * 0.72);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      break;
    }

    case 'aurora': {
      // W-09 AURORA VEIL: flowing luminous ribbon waves with vertical shimmering curtain
      const t = elapsed * 0.95 * speed;
      const ribbons = 2;
      for (let i = 0; i < ribbons; i++) {
        const isPrimary = i === 0;
        const col = isPrimary ? accentRgb : hotRgb;
        const alpha = (isPrimary ? baseAlpha : prismAlpha) * 0.95;
        const yMid = cy + (isPrimary ? -5 : 7);
        const curtainH = 15 + disp * 10 + (1 - hardness) * 6;

        // Soft vertical aurora curtain glow
        ctx.beginPath();
        for (let x = 0; x <= w; x += 6) {
          const y =
            yMid +
            Math.sin(x * 0.028 - t * (1.2 + i * 0.3) + i * 2.0) * (7 + turb * 5) +
            Math.cos(x * 0.055 + t * 0.8) * (2.5 + turb * 2.5);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgbToRgba(col, alpha);
        ctx.lineWidth = isPrimary ? 1.7 : 1.2;
        ctx.stroke();

        // Shimmering vertical light curtains descending from ribbon
        for (let x = 10; x < w - 6; x += 14) {
          const spineY =
            yMid +
            Math.sin(x * 0.028 - t * (1.2 + i * 0.3) + i * 2.0) * (7 + turb * 5) +
            Math.cos(x * 0.055 + t * 0.8) * (2.5 + turb * 2.5);
          const shimmer = 0.45 + 0.55 * Math.sin(x * 0.09 + t * 2.4 + i);
          const grad = ctx.createLinearGradient(0, spineY - curtainH * 0.6, 0, spineY + curtainH);
          grad.addColorStop(0, rgbToRgba(col, 0));
          grad.addColorStop(0.35, rgbToRgba(col, alpha * 0.48 * shimmer));
          grad.addColorStop(1, rgbToRgba(col, 0));
          ctx.fillStyle = grad;
          ctx.fillRect(x - 3, spineY - curtainH * 0.6, 6, curtainH * 1.6);
        }
      }
      break;
    }

    case 'rain': {
      // W-10 RAIN DROPS: contemplative multi-droplet impacts expanding across the pad
      const drops = [
        { fx: 0.2, fy: 0.32, phase: 0.0, alt: false },
        { fx: 0.78, fy: 0.28, phase: 0.23, alt: true },
        { fx: 0.48, fy: 0.62, phase: 0.47, alt: false },
        { fx: 0.84, fy: 0.72, phase: 0.68, alt: true },
        { fx: 0.26, fy: 0.74, phase: 0.84, alt: false },
      ];
      for (const d of drops) {
        const p = (elapsed * 0.52 * speed + d.phase) % 1;
        const j = turbOffset(d.fx * w, d.fy * h, elapsed * speed, turb * 0.55);
        const dx = d.fx * w + j.dx;
        const dy = d.fy * h + j.dy;
        const col = d.alt ? hotRgb : accentRgb;
        const alpha = (d.alt ? prismAlpha : baseAlpha) * Math.sin(p * Math.PI) * (1 - p * 0.35);
        if (alpha <= 0.01) continue;

        const ringR = 2.5 + p * (14 + r * 0.55 + disp * 8);
        traceBrushShape(ctx, shape, dx, dy, ringR, w * 0.34, crossProportion, crossThickness);
        ctx.strokeStyle = rgbToRgba(col, alpha * 1.05);
        ctx.lineWidth = 1.15;
        ctx.stroke();

        if (p < 0.25) {
          ctx.fillStyle = rgbToRgba(col, (1 - p / 0.25) * baseAlpha * 1.25);
          ctx.fillRect(dx - 1.2, dy - 1.2, 2.4, 2.4);
        }
      }
      break;
    }

    case 'ink-bloom': {
      // W-11 INK BLOOM: organic watercolor/ink diffusion lobes & capillary filaments
      const t = elapsed * 0.85 * speed;
      const lobes = 2;
      for (let layer = 0; layer < lobes; layer++) {
        const isOuter = layer === 0;
        const col = isOuter ? accentRgb : hotRgb;
        const alpha = (isOuter ? baseAlpha : prismAlpha) * (isOuter ? 0.88 : 0.75);
        const baseRad = (isOuter ? r * 0.92 + 12 : r * 0.62 + 6) + Math.sin(t * 1.1 + layer) * 3.5;

        ctx.beginPath();
        const segs = 40;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const f1 = Math.sin(a * 3 + t * 1.2 + layer) * (0.18 + turb * 0.22);
          const f2 = Math.cos(a * 5 - t * 1.6 + layer * 1.9) * (0.11 + disp * 0.16);
          const f3 = Math.sin(a * 7 + t * 0.9) * (0.05 + turb * 0.1);
          const rad = Math.max(4, baseRad * (1 + f1 + f2 + f3));
          const px = cx + Math.cos(a) * rad * 1.35;
          const py = cy + Math.sin(a) * rad * 0.78;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = rgbToRgba(col, alpha * 0.22);
        ctx.fill();
        ctx.strokeStyle = rgbToRgba(col, alpha * 0.95);
        ctx.lineWidth = isOuter ? 1.25 : 0.95;
        ctx.stroke();
      }
      break;
    }

    case 'flip': {
      // W-12 FLIP: lively swirling incompressible PIC/FLIP micro-particles advecting in fluid currents
      const t = elapsed * 1.35 * speed;
      const count = 24;
      const rxBase = Math.min(w * 0.42, r * 1.55 + 32 + disp * 10);
      const ryBase = Math.min(h * 0.4, r * 0.85 + 12 + disp * 5);
      for (let i = 0; i < count; i++) {
        const ring = i % 3;
        const frac = i / count;
        const dir = ring === 1 ? -1 : 1;
        const orbitSpd = (0.78 + ring * 0.26 + turb * 0.35) * dir;
        const a = frac * Math.PI * 2 + t * orbitSpd;
        const aPrev = a - 0.28 * orbitSpd;
        const radScale = 0.42 + ring * 0.28 + Math.sin(t * 1.7 + i * 1.9) * (0.08 + turb * 0.12);
        const swirl = Math.sin(a * 2 + t * 1.4 + i) * (2.2 + turb * 4.2);

        const px = cx + Math.cos(a) * rxBase * radScale + swirl;
        const py = cy + Math.sin(a) * ryBase * radScale + Math.cos(a * 3 - t) * (1.2 + turb * 2.4);
        const qx = cx + Math.cos(aPrev) * rxBase * radScale + swirl * 0.7;
        const qy = cy + Math.sin(aPrev) * ryBase * radScale + Math.cos(aPrev * 3 - t) * (1.2 + turb * 2.4);

        const isAccent = i % 3 !== 2;
        const col = isAccent ? accentRgb : hotRgb;
        const alpha = (isAccent ? baseAlpha : prismAlpha) * (0.7 + 0.3 * Math.sin(t * 2.2 + i));

        // Short incompressible advection velocity tail
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(px, py);
        ctx.strokeStyle = rgbToRgba(col, alpha * 0.62);
        ctx.lineWidth = 1.05;
        ctx.stroke();

        // Crisp Lagrangian FLIP particle head
        ctx.fillStyle = rgbToRgba(col, clamp(alpha * 1.18, 0, 0.96));
        ctx.fillRect(px - 1.25, py - 1.25, 2.5, 2.5);
      }
      break;
    }

    case 'magnetic': {
      // W-13 MAGNETIC: ferrofluid radial dipole field-line arcs pulsing outward/inward with curl sway
      const t = elapsed * 1.15 * speed;
      const polarity = Math.sin(t * 0.9);
      const rays = 10;
      const maxRayR = Math.min(w * 0.44, r + 32 + disp * 12);
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + Math.sin(t * 0.6) * 0.14;
        const isAccent = i % 2 === 0;
        const col = isAccent ? accentRgb : hotRgb;
        const alpha = (isAccent ? baseAlpha : prismAlpha) * 0.92;
        const p = (elapsed * 0.48 * speed + i * 0.1) % 1;
        const dirP = polarity >= 0 ? p : 1 - p;
        const rStart = Math.max(5, r * 0.45);
        const rEnd = maxRayR;
        const bend = Math.sin(t * 1.8 + i * 1.3) * (3 + turb * 7);

        ctx.beginPath();
        const sx = cx + Math.cos(a) * rStart;
        const sy = cy + Math.sin(a) * rStart * 0.68;
        const ex = cx + Math.cos(a) * rEnd;
        const ey = cy + Math.sin(a) * rEnd * 0.68;
        const mx = (sx + ex) * 0.5 - Math.sin(a) * bend;
        const my = (sy + ey) * 0.5 + Math.cos(a) * bend * 0.68;
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.strokeStyle = rgbToRgba(col, alpha * 0.58);
        ctx.lineWidth = 1.0;
        ctx.stroke();

        // Moving magnetic field mote riding the curve
        const u = dirP;
        const iu = 1 - u;
        const px = iu * iu * sx + 2 * iu * u * mx + u * u * ex;
        const py = iu * iu * sy + 2 * iu * u * my + u * u * ey;
        ctx.fillStyle = rgbToRgba(col, alpha * Math.sin(p * Math.PI) * 1.25);
        ctx.fillRect(px - 1.3, py - 1.3, 2.6, 2.6);
      }
      break;
    }

    case 'vortex': {
      // W-14 VORTEX: bold high-velocity kinetic orbital vortex arms + orbiting sparks
      const t = elapsed * 2.15 * speed;
      const arms = 4;
      const maxR = Math.min(w * 0.44, r + 34 + disp * 12);
      for (let arm = 0; arm < arms; arm++) {
        const baseA = (arm / arms) * Math.PI * 2 + t;
        const isAccent = arm % 2 === 0;
        const col = isAccent ? accentRgb : hotRgb;
        const alpha = (isAccent ? baseAlpha : prismAlpha) * 1.02;

        ctx.beginPath();
        const steps = 26;
        for (let k = 0; k <= steps; k++) {
          const u = k / steps;
          const rad = 3.5 + u * maxR;
          const theta = baseA + u * (Math.PI * 2.65 + turb * 1.35);
          const wobble = Math.sin(u * 12 - t * 2.4 + arm) * turb * 2.4;
          const px = cx + Math.cos(theta) * (rad + wobble);
          const py = cy + Math.sin(theta) * ((rad + wobble) * 0.64);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = rgbToRgba(col, alpha * 0.88);
        ctx.lineWidth = isAccent ? 1.6 : 1.15;
        ctx.stroke();

        // Orbiting kinetic glyph spark
        const sparkU = (elapsed * 0.65 * speed + arm * 0.25) % 1;
        const sRad = 5 + sparkU * maxR;
        const sTheta = baseA + sparkU * (Math.PI * 2.65 + turb * 1.35);
        const spx = cx + Math.cos(sTheta) * sRad;
        const spy = cy + Math.sin(sTheta) * (sRad * 0.64);
        ctx.fillStyle = rgbToRgba(col, alpha * 1.15);
        ctx.fillRect(spx - 1.4, spy - 1.4, 2.8, 2.8);
      }
      break;
    }

    case 'shockwave': {
      // W-15 SHOCKWAVE: optical dispersion wavefronts — Hardness shifts misty broad swells -> razor-crisp rings
      const waves = 2;
      const softHaloW = 1.2 + (1 - hardness) * 5.2;
      const coreW = 0.85 + (1 - hardness) * 1.35;
      for (let i = 0; i < waves; i++) {
        const p = (elapsed * 0.56 * speed + i * 0.5) % 1;
        const eased = 1 - Math.pow(1 - p, 2.3);
        const fade = Math.pow(1 - p, 1.32);
        if (fade <= 0.02) continue;
        const blastR = r * 0.45 + eased * (46 + disp * 16);
        const j = turbOffset(cx + i * 29, cy - i * 17, elapsed * speed * 1.4, turb * 0.72);

        if (hardness < 0.85) {
          traceBrushShape(ctx, shape, cx + j.dx, cy + j.dy, blastR, w * 0.48, crossProportion, crossThickness);
          ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * fade * (1 - hardness) * 0.36);
          ctx.lineWidth = softHaloW * (1 - p * 0.35);
          ctx.stroke();
        }

        traceBrushShape(ctx, shape, cx + j.dx, cy + j.dy, blastR, w * 0.48, crossProportion, crossThickness);
        ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * fade * (0.78 + hardness * 0.38));
        ctx.lineWidth = Math.max(0.75, coreW * (1 - p * 0.3));
        ctx.stroke();

        const trailR = Math.max(4, blastR - (3.5 + (1 - hardness) * 4.5));
        traceBrushShape(ctx, shape, cx - j.dx * 0.55, cy - j.dy * 0.55, trailR, w * 0.48, crossProportion, crossThickness);
        ctx.strokeStyle = rgbToRgba(hotRgb, prismAlpha * fade * 0.88);
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }
      break;
    }

    case 'crumble': {
      // W-16 CRUMBLE: detaching micro-tiles falling under gravity, bouncing on pad floor & reforming
      const floorY = h - 4;
      const tiles = 14;
      for (let i = 0; i < tiles; i++) {
        const frac = (i + 0.5) / tiles;
        const p = (elapsed * 0.34 * speed + i * 0.19) % 1;
        const origX = cx + (frac - 0.5) * Math.min(w * 0.68, r * 3.8 + 44);
        const origY = cy + Math.sin(i * 2.1) * (r * 0.45);
        const isAccent = i % 3 !== 1;
        const col = isAccent ? accentRgb : hotRgb;

        let px = origX;
        let py = origY;
        let rot = 0;
        let alpha = (isAccent ? baseAlpha : prismAlpha) * 1.05;

        if (p < 0.72) {
          // Free-fall + turbulent horizontal air drift + floor bounce (restitution 0.45)
          const ft = p / 0.72;
          const airDrift = Math.sin(ft * 6.5 + i * 1.7) * (3 + turb * 10 + disp * 4) * ft;
          const fallY = origY - 4 * Math.sin(Math.min(1, ft * 4) * Math.PI) + ft * ft * (floorY - origY + 26);
          if (fallY > floorY) {
            const over = fallY - floorY;
            const bounceH = Math.abs(Math.sin(over * 0.16)) * Math.max(0, 14 - over * 0.25) * 0.45;
            py = floorY - bounceH;
          } else {
            py = fallY;
          }
          px = clamp(origX + airDrift, 4, w - 4);
          rot = Math.sin(ft * 5.2 + i) * (0.28 + turb * 0.26);
        } else {
          // Graceful auto-reform glide back to origin
          const ht = (p - 0.72) / 0.28;
          const ease = ht * ht * (3 - 2 * ht);
          const airDrift = Math.sin(6.5 + i * 1.7) * (3 + turb * 10 + disp * 4);
          px = clamp(origX + airDrift * (1 - ease), 4, w - 4);
          py = floorY + (origY - floorY) * ease;
          rot = Math.sin(5.2 + i) * 0.35 * (1 - ease);
          alpha *= 0.65 + 0.35 * Math.sin(ht * Math.PI);
        }

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.fillStyle = rgbToRgba(col, clamp(alpha, 0, 0.95));
        ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
        ctx.restore();
      }
      // Subtle floor line glint
      ctx.strokeStyle = rgbToRgba(accentRgb, baseAlpha * 0.3);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(10, floorY + 1.5);
      ctx.lineTo(w - 10, floorY + 1.5);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

/**
 * Renders animated interactive click & calibration confirmation pulses inside the preview pad.
 */
function drawPreviewPulses(
  ctx: CanvasRenderingContext2D,
  pulses: PreviewPulse[],
  now: number,
  mode: ForceMode,
  shape: BrushShape,
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  hardness: number,
  strengthNorm: number,
  chromaSplit: number,
  accentRgb: [number, number, number],
  hotRgb: [number, number, number],
  isLight: boolean,
  crossProportion = 0.65,
  crossThickness = 0.22
): void {
  if (pulses.length === 0) return;

  const strengthBoost = 0.72 + strengthNorm * 0.48;
  const maxWidth = w * 0.48;

  ctx.save();
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i];
    const age = (now - p.bornAt) / p.durationMs;
    if (age >= 1) {
      pulses.splice(i, 1);
      continue;
    }

    const eased = 1 - Math.pow(1 - age, 2.2);
    const fade = Math.pow(1 - age, 1.38) * p.strength * strengthBoost;
    const travel = p.isClick ? 78 : 56;
    const waveR = Math.max(4, r * 0.62 + eased * travel);
    const primaryAlpha = clamp(fade * (isLight ? 0.88 : 0.86), 0, 0.96);

    // Soft outer luminous halo on soft brush hardness
    if (hardness < 0.78) {
      ctx.save();
      if (mode === 'wake') {
        ctx.translate(p.x, p.y);
        ctx.scale(1.38, 0.84);
        traceBrushShape(ctx, shape, 0, 0, waveR, maxWidth, crossProportion, crossThickness);
      } else {
        traceBrushShape(ctx, shape, p.x, p.y, waveR, maxWidth, crossProportion, crossThickness);
      }
      ctx.strokeStyle = rgbToRgba(accentRgb, primaryAlpha * (1 - hardness) * 0.36);
      ctx.lineWidth = 4.6 * (1 - hardness) + 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // Crisp primary wavefront crest
    ctx.save();
    if (mode === 'wake') {
      ctx.translate(p.x, p.y);
      ctx.scale(1.38, 0.84);
      traceBrushShape(ctx, shape, 0, 0, waveR, maxWidth, crossProportion, crossThickness);
    } else {
      traceBrushShape(ctx, shape, p.x, p.y, waveR, maxWidth, crossProportion, crossThickness);
    }
    ctx.strokeStyle = rgbToRgba(accentRgb, primaryAlpha);
    ctx.lineWidth = 1.2 + (1 - hardness) * 0.9;
    ctx.stroke();
    ctx.restore();

    // Secondary prism echo crest
    if (age > 0.11) {
      const echoAge = (age - 0.11) / 0.89;
      const echoEased = 1 - Math.pow(1 - echoAge, 2.0);
      const echoFade = Math.pow(1 - echoAge, 1.55) * p.strength * strengthBoost * (0.4 + chromaSplit * 0.55);
      const echoR = Math.max(3.5, r * 0.45 + echoEased * (travel * 0.78));

      ctx.save();
      if (mode === 'wake') {
        ctx.translate(p.x, p.y);
        ctx.scale(1.38, 0.84);
        traceBrushShape(ctx, shape, 0, 0, echoR, maxWidth, crossProportion, crossThickness);
      } else {
        traceBrushShape(ctx, shape, p.x, p.y, echoR, maxWidth, crossProportion, crossThickness);
      }
      ctx.strokeStyle = rgbToRgba(hotRgb, clamp(echoFade * (isLight ? 0.72 : 0.76), 0, 0.85));
      ctx.lineWidth = 1.0;
      ctx.stroke();
      ctx.restore();
    }

    // Mode-specific click burst accent
    if (p.isClick && mode === 'harmonic') {
      const mirrorX = cx + (cx - p.x) * 0.65;
      const mirrorY = cy + (cy - p.y) * 0.65;
      traceBrushShape(ctx, shape, mirrorX, mirrorY, waveR * 0.84, maxWidth, crossProportion, crossThickness);
      ctx.strokeStyle = rgbToRgba(hotRgb, primaryAlpha * 0.55);
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else if (p.isClick && mode === 'rain') {
      const satR = waveR * 0.56;
      traceBrushShape(ctx, shape, p.x - 18, p.y - 8, satR, maxWidth, crossProportion, crossThickness);
      ctx.strokeStyle = rgbToRgba(hotRgb, primaryAlpha * 0.55);
      ctx.lineWidth = 1.0;
      ctx.stroke();
      traceBrushShape(ctx, shape, p.x + 20, p.y + 7, satR * 0.85, maxWidth, crossProportion, crossThickness);
      ctx.stroke();
    } else if (p.isClick && mode === 'incense') {
      const driftY = p.y - eased * 24;
      traceBrushShape(ctx, shape, p.x + Math.sin(age * 8) * 5, driftY, waveR * 0.68, maxWidth, crossProportion, crossThickness);
      ctx.strokeStyle = rgbToRgba(hotRgb, primaryAlpha * 0.6);
      ctx.lineWidth = 1.0;
      ctx.stroke();
    } else if (p.isClick && mode === 'navier') {
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        const vortexR = 5 + eased * 20;
        const vx = p.x + side * (8 + eased * 12);
        ctx.arc(vx, p.y, vortexR, side > 0 ? 0 : Math.PI, side > 0 ? Math.PI * 1.45 : Math.PI * 2.45);
        ctx.strokeStyle = rgbToRgba(hotRgb, primaryAlpha * 0.72);
        ctx.lineWidth = 1.15;
        ctx.stroke();
      }
    } else if (p.isClick && mode === 'flip') {
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2 + eased * 1.4;
        const rad = 4 + eased * 28;
        const sx = p.x + Math.cos(ang) * rad * 1.25;
        const sy = p.y + Math.sin(ang) * rad * 0.75;
        ctx.fillStyle = rgbToRgba(k % 2 === 0 ? accentRgb : hotRgb, primaryAlpha * 0.9);
        ctx.fillRect(sx - 1.3, sy - 1.3, 2.6, 2.6);
      }
    } else if (p.isClick && mode === 'shockwave') {
      traceBrushShape(ctx, shape, p.x, p.y, waveR * 1.18, maxWidth, crossProportion, crossThickness);
      ctx.strokeStyle = rgbToRgba(hotRgb, primaryAlpha * 0.72);
      ctx.lineWidth = 0.9 + (1 - hardness) * 1.4;
      ctx.stroke();
    } else if (p.isClick && mode === 'crumble') {
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + 0.4;
        const sx = p.x + Math.cos(ang) * eased * 22;
        const sy = Math.min(h - 4, p.y + Math.sin(ang) * eased * 12 + age * age * 34);
        ctx.fillStyle = rgbToRgba(k % 2 === 0 ? accentRgb : hotRgb, primaryAlpha * 0.85);
        ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
      }
    } else if (p.isClick && mode === 'scan-beam') {
      const sweepSpan = eased * w * 0.95;
      const bandW = 6 + (1 - hardness) * 10;
      const gL = ctx.createLinearGradient(p.x - sweepSpan - bandW, 0, p.x - sweepSpan + bandW, 0);
      gL.addColorStop(0, rgbToRgba(accentRgb, 0));
      gL.addColorStop(0.5, rgbToRgba(accentRgb, primaryAlpha * 0.42));
      gL.addColorStop(1, rgbToRgba(accentRgb, 0));
      ctx.fillStyle = gL;
      ctx.fillRect(p.x - sweepSpan - bandW, 0, bandW * 2, h);

      const gR = ctx.createLinearGradient(p.x + sweepSpan - bandW, 0, p.x + sweepSpan + bandW, 0);
      gR.addColorStop(0, rgbToRgba(accentRgb, 0));
      gR.addColorStop(0.5, rgbToRgba(accentRgb, primaryAlpha * 0.42));
      gR.addColorStop(1, rgbToRgba(accentRgb, 0));
      ctx.fillStyle = gR;
      ctx.fillRect(p.x + sweepSpan - bandW, 0, bandW * 2, h);
    }

    // Origin droplet flash on stationary click
    if (p.isClick && age < 0.28) {
      const flash = (1 - age / 0.28) * p.strength;
      const dropR = 3.5 + (age / 0.28) * 10;
      const dGrad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, dropR);
      dGrad.addColorStop(0, rgbToRgba(accentRgb, flash * (isLight ? 0.72 : 0.88)));
      dGrad.addColorStop(1, rgbToRgba(accentRgb, 0));
      ctx.fillStyle = dGrad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, dropR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function computeClampedPosition(
  rawX: number,
  rawY: number,
  menuW: number,
  menuH: number,
  leftDockOpen: boolean,
  rightDockOpen: boolean,
  isZen: boolean
): { left: number; top: number } {
  if (typeof window === 'undefined') {
    return { left: rawX, top: rawY };
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isDesktop = !isCompactViewport();

  let leftDockWidth = 224;
  let rightDockWidth = 356;
  let topbarHeight = 44;
  try {
    const styles = getComputedStyle(document.documentElement);
    const parsedLeft = Number.parseFloat(styles.getPropertyValue('--left-dock-w'));
    const parsedRight = Number.parseFloat(styles.getPropertyValue('--right-dock-w'));
    const parsedTop = Number.parseFloat(styles.getPropertyValue('--topbar-h'));
    if (Number.isFinite(parsedLeft) && parsedLeft > 0) leftDockWidth = parsedLeft;
    if (Number.isFinite(parsedRight) && parsedRight > 0) rightDockWidth = parsedRight;
    if (Number.isFinite(parsedTop) && parsedTop > 0) topbarHeight = parsedTop;
  } catch {
    // Fallback to defaults
  }

  const leftReserved =
    !isZen && leftDockOpen && isDesktop ? leftDockWidth + VIEWPORT_MARGIN : VIEWPORT_MARGIN;
  const rightReserved =
    !isZen && rightDockOpen && isDesktop ? rightDockWidth + VIEWPORT_MARGIN : VIEWPORT_MARGIN;
  const minX = leftReserved;
  const maxX = Math.max(minX, vw - rightReserved - menuW);

  const minY = isZen ? VIEWPORT_MARGIN : topbarHeight + VIEWPORT_MARGIN;
  let bottomReserved = VIEWPORT_MARGIN;
  if (!isZen) {
    if (isDesktop) {
      let specimenClearance = 58;
      const specimenEl = document.querySelector('.specimen-bar');
      if (specimenEl) {
        const rect = specimenEl.getBoundingClientRect();
        if (rect.height > 0) {
          specimenClearance = Math.max(specimenClearance, Math.ceil(vh - rect.top));
        }
      }
      bottomReserved = specimenClearance + VIEWPORT_MARGIN;
    } else if (leftDockOpen || rightDockOpen) {
      bottomReserved = Math.min(vh * 0.54, 460) + VIEWPORT_MARGIN;
    }
  }
  const maxY = Math.max(minY, vh - bottomReserved - menuH);

  // Open toward the side with cleaner room, then clamp strictly inside safe Dual-Rail bounds
  const preferredX =
    rawX + menuW + 4 <= vw - rightReserved ? rawX + 2 : rawX - menuW - 2;
  const preferredY =
    rawY + menuH + 4 <= vh - bottomReserved ? rawY + 2 : rawY - menuH - 2;

  return {
    left: Math.round(Math.max(minX, Math.min(maxX, preferredX))),
    top: Math.round(Math.max(minY, Math.min(maxY, preferredY))),
  };
}

interface MenuSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  defaultValue: number;
  title?: string;
  onChange: (value: number) => void;
}

function MenuSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  displayValue,
  defaultValue,
  title,
  onChange,
}: MenuSliderProps) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;

  return (
    <div className="slider-row slider-row-compact">
      <div className="slider-head">
        <label
          htmlFor={id}
          className="slider-label"
          title={title ? `${title} · Double-click to reset` : 'Double-click to reset to default'}
          onDoubleClick={() => onChange(defaultValue)}
        >
          {label}
        </label>
        <span className="slider-value">{displayValue}</span>
      </div>
      <input
        id={id}
        type="range"
        className="slider-range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct.toFixed(2)}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function BrushContextMenu({
  position,
  config,
  leftDockOpen,
  rightDockOpen,
  isZen,
  onUpdateConfig,
  onClose,
}: BrushContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const configRef = useRef(config);
  configRef.current = config;

  const onUpdateConfigRef = useRef(onUpdateConfig);
  onUpdateConfigRef.current = onUpdateConfig;

  const pulsesRef = useRef<PreviewPulse[]>([]);
  const dragRef = useRef<DragState | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelIdleTimerRef = useRef<number | null>(null);
  const axisFlashTimerRef = useRef<number | null>(null);
  const strengthPulseTimerRef = useRef<number | null>(null);

  const prevOpenRef = useRef(false);
  const prevShapeRef = useRef(config.brushShape);
  const prevModeRef = useRef(config.forceMode);
  const prevStrengthRef = useRef(config.forceStrength);
  const prevTurbRef = useRef(config.turbulence);
  const prevDispRef = useRef(config.displacement);
  const prevCrossPropRef = useRef(config.crossProportion);
  const prevCrossThickRef = useRef(config.crossThickness);

  const [isDragging, setIsDragging] = useState(false);
  const [activeAxis, setActiveAxis] = useState<DragAxis>(null);
  const [activeDragMode, setActiveDragMode] = useState<DragMode>('brush');

  const isDraggingRef = useRef(isDragging);
  isDraggingRef.current = isDragging;
  const activeAxisRef = useRef(activeAxis);
  activeAxisRef.current = activeAxis;
  const activeDragModeRef = useRef(activeDragMode);
  activeDragModeRef.current = activeDragMode;

  const [coords, setCoords] = useState<{ left: number; top: number }>(() =>
    position
      ? computeClampedPosition(
          position.x,
          position.y,
          MENU_WIDTH,
          ESTIMATED_HEIGHT,
          leftDockOpen,
          rightDockOpen,
          isZen
        )
      : { left: 0, top: 0 }
  );

  const isOpen = Boolean(position);

  const spawnPreviewPulse = useCallback(
    (opts?: { x?: number; y?: number; isClick?: boolean; strength?: number }) => {
      const stageEl = stageRef.current;
      const w = stageEl?.clientWidth || STAGE_DEFAULT_W;
      const h = stageEl?.clientHeight || STAGE_DEFAULT_H;
      const x = opts?.x ?? w * 0.5;
      const y = opts?.y ?? h * 0.5;
      const isClick = opts?.isClick ?? false;
      const strength = opts?.strength ?? (isClick ? 1.05 : 0.85);
      const speedFactor = 0.58 + 0.42 * clamp(configRef.current.waveSpeed, 0.3, 2.2);
      const durationMs = Math.round((isClick ? 1050 : 900) / speedFactor);

      pulsesRef.current.push({
        x,
        y,
        bornAt: performance.now(),
        durationMs,
        strength,
        isClick,
      });
      if (pulsesRef.current.length > 6) {
        pulsesRef.current.shift();
      }
    },
    []
  );

  const flashAxis = useCallback((axis: DragAxis, durationMs = 520) => {
    setActiveDragMode('brush');
    setActiveAxis(axis);
    if (axisFlashTimerRef.current !== null) {
      window.clearTimeout(axisFlashTimerRef.current);
      axisFlashTimerRef.current = null;
    }
    if (axis !== null) {
      axisFlashTimerRef.current = window.setTimeout(() => {
        axisFlashTimerRef.current = null;
        if (!isDraggingRef.current) {
          setActiveAxis(null);
        }
      }, durationMs);
    }
  }, []);

  const cycleBrushShape = useCallback((dir: 1 | -1) => {
    const cur = configRef.current;
    const idx = BRUSH_SHAPES.findIndex((s) => s.id === cur.brushShape);
    const baseIdx = idx >= 0 ? idx : 0;
    const nextShape =
      BRUSH_SHAPES[(baseIdx + dir + BRUSH_SHAPES.length) % BRUSH_SHAPES.length].id;
    configRef.current = { ...cur, brushShape: nextShape };
    onUpdateConfigRef.current({ brushShape: nextShape });
  }, []);

  // Measure actual rendered height and clamp cleanly without viewport clipping
  useLayoutEffect(() => {
    if (!position) return;
    const el = menuRef.current;
    const w = el?.offsetWidth || MENU_WIDTH;
    const h = el?.offsetHeight || ESTIMATED_HEIGHT;
    setCoords(
      computeClampedPosition(position.x, position.y, w, h, leftDockOpen, rightDockOpen, isZen)
    );
  }, [position, leftDockOpen, rightDockOpen, isZen, config.brushShape]);

  // Re-clamp on window resize while open
  useEffect(() => {
    if (!position) return;
    const onResize = () => {
      const el = menuRef.current;
      const w = el?.offsetWidth || MENU_WIDTH;
      const h = el?.offsetHeight || ESTIMATED_HEIGHT;
      setCoords(
        computeClampedPosition(position.x, position.y, w, h, leftDockOpen, rightDockOpen, isZen)
      );
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [position, leftDockOpen, rightDockOpen, isZen]);

  // Dismiss cleanly on outside left-click (while letting stage right-click reposition seamlessly)
  useEffect(() => {
    if (!position) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      // Right-click inside the stage will trigger onContextMenu to smoothly reposition
      if (e.button === 2 && target.closest('.stage-root')) return;
      onClose();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [position, onClose]);

  // Reset transient drag/flash state cleanly whenever menu closes
  useEffect(() => {
    if (!isOpen) {
      dragRef.current = null;
      pulsesRef.current = [];
      setIsDragging(false);
      setActiveAxis(null);
      setActiveDragMode('brush');
    }
    return () => {
      if (axisFlashTimerRef.current !== null) {
        window.clearTimeout(axisFlashTimerRef.current);
        axisFlashTimerRef.current = null;
      }
      if (wheelIdleTimerRef.current !== null) {
        window.clearTimeout(wheelIdleTimerRef.current);
        wheelIdleTimerRef.current = null;
      }
      if (strengthPulseTimerRef.current !== null) {
        window.clearTimeout(strengthPulseTimerRef.current);
        strengthPulseTimerRef.current = null;
      }
    };
  }, [isOpen]);

  // Spawn live preview ripple on menu open or when Shape / Effect / Strength / Turbulence / Displacement changes
  useEffect(() => {
    if (!isOpen) {
      prevOpenRef.current = false;
      prevShapeRef.current = config.brushShape;
      prevModeRef.current = config.forceMode;
      prevStrengthRef.current = config.forceStrength;
      prevTurbRef.current = config.turbulence;
      prevDispRef.current = config.displacement;
      prevCrossPropRef.current = config.crossProportion;
      prevCrossThickRef.current = config.crossThickness;
      return;
    }

    if (!prevOpenRef.current) {
      prevOpenRef.current = true;
      prevShapeRef.current = config.brushShape;
      prevModeRef.current = config.forceMode;
      prevStrengthRef.current = config.forceStrength;
      prevTurbRef.current = config.turbulence;
      prevDispRef.current = config.displacement;
      prevCrossPropRef.current = config.crossProportion;
      prevCrossThickRef.current = config.crossThickness;
      spawnPreviewPulse({ isClick: false, strength: 0.78 });
      return;
    }

    if (prevShapeRef.current !== config.brushShape || prevModeRef.current !== config.forceMode) {
      prevShapeRef.current = config.brushShape;
      prevModeRef.current = config.forceMode;
      spawnPreviewPulse({ isClick: false, strength: 0.96 });
    }

    if (
      prevStrengthRef.current !== config.forceStrength ||
      prevTurbRef.current !== config.turbulence ||
      prevDispRef.current !== config.displacement ||
      prevCrossPropRef.current !== config.crossProportion ||
      prevCrossThickRef.current !== config.crossThickness
    ) {
      prevStrengthRef.current = config.forceStrength;
      prevTurbRef.current = config.turbulence;
      prevDispRef.current = config.displacement;
      prevCrossPropRef.current = config.crossProportion;
      prevCrossThickRef.current = config.crossThickness;
      if (strengthPulseTimerRef.current !== null) {
        window.clearTimeout(strengthPulseTimerRef.current);
      }
      strengthPulseTimerRef.current = window.setTimeout(() => {
        strengthPulseTimerRef.current = null;
        spawnPreviewPulse({ isClick: false, strength: 0.88 });
      }, 110);
    }
  }, [
    isOpen,
    config.brushShape,
    config.forceMode,
    config.forceStrength,
    config.turbulence,
    config.displacement,
    config.crossProportion,
    config.crossThickness,
    spawnPreviewPulse,
  ]);

  // Native non-passive Wheel listener inside Brush Display (Size, or Shift+Wheel = Hardness)
  useEffect(() => {
    if (!isOpen) return;
    const el = stageRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Shift+Wheel maps vertical scroll to deltaX on macOS & some Windows trackpads
      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;

      const pixelDelta = e.deltaMode === 1 ? rawDelta * 32 : e.deltaMode === 2 ? rawDelta * 120 : rawDelta;
      // Scroll UP (negative delta) increases size / hardness; scroll DOWN decreases
      wheelAccumRef.current += -pixelDelta;

      if (wheelIdleTimerRef.current !== null) {
        window.clearTimeout(wheelIdleTimerRef.current);
      }
      wheelIdleTimerRef.current = window.setTimeout(() => {
        wheelAccumRef.current = 0;
        wheelIdleTimerRef.current = null;
      }, 280);

      const threshold = 24;
      const ticks = Math.trunc(wheelAccumRef.current / threshold);
      if (ticks === 0) return;
      wheelAccumRef.current -= ticks * threshold;

      const clampedTicks = clamp(ticks, -4, 4);
      const cur = configRef.current;

      if (e.shiftKey) {
        const range = CONFIG_RANGES.brushHardness;
        const nextHardness = clampAndStep(
          cur.brushHardness + clampedTicks * 0.02,
          range.min,
          range.max,
          range.step
        );
        if (nextHardness !== cur.brushHardness) {
          onUpdateConfigRef.current({ brushHardness: nextHardness });
        }
        flashAxis('y', 520);
      } else {
        const range = CONFIG_RANGES.forceRadius;
        const nextRadius = clampAndStep(
          cur.forceRadius + clampedTicks * range.step,
          range.min,
          range.max,
          range.step
        );
        if (nextRadius !== cur.forceRadius) {
          onUpdateConfigRef.current({ forceRadius: nextRadius });
        }
        flashAxis('x', 520);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [isOpen, flashAxis]);

  // 60fps HiDPI Canvas2D Brush Pad + Live Ripple Preview loop (only active while menu is open)
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    const stageEl = stageRef.current;
    if (!canvas || !stageEl) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const footprintCache: FootprintCache = {
      canvas: document.createElement('canvas'),
      ctx: null,
      key: '',
    };

    let rafId = 0;
    const startTime = performance.now();
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const drawFrame = (now: number) => {
      const cssW = Math.max(120, Math.round(stageEl.clientWidth || STAGE_DEFAULT_W));
      const cssH = Math.max(60, Math.round(stageEl.clientHeight || STAGE_DEFAULT_H));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const cfg = configRef.current;
      const palette = getPalette(cfg.paletteId, cfg.themeMode);
      const isLight = Boolean(palette.isLight);
      const accentRgb = palette.accentRgb;
      const hotRgb = palette.hotRgb;
      const inkRgb = palette.inkRgb;

      const cx = cssW * 0.5;
      const cy = cssH * 0.5;
      const radRange = CONFIG_RANGES.forceRadius;
      const normR = clamp((cfg.forceRadius - radRange.min) / (radRange.max - radRange.min), 0, 1);
      const r = 7.5 + normR * 17.5; // 7.5..25px inside 78px tall stage (fits full Christian Cross cleanly)
      const hardness = clamp(cfg.brushHardness, 0, 1);
      const strengthNorm = clamp(getIntensityMacro(cfg), 0, 1);

      const elapsed = reducedMotion ? 0.65 : (now - startTime) * 0.001;
      const axis = activeAxisRef.current;
      const dragMode = activeDragModeRef.current;
      const dragging = isDraggingRef.current;
      const xActive = axis === 'x' || axis === 'xy';
      const yActive = axis === 'y' || axis === 'xy';

      // 1. Calibration Crosshair Grid & Max-Extent Reference Ring
      const borderAlpha = isLight ? 0.16 : 0.13;
      const hairlineAlpha = isLight ? 0.12 : 0.085;

      // Subtle calibration ruler ticks along horizontal axis
      ctx.strokeStyle = rgbToRgba(inkRgb, hairlineAlpha);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let tx = 24; tx < cssW - 16; tx += 20) {
        if (Math.abs(tx - cx) < 6) continue;
        ctx.moveTo(tx + 0.5, cy - 2);
        ctx.lineTo(tx + 0.5, cy + 2);
      }
      ctx.stroke();

      // Horizontal axis
      ctx.beginPath();
      ctx.moveTo(0, Math.round(cy) + 0.5);
      ctx.lineTo(cssW, Math.round(cy) + 0.5);
      ctx.strokeStyle = xActive
        ? rgbToRgba(accentRgb, isLight ? 0.82 : 0.72)
        : rgbToRgba(inkRgb, borderAlpha);
      ctx.lineWidth = xActive ? 1 : 0.75;
      ctx.stroke();

      // Vertical axis
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, 0);
      ctx.lineTo(Math.round(cx) + 0.5, cssH);
      ctx.strokeStyle = yActive
        ? rgbToRgba(accentRgb, isLight ? 0.82 : 0.72)
        : rgbToRgba(inkRgb, borderAlpha);
      ctx.lineWidth = yActive ? 1 : 0.75;
      ctx.stroke();

      // Active axis architectural end ticks & live extent markers
      if (xActive) {
        const extentX =
          cfg.brushShape === 'bar'
            ? Math.min(cssW * 0.46, r * 1.45)
            : cfg.brushShape === 'diamond'
              ? Math.min(34, r * 1.25)
              : r;
        ctx.strokeStyle = rgbToRgba(accentRgb, isLight ? 0.92 : 0.88);
        ctx.lineWidth = 1;
        ctx.beginPath();
        // End-caps
        ctx.moveTo(6.5, cy - 3.5);
        ctx.lineTo(6.5, cy + 3.5);
        ctx.moveTo(cssW - 6.5, cy - 3.5);
        ctx.lineTo(cssW - 6.5, cy + 3.5);
        // Live diameter brackets
        ctx.moveTo(Math.round(cx - extentX) + 0.5, cy - 5);
        ctx.lineTo(Math.round(cx - extentX) + 0.5, cy + 5);
        ctx.moveTo(Math.round(cx + extentX) + 0.5, cy - 5);
        ctx.lineTo(Math.round(cx + extentX) + 0.5, cy + 5);
        ctx.stroke();
      }

      if (yActive) {
        ctx.strokeStyle = rgbToRgba(accentRgb, isLight ? 0.92 : 0.88);
        ctx.lineWidth = 1;
        ctx.beginPath();
        // End-caps
        ctx.moveTo(cx - 3.5, 5.5);
        ctx.lineTo(cx + 3.5, 5.5);
        ctx.moveTo(cx - 3.5, cssH - 5.5);
        ctx.lineTo(cx + 3.5, cssH - 5.5);
        // Vertical gauge tick (hardness or cross thickness when Shift-dragging Cross)
        const gaugeFrac =
          dragMode === 'cross'
            ? clamp(
                (cfg.crossThickness - CONFIG_RANGES.crossThickness.min) /
                  (CONFIG_RANGES.crossThickness.max - CONFIG_RANGES.crossThickness.min),
                0,
                1
              )
            : hardness;
        const gaugeY = Math.round(cssH - 9 - gaugeFrac * (cssH - 18)) + 0.5;
        ctx.moveTo(cx - 5, gaugeY);
        ctx.lineTo(cx + 5, gaugeY);
        ctx.stroke();
      }

      // Max reference ring
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, 25, 0, Math.PI * 2);
      ctx.strokeStyle = rgbToRgba(inkRgb, hairlineAlpha);
      ctx.lineWidth = 0.75;
      ctx.stroke();
      ctx.restore();

      // 2. Signature Mode Ambient Field (distinct visual for all 16 ForceModes + turbulence)
      drawModeAmbientField(
        ctx,
        cfg.forceMode,
        cfg.brushShape,
        cx,
        cy,
        cssW,
        cssH,
        r,
        hardness,
        strengthNorm,
        cfg.waveSpeed,
        cfg.turbulence,
        cfg.displacement,
        cfg.chromaSplit,
        elapsed,
        accentRgb,
        hotRgb,
        isLight,
        cfg.crossProportion,
        cfg.crossThickness
      );

      // 3. Feathered GPU-Accurate SDF Brush Footprint (exact center-to-radius Hardness falloff)
      drawFeatheredFootprint(
        ctx,
        footprintCache,
        cssW,
        cssH,
        cfg.brushShape,
        cx,
        cy,
        r,
        hardness,
        strengthNorm,
        accentRgb,
        isLight,
        cfg.crossProportion,
        cfg.crossThickness
      );

      // 4. Crisp Active Extent Hairline Outline + subtle refractive displacement/turbulence echo
      ctx.save();
      if (cfg.displacement > 0.04 || cfg.turbulence > 0.04) {
        const echoShift = turbOffset(
          cx + 17,
          cy + 11,
          elapsed * (0.7 + cfg.waveSpeed * 0.5),
          Math.max(0.25, cfg.turbulence)
        );
        const dispScale = 0.4 + cfg.displacement * 0.9;
        ctx.setLineDash([2, 3]);
        traceBrushShape(
          ctx,
          cfg.brushShape,
          cx + echoShift.dx * dispScale,
          cy + echoShift.dy * dispScale,
          r * (1 + cfg.displacement * 0.08),
          128,
          cfg.crossProportion,
          cfg.crossThickness
        );
        ctx.strokeStyle = rgbToRgba(hotRgb, (isLight ? 0.34 : 0.3) * (0.35 + cfg.displacement * 0.65));
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      ctx.setLineDash(hardness <= 0.72 ? [2.5, 2.5] : []);
      const outlineOpacity = (isLight ? 0.44 : 0.34) + hardness * 0.62;
      traceBrushShape(ctx, cfg.brushShape, cx, cy, r, 128, cfg.crossProportion, cfg.crossThickness);
      ctx.strokeStyle = rgbToRgba(accentRgb, outlineOpacity);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Subtle inner hard-core indicator ring while adjusting hardness vertically
      if (yActive && dragMode === 'brush' && hardness > 0.08 && hardness < 0.96) {
        ctx.setLineDash([1.5, 2.5]);
        traceBrushShape(
          ctx,
          cfg.brushShape,
          cx,
          cy,
          Math.max(2.5, r * hardness * hardness * 0.9),
          128,
          cfg.crossProportion,
          cfg.crossThickness
        );
        ctx.strokeStyle = rgbToRgba(inkRgb, isLight ? 0.42 : 0.38);
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      ctx.restore();

      // 5. Interactive Click / Calibration Expanding Preview Ripples
      drawPreviewPulses(
        ctx,
        pulsesRef.current,
        now,
        cfg.forceMode,
        cfg.brushShape,
        cx,
        cy,
        cssW,
        cssH,
        r,
        hardness,
        strengthNorm,
        cfg.chromaSplit,
        accentRgb,
        hotRgb,
        isLight,
        cfg.crossProportion,
        cfg.crossThickness
      );

      // 6. Center Origin Reticle (always razor-sharp on top)
      ctx.fillStyle = dragging ? palette.accent : palette.ink;
      ctx.fillRect(Math.round(cx) - 1.5, Math.round(cy) - 1.5, 3, 3);

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isOpen]);

  // 2D Drag Calibration (Size/Hardness, or Shift+Drag on Cross = Form/Thickness) + Click Pulse
  const handleStagePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore clicks on inline shape-cycle controls inside pad
    if ((e.target as HTMLElement | null)?.closest('.brush-stage-shape-cycler')) return;
    // Only primary pointer initiates 2D drag / click pulse
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const el = e.currentTarget;
    el.focus({ preventScroll: true });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event lacks active pointer
    }

    const rect = el.getBoundingClientRect();
    const localX = clamp(e.clientX - rect.left, 8, Math.max(8, rect.width - 8));
    const localY = clamp(e.clientY - rect.top, 8, Math.max(8, rect.height - 8));
    const cur = configRef.current;
    const mode: DragMode = e.shiftKey && cur.brushShape === 'cross' ? 'cross' : 'brush';

    dragRef.current = {
      pointerId: e.pointerId,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startRadius: cur.forceRadius,
      startHardness: cur.brushHardness,
      lastRadius: cur.forceRadius,
      lastHardness: cur.brushHardness,
      startCrossProportion: cur.crossProportion,
      startCrossThickness: cur.crossThickness,
      lastCrossProportion: cur.crossProportion,
      lastCrossThickness: cur.crossThickness,
      maxTravel: 0,
      hasDragged: false,
      localX,
      localY,
    };

    if (axisFlashTimerRef.current !== null) {
      window.clearTimeout(axisFlashTimerRef.current);
      axisFlashTimerRef.current = null;
    }
    setActiveDragMode(mode);
    setIsDragging(true);
  }, []);

  const handleStagePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);
    if (dist > drag.maxTravel) {
      drag.maxTravel = dist;
    }

    if (drag.maxTravel <= CLICK_SLOP_PX) return;
    drag.hasDragged = true;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const nextAxis: DragAxis =
      absX > absY * 1.6 ? 'x' : absY > absX * 1.6 ? 'y' : 'xy';
    if (activeAxisRef.current !== nextAxis) {
      setActiveAxis(nextAxis);
    }

    if (drag.mode === 'cross') {
      const propRange = CONFIG_RANGES.crossProportion;
      const thickRange = CONFIG_RANGES.crossThickness;
      const propSpan = propRange.max - propRange.min;
      const thickSpan = thickRange.max - thickRange.min;

      // Shift+Drag ↔: Cross Form (Equilateral -> Christian), ↕: Cross Thickness (UP = thicker)
      const nextProportion = clampAndStep(
        drag.startCrossProportion + (dx / CROSS_FORM_DRAG_PX) * propSpan,
        propRange.min,
        propRange.max,
        propRange.step
      );
      const nextThickness = clampAndStep(
        drag.startCrossThickness + (-dy / CROSS_THICK_DRAG_PX) * thickSpan,
        thickRange.min,
        thickRange.max,
        thickRange.step
      );

      if (
        nextProportion !== drag.lastCrossProportion ||
        nextThickness !== drag.lastCrossThickness
      ) {
        drag.lastCrossProportion = nextProportion;
        drag.lastCrossThickness = nextThickness;
        onUpdateConfigRef.current({
          crossProportion: nextProportion,
          crossThickness: nextThickness,
        });
      }
      return;
    }

    const radRange = CONFIG_RANGES.forceRadius;
    const hardRange = CONFIG_RANGES.brushHardness;
    const radSpan = radRange.max - radRange.min;
    const hardSpan = hardRange.max - hardRange.min;

    // Horizontal drag (ΔX): right = larger, left = smaller (~160px full range)
    const nextRadius = clampAndStep(
      drag.startRadius + (dx / SIZE_DRAG_PX) * radSpan,
      radRange.min,
      radRange.max,
      radRange.step
    );

    // Vertical drag (ΔY): UP (negative ΔY) = harder toward 100%, DOWN = softer toward 0% (~110px full range)
    const nextHardness = clampAndStep(
      drag.startHardness + (-dy / HARDNESS_DRAG_PX) * hardSpan,
      hardRange.min,
      hardRange.max,
      hardRange.step
    );

    if (nextRadius !== drag.lastRadius || nextHardness !== drag.lastHardness) {
      drag.lastRadius = nextRadius;
      drag.lastHardness = nextHardness;
      onUpdateConfigRef.current({
        forceRadius: nextRadius,
        brushHardness: nextHardness,
      });
    }
  }, []);

  const finishStageDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragRef.current = null;

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore already-released capture
      }

      setIsDragging(false);
      setActiveAxis(null);
      setActiveDragMode('brush');

      if (cancelled) return;

      if (drag.maxTravel <= CLICK_SLOP_PX) {
        // Stationary click -> spawn expanding animated preview ripple right at click origin
        spawnPreviewPulse({
          x: drag.localX,
          y: drag.localY,
          isClick: true,
          strength: 1.12,
        });
      } else {
        // Drag calibration finished -> gentle confirmation wave from center
        spawnPreviewPulse({
          isClick: false,
          strength: 0.82,
        });
      }
    },
    [spawnPreviewPulse]
  );

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement | null)?.closest('.brush-stage-shape-cycler')) return;
      e.preventDefault();
      e.stopPropagation();
      cycleBrushShape(1);
    },
    [cycleBrushShape]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      finishStageDrag(e, false);
    },
    [finishStageDrag]
  );

  const handleStagePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      finishStageDrag(e, true);
    },
    [finishStageDrag]
  );

  const handleStageLostCapture = useCallback(() => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setIsDragging(false);
    setActiveAxis(null);
    setActiveDragMode('brush');
  }, []);

  // Full keyboard accessibility: ArrowLeft/Right = Size, ArrowUp/Down = Hardness, Space/Enter = test pulse
  const handleStageKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const cur = configRef.current;
      const radRange = CONFIG_RANGES.forceRadius;
      const hardRange = CONFIG_RANGES.brushHardness;

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopPropagation();
        const delta = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.05 : radRange.step);
        const nextRadius = clampAndStep(cur.forceRadius + delta, radRange.min, radRange.max, radRange.step);
        if (nextRadius !== cur.forceRadius) {
          onUpdateConfigRef.current({ forceRadius: nextRadius });
        }
        flashAxis('x', 520);
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopPropagation();
        const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.1 : 0.05);
        const nextHardness = clampAndStep(
          cur.brushHardness + delta,
          hardRange.min,
          hardRange.max,
          hardRange.step
        );
        if (nextHardness !== cur.brushHardness) {
          onUpdateConfigRef.current({ brushHardness: nextHardness });
        }
        flashAxis('y', 520);
        return;
      }

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopPropagation();
        spawnPreviewPulse({ isClick: true, strength: 1.12 });
      }
    },
    [flashAxis, spawnPreviewPulse]
  );

  if (!position) return null;

  const activeShape =
    BRUSH_SHAPES.find((s) => s.id === config.brushShape) ?? BRUSH_SHAPES[0];
  const activeForce = getForceOption(config.forceMode);
  const sizePct = Math.round(config.forceRadius * 100);
  const hardnessPct = Math.round(clamp(config.brushHardness, 0, 1) * 100);
  const crossFormPct = Math.round(config.crossProportion * 100);
  const crossThickPct = Math.round(config.crossThickness * 100);
  const intensityMacro = getIntensityMacro(config);
  const turbulenceMacro = getTurbulenceMacro(config);
  const defaultIntensityMacro = getIntensityMacro(DEFAULT_CONFIG);
  const defaultTurbulenceMacro = getTurbulenceMacro(DEFAULT_CONFIG);

  const xHighlighted = activeDragMode === 'brush' && (activeAxis === 'x' || activeAxis === 'xy');
  const yHighlighted = activeDragMode === 'brush' && (activeAxis === 'y' || activeAxis === 'xy');

  const axisBadgeText =
    activeDragMode === 'cross'
      ? activeAxis === 'x'
        ? `↔ FORM ${formatCrossFormLabel(config.crossProportion)}`
        : activeAxis === 'y'
          ? `↕ THK ${crossThickPct}%`
          : activeAxis === 'xy'
            ? `↔ ${crossFormPct}% · ↕ ${crossThickPct}%`
            : null
      : activeAxis === 'x'
        ? `↔ SIZE ${sizePct}%`
        : activeAxis === 'y'
          ? `↕ HARD ${hardnessPct}%`
          : activeAxis === 'xy'
            ? `↔ ${sizePct}% · ↕ ${hardnessPct}%`
            : null;

  return (
    <div
      ref={menuRef}
      className="brush-menu"
      role="dialog"
      aria-label="Brush and Field Controls"
      style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="brush-menu-head">
        <div className="brush-menu-title">
          <span className="brush-menu-dot" aria-hidden="true" />
          <span>BRUSH // FIELD</span>
        </div>
        <div className="brush-menu-head-right">
          <span className="brush-menu-readout">
            {activeShape.shortLabel} · {sizePct}%
          </span>
          <button
            type="button"
            className="brush-menu-close"
            onClick={onClose}
            aria-label="Close brush menu"
          >
            <X size={12} strokeWidth={2.2} />
          </button>
        </div>
      </div>

      {/* Interactive 2D Brush Pad + Live Ripple Preview */}
      <div className="brush-preview-wrap">
        <div
          ref={stageRef}
          className={`brush-preview-stage${isDragging ? ' is-dragging' : ''}${activeAxis ? ` axis-${activeAxis}` : ''}`}
          role="group"
          aria-roledescription="Interactive 2D brush calibration pad"
          tabIndex={0}
          aria-label={`${activeShape.label} brush pad, ${activeForce.label}, size ${sizePct}%, hardness ${hardnessPct}%. Drag horizontally for size, vertically for hardness, Shift+drag on Cross for form and thickness, double-click to cycle shape, scroll to resize, Shift+scroll for hardness, click or press Space to pulse.`}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerCancel}
          onLostPointerCapture={handleStageLostCapture}
          onDoubleClick={handleStageDoubleClick}
          onKeyDown={handleStageKeyDown}
        >
          <canvas
            ref={canvasRef}
            className="brush-preview-canvas"
            width={STAGE_DEFAULT_W}
            height={STAGE_DEFAULT_H}
            aria-hidden="true"
          />

          <span
            className={`brush-stage-caption${isDragging || activeAxis ? ' is-active' : ''}`}
            aria-hidden="true"
          >
            {activeDragMode === 'cross' && isDragging
              ? 'SHIFT ↔ FORM · ↕ THK'
              : 'DRAG ↔ SZ · ↕ HD'}
          </span>

          {axisBadgeText ? (
            <span className="brush-stage-readout is-active" aria-hidden="true">
              {axisBadgeText}
            </span>
          ) : (
            <span className="brush-stage-readout brush-stage-pulse-hint" aria-hidden="true">
              DBL-CLK SHAPE
            </span>
          )}

          {config.brushShape === 'cross' && (
            <span
              className={`brush-stage-cross-hint${activeDragMode === 'cross' && isDragging ? ' is-active' : ''}`}
              aria-hidden="true"
            >
              SHIFT+DRAG CROSS
            </span>
          )}

          <div
            className="brush-stage-shape-cycler"
            role="group"
            aria-label="Cycle brush shape"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="brush-stage-cycle-btn"
              onClick={(e) => {
                e.stopPropagation();
                cycleBrushShape(-1);
              }}
              aria-label="Previous brush shape"
              title="Previous brush shape (or double-click pad)"
            >
              ‹
            </button>
            <span className="brush-stage-shape-tag">{activeShape.shortLabel}</span>
            <button
              type="button"
              className="brush-stage-cycle-btn"
              onClick={(e) => {
                e.stopPropagation();
                cycleBrushShape(1);
              }}
              aria-label="Next brush shape"
              title="Next brush shape (or double-click pad)"
            >
              ›
            </button>
          </div>
        </div>

        <div className="brush-preview-meta" aria-hidden="true">
          <span className={xHighlighted ? 'is-live' : undefined}>SZ {sizePct}%</span>
          <span>{activeForce.label.toUpperCase()}</span>
          <span className={yHighlighted ? 'is-live' : undefined}>HD {hardnessPct}%</span>
        </div>
      </div>

      {/* Size & Hardness Sliders */}
      <div className="brush-menu-section">
        <MenuSlider
          id="bm-size"
          label="Brush Size"
          value={config.forceRadius}
          min={CONFIG_RANGES.forceRadius.min}
          max={CONFIG_RANGES.forceRadius.max}
          step={CONFIG_RANGES.forceRadius.step}
          displayValue={`${sizePct}%`}
          defaultValue={DEFAULT_CONFIG.forceRadius}
          onChange={(forceRadius) => onUpdateConfig({ forceRadius })}
        />
        <MenuSlider
          id="bm-hardness"
          label="Hardness"
          value={config.brushHardness}
          min={CONFIG_RANGES.brushHardness.min}
          max={CONFIG_RANGES.brushHardness.max}
          step={CONFIG_RANGES.brushHardness.step}
          displayValue={`${hardnessPct}%`}
          defaultValue={DEFAULT_CONFIG.brushHardness}
          onChange={(brushHardness) => onUpdateConfig({ brushHardness })}
        />
      </div>

      {/* Brush Shape 4-Button Tactile Row */}
      <div className="brush-menu-section">
        <div className="brush-subhead">
          <span>Shape</span>
          <span className="brush-subhead-code">{activeShape.code}</span>
        </div>
        <div className="shape-grid" role="group" aria-label="Brush shape">
          {BRUSH_SHAPES.map((s) => {
            const isActive = config.brushShape === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`shape-btn shape-btn-inline${isActive ? ' is-active' : ''}`}
                onClick={() => onUpdateConfig({ brushShape: s.id })}
                title={s.description}
              >
                <BrushShapeIcon shape={s.id} size={11} />
                <span className="shape-btn-label">{s.id === 'bar' ? 'Bar' : s.label}</span>
              </button>
            );
          })}
        </div>
        {config.brushShape === 'cross' && (
          <div className="brush-cross-controls" role="group" aria-label="Cross geometry">
            <MenuSlider
              id="bm-cross-form"
              label="Cross Form"
              value={config.crossProportion}
              min={CONFIG_RANGES.crossProportion.min}
              max={CONFIG_RANGES.crossProportion.max}
              step={CONFIG_RANGES.crossProportion.step}
              displayValue={formatCrossFormLabel(config.crossProportion)}
              defaultValue={DEFAULT_CONFIG.crossProportion}
              onChange={(crossProportion) => onUpdateConfig({ crossProportion })}
            />
            <MenuSlider
              id="bm-cross-thick"
              label="Thickness"
              value={config.crossThickness}
              min={CONFIG_RANGES.crossThickness.min}
              max={CONFIG_RANGES.crossThickness.max}
              step={CONFIG_RANGES.crossThickness.step}
              displayValue={`${Math.round(config.crossThickness * 100)}%`}
              defaultValue={DEFAULT_CONFIG.crossThickness}
              onChange={(crossThickness) => onUpdateConfig({ crossThickness })}
            />
          </div>
        )}
      </div>

      {/* Overall Effect (16 Fluid & Kinetic Modes in 4×4 micro-grid) + Intensity & Turbulence Macros */}
      <div className="brush-menu-section">
        <div className="brush-subhead">
          <span>Overall Effect</span>
          <span className="brush-subhead-code">{activeForce.code}</span>
        </div>
        <div className="brush-effect-grid" role="group" aria-label="Overall fluid effect">
          {FORCE_MODES.map((f) => {
            const isActive = config.forceMode === f.id;
            return (
              <button
                key={f.id}
                type="button"
                className={`brush-effect-btn${isActive ? ' is-active' : ''}`}
                onClick={() => onUpdateConfig({ forceMode: f.id })}
                title={`${f.code} ${f.label} — ${f.description}`}
              >
                {BRUSH_EFFECT_LABELS[f.id]}
              </button>
            );
          })}
        </div>
        <div className="brush-slider-pair">
          <MenuSlider
            id="bm-intensity"
            label="Intensity"
            value={intensityMacro}
            min={0}
            max={1}
            step={0.01}
            displayValue={`${Math.round(intensityMacro * 100)}%`}
            defaultValue={defaultIntensityMacro}
            title="Drives wave strength & fluid displacement together"
            onChange={(v) => onUpdateConfig(applyIntensityMacro(v))}
          />
          <MenuSlider
            id="bm-turbulence"
            label="Turbulence"
            value={turbulenceMacro}
            min={0}
            max={1}
            step={0.01}
            displayValue={`${Math.round(turbulenceMacro * 100)}%`}
            defaultValue={defaultTurbulenceMacro}
            title="Drives curl turbulence, fluidity & wave speed together"
            onChange={(v) => onUpdateConfig(applyTurbulenceMacro(v))}
          />
        </div>
      </div>
    </div>
  );
}
