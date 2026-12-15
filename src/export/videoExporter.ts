import type { ExportAspect, IAsciiEngine, OverlayMeta, ThemeMode } from '../types';
import { drawGraphicRealismOverlay } from './overlayStamp';
import {
  computeExportDimensions,
  formatFilenameTimestamp,
  sanitizeFileSlug,
  triggerBlobDownload,
} from './photoExporter';

const VIDEO_BITRATE_BPS = 20_000_000;
const VIDEO_MAX_LONG_EDGE = 1920;

const MIME_PRIORITY: readonly string[] = [
  'video/mp4;codecs="avc1.640028"',
  'video/mp4;codecs="avc1.42E01E"',
  'video/mp4',
  'video/webm;codecs="vp9"',
  'video/webm;codecs="vp8"',
  'video/webm',
];

export interface VideoExportResult {
  filename: string;
  durationSec: number;
  mimeType: string;
  bytes: number;
}

export interface LiveVideoOptions {
  engine: IAsciiEngine;
  aspect: ExportAspect;
  includeHud: boolean;
  getMeta: () => OverlayMeta;
  presetId: string;
  paletteId: string;
  themeMode?: ThemeMode;
  ditherMode: string;
  baseWidth: number;
  baseHeight: number;
  onTick?: (elapsedSec: number) => void;
  onError?: (err: Error) => void;
}

export interface KineticLoopOptions {
  engine: IAsciiEngine;
  aspect: ExportAspect;
  includeHud: boolean;
  getMeta: () => OverlayMeta;
  presetId: string;
  paletteId: string;
  themeMode?: ThemeMode;
  ditherMode: string;
  baseWidth: number;
  baseHeight: number;
  durationSec?: number;
  onProgress?: (progress01: number, elapsedSec: number) => void;
  onPointerOverride?: (active: boolean) => void;
}

interface ActiveSession {
  mode: 'live' | 'loop';
  engine: IAsciiEngine;
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  mimeType: string;
  ext: 'mp4' | 'webm';
  filenamePrefix: string;
  startTimeMs: number;
  elapsedSec: number;
  cancelled: boolean;
  onPointerOverride?: (active: boolean) => void;
  stopPromise?: Promise<VideoExportResult>;
  resolveStop?: (result: VideoExportResult) => void;
  rejectStop?: (err: Error) => void;
}

export function probePreferredVideoMime(): { mimeType: string; ext: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }
  if (typeof MediaRecorder.isTypeSupported === 'function') {
    for (const candidate of MIME_PRIORITY) {
      if (MediaRecorder.isTypeSupported(candidate)) {
        const ext = candidate.includes('mp4') ? 'mp4' : 'webm';
        return { mimeType: candidate, ext };
      }
    }
  }
  return { mimeType: '', ext: 'webm' };
}

/**
 * Computes H.264-safe even video dimensions (<= 1920px long edge, capped cleanly
 * so AVC Level 4.0 encoders accept 60fps at 20 Mbps without rejection).
 */
export function getVideoDimensions(
  aspect: ExportAspect,
  baseWidth: number,
  baseHeight: number
): { width: number; height: number } {
  const baseLong = Math.max(baseWidth, baseHeight, 1280);
  const targetLong = Math.min(VIDEO_MAX_LONG_EDGE, baseLong);
  const dims = computeExportDimensions(aspect, targetLong, baseWidth, baseHeight);
  // Keep pixel budget within ~2.1M px (1920x1080) for AVC Level 4.0 stability
  const maxPixels = 1920 * 1080;
  const pixels = dims.width * dims.height;
  if (pixels > maxPixels) {
    const scale = Math.sqrt(maxPixels / pixels);
    return {
      width: Math.max(256, Math.floor(dims.width * scale) & ~1),
      height: Math.max(256, Math.floor(dims.height * scale) & ~1),
    };
  }
  return dims;
}

/**
 * Draws a live GPU canvas frame synchronously into an aspect-framed offscreen 2D canvas.
 * - When target aspect is narrower than source (e.g. desktop 16:9 -> 4:5 or 9:16),
 *   matches height and center-crops horizontal side margins around the centered subject.
 * - When target aspect is wider than source (e.g. mobile 9:16 -> 16:9),
 *   fits cleanly inside the palette ground without clipping top/bottom of the artwork.
 */
