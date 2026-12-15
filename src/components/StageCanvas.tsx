import { useEffect, useRef, useState } from 'react';
import type { IAsciiEngine } from '../types';

export interface StageCanvasProps {
  canvasRef: React.RefObject<HTMLCanvasElement>;
  engineRef: React.MutableRefObject<IAsciiEngine | null>;
  cols: number;
  rows: number;
  intensity: number;
  pointerLocked?: boolean;
  onShockwave: (normX: number, normY: number) => void;
  onOpenBrushMenu: (clientX: number, clientY: number) => void;
  onCloseBrushMenu: () => void;
  onAdjustIntensity: (nextIntensity: number) => void;
  onImageDrop: (file: File) => void;
  onResizeStage: (width: number, height: number) => void;
}

const CLICK_DRAG_THRESHOLD_PX = 4;
const RMB_IGNORED_SELECTOR =
  '.brush-menu, .capture-popover, .inspector-dock, .subject-rail, .topbar, .specimen-bar';

export function StageCanvas({
  canvasRef,
  engineRef,
  cols,
  rows,
  intensity,
  pointerLocked = false,
  onShockwave,
  onOpenBrushMenu,
  onCloseBrushMenu,
  onAdjustIntensity,
  onImageDrop,
  onResizeStage,
}: StageCanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const coordsBoxRef = useRef<HTMLDivElement>(null);
  const coordsTextRef = useRef<HTMLSpanElement>(null);
  const zoomBtnRef = useRef<HTMLButtonElement>(null);
  const zoomTextRef = useRef<HTMLSpanElement>(null);
  const tiltBoxRef = useRef<HTMLDivElement>(null);
  const tiltTextRef = useRef<HTMLSpanElement>(null);
  const intensityHudRef = useRef<HTMLDivElement>(null);
  const intensityValueRef = useRef<HTMLSpanElement>(null);
  const intensityFillRef = useRef<HTMLDivElement>(null);

  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const pointerLockedRef = useRef(pointerLocked);
  pointerLockedRef.current = pointerLocked;

  const gridRef = useRef({ cols, rows });
  gridRef.current = { cols, rows };

  const intensityRef = useRef(intensity);
  intensityRef.current = intensity;

  const onShockwaveRef = useRef(onShockwave);
  onShockwaveRef.current = onShockwave;

  const onOpenBrushMenuRef = useRef(onOpenBrushMenu);
  onOpenBrushMenuRef.current = onOpenBrushMenu;

  const onCloseBrushMenuRef = useRef(onCloseBrushMenu);
  onCloseBrushMenuRef.current = onCloseBrushMenu;

  const onAdjustIntensityRef = useRef(onAdjustIntensity);
  onAdjustIntensityRef.current = onAdjustIntensity;

  const onImageDropRef = useRef(onImageDrop);
  onImageDropRef.current = onImageDrop;

  const onResizeStageRef = useRef(onResizeStage);
  onResizeStageRef.current = onResizeStage;

  // Pointer kinematic tracking without triggering React re-renders at 60/120Hz
  const pointerStateRef = useRef({
    lastNormX: 0.5,
    lastNormY: 0.5,
    lastTimeMs: 0,
    isDown: false,
    activePointerId: -1,
    downClientX: 0,
    downClientY: 0,
    movedPastThreshold: false,
  });

  // Cross-platform RMB state machine: stationary right-click (<= 4px) opens BRUSH // FIELD;
  // right-click & drag (> 4px) adjusts Intensity live with floating Marathon micro-HUD badge.
  const rmbStateRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startIntensity: 0.2,
    lastApplied: 0.2,
    dragged: false,
  });

  // Sync canvas dimensions cleanly via ResizeObserver (same-tick engine.resize prevents flicker)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const applySize = (width: number, height: number) => {
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      engineRef.current?.resize(w, h, dpr);
      onResizeStageRef.current(w, h);
    };

    const rect = root.getBoundingClientRect();
    applySize(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applySize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(root);

    return () => {
      observer.disconnect();
    };
  }, [engineRef]);

  // Passive hover tracking across full viewport (including top strip) without hijacking UI controls
  useEffect(() => {
    const updateCoordBadge = (normX: number, normY: number, active: boolean) => {
      const textEl = coordsTextRef.current;
      const boxEl = coordsBoxRef.current;
      if (!textEl || !boxEl) return;
      if (active) {
        const g = gridRef.current;
        const zoomScale = Math.max(engineRef.current?.getTelemetry().zoomScale ?? 1, 0.5);
        const simX = 0.5 + (normX - 0.5) / zoomScale;
        const simY = 0.5 + (normY - 0.5) / zoomScale;
        const c = Math.max(0, Math.min(Math.max(0, g.cols - 1), Math.floor(simX * g.cols)));
        const r = Math.max(0, Math.min(Math.max(0, g.rows - 1), Math.floor(simY * g.rows)));
        textEl.textContent = `X ${String(c).padStart(3, '0')} · Y ${String(r).padStart(3, '0')}`;
        boxEl.classList.add('is-active');
      } else {
        textEl.textContent = 'X --- · Y ---';
        boxEl.classList.remove('is-active');
      }
    };

    const pushPointer = (clientX: number, clientY: number, active: boolean, down: boolean) => {
      if (pointerLockedRef.current) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const normX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const normY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const now = performance.now();
      const ps = pointerStateRef.current;
      const dt = Math.max(0.004, Math.min(0.05, (now - ps.lastTimeMs) / 1000 || 1 / 60));

      const rawVx = active ? (normX - ps.lastNormX) / dt : 0;
      const rawVy = active ? (normY - ps.lastNormY) / dt : 0;
      const vx = Math.max(-3.0, Math.min(3.0, rawVx));
      const vy = Math.max(-3.0, Math.min(3.0, rawVy));

      ps.lastNormX = normX;
      ps.lastNormY = normY;
      ps.lastTimeMs = now;

      engineRef.current?.setPointer({
        x: normX,
        y: normY,
        vx,
        vy,
        active,
        down,
      });

      updateCoordBadge(normX, normY, active);
    };

    const handleWindowPointerMove = (e: PointerEvent) => {
      if (pointerLockedRef.current) return;
      const ps = pointerStateRef.current;
      // Canvas handler covers active LMB drags; RMB drag scrubs Intensity cleanly without hover drift
      if (ps.isDown || rmbStateRef.current.dragged) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.closest(
          '.subject-rail, .inspector-dock, .capture-popover, .brush-menu, .topbar, .specimen-bar, .zen-exit-chip, .stage-zoom'
        )
      ) {
        engineRef.current?.setPointer({
          x: ps.lastNormX,
          y: ps.lastNormY,
          vx: 0,
          vy: 0,
          active: false,
          down: false,
        });
        updateCoordBadge(ps.lastNormX, ps.lastNormY, false);
        return;
      }

      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        pushPointer(e.clientX, e.clientY, true, false);
      }
    };

    const handleWindowLeave = () => {
      if (pointerLockedRef.current) return;
      const ps = pointerStateRef.current;
      if (ps.isDown) return;
      engineRef.current?.setPointer({
        x: ps.lastNormX,
        y: ps.lastNormY,
        vx: 0,
        vy: 0,
        active: false,
        down: false,
      });
      updateCoordBadge(ps.lastNormX, ps.lastNormY, false);
    };

    const handleWindowBlur = () => {
      const rmb = rmbStateRef.current;
      if (!rmb.active) return;
      rmb.active = false;
      rmb.pointerId = -1;
      rmb.dragged = false;
      if (intensityHudRef.current) {
        intensityHudRef.current.hidden = true;
      }
      rootRef.current?.classList.remove('is-rmb-adjusting');
    };

    window.addEventListener('pointermove', handleWindowPointerMove, { passive: true });
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('mouseleave', handleWindowLeave);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('mouseleave', handleWindowLeave);
    };
  }, [canvasRef, engineRef]);

  // Non-passive scroll-wheel telephoto dolly on .stage-root (never hijacks UI panels or Brush Display wheel)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const handleWheel = (e: WheelEvent) => {
      if (pointerLockedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.closest(
          '.brush-menu, .capture-popover, .inspector-dock, .subject-rail, .topbar, .specimen-bar'
        )
      ) {
        return;
      }

      const rawDelta = e.deltaY;
      if (rawDelta === 0) return;

      e.preventDefault();
      const pixelDelta =
        e.deltaMode === 1 ? rawDelta * 32 : e.deltaMode === 2 ? rawDelta * 120 : rawDelta;
      const clampedDelta = Math.max(-220, Math.min(220, pixelDelta));
      // Scroll UP (deltaY < 0) pulls camera subtly IN; scroll DOWN (deltaY > 0) pulls camera BACK
      const sensitivity = e.ctrlKey ? 0.0022 : 0.00055;
      engineRef.current?.adjustZoom(-clampedDelta * sensitivity);
    };

    root.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      root.removeEventListener('wheel', handleWheel);
    };
  }, [engineRef]);

  // Direct-DOM telephoto zoom & active 3D tilt telemetry pills (zero React re-renders)
  useEffect(() => {
    let rafId = 0;
    let lastTiltVisible = false;
    let lastTiltText = '';
    let lastZoomVisible = false;
    let lastZoomText = '';

    const fmtDeg = (v: number): string => {
      const clean = Math.abs(v) < 0.05 ? 0 : v;
      const sign = clean > 0 ? '+' : '';
      return `${sign}${clean.toFixed(1)}°`;
    };

    const pollHud = () => {
      const eng = engineRef.current;
      if (eng) {
        const tele = eng.getTelemetry();

        // Clickable ZOOM micro-pill (hidden at 1.00x rest)
        const zoomBtn = zoomBtnRef.current;
        const zoomText = zoomTextRef.current;
        if (zoomBtn && zoomText) {
          const z = tele.zoomScale;
          const zVisible = Math.abs(z - 1) >= 0.008;
          if (zVisible !== lastZoomVisible) {
            zoomBtn.hidden = !zVisible;
            lastZoomVisible = zVisible;
          }
          if (zVisible) {
            const nextZoom = `ZOOM ${z.toFixed(2)}×`;
            if (nextZoom !== lastZoomText) {
              zoomText.textContent = nextZoom;
              lastZoomText = nextZoom;
            }
          }
        }

        // Refined 3D angle pill (visible on active WASD tilt or click-drag pivot; hidden on tiny hover)
        const tiltBox = tiltBoxRef.current;
        const tiltText = tiltTextRef.current;
        if (tiltBox && tiltText) {
          const td = tele.tiltDeg;
          const visible =
            Math.abs(td.x) > 2.5 ||
            Math.abs(td.y) > 2.5 ||
            tele.tiltActive ||
            pointerStateRef.current.isDown;
          if (visible !== lastTiltVisible) {
            tiltBox.hidden = !visible;
            lastTiltVisible = visible;
          }
          if (visible) {
            const next = `3D ${fmtDeg(td.x)} · ${fmtDeg(td.y)} · ${fmtDeg(td.z)}`;
            if (next !== lastTiltText) {
              tiltText.textContent = next;
              lastTiltText = next;
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(pollHud);
    };

    rafId = window.requestAnimationFrame(pollHud);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [engineRef]);

  // Global drag-and-drop image upload listener
  useEffect(() => {
    const hasFiles = (e: DragEvent): boolean => {
      const types = e.dataTransfer?.types;
      return Boolean(types && Array.from(types).includes('Files'));
    };

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragOver(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDragOver(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragOver(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const imageFile =
        Array.from(files).find((f) => f.type.startsWith('image/')) ?? files[0];
      if (imageFile) {
        onImageDropRef.current(imageFile);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const getNormalized = (clientX: number, clientY: number): { normX: number; normY: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { normX: 0.5, normY: 0.5 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { normX: 0.5, normY: 0.5 };
    return {
      normX: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      normY: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const updateCoordsDirect = (normX: number, normY: number, active: boolean) => {
    const textEl = coordsTextRef.current;
    const boxEl = coordsBoxRef.current;
    if (!textEl || !boxEl) return;
    if (active) {
      const g = gridRef.current;
      const zoomScale = Math.max(engineRef.current?.getTelemetry().zoomScale ?? 1, 0.5);
      const simX = 0.5 + (normX - 0.5) / zoomScale;
      const simY = 0.5 + (normY - 0.5) / zoomScale;
      const c = Math.max(0, Math.min(Math.max(0, g.cols - 1), Math.floor(simX * g.cols)));
      const r = Math.max(0, Math.min(Math.max(0, g.rows - 1), Math.floor(simY * g.rows)));
      textEl.textContent = `X ${String(c).padStart(3, '0')} · Y ${String(r).padStart(3, '0')}`;
      boxEl.classList.add('is-active');
    } else {
      textEl.textContent = 'X --- · Y ---';
      boxEl.classList.remove('is-active');
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointerLockedRef.current) return;
    if (e.button !== 0) return;

    const canvas = canvasRef.current;
    if (canvas) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
    }

    const { normX, normY } = getNormalized(e.clientX, e.clientY);
    const ps = pointerStateRef.current;
    ps.isDown = true;
    ps.activePointerId = e.pointerId;
    ps.downClientX = e.clientX;
    ps.downClientY = e.clientY;
    ps.movedPastThreshold = false;
    ps.lastNormX = normX;
    ps.lastNormY = normY;
    ps.lastTimeMs = performance.now();

    engineRef.current?.setPointer({
      x: normX,
      y: normY,
      vx: 0,
      vy: 0,
      active: true,
      down: true,
    });
    updateCoordsDirect(normX, normY, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointerLockedRef.current) return;
    const ps = pointerStateRef.current;
    if (!ps.isDown || ps.activePointerId !== e.pointerId) return;

    const dist = Math.hypot(e.clientX - ps.downClientX, e.clientY - ps.downClientY);
    if (dist > CLICK_DRAG_THRESHOLD_PX) {
      ps.movedPastThreshold = true;
    }

    const { normX, normY } = getNormalized(e.clientX, e.clientY);
    const now = performance.now();
    const dt = Math.max(0.004, Math.min(0.05, (now - ps.lastTimeMs) / 1000 || 1 / 60));
    const vx = Math.max(-3.0, Math.min(3.0, (normX - ps.lastNormX) / dt));
    const vy = Math.max(-3.0, Math.min(3.0, (normY - ps.lastNormY) / dt));

    ps.lastNormX = normX;
    ps.lastNormY = normY;
    ps.lastTimeMs = now;

    engineRef.current?.setPointer({
      x: normX,
      y: normY,
      vx,
      vy,
      active: true,
      down: true,
    });
    updateCoordsDirect(normX, normY, true);
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const ps = pointerStateRef.current;
    if (!ps.isDown || ps.activePointerId !== e.pointerId) return;

    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    const { normX, normY } = getNormalized(e.clientX, e.clientY);
    const shouldFireShockwave = !cancelled && !ps.movedPastThreshold && !pointerLockedRef.current;

    ps.isDown = false;
    ps.activePointerId = -1;
    ps.movedPastThreshold = false;

    const keepHover = !cancelled && e.pointerType === 'mouse';
    if (!pointerLockedRef.current) {
      engineRef.current?.setPointer({
        x: normX,
        y: normY,
        vx: 0,
        vy: 0,
        active: keepHover,
        down: false,
      });
      updateCoordsDirect(normX, normY, keepHover);
    }

    if (shouldFireShockwave) {
      onShockwaveRef.current(normX, normY);
    }
  };

  const hideIntensityHud = () => {
    const hud = intensityHudRef.current;
    if (hud) {
      hud.hidden = true;
    }
    rootRef.current?.classList.remove('is-rmb-adjusting');
  };

  const showIntensityHud = (clientX: number, clientY: number, value: number) => {
    const root = rootRef.current;
    const hud = intensityHudRef.current;
    const valEl = intensityValueRef.current;
    const fillEl = intensityFillRef.current;
    if (!root || !hud || !valEl || !fillEl) return;

    const pct = Math.round(value * 100);
    valEl.textContent = `${pct}%`;
    fillEl.style.width = `${(value * 100).toFixed(1)}%`;

    if (hud.hidden) {
      hud.hidden = false;
    }

    const rect = root.getBoundingClientRect();
    const badgeW = hud.offsetWidth || 128;
    const badgeH = hud.offsetHeight || 30;
    const pad = 10;

    const localX = clientX - rect.left;
    const localY = clientY - rect.top;

    let x = localX + 16;
    if (x + badgeW + pad > rect.width) {
      x = localX - badgeW - 16;
    }
    x = Math.max(pad, Math.min(Math.max(pad, rect.width - badgeW - pad), x));

    let y = localY - badgeH - 12;
    if (y < pad) {
      y = localY + 18;
    }
    y = Math.max(pad, Math.min(Math.max(pad, rect.height - badgeH - pad), y));

    hud.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    root.classList.add('is-rmb-adjusting');
  };

  const handleRootPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerLockedRef.current) return;
    if (e.button !== 2) return;

    const target = e.target as HTMLElement | null;
    if (target && target.closest(RMB_IGNORED_SELECTOR)) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if capture is unsupported
    }

    const rmb = rmbStateRef.current;
    rmb.active = true;
    rmb.pointerId = e.pointerId;
    rmb.startX = e.clientX;
    rmb.startY = e.clientY;
    rmb.startIntensity = intensityRef.current;
    rmb.lastApplied = intensityRef.current;
    rmb.dragged = false;
  };

  const handleRootPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rmb = rmbStateRef.current;
    if (!rmb.active || rmb.pointerId !== e.pointerId) return;

    const dx = e.clientX - rmb.startX;
    const dy = e.clientY - rmb.startY;
    if (!rmb.dragged && Math.hypot(dx, dy) > CLICK_DRAG_THRESHOLD_PX) {
      rmb.dragged = true;
      onCloseBrushMenuRef.current();
    }

    if (rmb.dragged) {
      const rawNext = Math.max(0, Math.min(1, rmb.startIntensity + (dx - dy * 0.65) / 260));
      const next = Math.round(rawNext * 100) / 100;
      if (next !== rmb.lastApplied) {
        rmb.lastApplied = next;
        onAdjustIntensityRef.current(next);
      }
      showIntensityHud(e.clientX, e.clientY, next);
    }
  };

  const finishRootRmb = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const rmb = rmbStateRef.current;
    if (!rmb.active || rmb.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const wasDragged = rmb.dragged;
    rmb.active = false;
    rmb.pointerId = -1;
    rmb.dragged = false;
    hideIntensityHud();

    if (!cancelled && !wasDragged) {
      onOpenBrushMenuRef.current(e.clientX, e.clientY);
    }
  };

  const handleRootLostCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const rmb = rmbStateRef.current;
    if (!rmb.active || rmb.pointerId !== e.pointerId) return;
    rmb.active = false;
    rmb.pointerId = -1;
    rmb.dragged = false;
    hideIntensityHud();
  };

  return (
    <div
      ref={rootRef}
      className={`stage-root${pointerLocked ? ' is-loop-locked' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
      }}
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={(e) => finishRootRmb(e, false)}
      onPointerCancel={(e) => finishRootRmb(e, true)}
      onLostPointerCapture={handleRootLostCapture}
    >
      <canvas
        ref={canvasRef}
        className="stage-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
      />

      {/* Architectural Corner Registration Crop Marks (⌜ ⌝ ⌞ ⌟) & Anchored Telemetry HUD */}
      <div className="stage-frame-marks">
        <span className="stage-corner tl" aria-hidden="true" />
        <span className="stage-corner tr" aria-hidden="true" />
        <span className="stage-corner bl" aria-hidden="true" />
        <span className="stage-corner br" aria-hidden="true" />

        <div className="stage-hud-tl">
          <div ref={coordsBoxRef} className="stage-coords" aria-hidden="true">
            <span className="stage-coords-dot" />
            <span ref={coordsTextRef}>X --- · Y ---</span>
          </div>
          <button
            ref={zoomBtnRef}
            type="button"
            className="stage-coords stage-zoom is-active"
            hidden
            onClick={() => engineRef.current?.resetZoom()}
            title="Click or press 0 to smoothly reset camera zoom to 1.00×"
            aria-label="Reset camera zoom to 1.00x"
          >
            <span className="stage-coords-dot" aria-hidden="true" />
            <span ref={zoomTextRef}>ZOOM 1.00×</span>
          </button>
          <div ref={tiltBoxRef} className="stage-coords stage-tilt is-active" aria-hidden="true" hidden>
            <span className="stage-coords-dot" />
            <span ref={tiltTextRef}>3D 0.0° · 0.0° · 0.0°</span>
          </div>
        </div>
      </div>

      {/* Floating Marathon micro-HUD for RMB-drag Intensity adjustment */}
      <div
        ref={intensityHudRef}
        className="stage-intensity-hud"
        hidden
        aria-hidden="true"
      >
        <div className="stage-intensity-hud-row">
          <span className="stage-intensity-hud-dot" />
          <span className="stage-intensity-hud-label">INTENSITY</span>{' '}
          <span ref={intensityValueRef} className="stage-intensity-hud-val">
            20%
          </span>
        </div>
        <div className="stage-intensity-hud-track">
          <div ref={intensityFillRef} className="stage-intensity-hud-fill" />
        </div>
      </div>

      {isDragOver && (
        <div className="stage-dropzone" aria-live="polite">
          <div className="stage-dropzone-box">
            <div className="stage-dropzone-title">DROP ARTWORK TO TRANSCODE</div>
            <div className="stage-dropzone-sub">PNG · JPG · WEBP · SVG — INSTANT LOCAL GPU LOAD</div>
          </div>
        </div>
      )}
    </div>
  );
}
