import { useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { renderProceduralThumb } from '../assets/symbolRenderer';
import type { PresetCategory, PresetItem, ProceduralSymbolId } from '../types';

type CategoryFilter = 'all' | PresetCategory;

export interface SubjectRailProps {
  open: boolean;
  presets: PresetItem[];
  activePresetId: string;
  onSelectPreset: (preset: PresetItem) => void;
  onUploadClick: () => void;
  onDropFile: (file: File) => void;
}

const PROCEDURAL_THUMB_CACHE = new Map<ProceduralSymbolId, string>();

function getCachedProceduralThumb(id: ProceduralSymbolId): string {
  const cached = PROCEDURAL_THUMB_CACHE.get(id);
  if (cached) return cached;
  const generated = renderProceduralThumb(id, 240);
  PROCEDURAL_THUMB_CACHE.set(id, generated);
  return generated;
}

export function SubjectRail({
  open,
  presets,
  activePresetId,
  onSelectPreset,
  onUploadClick,
  onDropFile,
}: SubjectRailProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [dragOver, setDragOver] = useState(false);

  const hasCustom = useMemo(
    () => presets.some((p) => p.category === 'custom'),
    [presets]
  );

  const categoryButtons = useMemo<{ id: CategoryFilter; label: string; title: string }[]>(() => {
    const base: { id: CategoryFilter; label: string; title: string }[] = [
      { id: 'all', label: 'ALL', title: 'All subjects' },
      { id: 'paintings', label: 'PAINT', title: 'Paintings' },
      { id: 'engravings', label: 'ENGR', title: 'Engravings' },
      { id: 'icons', label: 'ICON', title: 'Icons' },
      { id: 'symbols', label: 'SYMB', title: 'Symbols' },
    ];
    if (hasCustom) {
      base.push({ id: 'custom', label: 'USR', title: 'Custom uploads' });
    }
    return base;
  }, [hasCustom]);

  const filteredPresets = useMemo(() => {
    if (categoryFilter === 'all') return presets;
    return presets.filter((p) => p.category === categoryFilter);
  }, [presets, categoryFilter]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? presets[0],
    [presets, activePresetId]
  );

  // Reveal newly uploaded custom artwork once when activePresetId switches to it (without overriding manual filter clicks)
  const prevActivePresetIdRef = useRef(activePresetId);
  useEffect(() => {
    if (prevActivePresetIdRef.current !== activePresetId) {
      prevActivePresetIdRef.current = activePresetId;
      if (activePreset?.category === 'custom') {
        setCategoryFilter((cur) => (cur === 'all' || cur === 'custom' ? cur : 'all'));
      }
    }
  }, [activePreset?.category, activePresetId]);

  const rowCount = Math.max(1, Math.ceil(filteredPresets.length / 2));
  const isDenseAll = rowCount >= 6;

  const gridStyle: React.CSSProperties = isDenseAll
    ? {
        gridTemplateRows: `repeat(${rowCount}, minmax(0, 1fr))`,
      }
    : {
        gridAutoRows: `min(126px, calc((100% - ${(rowCount - 1) * 4}px) / ${rowCount}))`,
        alignContent: 'start',
      };

  return (
    <aside
      className={`subject-rail${open ? '' : ' is-closed'}${dragOver ? ' is-dragover' : ''}`}
      aria-label="Sacred subjects gallery"
      aria-hidden={!open}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onDropFile(file);
      }}
    >
      <div className="rail-head">
        <div className="rail-head-left">
          <span className="acc-idx">01</span>
          <span className="acc-title">SUBJECT</span>
        </div>
        <div className="rail-head-right">
          <span className="acc-pill">{(activePreset?.code || 'CIA-01').toUpperCase()}</span>
        </div>
      </div>

      <div className="rail-filter-row" role="group" aria-label="Filter artwork category">
        {categoryButtons.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`rail-cat-btn${categoryFilter === cat.id ? ' is-active' : ''}`}
            onClick={() => setCategoryFilter(cat.id)}
            title={cat.title}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="rail-upload-wrap">
        <button
          type="button"
          className={`rail-upload-bar${dragOver ? ' is-dragover' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onUploadClick();
          }}
          aria-label="Upload custom image"
          title="Upload custom image (PNG, JPG, WebP, SVG) or drag & drop"
        >
          <Upload size={12} strokeWidth={2.2} aria-hidden="true" />
          <span>UPLOAD IMAGE</span>
        </button>
      </div>

      <div className="subject-grid" style={gridStyle}>
        {filteredPresets.map((preset) => {
          const isActive = preset.id === activePresetId;
          const thumbUrl = preset.proceduralId
            ? getCachedProceduralThumb(preset.proceduralId)
            : preset.thumbSrc || preset.src || '';

          return (
            <button
              key={preset.id}
              type="button"
              className={`subject-card${isActive ? ' is-active' : ''}`}
              onClick={() => onSelectPreset(preset)}
              title={`${preset.code} · ${preset.artist} — ${preset.title} (${preset.year})`}
            >
              {thumbUrl && (
                <img
                  className="subject-card-img"
                  src={thumbUrl}
                  alt={`${preset.title} by ${preset.artist}`}
                  loading="lazy"
                  decoding="async"
                />
              )}
              <span className="subject-card-code">{preset.code}</span>
              {isActive && <span className="subject-card-dot" aria-hidden="true" />}
              <span className="subject-card-scrim">
                <span className="subject-card-title">{preset.title}</span>
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
