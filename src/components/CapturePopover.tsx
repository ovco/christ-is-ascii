import { useEffect, useRef } from 'react';
import { Download, Repeat, Square, Video, X } from 'lucide-react';
import { EXPORT_ASPECTS, EXPORT_RESOLUTIONS } from '../config/defaults';
import { formatTimecode } from '../export/overlayStamp';
import { getPhotoDimensions } from '../export/photoExporter';
import { getVideoDimensions } from '../export/videoExporter';
import type { ExportAspect, ExportResolution } from '../types';

export interface CapturePopoverProps {
  open: boolean;
  triggerRef: React.RefObject<HTMLButtonElement>;
  aspect: ExportAspect;
  resolution: ExportResolution;
  includeHud: boolean;
  baseWidth: number;
  baseHeight: number;
  isExportingPhoto: boolean;
  isRecordingLive: boolean;
  isRecordingLoop: boolean;
  recordElapsedSec: number;
  loopProgress: number;
  onChangeAspect: (aspect: ExportAspect) => void;
  onChangeResolution: (res: ExportResolution) => void;
  onChangeIncludeHud: (includeHud: boolean) => void;
  onSavePhoto: () => void;
  onToggleLiveVideo: () => void;
  onRecordLoop: () => void;
  onClose: () => void;
}

export function CapturePopover({
  open,
  triggerRef,
  aspect,
  resolution,
  includeHud,
  baseWidth,
  baseHeight,
  isExportingPhoto,
  isRecordingLive,
  isRecordingLoop,
  recordElapsedSec,
  loopProgress,
  onChangeAspect,
  onChangeResolution,
  onChangeIncludeHud,
  onSavePhoto,
  onToggleLiveVideo,
  onRecordLoop,
  onClose,
}: CapturePopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, triggerRef, onClose]);

  if (!open) return null;

  const photoDims = getPhotoDimensions(resolution, aspect, baseWidth, baseHeight);
  const videoDims = getVideoDimensions(aspect, baseWidth, baseHeight);
  const videoBusy = isRecordingLive || isRecordingLoop;

  return (
    <div
      ref={popoverRef}
      className="capture-popover"
      role="dialog"
      aria-label="Capture Studio"
    >
      <div className="cap-header">
        <div className="cap-title">
          <span className="cap-title-accent" aria-hidden="true" />
          <span>CAPTURE STUDIO</span>
        </div>
        <button
          type="button"
          className="cap-close"
          onClick={onClose}
          aria-label="Close capture toolbar"
        >
          <X size={13} strokeWidth={2} />
        </button>
      </div>

      {/* Shared Frame Settings */}
      <div className="cap-section">
        <div className="cap-row-head">
          <span className="cap-label">Aspect Ratio</span>
          <span className="cap-spec-dim">{aspect.toUpperCase()}</span>
        </div>
        <div className="cap-seg-group" role="group" aria-label="Export aspect ratio">
          {EXPORT_ASPECTS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`cap-seg-btn${aspect === opt.id ? ' is-active' : ''}`}
              disabled={videoBusy}
              onClick={() => onChangeAspect(opt.id)}
            >
              {opt.id === 'native' ? 'Native' : opt.id}
            </button>
          ))}
        </div>

        <div className="cap-row-head">
          <span className="cap-label">Framing</span>
          <span className="cap-spec-dim">{includeHud ? 'VECTOR HUD' : 'ARTWORK ONLY'}</span>
        </div>
        <div className="cap-seg-group" role="group" aria-label="HUD stamp toggle">
          <button
            type="button"
            className={`cap-seg-btn${!includeHud ? ' is-active' : ''}`}
            disabled={videoBusy}
            onClick={() => onChangeIncludeHud(false)}
          >
            Clean
          </button>
          <button
            type="button"
            className={`cap-seg-btn${includeHud ? ' is-active' : ''}`}
            disabled={videoBusy}
            onClick={() => onChangeIncludeHud(true)}
          >
            Stamped HUD
          </button>
        </div>
      </div>

      {/* Photo Export (PNG) */}
      <div className="cap-section">
        <div className="cap-row-head">
          <span className="cap-label">Photo (PNG)</span>
          <span className="cap-spec-dim">
            {photoDims.width}×{photoDims.height} PX
          </span>
        </div>
        <div className="cap-seg-group" role="group" aria-label="Photo resolution">
          {EXPORT_RESOLUTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`cap-seg-btn${resolution === opt.id ? ' is-active' : ''}`}
              disabled={isExportingPhoto}
              onClick={() => onChangeResolution(opt.id)}
            >
              {opt.id === '1x' ? '1×' : opt.id === '2x' ? '2×' : '4K'}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cap-action-btn is-primary"
          disabled={isExportingPhoto || isRecordingLoop}
          onClick={onSavePhoto}
        >
          <Download size={13} strokeWidth={2.2} />
          <span>{isExportingPhoto ? 'Rendering PNG…' : 'Save PNG'}</span>
        </button>
      </div>

      {/* Video Export (MP4 / WebM) */}
      <div className="cap-section">
        <div className="cap-row-head">
          <span className="cap-label">Video (MP4 / WebM)</span>
          <span className="cap-spec-dim">
            {videoDims.width}×{videoDims.height} · 20 MBPS
          </span>
        </div>

        <div className="cap-video-stack">
          <button
            type="button"
            className={`cap-action-btn${isRecordingLive ? ' is-armed' : ''}`}
            disabled={isRecordingLoop || isExportingPhoto}
            onClick={onToggleLiveVideo}
          >
            {isRecordingLive ? (
              <>
                <span className="cap-hazard-tab hazard-stripes" aria-hidden="true" />
                <span className="cap-armed-inner">
                  <Square size={11} fill="currentColor" strokeWidth={0} />
                  <span>STOP REC · {formatTimecode(recordElapsedSec)}</span>
                </span>
              </>
            ) : (
              <>
                <Video size={13} strokeWidth={2} />
                <span>Record Live</span>
              </>
            )}
          </button>

          {isRecordingLoop ? (
            <div className="cap-progress-wrap" aria-live="polite">
              <button type="button" className="cap-action-btn is-armed" disabled>
                <span className="cap-hazard-tab hazard-stripes" aria-hidden="true" />
                <span className="cap-armed-inner">
                  <span>CAPTURING 5S LOOP · {Math.round(loopProgress * 100)}%</span>
                </span>
              </button>
              <div className="cap-progress-bar">
                <div
                  className="cap-progress-fill"
                  style={{ width: `${Math.round(loopProgress * 100)}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="cap-action-btn"
              disabled={isRecordingLive || isExportingPhoto}
              onClick={onRecordLoop}
            >
              <Repeat size={13} strokeWidth={2} />
              <span>5s Kinetic Loop</span>
            </button>
          )}
        </div>
      </div>

      <div className="cap-footer">
        <span>SHORTCUTS: [P] PNG · [V] REC</span>
        <span>ZERO TAINT</span>
      </div>
    </div>
  );
}
