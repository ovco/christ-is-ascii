import {
  Camera,
  Dices,
  Eye,
  EyeOff,
  Moon,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  RotateCcw,
  Sun,
  Upload,
  Waves,
} from 'lucide-react';
import { formatTimecode } from '../export/overlayStamp';
import type { EngineTelemetry, ThemeMode } from '../types';

export interface TopBarProps {
  telemetry: EngineTelemetry;
  themeMode: ThemeMode;
  isZen: boolean;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  captureOpen: boolean;
  isRecordingLive: boolean;
  isRecordingLoop: boolean;
  recordElapsedSec: number;
  loopProgress: number;
  captureButtonRef: React.RefObject<HTMLButtonElement>;
  onUploadClick: () => void;
  onPulse: () => void;
  onReform: () => void;
  onRandomize: (includeSubject: boolean) => void;
  onToggleTheme: () => void;
  onToggleCapture: () => void;
  onToggleZen: () => void;
  onToggleLeftDock: () => void;
  onToggleRightDock: () => void;
}

export function TopBar({
  telemetry,
  themeMode,
  isZen,
  leftDockOpen,
  rightDockOpen,
  captureOpen,
  isRecordingLive,
  isRecordingLoop,
  recordElapsedSec,
  loopProgress,
  captureButtonRef,
  onUploadClick,
  onPulse,
  onReform,
  onRandomize,
  onToggleTheme,
  onToggleCapture,
  onToggleZen,
  onToggleLeftDock,
  onToggleRightDock,
}: TopBarProps) {
  const isBusyVideo = isRecordingLive || isRecordingLoop;
  const isLight = themeMode === 'light';

  return (
    <>
      <header className="topbar" role="banner">
        <div className="topbar-left">
          <button
            type="button"
            className={`tb-btn tb-btn-left${leftDockOpen ? ' is-active' : ''}`}
            onClick={onToggleLeftDock}
            aria-expanded={leftDockOpen}
            aria-label={leftDockOpen ? 'Hide subjects rail' : 'Show subjects rail'}
            title={leftDockOpen ? 'Hide subjects rail' : 'Show subjects rail'}
          >
            {leftDockOpen ? (
              <PanelLeftClose size={14} strokeWidth={2} />
            ) : (
              <PanelLeft size={14} strokeWidth={2} />
            )}
          </button>

          <div className="brand-mark">
            <span className="brand-bar" aria-hidden="true" />
            <span className="brand-title">
              CHRIST IS ASC<span className="brand-title-ii">ii</span>
            </span>
          </div>

          <div
            className={`backend-badge${telemetry.backend === 'webgl2' ? ' is-fallback' : ''}`}
            title={telemetry.adapterName || telemetry.backend.toUpperCase()}
          >
            <span className="backend-dot" aria-hidden="true" />
            <span>{telemetry.backend === 'webgpu' ? 'WEBGPU // WGSL' : 'WEBGL2'}</span>
          </div>

          <div className="telemetry-group" aria-label="Engine performance telemetry">
            <div className="telemetry-pill">
              <strong>{Math.max(0, Math.round(telemetry.fps))}</strong>
              <span>FPS</span>
            </div>
            <div className="telemetry-pill">
              <strong>{telemetry.cellCount.toLocaleString('en-US')}</strong>
              <span>CELLS</span>
            </div>
          </div>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="tb-btn"
            onClick={(e) => {
              e.stopPropagation();
              onUploadClick();
            }}
            aria-label="Upload custom image"
            title="Upload custom image"
          >
            <Upload size={13} strokeWidth={2} />
            <span className="tb-btn-label-md-hide">Upload</span>
          </button>

          <button
            type="button"
            className="tb-btn"
            onClick={onPulse}
            disabled={isRecordingLoop}
            aria-label="Drop concentric water ripple"
            title="Drop concentric water ripple (Space)"
          >
            <Waves size={13} strokeWidth={2} />
            <span className="tb-btn-label-md-hide">Ripple</span>
          </button>

          <button
            type="button"
            className="tb-btn"
            onClick={onReform}
            disabled={isRecordingLoop}
            aria-label="Calm water surface"
            title="Calm water surface (R)"
          >
            <RotateCcw size={13} strokeWidth={2} />
            <span className="tb-btn-label-md-hide">Calm</span>
          </button>

          <button
            type="button"
            className="tb-btn tb-btn-random"
            onClick={(e) => onRandomize(e.shiftKey)}
            disabled={isRecordingLoop}
            aria-label="Randomize look"
            title="Randomize look (X) · Shift+Click to also shuffle subject"
          >
            <Dices size={13} strokeWidth={2} />
            <span className="tb-btn-label-sm-hide">Random</span>
            <span className="tb-kbd">X</span>
          </button>

          <button
            ref={captureButtonRef}
            type="button"
            className={`tb-btn ${
              isBusyVideo
                ? 'tb-btn-rec'
                : captureOpen
                  ? 'is-active'
                  : 'tb-btn-capture'
            }`}
            onClick={onToggleCapture}
            aria-expanded={captureOpen}
            aria-haspopup="dialog"
            title="Open Photo & Video Capture Studio"
          >
            {isRecordingLive ? (
              <>
                <span className="rec-dot" aria-hidden="true" />
                <span>REC {formatTimecode(recordElapsedSec)}</span>
              </>
            ) : isRecordingLoop ? (
              <>
                <span className="rec-dot" aria-hidden="true" />
                <span>LOOP {Math.round(loopProgress * 100)}%</span>
              </>
            ) : (
              <>
                <Camera size={13} strokeWidth={2} />
                <span>Capture</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="tb-btn tb-btn-theme"
            onClick={onToggleTheme}
            aria-pressed={isLight}
            aria-label={isLight ? 'Switch to Dark palette mode' : 'Switch to Light palette mode'}
            title={`Switch to ${isLight ? 'Dark' : 'Light'} theme (T)`}
          >
            {isLight ? (
              <Sun size={13} strokeWidth={2} />
            ) : (
              <Moon size={13} strokeWidth={2} />
            )}
            <span className="tb-btn-label-lg-hide">{isLight ? 'Light' : 'Dark'}</span>
            <span className="tb-kbd">T</span>
          </button>

          <button
            type="button"
            className="tb-btn"
            onClick={onToggleZen}
            aria-label="Toggle Zen canvas mode"
            title="Toggle Zen canvas mode (H)"
          >
            <EyeOff size={13} strokeWidth={2} />
            <span className="tb-btn-label-md-hide">Zen</span>
            <span className="tb-kbd">H</span>
          </button>

          <button
            type="button"
            className={`tb-btn${rightDockOpen ? ' is-active' : ''}`}
            onClick={onToggleRightDock}
            aria-expanded={rightDockOpen}
            aria-label={rightDockOpen ? 'Hide controls console' : 'Show controls console'}
            title={rightDockOpen ? 'Hide controls console' : 'Show controls console'}
          >
            {rightDockOpen ? (
              <PanelRightClose size={14} strokeWidth={2} />
            ) : (
              <PanelRight size={14} strokeWidth={2} />
            )}
          </button>
        </div>
      </header>

      {isZen && (
        <button
          type="button"
          className="zen-exit-chip"
          onClick={onToggleZen}
          title="Exit Zen mode (H or Esc)"
        >
          <Eye size={12} strokeWidth={2} />
          <span>EXIT ZEN · H</span>
        </button>
      )}
    </>
  );
}
