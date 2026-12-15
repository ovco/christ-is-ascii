import { useState } from 'react';
import { ChevronDown, ChevronRight, Moon, RotateCcw, Sun } from 'lucide-react';
import {
  BRUSH_SHAPES,
  CONFIG_RANGES,
  DEFAULT_CONFIG,
  DITHER_MODES,
  FORCE_MODES,
  GLYPH_SETS,
  applyIntensityMacro,
  applyOpticsMacro,
  applyToneMacro,
  applyTurbulenceMacro,
  getDitherOption,
  getForceOption,
  getGlyphSetOption,
  getIntensityMacro,
  getOpticsMacro,
  getToneMacro,
  getTurbulenceMacro,
} from '../config/defaults';
import { getPalette, getPalettesForTheme } from '../config/palettes';
import type {
  AsciiConfig,
  DitherMode,
  ForceMode,
  GlyphSetId,
} from '../types';
import { BrushShapeIcon } from './BrushContextMenu';

type ConsoleSectionId = 'dither' | 'ripples' | 'palette';

export interface InspectorDockProps {
  open: boolean;
  config: AsciiConfig;
  onUpdateConfig: (patch: Partial<AsciiConfig>) => void;
  onResetConfig: () => void;
}

const DITHER_SHORT_LABELS: Record<DitherMode, string> = {
  bayer8: 'B8×8',
  bayer4: 'B4×4',
  'blue-noise': 'BLUE',
  halftone: 'HALF45',
  quantized: 'QUANT',
};

const GLYPH_SHORT_LABELS: Record<GlyphSetId, string> = {
  'micro-ascii': 'MICRO',
  'serif-roman': 'SERIF',
  'code-mono': 'CODE',
  'latin-caps': 'LATIN',
  'dense-ascii': 'DENSE',
  'marathon-tech': 'TECH',
  'swiss-block': 'SWISS',
  'sacred-micro': 'SACRED',
};

