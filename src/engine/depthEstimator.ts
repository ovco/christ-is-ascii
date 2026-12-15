export interface DepthMap {
  width: number;
  height: number;
  data: Uint8Array;
}

const DEPTH_SIZE = 128;

let sampleCanvas: HTMLCanvasElement | null = null;
let sampleCtx: CanvasRenderingContext2D | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Fast O(1)-per-pixel separable box blur over a W x H Float32Array buffer.
 */
function separableBoxBlur(
  src: Float32Array,
  tmp: Float32Array,
  dst: Float32Array,
  w: number,
  h: number,
  radius: number
): void {
  const diam = radius * 2 + 1;
  const invDiam = 1 / diam;

  // Horizontal pass: src -> tmp
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const cx = k < 0 ? 0 : k >= w ? w - 1 : k;
      sum += src[rowOff + cx];
    }
    tmp[rowOff] = sum * invDiam;
    for (let x = 1; x < w; x++) {
      const addIdx = x + radius < w ? x + radius : w - 1;
      const subIdx = x - radius - 1 >= 0 ? x - radius - 1 : 0;
      sum += src[rowOff + addIdx] - src[rowOff + subIdx];
      tmp[rowOff + x] = sum * invDiam;
    }
  }

  // Vertical pass: tmp -> dst
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const cy = k < 0 ? 0 : k >= h ? h - 1 : k;
      sum += tmp[cy * w + x];
    }
    dst[x] = sum * invDiam;
    for (let y = 1; y < h; y++) {
      const addY = y + radius < h ? y + radius : h - 1;
      const subY = y - radius - 1 >= 0 ? y - radius - 1 : 0;
      sum += tmp[addY * w + x] - tmp[subY * w + x];
      dst[y * w + x] = sum * invDiam;
    }
  }
}

/**
 * Fast (< 2 ms) monocular 5-cue sculptural bas-relief depth estimator for loaded artworks.
 * Blends chiaroscuro luminance, foreground mask elevation, warm/cool aerial perspective,
 * local Sobel focal sharpness, and subtle center/lower-ground curvature, then smooths
 * with two separable box blur passes (radii 3 and 5) and normalizes cleanly to [0..255].
 */