function compositeFrame(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  dstW: number,
  dstH: number,
  includeHud: boolean,
  meta: OverlayMeta,
  elapsedSec: number
): void {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  if (srcW <= 0 || srcH <= 0) return;

  ctx.fillStyle = meta.bgHex || '#090A0C';
  ctx.fillRect(0, 0, dstW, dstH);

  const srcAspect = srcW / srcH;

  // Match output height: center-crops wide side margins on narrower target aspects
  // and cleanly extends seamless matte ground on wider target aspects without clipping vertical subjects.
  const drawH = dstH;
  const drawW = dstH * srcAspect;

  const dx = Math.round((dstW - drawW) * 0.5);
  const dy = Math.round((dstH - drawH) * 0.5);

  const exact1to1 = srcW === dstW && srcH === dstH && dx === 0 && dy === 0;
  ctx.imageSmoothingEnabled = !exact1to1;
  if (!exact1to1) {
    ctx.imageSmoothingQuality = 'high';
  }
  ctx.drawImage(sourceCanvas, dx, dy, Math.round(drawW), Math.round(drawH));

  if (includeHud) {
    drawGraphicRealismOverlay(ctx, dstW, dstH, {
      ...meta,
      isRecording: true,
      recordingTimeSec: elapsedSec,
    });
  }
}

export class VideoExportController {
  private session: ActiveSession | null = null;

  public get isActive(): boolean {
    return this.session !== null;
  }

  public get mode(): 'live' | 'loop' | null {
    return this.session?.mode ?? null;
  }

  /**
   * Starts high-bitrate (20 Mbps) Live Interactive Video Recording.
   * Registers a synchronous frame hook directly after GPU submit so WebGPU never drops blank frames.
   */
  public startLive(opts: LiveVideoOptions): void {
    if (this.session) {
      throw new Error('A video recording session is already in progress.');
    }

    const { mimeType, ext } = probePreferredVideoMime();
    const { width, height } = getVideoDimensions(opts.aspect, opts.baseWidth, opts.baseHeight);

    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize offscreen 2D canvas for video capture.');
    }