const FORCE_COMPACT_LABELS: Record<ForceMode, string> = {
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

interface CompactSliderProps {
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

function CompactSlider({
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
}: CompactSliderProps) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;

  return (
    <div className="cslider">
      <div className="cslider-head">
        <label
          htmlFor={id}
          className="cslider-label"
          title={title ? `${title} · Double-click to reset` : 'Double-click to reset to default'}
          onDoubleClick={() => onChange(defaultValue)}
        >
          {label}
        </label>
        <span className="cslider-value">{displayValue}</span>
      </div>
      <input
        id={id}
        type="range"
        className="slider-range cslider-input"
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

interface ConsoleHeaderProps {
  id: string;
  panelId: string;
  idx: string;
  title: string;
  badge: string;
  isOpen: boolean;
  onToggle: () => void;
}

function ConsoleHeader({
  id,
  panelId,
  idx,
  title,
  badge,
  isOpen,
  onToggle,
}: ConsoleHeaderProps) {
  return (
    <button
      id={id}
      type="button"
      className="rc-header"
      aria-expanded={isOpen}
      aria-controls={panelId}
      onClick={onToggle}
    >
      <span className="acc-header-left">
        <span className="acc-idx">{idx}</span>
        <span className="acc-title">{title}</span>
      </span>
      <span className="acc-header-right">
        <span className="acc-pill">{badge}</span>
        <span className="acc-chevron" aria-hidden="true">
          {isOpen ? (
            <ChevronDown size={12} strokeWidth={2.2} />
          ) : (
            <ChevronRight size={12} strokeWidth={2.2} />
          )}
        </span>
      </span>
    </button>
  );
}

function getPaletteShortTitle(fullName: string): string {
  const idx = fullName.indexOf('//');
  return (idx >= 0 ? fullName.slice(0, idx) : fullName).trim();
}

export function InspectorDock({
  open,
  config,
  onUpdateConfig,
  onResetConfig,
}: InspectorDockProps) {
  const [openSections, setOpenSections] = useState<Record<ConsoleSectionId, boolean>>({
    dither: true,
    ripples: true,
    palette: true,
  });

  const toggleSection = (id: ConsoleSectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllSections = () => {
    setOpenSections({
      dither: true,
      ripples: true,
      palette: true,
    });
  };

  const anySectionOpen =
    openSections.dither || openSections.ripples || openSections.palette;

  const activeDither = getDitherOption(config.ditherMode);
  const activeGlyph = getGlyphSetOption(config.glyphSet);
  const activeForce = getForceOption(config.forceMode);
  const activePalette = getPalette(config.paletteId, config.themeMode);
  const themePalettes = getPalettesForTheme(config.themeMode);
  const themeTag = config.themeMode === 'light' ? 'LIGHT' : 'DARK';
  const paletteBadge = `${getPaletteShortTitle(activePalette.name)} · ${themeTag}`;

  const toneMacro = getToneMacro(config);
  const intensityMacro = getIntensityMacro(config);
  const turbulenceMacro = getTurbulenceMacro(config);
  const opticsMacro = getOpticsMacro(config);

  const defaultToneMacro = getToneMacro(DEFAULT_CONFIG);
  const defaultIntensityMacro = getIntensityMacro(DEFAULT_CONFIG);
  const defaultTurbulenceMacro = getTurbulenceMacro(DEFAULT_CONFIG);
  const defaultOpticsMacro = getOpticsMacro(DEFAULT_CONFIG);

  return (
    <aside
      className={`inspector-dock right-console${open ? '' : ' is-closed'}`}
      aria-label="Studio instrument controls"
      aria-hidden={!open}
    >
      {/* ======================== 02 DITHER ======================== */}
      <section className={`rc-section${openSections.dither ? ' is-open' : ''}`}>
        <ConsoleHeader
          id="rc-head-dither"
          panelId="rc-body-dither"
          idx="02"
          title="DITHER"
          badge={activeDither.label.toUpperCase()}
          isOpen={openSections.dither}
          onToggle={() => toggleSection('dither')}
        />
        {openSections.dither && (
          <div
            id="rc-body-dither"
            className="rc-body"
            role="region"
            aria-labelledby="rc-head-dither"
          >
            <div className="rc-subrow">
              <div className="rc-microhead">
                <span>DITHER MATRIX</span>
                <span className="rc-microcode">{activeDither.code}</span>
              </div>
              <div className="rc-grid-5" role="group" aria-label="Dither matrix">
                {DITHER_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`rc-pill-btn${config.ditherMode === m.id ? ' is-active' : ''}`}
                    onClick={() => onUpdateConfig({ ditherMode: m.id })}
                    title={`${m.code} ${m.label} — ${m.description}`}
                  >
                    {DITHER_SHORT_LABELS[m.id]}
                  </button>
                ))}
              </div>
            </div>

            <div className="rc-subrow">
              <div className="rc-microhead">
                <span>GLYPH ATLAS</span>
                <span className="rc-microcode">{activeGlyph.code}</span>
              </div>
              <div className="rc-grid-4" role="group" aria-label="Glyph atlas">
                {GLYPH_SETS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`rc-pill-btn${config.glyphSet === g.id ? ' is-active' : ''}`}
                    onClick={() => onUpdateConfig({ glyphSet: g.id })}
                    title={`${g.code} ${g.label} — ${g.description}`}
                  >
                    {GLYPH_SHORT_LABELS[g.id]}
                  </button>
                ))}
              </div>
            </div>

            <div className="cslider-grid-3">
              <CompactSlider
                id="sl-cell-size"
                label="Cell Size"
                value={config.cellSize}
                min={CONFIG_RANGES.cellSize.min}
                max={CONFIG_RANGES.cellSize.max}
                step={CONFIG_RANGES.cellSize.step}
                displayValue={`${config.cellSize} PX`}
                defaultValue={DEFAULT_CONFIG.cellSize}
                title="Glyph resolution cell size"
                onChange={(cellSize) => onUpdateConfig({ cellSize })}
              />
              <CompactSlider
                id="sl-tone"
                label="Tone"
                value={toneMacro}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(toneMacro * 100)}%`}
                defaultValue={defaultToneMacro}
                title="Balanced brightness & contrast exposure"
                onChange={(v) => onUpdateConfig(applyToneMacro(v))}
              />
              <CompactSlider
                id="sl-detail"
                label="Detail"
                value={config.edgeStrength}
                min={CONFIG_RANGES.edgeStrength.min}
                max={CONFIG_RANGES.edgeStrength.max}
                step={CONFIG_RANGES.edgeStrength.step}
                displayValue={`${Math.round(config.edgeStrength * 100)}%`}
                defaultValue={DEFAULT_CONFIG.edgeStrength}
                title="Directional edge contour sharpness"
                onChange={(edgeStrength) => onUpdateConfig({ edgeStrength })}
              />
            </div>

            <div className="toggle-grid">
              <button
                type="button"
                role="switch"
                aria-checked={config.nearestFilter}
                className={`toggle-btn rc-toggle-btn${config.nearestFilter ? ' is-on' : ''}`}
                onClick={() => onUpdateConfig({ nearestFilter: !config.nearestFilter })}
              >
                <span>Pixel Crisp</span>
                <span className="toggle-indicator" aria-hidden="true" />
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={config.invert}
                className={`toggle-btn rc-toggle-btn${config.invert ? ' is-on' : ''}`}
                onClick={() => onUpdateConfig({ invert: !config.invert })}
              >
                <span>Invert</span>
                <span className="toggle-indicator" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ======================== 03 RIPPLES ======================== */}
      <section className={`rc-section${openSections.ripples ? ' is-open' : ''}`}>
        <ConsoleHeader
          id="rc-head-ripples"
          panelId="rc-body-ripples"
          idx="03"
          title="RIPPLES"
          badge={activeForce.label.toUpperCase()}
          isOpen={openSections.ripples}
          onToggle={() => toggleSection('ripples')}
        />
        {openSections.ripples && (
          <div
            id="rc-body-ripples"
            className="rc-body"
            role="region"
            aria-labelledby="rc-head-ripples"
          >
            <div className="rc-subrow">
              <div className="rc-microhead">
                <span>FLUID FIELD ({activeForce.code})</span>
                <span className="rc-microcode">RMB PAD</span>
              </div>
              <div className="rc-effect-grid" role="group" aria-label="Fluid wave effect">
                {FORCE_MODES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`rc-effect-btn${config.forceMode === f.id ? ' is-active' : ''}`}
                    onClick={() => onUpdateConfig({ forceMode: f.id })}
                    title={`${f.code} ${f.label} — ${f.description}`}
                  >
                    {FORCE_COMPACT_LABELS[f.id]}
                  </button>
                ))}
              </div>
              <p className="rc-mode-desc" title={activeForce.description}>
                {activeForce.description}
              </p>
            </div>

            <div className="rc-shape-row" role="group" aria-label="Brush shape">
              {BRUSH_SHAPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`rc-shape-btn${config.brushShape === s.id ? ' is-active' : ''}`}
                  onClick={() => onUpdateConfig({ brushShape: s.id })}
                  title={`${s.code} ${s.label} — ${s.description}`}
                >
                  <BrushShapeIcon shape={s.id} size={11} />
                  <span>{s.id === 'bar' ? 'Wave Bar' : s.label}</span>
                </button>
              ))}
            </div>

            {config.brushShape === 'cross' && (
              <div className="rc-cross-controls" role="group" aria-label="Cross geometry">
                <CompactSlider
                  id="sl-cross-form"
                  label="Cross Form"
                  value={config.crossProportion}
                  min={CONFIG_RANGES.crossProportion.min}
                  max={CONFIG_RANGES.crossProportion.max}
                  step={CONFIG_RANGES.crossProportion.step}
                  displayValue={formatCrossFormLabel(config.crossProportion)}
                  defaultValue={DEFAULT_CONFIG.crossProportion}
                  onChange={(crossProportion) => onUpdateConfig({ crossProportion })}
                />
                <CompactSlider
                  id="sl-cross-thick"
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

            <div className="cslider-grid-2">
              <CompactSlider
                id="sl-radius"
                label="Size"
                value={config.forceRadius}
                min={CONFIG_RANGES.forceRadius.min}
                max={CONFIG_RANGES.forceRadius.max}
                step={CONFIG_RANGES.forceRadius.step}
                displayValue={`${Math.round(config.forceRadius * 100)}%`}
                defaultValue={DEFAULT_CONFIG.forceRadius}
                title="Brush & wave footprint radius"
                onChange={(forceRadius) => onUpdateConfig({ forceRadius })}
              />
              <CompactSlider
                id="sl-hardness"
                label="Hardness"
                value={config.brushHardness}
                min={CONFIG_RANGES.brushHardness.min}
                max={CONFIG_RANGES.brushHardness.max}
                step={CONFIG_RANGES.brushHardness.step}
                displayValue={`${Math.round(config.brushHardness * 100)}%`}
                defaultValue={DEFAULT_CONFIG.brushHardness}
                title="Center-to-radius falloff from soft Gaussian feather to crisp stamp"
                onChange={(brushHardness) => onUpdateConfig({ brushHardness })}
              />
              <CompactSlider
                id="sl-intensity"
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
              <CompactSlider
                id="sl-turbulence"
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
              <CompactSlider
                id="sl-optics"
                label="Optics"
                value={opticsMacro}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(opticsMacro * 100)}%`}
                defaultValue={defaultOpticsMacro}
                title="Drives crest shimmer & chromatic prism sheen together"
                onChange={(v) => onUpdateConfig(applyOpticsMacro(v))}
              />
              <div className="cslider-toggle-cell">
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.ambientMotion}
                  className={`toggle-btn rc-toggle-btn${config.ambientMotion ? ' is-on' : ''}`}
                  onClick={() => onUpdateConfig({ ambientMotion: !config.ambientMotion })}
                  title="Subtle contemplative ambient ripples when idle"
                >
                  <span>Ambient</span>
                  <span className="toggle-indicator" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ======================== 04 PALETTE ======================== */}
      <section className={`rc-section${openSections.palette ? ' is-open' : ''}`}>
        <ConsoleHeader
          id="rc-head-palette"
          panelId="rc-body-palette"
          idx="04"
          title="PALETTE"
          badge={paletteBadge}
          isOpen={openSections.palette}
          onToggle={() => toggleSection('palette')}
        />
        {openSections.palette && (
          <div
            id="rc-body-palette"
            className="rc-body"
            role="region"
            aria-labelledby="rc-head-palette"
          >
            <div className="theme-seg" role="group" aria-label="Palette theme state">
              <button
                type="button"
                className={`theme-seg-btn${config.themeMode === 'dark' ? ' is-active' : ''}`}
                aria-pressed={config.themeMode === 'dark'}
                onClick={() => onUpdateConfig({ themeMode: 'dark' })}
                title="Obsidian dark palette state (T)"
              >
                <Moon size={11} strokeWidth={2.2} />
                <span>DARK</span>
              </button>
              <button
                type="button"
                className={`theme-seg-btn${config.themeMode === 'light' ? ' is-active' : ''}`}
                aria-pressed={config.themeMode === 'light'}
                onClick={() => onUpdateConfig({ themeMode: 'light' })}
                title="Archival light paper palette state (T)"
              >
                <Sun size={11} strokeWidth={2.2} />
                <span>LIGHT</span>
              </button>
            </div>

            <div className="palette-grid-3" role="group" aria-label="Color palette">
              {themePalettes.map((pal) => {
                const isActive = config.paletteId === pal.id;
                const modeLabel = pal.isLight ? 'LIGHT' : 'DARK';
                return (
                  <button
                    key={pal.id}
                    type="button"
                    className={`palette-card-compact${isActive ? ' is-active' : ''}`}
                    onClick={() => onUpdateConfig({ paletteId: pal.id })}
                    title={`${pal.name} · ${modeLabel}`}
                  >
                    <div className="palette-card-head">
                      <span className="palette-name">{getPaletteShortTitle(pal.name)}</span>
                      <span className="palette-mode-tag">{modeLabel}</span>
                    </div>
                    <div className="palette-chips" aria-hidden="true">
                      <span className="palette-chip" style={{ backgroundColor: pal.bg }} />
                      <span className="palette-chip" style={{ backgroundColor: pal.mid }} />
                      <span className="palette-chip" style={{ backgroundColor: pal.ink }} />
                      <span className="palette-chip" style={{ backgroundColor: pal.accent }} />
                      <span className="palette-chip" style={{ backgroundColor: pal.hot }} />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="palette-footer-row">
              <CompactSlider
                id="sl-source-color"
                label="Source Color"
                value={config.sourceChroma}
                min={CONFIG_RANGES.sourceChroma.min}
                max={CONFIG_RANGES.sourceChroma.max}
                step={CONFIG_RANGES.sourceChroma.step}
                displayValue={`${Math.round(config.sourceChroma * 100)}%`}
                defaultValue={DEFAULT_CONFIG.sourceChroma}
                onChange={(sourceChroma) => onUpdateConfig({ sourceChroma })}
              />
              <button
                type="button"
                className="dock-btn dock-btn-ghost rc-reset-btn"
                onClick={onResetConfig}
                title="Restore default calibration"
              >
                <RotateCcw size={11} strokeWidth={2.2} />
                <span>Reset</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {!anySectionOpen && (
        <div className="acc-collapsed-empty">
          <span className="acc-collapsed-note">ALL PANELS COLLAPSED</span>
          <button
            type="button"
            className="dock-btn dock-btn-ghost"
            onClick={expandAllSections}
          >
            <span>Expand All</span>
          </button>
        </div>
      )}
    </aside>
  );
}