export function estimateImageDepth(
  source: ImageBitmap | HTMLCanvasElement,
  blackFloor: number,
  whiteCeil: number
): DepthMap {
  const w = DEPTH_SIZE;
  const h = DEPTH_SIZE;
  const count = w * h;
  const out = new Uint8Array(count);

  if (typeof document === 'undefined') {
    out.fill(128);
    return { width: w, height: h, data: out };
  }

  if (!sampleCanvas) {
    sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = w;
    sampleCanvas.height = h;
    sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!sampleCtx) {
    out.fill(128);
    return { width: w, height: h, data: out };
  }

  sampleCtx.clearRect(0, 0, w, h);
  sampleCtx.imageSmoothingEnabled = true;
  sampleCtx.imageSmoothingQuality = 'high';
  sampleCtx.drawImage(source, 0, 0, w, h);
  const pixels = sampleCtx.getImageData(0, 0, w, h).data;

  const span = Math.max(whiteCeil - blackFloor, 0.22);
  const invSpan = 1 / span;

  const normLuma = new Float32Array(count);
  const warmCool = new Float32Array(count);
  const alphaArr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const a = pixels[p + 3] / 255;
    const inv255 = a / 255;
    const r = pixels[p] * inv255;
    const g = pixels[p + 1] * inv255;
    const b = pixels[p + 2] * inv255;
    const rawLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    normLuma[i] = clamp((rawLuma - blackFloor) * invSpan, 0, 1);
    warmCool[i] = clamp(0.5 + (r - b) * 0.9, 0, 1);
    alphaArr[i] = a;
  }

  const rawDepth = new Float32Array(count);
  const invWm1 = 1 / (w - 1);
  const invHm1 = 1 / (h - 1);

  for (let y = 0; y < h; y++) {
    const yU = y > 0 ? y - 1 : 0;
    const yD = y + 1 < h ? y + 1 : h - 1;
    const rowOff = y * w;
    const rowUOff = yU * w;
    const rowDOff = yD * w;

    const yn = y * invHm1;
    const dy = (yn - 0.52) * 2;
    const lowerGround = yn * 0.25;

    for (let x = 0; x < w; x++) {
      const xL = x > 0 ? x - 1 : 0;
      const xR = x + 1 < w ? x + 1 : w - 1;
      const idx = rowOff + x;

      const lC = normLuma[idx];
      const fgMask = smoothstep(0.06, 0.35, lC);

      // Local 3x3 Sobel sharpness cue
      const tl = normLuma[rowUOff + xL];
      const tc = normLuma[rowUOff + x];
      const tr = normLuma[rowUOff + xR];
      const ml = normLuma[rowOff + xL];
      const mr = normLuma[rowOff + xR];
      const bl = normLuma[rowDOff + xL];
      const bc = normLuma[rowDOff + x];
      const br = normLuma[rowDOff + xR];

      const gx = -tl + tr + 2 * (-ml + mr) + (-bl + br);
      const gy = -tl - 2 * tc - tr + (bl + 2 * bc + br);
      const sharp = clamp(Math.hypot(gx, gy) * 0.55, 0, 1);

      const dx = (x * invWm1 - 0.5) * 2;
      const centerDome = clamp(1 - (dx * dx * 0.65 + dy * dy * 0.55), 0, 1);
      const prior = clamp(centerDome * 0.75 + lowerGround, 0, 1);

      const blended =
        0.42 * lC +
        0.24 * fgMask +
        0.14 * warmCool[idx] +
        0.1 * sharp +
        0.1 * prior;

      rawDepth[idx] = blended * alphaArr[idx];
    }
  }

  // Two fast separable box blur passes (radii 3 and 5) for velvety continuous 3D relief
  const scratch = new Float32Array(count);
  const smooth1 = new Float32Array(count);
  const smooth2 = new Float32Array(count);
  separableBoxBlur(rawDepth, scratch, smooth1, w, h, 3);
  separableBoxBlur(smooth1, scratch, smooth2, w, h, 5);

  let minV = 1e9;
  let maxV = -1e9;
  for (let i = 0; i < count; i++) {
    if (alphaArr[i] <= 0.05) continue;
    const v = smooth2[i];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const range = maxV - minV;
  if (range > 0.015) {
    const invRange = 255 / range;
    for (let i = 0; i < count; i++) {
      if (alphaArr[i] <= 0.05) {
        out[i] = 0;
      } else {
        out[i] = Math.round(clamp((smooth2[i] - minV) * invRange, 0, 255));
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      out[i] = alphaArr[i] <= 0.05 ? 0 : 128;
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Expands a single-channel DepthMap into tightly packed RGBA8 bytes (R=G=B=depth, A=255)
 * for direct WebGPU rgba8unorm texture upload.
 */
export function depthMapToRgba(depth: DepthMap): Uint8Array {
  const rgba = new Uint8Array(depth.width * depth.height * 4);
  const src = depth.data;
  for (let i = 0; i < src.length; i++) {
    const d = src[i];
    const o = i * 4;
    rgba[o] = d;
    rgba[o + 1] = d;
    rgba[o + 2] = d;
    rgba[o + 3] = 255;
  }
  return rgba;
}

/**
 * Bilinearly samples a DepthMap in normalized [0..1] UV space, quantized to 8-bit parity.
 */
export function sampleDepthBilinear(depth: DepthMap | null, u: number, v: number): number {
  if (!depth) return 0.5;
  const w = depth.width;
  const h = depth.height;
  const fx = clamp(u, 0.004, 0.996) * (w - 1);
  const fy = clamp(v, 0.004, 0.996) * (h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const d = depth.data;
  const v00 = d[y0 * w + x0];
  const v10 = d[y0 * w + x1];
  const v01 = d[y1 * w + x0];
  const v11 = d[y1 * w + x1];

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return Math.round(clamp(top + (bot - top) * ty, 0, 255)) / 255;
}