    const stream = offscreen.captureStream(60);
    const recorderOpts: MediaRecorderOptions = {
      videoBitsPerSecond: VIDEO_BITRATE_BPS,
      ...(mimeType ? { mimeType } : {}),
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, recorderOpts);
    } catch {
      // Fallback without explicit mimeType if browser rejected codec profile
      recorder = new MediaRecorder(stream, { videoBitsPerSecond: VIDEO_BITRATE_BPS });
    }

    const chunks: Blob[] = [];
    const paletteSlug = opts.themeMode
      ? `${opts.paletteId}-${opts.themeMode}`
      : opts.paletteId;
    const filenamePrefix = [
      'christ-is-ascii',
      sanitizeFileSlug(opts.presetId),
      sanitizeFileSlug(paletteSlug),
      sanitizeFileSlug(opts.ditherMode),
      'live',
    ].join('_');

    const session: ActiveSession = {
      mode: 'live',
      engine: opts.engine,
      recorder,
      stream,
      chunks,
      mimeType: recorder.mimeType || mimeType || 'video/webm',
      ext: (recorder.mimeType || mimeType).includes('mp4') ? 'mp4' : ext,
      filenamePrefix,
      startTimeMs: performance.now(),
      elapsedSec: 0,
      cancelled: false,
    };

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        session.chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      const err = new Error('Video encoder encountered an error during recording.');
      this.cleanupSession(session);
      opts.onError?.(err);
      session.rejectStop?.(err);
    };

    recorder.onstop = () => {
      const durationSec = Math.max(0.1, session.elapsedSec);
      const actualMime = session.recorder.mimeType || session.mimeType;
      const finalExt = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(session.chunks, { type: actualMime });

      this.cleanupSession(session);

      if (session.cancelled) {
        session.rejectStop?.(new Error('Recording cancelled.'));
        return;
      }

      const filename = `${session.filenamePrefix}_${formatFilenameTimestamp()}.${finalExt}`;
      triggerBlobDownload(blob, filename);

      session.resolveStop?.({
        filename,
        durationSec,
        mimeType: actualMime,
        bytes: blob.size,
      });
    };

    this.session = session;
    let lastTickEmit = 0;

    // Register synchronous GPU post-submit capture hook
    opts.engine.setFrameHook((gpuCanvas) => {
      if (this.session !== session || session.cancelled) return;
      const now = performance.now();
      session.elapsedSec = (now - session.startTimeMs) / 1000;
      const meta = opts.getMeta();
      compositeFrame(ctx, gpuCanvas, width, height, opts.includeHud, meta, session.elapsedSec);

      if (now - lastTickEmit >= 90) {
        lastTickEmit = now;
        opts.onTick?.(session.elapsedSec);
      }
    });

    recorder.start(250);
  }

  /**
   * Stops the active live recording, restores `engine.setFrameHook(null)`,
   * downloads the video file, and resolves with export metadata.
   */
  public stop(): Promise<VideoExportResult> {
    const session = this.session;
    if (!session) {
      return Promise.reject(new Error('No active video recording to stop.'));
    }
    if (session.stopPromise) {
      return session.stopPromise;
    }

    session.stopPromise = new Promise<VideoExportResult>((resolve, reject) => {
      session.resolveStop = resolve;
      session.rejectStop = reject;
    });

    session.engine.setFrameHook(null);
    if (session.recorder.state !== 'inactive') {
      session.recorder.stop();
    } else {
      this.cleanupSession(session);
      session.rejectStop?.(new Error('Video recorder was already inactive.'));
    }

    return session.stopPromise;
  }

  /**
   * One-click 5.0-second choreographed fluid-ripple showcase capture:
   * drops a gentle centered water ripple at t=0.25s, traces a serene silk figure-eight
   * glide over the intact sacred artwork with zero velocity jumps, releases a second
   * harmonic ring at t=2.4s, then lets ripples glide peacefully through t=5.0s.
   */
  public recordKineticLoop(opts: KineticLoopOptions): Promise<VideoExportResult> {
    if (this.session) {
      return Promise.reject(new Error('A video recording session is already in progress.'));
    }

    const durationSec = Math.max(2.0, opts.durationSec ?? 5.0);
    const { mimeType, ext } = probePreferredVideoMime();
    const { width, height } = getVideoDimensions(opts.aspect, opts.baseWidth, opts.baseHeight);

    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx) {
      return Promise.reject(new Error('Could not initialize offscreen 2D canvas for loop capture.'));
    }

    const stream = offscreen.captureStream(60);
    const recorderOpts: MediaRecorderOptions = {
      videoBitsPerSecond: VIDEO_BITRATE_BPS,
      ...(mimeType ? { mimeType } : {}),
    };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, recorderOpts);
    } catch {
      recorder = new MediaRecorder(stream, { videoBitsPerSecond: VIDEO_BITRATE_BPS });
    }

    const chunks: Blob[] = [];
    const paletteSlug = opts.themeMode
      ? `${opts.paletteId}-${opts.themeMode}`
      : opts.paletteId;
    const filenamePrefix = [
      'christ-is-ascii',
      sanitizeFileSlug(opts.presetId),
      sanitizeFileSlug(paletteSlug),
      sanitizeFileSlug(opts.ditherMode),
      `loop${Math.round(durationSec)}s`,
    ].join('_');

    return new Promise<VideoExportResult>((resolve, reject) => {
      const session: ActiveSession = {
        mode: 'loop',
        engine: opts.engine,
        recorder,
        stream,
        chunks,
        mimeType: recorder.mimeType || mimeType || 'video/webm',
        ext: (recorder.mimeType || mimeType).includes('mp4') ? 'mp4' : ext,
        filenamePrefix,
        startTimeMs: performance.now(),
        elapsedSec: 0,
        cancelled: false,
        onPointerOverride: opts.onPointerOverride,
        resolveStop: resolve,
        rejectStop: reject,
      };

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          session.chunks.push(ev.data);
        }
      };

      recorder.onerror = () => {
        const err = new Error('Video encoder failed during 5s kinetic loop capture.');
        this.cleanupSession(session);
        reject(err);
      };

      recorder.onstop = () => {
        const actualMime = session.recorder.mimeType || session.mimeType;
        const finalExt = actualMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(session.chunks, { type: actualMime });

        this.cleanupSession(session);

        if (session.cancelled) {
          reject(new Error('Kinetic loop capture cancelled.'));
          return;
        }

        const filename = `${session.filenamePrefix}_${formatFilenameTimestamp()}.${finalExt}`;
        triggerBlobDownload(blob, filename);

        resolve({
          filename,
          durationSec,
          mimeType: actualMime,
          bytes: blob.size,
        });
      };

      this.session = session;
      opts.onPointerOverride?.(true);
      opts.engine.setPointer({
        x: 0.5,
        y: 0.48,
        vx: 0,
        vy: 0,
        active: false,
        down: false,
      });

      let firedOpeningPulse = false;
      let firedMidPulse = false;
      let sweepActive = false;
      let prevX = 0.5;
      let prevY = 0.48;
      let stopping = false;
      let lastProgressEmit = 0;

      opts.engine.setFrameHook((gpuCanvas, dt) => {
        if (this.session !== session || session.cancelled) return;
        const now = performance.now();
        const elapsed = (now - session.startTimeMs) / 1000;
        session.elapsedSec = elapsed;

        const safeDt = Math.max(0.004, Math.min(0.05, dt || 1 / 60));

        // 1. Serene, museum-grade 5.0s fluid-ripple choreography (zero harsh jumps)
        if (!firedOpeningPulse && elapsed >= 0.25) {
          firedOpeningPulse = true;
          opts.engine.spawnShockwave(0.5, 0.48, 1.12);
        }

        const sweepStart = 0.62;
        const sweepEnd = Math.max(sweepStart + 1.0, durationSec * 0.78); // 3.90s on a 5.0s loop
        if (elapsed >= sweepStart && elapsed <= sweepEnd) {
          const u = (elapsed - sweepStart) / (sweepEnd - sweepStart); // 0..1
          // Raised-sine envelope starts and ends with zero displacement & zero velocity at (0.5, 0.48)
          const ease = Math.sin(u * Math.PI);
          const theta = u * Math.PI * 2.0;
          const x = 0.5 + 0.27 * Math.sin(theta) * ease;
          const y = 0.48 + 0.18 * Math.sin(theta * 2.0) * ease - 0.045 * (1.0 - Math.cos(theta)) * ease;

          const vx = sweepActive ? (x - prevX) / safeDt : 0;
          const vy = sweepActive ? (y - prevY) / safeDt : 0;
          sweepActive = true;
          prevX = x;
          prevY = y;

          opts.engine.setPointer({
            x,
            y,
            vx: Math.max(-1.6, Math.min(1.6, vx)),
            vy: Math.max(-1.6, Math.min(1.6, vy)),
            active: true,
            down: false,
          });
        } else {
          sweepActive = false;
          // Gentle release so water ripples glide peacefully across the intact artwork through t=5.0s
          opts.engine.setPointer({
            x: prevX,
            y: prevY,
            vx: 0,
            vy: 0,
            active: false,
            down: false,
          });
        }

        const midRingTime = Math.min(2.4, durationSec * 0.48);
        if (!firedMidPulse && elapsed >= midRingTime) {
          firedMidPulse = true;
          opts.engine.spawnShockwave(0.5, 0.46, 1.05);
        }

        // 2. Synchronously composite this frame
        const meta = opts.getMeta();
        compositeFrame(ctx, gpuCanvas, width, height, opts.includeHud, meta, elapsed);

        if (now - lastProgressEmit >= 60) {
          lastProgressEmit = now;
          opts.onProgress?.(Math.min(1, elapsed / durationSec), elapsed);
        }

        // 3. Auto-finish cleanly at target duration
        if (!stopping && elapsed >= durationSec) {
          stopping = true;
          opts.onProgress?.(1, durationSec);
          opts.engine.setFrameHook(null);
          opts.engine.setPointer({
            x: 0.5,
            y: 0.5,
            vx: 0,
            vy: 0,
            active: false,
            down: false,
          });
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }
      });

      recorder.start(250);
    });
  }

  /**
   * Immediately aborts any active capture without downloading a file.
   */
  public cancel(): void {
    const session = this.session;
    if (!session) return;
    session.cancelled = true;
    session.engine.setFrameHook(null);
    if (session.recorder.state !== 'inactive') {
      try {
        session.recorder.stop();
      } catch {
        this.cleanupSession(session);
      }
    } else {
      this.cleanupSession(session);
    }
  }

  public dispose(): void {
    this.cancel();
  }

  private cleanupSession(session: ActiveSession): void {
    session.engine.setFrameHook(null);
    if (session.mode === 'loop') {
      session.engine.setPointer({
        x: 0.5,
        y: 0.5,
        vx: 0,
        vy: 0,
        active: false,
        down: false,
      });
      session.onPointerOverride?.(false);
    }
    session.stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already stopped tracks
      }
    });
    if (this.session === session) {
      this.session = null;
    }
  }
}
