import { EXPORT_ASPECTS, EXPORT_RESOLUTIONS } from '../config/defaults';
import type {
  ExportAspect,
  ExportResolution,
  IAsciiEngine,
  OverlayMeta,
  ThemeMode,
} from '../types';
import { drawGraphicRealismOverlay } from './overlayStamp';

export interface PhotoExportOptions {
  resolution: ExportResolution;
  aspect: ExportAspect;
  includeHud: boolean;
  meta: OverlayMeta;
  presetId: string;
  paletteId: string;
  themeMode?: ThemeMode;
  ditherMode: string;
  baseWidth: number;
  baseHeight: number;
}

export interface PhotoExportResult {
  filename: string;
  width: number;
  height: number;
  bytes: number;
}

/**
 * Sanitizes an identifier into a clean lowercase filename slug.
 */
export function sanitizeFileSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'specimen';
}

/**
 * Produces a compact local timestamp string `YYYYMMDD-HHMMSS`.
 */
export function formatFilenameTimestamp(date: Date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

/**
 * Triggers a clean browser download for any Blob without leaking object URLs.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 15_000);
}

/**
 * Computes exact even pixel dimensions for photo or video export given aspect ratio,
 * target long edge (capped at 3840px), and current viewport base dimensions.
 */
export function computeExportDimensions(
  aspect: ExportAspect,
  longEdgePx: number,
  baseWidth: number,
  baseHeight: number
): { width: number; height: number } {
  const clampedLong = Math.min(3840, Math.max(256, Math.round(longEdgePx)));
  const aspectDef = EXPORT_ASPECTS.find((a) => a.id === aspect);
  const fallbackRatio = baseWidth > 0 && baseHeight > 0 ? baseWidth / baseHeight : 16 / 9;
  const ratio = aspectDef?.ratio ?? fallbackRatio;

  let rawW: number;
  let rawH: number;
  if (ratio >= 1) {
    rawW = clampedLong;
    rawH = clampedLong / ratio;
  } else {
    rawH = clampedLong;
    rawW = clampedLong * ratio;
  }

  // Enforce even dimensions (required for H.264/VP9 & crisp pixel alignment)
  const width = Math.max(256, Math.round(rawW) & ~1);
  const height = Math.max(256, Math.round(rawH) & ~1);
  return { width, height };
}

/**
 * Resolves pixel dimensions for a named Photo resolution preset (`1x` | `2x` | `4k`).
 */
export function getPhotoDimensions(
  resolution: ExportResolution,
  aspect: ExportAspect,
  baseWidth: number,
  baseHeight: number
): { width: number; height: number } {
  const resDef = EXPORT_RESOLUTIONS.find((r) => r.id === resolution) ?? EXPORT_RESOLUTIONS[1];
  return computeExportDimensions(aspect, resDef.longEdgePx, baseWidth, baseHeight);
}

/**
 * Captures a crisp high-DPI PNG directly from the engine's offscreen GPU snapshot
 * pipeline (avoiding WebGPU swapchain clearing bugs), composites optional Graphic
 * Realism vector HUD overlay, and downloads the resulting PNG.
 */
export async function exportPhotoPng(
  engine: IAsciiEngine,
  opts: PhotoExportOptions
): Promise<PhotoExportResult> {
  const { width, height } = getPhotoDimensions(
    opts.resolution,
    opts.aspect,
    opts.baseWidth,
    opts.baseHeight
  );

  const snapshot = await engine.renderSnapshot(width, height);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Could not initialize 2D export canvas context.');
  }

  ctx.fillStyle = opts.meta.bgHex || '#090A0C';
  ctx.fillRect(0, 0, width, height);

  if (snapshot.width === width && snapshot.height === height) {
    ctx.putImageData(snapshot, 0, 0);
  } else {
    // Defensive fallback if GPU clamped max snapshot dimensions
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = snapshot.width;
    srcCanvas.height = snapshot.height;
    const srcCtx = srcCanvas.getContext('2d');
    if (srcCtx) {
      srcCtx.putImageData(snapshot, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(srcCanvas, 0, 0, width, height);
    }
  }

  if (opts.includeHud) {
    drawGraphicRealismOverlay(ctx, width, height, {
      ...opts.meta,
      isRecording: false,
    });
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to encode PNG export blob.'));
      },
      'image/png'
    );
  });

  const paletteSlug = opts.themeMode
    ? `${opts.paletteId}-${opts.themeMode}`
    : opts.paletteId;

  const filename = [
    'christ-is-ascii',
    sanitizeFileSlug(opts.presetId),
    sanitizeFileSlug(paletteSlug),
    sanitizeFileSlug(opts.ditherMode),
    opts.resolution,
    formatFilenameTimestamp(),
  ].join('_') + '.png';

  triggerBlobDownload(blob, filename);

  return {
    filename,
    width,
    height,
    bytes: blob.size,
  };
}
