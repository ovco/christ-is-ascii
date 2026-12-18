import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PRESETS, loadPresetSource, loadUserImageFile } from './assets/presets';
import { BootCurtain } from './components/BootCurtain';
import { BrushContextMenu } from './components/BrushContextMenu';
import { CapturePopover } from './components/CapturePopover';
import { InspectorDock } from './components/InspectorDock';
import { SpecimenBar } from './components/SpecimenBar';
import { StageCanvas } from './components/StageCanvas';
import { SubjectRail } from './components/SubjectRail';
import { Toast, type ToastMessage } from './components/Toast';
import { TopBar } from './components/TopBar';
import {
  BRUSH_SHAPES,
  COMPACT_BREAKPOINT_PX,
  COMPACT_VIEWPORT_QUERY,
  DEFAULT_CONFIG,
  DEFAULT_PRESET_ID,
  DITHER_MODES,
  FORCE_MODES,
  GLYPH_SETS,
  applyIntensityMacro,
  applyOpticsMacro,
  applyToneMacro,
  applyTurbulenceMacro,
  getDitherLabel,
  getForceLabel,
  getForceOption,
  getGlyphSetLabel,
  getIntensityMacro,
  isCompactViewport,
} from './config/defaults';
import { PALETTE_FAMILIES, getPalette, hexToRgb } from './config/palettes';
import { createAsciiEngine } from './engine/createEngine';
import { exportPhotoPng } from './export/photoExporter';
import { VideoExportController } from './export/videoExporter';
import type {
  AsciiConfig,
  EngineTelemetry,
  ExportAspect,
  ExportResolution,
  IAsciiEngine,
  OverlayMeta,
  PresetItem,
  ThemeMode,
} from './types';

function srgbToLinear(c: number): number {
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb: [number, number, number]): number {
  return (
    0.2126 * srgbToLinear(rgb[0]) +
    0.7152 * srgbToLinear(rgb[1]) +
    0.0722 * srgbToLinear(rgb[2])
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function rgbCss(rgb: [number, number, number], alpha?: number): string {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0] * 255)));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1] * 255)));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2] * 255)));
  if (alpha === undefined) {
    return `rgb(${r}, ${g}, ${b})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function getPaletteShortTitle(fullName: string): string {
  const idx = fullName.indexOf('//');
  return (idx >= 0 ? fullName.slice(0, idx) : fullName).trim();
}

function randBetween(min: number, max: number, step = 0.01): number {
  const raw = min + Math.random() * (max - min);
  const snapped = Math.round(raw / step) * step;
  const clamped = Math.max(min, Math.min(max, snapped));
  return Math.round(clamped * 1000) / 1000;
}

function randInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function pickDifferent<T>(items: readonly T[], exclude: T): T {
  const pool = items.filter((item) => item !== exclude);
  return pool.length > 0 ? pickRandom(pool) : items[0];
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getInitialConfig(): AsciiConfig {
  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    ...DEFAULT_CONFIG,
    ambientMotion: reducedMotion ? false : DEFAULT_CONFIG.ambientMotion,
  };
}

function getInitialPreset(): PresetItem {
  return PRESETS.find((p) => p.id === DEFAULT_PRESET_ID) ?? PRESETS[0];
}

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'password',
  'tel',
  'number',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function normalizeTiltKey(e: KeyboardEvent): 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD' | null {
  if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
    return e.code;
  }
  switch (e.key.toLowerCase()) {
    case 'w':
      return 'KeyW';
    case 'a':
      return 'KeyA';
    case 's':
      return 'KeyS';
    case 'd':
      return 'KeyD';
    default:
      return null;
  }
}

const INITIAL_TELEMETRY: EngineTelemetry = {
  backend: 'webgpu',
  adapterName: '',
  fps: 60,
  cols: 120,
  rows: 80,
  cellCount: 9600,
  activeEnergy: 0,
  tiltDeg: { x: 0, y: 0, z: 0 },
  tiltActive: false,
  zoomScale: 1,
};

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<IAsciiEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const captureButtonRef = useRef<HTMLButtonElement>(null);
  const videoControllerRef = useRef<VideoExportController>(new VideoExportController());

  const customSourcesRef = useRef<Map<string, ImageBitmap>>(new Map());
  const customUrlsRef = useRef<string[]>([]);
  const customUploadSeqRef = useRef(0);
  const loadSeqRef = useRef(0);
  const toastIdRef = useRef(0);
  const tiltInputRef = useRef<{ pitch: number; yaw: number }>({ pitch: 0, yaw: 0 });

  const [config, setConfig] = useState<AsciiConfig>(getInitialConfig);
  const [customPresets, setCustomPresets] = useState<PresetItem[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>(() => getInitialPreset().id);

  const [bootVisible, setBootVisible] = useState(true);
  const [bootStatus, setBootStatus] = useState('INITIALIZING WEBGPU PIPELINE…');
  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);

  const [leftDockOpen, setLeftDockOpen] = useState<boolean>(() => !isCompactViewport());
  const [rightDockOpen, setRightDockOpen] = useState<boolean>(() => !isCompactViewport());
  const wasCompactViewportRef = useRef<boolean | null>(null);
  if (wasCompactViewportRef.current === null) {
    wasCompactViewportRef.current = isCompactViewport();
  }
  const [isZen, setIsZen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [brushMenuPos, setBrushMenuPos] = useState<{ x: number; y: number } | null>(null);

  // Export & Capture State
  const [exportAspect, setExportAspect] = useState<ExportAspect>('native');
  const [exportResolution, setExportResolution] = useState<ExportResolution>('2x');
  const [includeHud, setIncludeHud] = useState<boolean>(true);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  });

  const [isExportingPhoto, setIsExportingPhoto] = useState(false);
  const [isRecordingLive, setIsRecordingLive] = useState(false);
  const [isRecordingLoop, setIsRecordingLoop] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [loopProgress, setLoopProgress] = useState(0);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const allPresets = useMemo<PresetItem[]>(
    () => [...customPresets, ...PRESETS],
    [customPresets]
  );

  const activePreset = useMemo<PresetItem>(
    () => allPresets.find((p) => p.id === activePresetId) ?? getInitialPreset(),
    [allPresets, activePresetId]
  );

  // Refs synced to latest render state for callbacks & frame hooks
  const configRef = useRef(config);
  configRef.current = config;

  const activePresetRef = useRef(activePreset);
  activePresetRef.current = activePreset;

  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  const allPresetsRef = useRef(allPresets);
  allPresetsRef.current = allPresets;

  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;

  const exportSettingsRef = useRef({
    aspect: exportAspect,
    resolution: exportResolution,
    includeHud,
  });
  exportSettingsRef.current = {
    aspect: exportAspect,
    resolution: exportResolution,
    includeHud,
  };

  const pushToast = useCallback((text: string, isError = false) => {
    const id = ++toastIdRef.current;
    setToasts([{ id, text, isError }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  // Sync Marathon Graphic Realism CSS custom properties & light/dark theme to active palette + themeMode
  useEffect(() => {
    const palette = getPalette(config.paletteId, config.themeMode);
    const root = document.documentElement;
    const isLight = Boolean(palette.isLight);
    const surfaceRgb = hexToRgb(palette.surface);
    const panelRgb = mixRgb(palette.bgRgb, surfaceRgb, 0.56);
    const elevatedRgb = mixRgb(surfaceRgb, palette.inkRgb, isLight ? 0.045 : 0.055);
    const accentFg = relativeLuminance(palette.accentRgb) > 0.36 ? '#090A0C' : '#FFFFFF';

    root.dataset.theme = isLight ? 'light' : 'dark';
    root.style.setProperty('--bg', palette.bg);
    root.style.setProperty('--surface', palette.surface);
    root.style.setProperty('--surface-panel', rgbCss(panelRgb));
    root.style.setProperty('--surface-elevated', rgbCss(elevatedRgb));
    root.style.setProperty('--surface-bar', rgbCss(palette.bgRgb, isLight ? 0.95 : 0.93));
    root.style.setProperty('--surface-plate', rgbCss(panelRgb, isLight ? 0.94 : 0.92));
    root.style.setProperty('--dropzone-bg', rgbCss(palette.bgRgb, isLight ? 0.88 : 0.84));
    root.style.setProperty('--mid', palette.mid);
    root.style.setProperty('--ink', palette.ink);
    root.style.setProperty('--ink-muted', rgbCss(palette.inkRgb, isLight ? 0.72 : 0.68));
    root.style.setProperty('--ink-subtle', rgbCss(palette.inkRgb, isLight ? 0.52 : 0.46));
    root.style.setProperty('--accent', palette.accent);
    root.style.setProperty('--accent-fg', accentFg);
    root.style.setProperty('--hot', palette.hot);
    root.style.setProperty('--warn', isLight ? '#B45309' : '#F59E0B');
    root.style.setProperty('--border', rgbCss(palette.inkRgb, isLight ? 0.16 : 0.13));
    root.style.setProperty('--border-strong', rgbCss(palette.inkRgb, isLight ? 0.30 : 0.26));
    root.style.setProperty('--border-hairline', rgbCss(palette.inkRgb, isLight ? 0.09 : 0.08));
    root.style.setProperty('--hover-bg', rgbCss(palette.inkRgb, isLight ? 0.07 : 0.08));

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', palette.bg);
    }
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute('content', isLight ? 'light' : 'dark');
    }
  }, [config.paletteId, config.themeMode]);

  // Sync sidebars on compact/desktop breakpoint crossings matching @media (max-width: 1024px)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(COMPACT_VIEWPORT_QUERY)
        : null;

    const syncViewportDocks = () => {
      const compactNow = mql ? mql.matches : window.innerWidth <= COMPACT_BREAKPOINT_PX;
      if (compactNow === wasCompactViewportRef.current) {
        return;
      }
      wasCompactViewportRef.current = compactNow;
      if (compactNow) {
        setLeftDockOpen(false);
        setRightDockOpen(false);
      } else {
        setLeftDockOpen(true);
        setRightDockOpen(true);
      }
    };

    syncViewportDocks();

    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', syncViewportDocks);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(syncViewportDocks);
      }
    }
    window.addEventListener('resize', syncViewportDocks, { passive: true });

    return () => {
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', syncViewportDocks);
        } else if (typeof mql.removeListener === 'function') {
          mql.removeListener(syncViewportDocks);
        }
      }
      window.removeEventListener('resize', syncViewportDocks);
    };
  }, []);

  // Push config updates live into GPU engine
  useEffect(() => {
    engineRef.current?.setConfig(config);
  }, [config]);

  // StrictMode-safe Engine Bootstrap + Hero Specimen Preload behind BootCurtain
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;

    async function bootstrap() {
      const canvas = canvasRef.current;
      if (!canvas) return;

      try {
        setBootStatus('INITIALIZING WEBGPU SHADER ENGINE…');
        const engine = await createAsciiEngine(canvas, configRef.current);
        if (cancelled) {
          engine.dispose();
          return;
        }
        engineRef.current = engine;
        if (tiltInputRef.current.pitch !== 0 || tiltInputRef.current.yaw !== 0) {
          engine.setTiltInput(tiltInputRef.current);
        }

        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        engine.resize(
          Math.max(1, Math.round(rect.width || window.innerWidth)),
          Math.max(1, Math.round(rect.height || window.innerHeight)),
          dpr
        );

        const initial = getInitialPreset();
        setBootStatus(`LOADING ${initial.code} · ${initial.title.toUpperCase()}…`);
        const source = await loadPresetSource(initial);
        if (cancelled) {
          engine.dispose();
          engineRef.current = null;
          return;
        }

        engine.setSourceImage(source);
        engine.start();
        setTelemetry(engine.getTelemetry());

        // Dissolve boot curtain after the first painted GPU frame
        rafId = window.requestAnimationFrame(() => {
          if (!cancelled) {
            setBootVisible(false);
          }
        });
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Failed to initialize graphics engine.';
          setBootStatus(`INIT ERROR: ${msg}`);
          pushToast(msg, true);
          window.setTimeout(() => {
            if (!cancelled) setBootVisible(false);
          }, 900);
        }
      }
    }

    bootstrap();

    // Poll telemetry gently at 4 Hz (never re-rendering React on 60Hz animation frames)
    const teleTimer = window.setInterval(() => {
      const eng = engineRef.current;
      if (eng) {
        setTelemetry(eng.getTelemetry());
      }
    }, 250);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearInterval(teleTimer);
      videoControllerRef.current.dispose();
      engineRef.current?.dispose();
      engineRef.current = null;
      for (const bmp of customSourcesRef.current.values()) {
        try {
          bmp.close();
        } catch {
          // Ignore closed bitmap
        }
      }
      customSourcesRef.current.clear();
      for (const url of customUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      customUrlsRef.current = [];
    };
  }, [pushToast]);

  const buildOverlayMeta = useCallback((): OverlayMeta => {
    const preset = activePresetRef.current;
    const cfg = configRef.current;
    const pal = getPalette(cfg.paletteId, cfg.themeMode);
    const eng = engineRef.current;
    const tele = eng ? eng.getTelemetry() : telemetryRef.current;
    const themeTag = cfg.themeMode === 'light' ? 'LIGHT' : 'DARK';
    const paletteName = pal.name.toUpperCase().includes(themeTag)
      ? pal.name
      : `${pal.name} · ${themeTag}`;

    return {
      title: preset.title,
      artist: preset.artist,
      year: preset.year,
      code: preset.code,
      attribution: preset.attribution,
      paletteName,
      ditherLabel: getDitherLabel(cfg.ditherMode),
      forceLabel: getForceLabel(cfg.forceMode),
      backend: tele.backend,
      cellCount: tele.cellCount,
      fps: Math.round(tele.fps),
      isLight: Boolean(pal.isLight),
      accentHex: pal.accent,
      inkHex: pal.ink,
      bgHex: pal.bg,
    };
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<AsciiConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleTheme = useCallback(() => {
    const cur = configRef.current;
    const nextTheme: ThemeMode = cur.themeMode === 'dark' ? 'light' : 'dark';
    const pal = getPalette(cur.paletteId, nextTheme);
    setConfig((prev) => ({ ...prev, themeMode: nextTheme }));
    pushToast(`${getPaletteShortTitle(pal.name)} · ${nextTheme.toUpperCase()}`);
  }, [pushToast]);

  const handleResetConfig = useCallback(() => {
    setConfig(getInitialConfig());
    engineRef.current?.reform();
    engineRef.current?.resetZoom();
    pushToast('Restored default calibration');
  }, [pushToast]);

  const handleResetZoom = useCallback(() => {
    engineRef.current?.resetZoom();
  }, []);

  const handleSelectPreset = useCallback(
    async (preset: PresetItem) => {
      const seq = ++loadSeqRef.current;
      setActivePresetId(preset.id);

      const eng = engineRef.current;
      if (!eng) return;

      try {
        const customBmp = customSourcesRef.current.get(preset.id);
        if (customBmp) {
          eng.setSourceImage(customBmp);
          return;
        }
        const source = await loadPresetSource(preset);
        if (loadSeqRef.current !== seq) return;
        eng.setSourceImage(source);
      } catch (err) {
        if (loadSeqRef.current !== seq) return;
        const msg = err instanceof Error ? err.message : `Failed to load ${preset.title}`;
        pushToast(msg, true);
      }
    },
    [pushToast]
  );

  const handleUserFile = useCallback(
    async (file: File) => {
      try {
        const { source, aspectRatio, name } = await loadUserImageFile(file);
        const thumbUrl = URL.createObjectURL(file);
        customUrlsRef.current.push(thumbUrl);

        const cleanTitle =
          name
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim() || 'Custom Specimen';

        const nextNum = ++customUploadSeqRef.current;
        const createdPreset: PresetItem = {
          id: `custom-${Date.now()}-${nextNum}`,
          code: `USR-${String(nextNum).padStart(2, '0')}`,
          title: cleanTitle,
          artist: 'Custom Upload',
          year: String(new Date().getFullYear()),
          category: 'custom',
          license: 'Local User Artwork',
          aspectRatio,
          thumbSrc: thumbUrl,
        };

        customSourcesRef.current.set(createdPreset.id, source);
        setCustomPresets((prev) => [createdPreset, ...prev]);

        loadSeqRef.current += 1;
        setActivePresetId(createdPreset.id);
        engineRef.current?.setSourceImage(source);
        engineRef.current?.reform();
        pushToast(`Loaded ${createdPreset.code} · ${cleanTitle}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unsupported image file.';
        pushToast(msg, true);
      }
    },
    [pushToast]
  );

  const handleUploadClick = useCallback(() => {
    const input = fileInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  }, []);

  const handleShockwave = useCallback((normX: number, normY: number) => {
    engineRef.current?.spawnShockwave(normX, normY, 1.15);
  }, []);

  const handlePulse = useCallback(() => {
    engineRef.current?.spawnShockwave(0.5, 0.48, 1.2);
  }, []);

  const handleReform = useCallback(() => {
    engineRef.current?.reform();
  }, []);

  const handleRandomize = useCallback(
    (includeSubject = false) => {
      if (isRecordingLoop) return;
      const cur = configRef.current;

      const ditherMode = pickRandom(DITHER_MODES).id;
      const pureCharSets = GLYPH_SETS.slice(0, 5);
      const graphicVectorSets = GLYPH_SETS.slice(5);
      const glyphPool =
        graphicVectorSets.length > 0 && Math.random() < 0.25
          ? graphicVectorSets
          : pureCharSets.length > 0
            ? pureCharSets
            : GLYPH_SETS;
      const glyphSet = pickRandom(glyphPool).id;
      const forceMode = pickDifferent(
        FORCE_MODES.map((f) => f.id),
        cur.forceMode
      );
      const brushShape = pickRandom(BRUSH_SHAPES).id;
      const themeMode: ThemeMode = Math.random() < 0.65 ? 'dark' : 'light';
      const allPaletteIds = PALETTE_FAMILIES.map((f) => f.id);
      let paletteId = pickRandom(allPaletteIds);
      if (paletteId === cur.paletteId && themeMode === cur.themeMode) {
        paletteId = pickDifferent(allPaletteIds, cur.paletteId);
      }

      const tonePatch = applyToneMacro(randBetween(0.38, 0.64, 0.01));
      const intensityPatch = applyIntensityMacro(randBetween(0.18, 0.52, 0.01));
      const turbulencePatch = applyTurbulenceMacro(randBetween(0.20, 0.62, 0.01));
      const opticsPatch = applyOpticsMacro(randBetween(0.22, 0.56, 0.01));

      const nextConfig: AsciiConfig = {
        ...cur,
        cellSize: randInt(5, 8),
        ditherMode,
        glyphSet,
        paletteId,
        themeMode,
        sourceChroma: Math.random() < 0.22 ? 0 : randBetween(0.55, 0.9, 0.01),
        edgeStrength: randBetween(0.06, 0.28, 0.01),
        ...tonePatch,
        invert: false,
        nearestFilter: Math.random() < 0.18,
        forceMode,
        brushShape,
        crossProportion: brushShape === 'cross' ? randBetween(0.35, 0.88, 0.01) : cur.crossProportion,
        crossThickness: brushShape === 'cross' ? randBetween(0.09, 0.22, 0.01) : cur.crossThickness,
        forceRadius: randBetween(0.11, 0.24, 0.01),
        brushHardness: randBetween(0.15, 0.72, 0.01),
        ...intensityPatch,
        ...turbulencePatch,
        ...opticsPatch,
      };

      let subjectTag = '';
      if (includeSubject && PRESETS.length > 1) {
        const nextPreset = pickDifferent(PRESETS, activePresetRef.current);
        subjectTag = ` [${nextPreset.code}]`;
        void handleSelectPreset(nextPreset);
      }

      setConfig(nextConfig);
      engineRef.current?.setConfig(nextConfig);
      engineRef.current?.spawnShockwave(0.5, 0.5, 1.0);

      const pal = getPalette(paletteId, themeMode);
      const palShort = getPaletteShortTitle(pal.name);
      const forceLabel = getForceOption(forceMode).label.toUpperCase();
      pushToast(
        `Randomized${subjectTag} · ${getDitherLabel(ditherMode).toUpperCase()} · ${getGlyphSetLabel(glyphSet).toUpperCase()} · ${palShort} ${themeMode.toUpperCase()} · ${forceLabel}`
      );
    },
    [handleSelectPreset, isRecordingLoop, pushToast]
  );

  const handleToggleLeftDock = useCallback(() => {
    setLeftDockOpen((open) => {
      const next = !open;
      if (next && isCompactViewport()) {
        setRightDockOpen(false);
      }
      return next;
    });
  }, []);

  const handleToggleRightDock = useCallback(() => {
    setRightDockOpen((open) => {
      const next = !open;
      if (next && isCompactViewport()) {
        setLeftDockOpen(false);
      }
      return next;
    });
  }, []);

  const handleOpenBrushMenu = useCallback((clientX: number, clientY: number) => {
    setCaptureOpen(false);
    setBrushMenuPos({ x: clientX, y: clientY });
  }, []);

  const handleCloseBrushMenu = useCallback(() => {
    setBrushMenuPos((prev) => (prev === null ? prev : null));
  }, []);

  const handleAdjustIntensity = useCallback((next: number) => {
    const patch = applyIntensityMacro(next);
    const cur = configRef.current;
    if (
      cur.displacement === patch.displacement &&
      cur.forceStrength === patch.forceStrength
    ) {
      return;
    }
    const updated: AsciiConfig = { ...cur, ...patch };
    configRef.current = updated;
    engineRef.current?.setConfig(updated);
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResizeStage = useCallback((width: number, height: number) => {
    setStageSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  }, []);

  const handleSavePhoto = useCallback(async () => {
    const eng = engineRef.current;
    if (!eng || isExportingPhoto || isRecordingLoop) return;

    setIsExportingPhoto(true);
    try {
      const settings = exportSettingsRef.current;
      const preset = activePresetRef.current;
      const cfg = configRef.current;
      const stage = stageSizeRef.current;

      const res = await exportPhotoPng(eng, {
        resolution: settings.resolution,
        aspect: settings.aspect,
        includeHud: settings.includeHud,
        meta: buildOverlayMeta(),
        presetId: preset.id,
        paletteId: cfg.paletteId,
        themeMode: cfg.themeMode,
        ditherMode: cfg.ditherMode,
        baseWidth: stage.width,
        baseHeight: stage.height,
      });

      pushToast(`Saved PNG · ${res.width}×${res.height} (${formatBytes(res.bytes)})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PNG export failed.';
      pushToast(msg, true);
    } finally {
      setIsExportingPhoto(false);
    }
  }, [buildOverlayMeta, isExportingPhoto, isRecordingLoop, pushToast]);

  const handleToggleLiveVideo = useCallback(async () => {
    const eng = engineRef.current;
    const ctrl = videoControllerRef.current;
    if (!eng || isRecordingLoop) return;

    if (ctrl.isActive && ctrl.mode === 'live') {
      try {
        const res = await ctrl.stop();
        setIsRecordingLive(false);
        setRecordElapsedSec(0);
        const fmt = res.mimeType.includes('mp4') ? 'MP4' : 'WEBM';
        pushToast(
          `Saved ${fmt} · ${res.durationSec.toFixed(1)}s (${formatBytes(res.bytes)})`
        );
      } catch (err) {
        setIsRecordingLive(false);
        setRecordElapsedSec(0);
        const msg = err instanceof Error ? err.message : 'Video stop failed.';
        pushToast(msg, true);
      }
      return;
    }

    try {
      const settings = exportSettingsRef.current;
      const preset = activePresetRef.current;
      const cfg = configRef.current;
      const stage = stageSizeRef.current;

      setRecordElapsedSec(0);
      setIsRecordingLive(true);
      ctrl.startLive({
        engine: eng,
        aspect: settings.aspect,
        includeHud: settings.includeHud,
        getMeta: buildOverlayMeta,
        presetId: preset.id,
        paletteId: cfg.paletteId,
        themeMode: cfg.themeMode,
        ditherMode: cfg.ditherMode,
        baseWidth: stage.width,
        baseHeight: stage.height,
        onTick: (sec) => setRecordElapsedSec(sec),
        onError: (err) => {
          setIsRecordingLive(false);
          setRecordElapsedSec(0);
          pushToast(err.message, true);
        },
      });
      pushToast('Live recording started (20 Mbps) · Press V to stop');
    } catch (err) {
      setIsRecordingLive(false);
      const msg = err instanceof Error ? err.message : 'Could not start video recording.';
      pushToast(msg, true);
    }
  }, [buildOverlayMeta, isRecordingLoop, pushToast]);

  const handleRecordLoop = useCallback(async () => {
    const eng = engineRef.current;
    const ctrl = videoControllerRef.current;
    if (!eng || ctrl.isActive || isExportingPhoto) return;

    const settings = exportSettingsRef.current;
    const preset = activePresetRef.current;
    const cfg = configRef.current;
    const stage = stageSizeRef.current;

    setIsRecordingLoop(true);
    setLoopProgress(0);
    setCaptureOpen(false);
    pushToast('Capturing 5s Kinetic Loop…');

    try {
      const res = await ctrl.recordKineticLoop({
        engine: eng,
        aspect: settings.aspect,
        includeHud: settings.includeHud,
        getMeta: buildOverlayMeta,
        presetId: preset.id,
        paletteId: cfg.paletteId,
        themeMode: cfg.themeMode,
        ditherMode: cfg.ditherMode,
        baseWidth: stage.width,
        baseHeight: stage.height,
        durationSec: 5.0,
        onProgress: (p) => setLoopProgress(p),
        onPointerOverride: (locked) => setPointerLocked(locked),
      });

      const fmt = res.mimeType.includes('mp4') ? 'MP4' : 'WEBM';
      pushToast(`Saved 5s ${fmt} loop (${formatBytes(res.bytes)})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kinetic loop capture failed.';
      pushToast(msg, true);
    } finally {
      setIsRecordingLoop(false);
      setLoopProgress(0);
      setPointerLocked(false);
    }
  }, [buildOverlayMeta, isExportingPhoto, pushToast]);

  // Global keyboard shortcuts (strictly ignored when typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      const key = e.key;
      const lower = key.toLowerCase();

      if (key === 'Escape') {
        if (brushMenuPos) {
          e.preventDefault();
          setBrushMenuPos(null);
          return;
        }
        if (captureOpen) {
          e.preventDefault();
          setCaptureOpen(false);
          return;
        }
        if (isZen) {
          e.preventDefault();
          setIsZen(false);
        }
        return;
      }

      if (key === ' ') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (!isRecordingLoop) {
          handlePulse();
        }
        return;
      }

      if (lower === 'r') {
        e.preventDefault();
        if (!isRecordingLoop) {
          handleReform();
        }
        return;
      }

      if (key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
        e.preventDefault();
        handleResetZoom();
        return;
      }

      if (lower === 't') {
        e.preventDefault();
        handleToggleTheme();
        return;
      }

      if (lower === 'x') {
        e.preventDefault();
        if (!isRecordingLoop) {
          handleRandomize(e.shiftKey);
        }
        return;
      }

      if (lower === 'h') {
        e.preventDefault();
        setCaptureOpen(false);
        setBrushMenuPos(null);
        setIsZen((z) => !z);
        return;
      }

      if (lower === 'p') {
        e.preventDefault();
        void handleSavePhoto();
        return;
      }

      if (lower === 'v') {
        e.preventDefault();
        void handleToggleLiveVideo();
        return;
      }

      if (key === '[' || key === ']') {
        e.preventDefault();
        const list = allPresetsRef.current;
        if (list.length <= 1) return;
        const currentIdx = list.findIndex((p) => p.id === activePresetRef.current.id);
        const delta = key === ']' ? 1 : -1;
        const nextIdx = (Math.max(0, currentIdx) + delta + list.length) % list.length;
        void handleSelectPreset(list[nextIdx]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    brushMenuPos,
    captureOpen,
    isZen,
    isRecordingLoop,
    handlePulse,
    handleReform,
    handleResetZoom,
    handleToggleTheme,
    handleRandomize,
    handleSavePhoto,
    handleToggleLiveVideo,
    handleSelectPreset,
  ]);

  // Magnetic WASD 3D depth-relief tilt input (works immediately without clicking canvas; springs to 0,0,0 on release/blur)
  useEffect(() => {
    const held = new Set<'KeyW' | 'KeyA' | 'KeyS' | 'KeyD'>();

    const pushTilt = () => {
      const pitch = (held.has('KeyS') ? 1 : 0) - (held.has('KeyW') ? 1 : 0);
      const yaw = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
      tiltInputRef.current = { pitch, yaw };
      engineRef.current?.setTiltInput({ pitch, yaw });
    };

    const clearTilt = () => {
      if (held.size === 0) return;
      held.clear();
      tiltInputRef.current = { pitch: 0, yaw: 0 };
      engineRef.current?.setTiltInput({ pitch: 0, yaw: 0 });
    };

    const onTiltKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      const code = normalizeTiltKey(e);
      if (code) {
        e.preventDefault();
        if (!held.has(code)) {
          held.add(code);
          pushTilt();
        }
      }
    };

    const onTiltKeyUp = (e: KeyboardEvent) => {
      const code = normalizeTiltKey(e);
      if (code && held.delete(code)) {
        pushTilt();
      }
    };

    const onVisChange = () => {
      if (document.hidden) clearTilt();
    };

    window.addEventListener('keydown', onTiltKeyDown, { capture: true });
    window.addEventListener('keyup', onTiltKeyUp, { capture: true });
    window.addEventListener('blur', clearTilt);
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      window.removeEventListener('keydown', onTiltKeyDown, { capture: true });
      window.removeEventListener('keyup', onTiltKeyUp, { capture: true });
      window.removeEventListener('blur', clearTilt);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  return (
    <div
      className={`app-shell${leftDockOpen ? ' left-dock-open' : ''}${rightDockOpen ? ' right-dock-open' : ''}${isZen ? ' is-zen' : ''}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        tabIndex={-1}
        className="sr-only"
        aria-label="Upload custom artwork"
        onChange={(e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          if (file) {
            void handleUserFile(file);
          }
          input.value = '';
        }}
      />

      <StageCanvas
        canvasRef={canvasRef}
        engineRef={engineRef}
        cols={telemetry.cols}
        rows={telemetry.rows}
        intensity={getIntensityMacro(config)}
        pointerLocked={pointerLocked}
        onShockwave={handleShockwave}
        onOpenBrushMenu={handleOpenBrushMenu}
        onCloseBrushMenu={handleCloseBrushMenu}
        onAdjustIntensity={handleAdjustIntensity}
        onImageDrop={(file) => void handleUserFile(file)}
        onResizeStage={handleResizeStage}
      />

      <TopBar
        telemetry={telemetry}
        themeMode={config.themeMode}
        isZen={isZen}
        leftDockOpen={leftDockOpen}
        rightDockOpen={rightDockOpen}
        captureOpen={captureOpen}
        isRecordingLive={isRecordingLive}
        isRecordingLoop={isRecordingLoop}
        recordElapsedSec={recordElapsedSec}
        loopProgress={loopProgress}
        captureButtonRef={captureButtonRef}
        onUploadClick={handleUploadClick}
        onPulse={handlePulse}
        onReform={handleReform}
        onRandomize={handleRandomize}
        onToggleTheme={handleToggleTheme}
        onToggleCapture={() => {
          setBrushMenuPos(null);
          setCaptureOpen((open) => !open);
        }}
        onToggleZen={() => {
          setCaptureOpen(false);
          setBrushMenuPos(null);
          setIsZen((z) => !z);
        }}
        onToggleLeftDock={handleToggleLeftDock}
        onToggleRightDock={handleToggleRightDock}
      />

      <SubjectRail
        open={leftDockOpen && !isZen}
        presets={allPresets}
        activePresetId={activePreset.id}
        onSelectPreset={(preset) => void handleSelectPreset(preset)}
        onUploadClick={handleUploadClick}
        onDropFile={(file) => void handleUserFile(file)}
      />

      <BrushContextMenu
        position={brushMenuPos}
        config={config}
        leftDockOpen={leftDockOpen}
        rightDockOpen={rightDockOpen}
        isZen={isZen}
        onUpdateConfig={handleUpdateConfig}
        onClose={() => setBrushMenuPos(null)}
      />

      <CapturePopover
        open={captureOpen && !isZen}
        triggerRef={captureButtonRef}
        aspect={exportAspect}
        resolution={exportResolution}
        includeHud={includeHud}
        baseWidth={stageSize.width}
        baseHeight={stageSize.height}
        isExportingPhoto={isExportingPhoto}
        isRecordingLive={isRecordingLive}
        isRecordingLoop={isRecordingLoop}
        recordElapsedSec={recordElapsedSec}
        loopProgress={loopProgress}
        onChangeAspect={setExportAspect}
        onChangeResolution={setExportResolution}
        onChangeIncludeHud={setIncludeHud}
        onSavePhoto={() => void handleSavePhoto()}
        onToggleLiveVideo={() => void handleToggleLiveVideo()}
        onRecordLoop={() => void handleRecordLoop()}
        onClose={() => setCaptureOpen(false)}
      />

      <InspectorDock
        open={rightDockOpen && !isZen}
        config={config}
        onUpdateConfig={handleUpdateConfig}
        onResetConfig={handleResetConfig}
      />

      <SpecimenBar preset={activePreset} />

      <Toast toasts={toasts} />

      <BootCurtain visible={bootVisible} statusText={bootStatus} />
    </div>
  );
}

export default App;
