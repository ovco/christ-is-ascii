import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Dices, Search, Upload, X } from 'lucide-react';
import { renderProceduralThumb } from '../assets/symbolRenderer';
import type { PresetCategory, PresetItem, ProceduralSymbolId } from '../types';

type CategoryFilter = 'all' | PresetCategory;

const PAGE_SIZE = 12;
const WHEEL_THROTTLE_MS = 140;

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

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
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
  const [searchQuery, setSearchQuery] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [page, setPage] = useState<number>(() => {
    const idx = presets.findIndex((p) => p.id === activePresetId);
    return idx >= 0 ? Math.floor(idx / PAGE_SIZE) : 0;
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastWheelFlipRef = useRef<number>(0);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: presets.length,
      paintings: 0,
      engravings: 0,
      icons: 0,
      symbols: 0,
      custom: 0,
    };
    for (const p of presets) {
      counts[p.category] += 1;
    }
    return counts;
  }, [presets]);

  const hasCustom = categoryCounts.custom > 0;

  const categoryButtons = useMemo<
    { id: CategoryFilter; label: string; title: string; ariaLabel: string }[]
  >(() => {
    const base: { id: CategoryFilter; label: string; title: string; ariaLabel: string }[] = [
      {
        id: 'all',
        label: 'ALL',
        title: `All subjects (${categoryCounts.all})`,
        ariaLabel: `All subjects, ${categoryCounts.all} works`,
      },
      {
        id: 'paintings',
        label: 'PAINT',
        title: `Paintings (${categoryCounts.paintings})`,
        ariaLabel: `Paintings, ${categoryCounts.paintings} works`,
      },
      {
        id: 'engravings',
        label: 'ENGR',
        title: `Engravings & Prints (${categoryCounts.engravings})`,
        ariaLabel: `Engravings and prints, ${categoryCounts.engravings} works`,
      },
      {
        id: 'icons',
        label: 'ICON',
        title: `Icons, Mosaics & Sculptures (${categoryCounts.icons})`,
        ariaLabel: `Icons, mosaics and sculptures, ${categoryCounts.icons} works`,
      },
      {
        id: 'symbols',
        label: 'SYMB',
        title: `Procedural Sacred Symbols (${categoryCounts.symbols})`,
        ariaLabel: `Procedural sacred symbols, ${categoryCounts.symbols} works`,
      },
    ];
    if (hasCustom) {
      base.push({
        id: 'custom',
        label: 'USR',
        title: `Custom uploads (${categoryCounts.custom})`,
        ariaLabel: `Custom uploads, ${categoryCounts.custom} works`,
      });
    }
    return base;
  }, [categoryCounts, hasCustom]);

  const searchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of presets) {
      const haystack = [
        p.title,
        p.subtitle ?? '',
        p.artist,
        p.year,
        p.code,
        p.attribution ?? '',
        p.category,
      ].join(' ');
      map.set(p.id, normalizeSearch(haystack));
    }
    return map;
  }, [presets]);

  const filteredPresets = useMemo(() => {
    const byCategory =
      categoryFilter === 'all'
        ? presets
        : presets.filter((p) => p.category === categoryFilter);
    const trimmed = searchQuery.trim();
    if (!trimmed) return byCategory;
    const tokens = normalizeSearch(trimmed).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return byCategory;
    return byCategory.filter((p) => {
      const hay = searchIndex.get(p.id) ?? '';
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [presets, categoryFilter, searchQuery, searchIndex]);

  const totalPages = Math.max(1, Math.ceil(filteredPresets.length / PAGE_SIZE));
  const safePage = filteredPresets.length === 0 ? 0 : Math.min(page, totalPages - 1);

  const visiblePresets = useMemo(() => {
    const start = safePage * PAGE_SIZE;
    return filteredPresets.slice(start, start + PAGE_SIZE);
  }, [filteredPresets, safePage]);

  const activeIndex = useMemo(() => {
    const idx = presets.findIndex((p) => p.id === activePresetId);
    return idx >= 0 ? idx : 0;
  }, [presets, activePresetId]);

  const activePreset = presets[activeIndex] ?? presets[0];

  // Auto-sync sheet page whenever activePresetId changes externally ([ / ], Shift+X, custom upload)
  const prevActivePresetIdRef = useRef(activePresetId);
  useEffect(() => {
    if (prevActivePresetIdRef.current !== activePresetId) {
      prevActivePresetIdRef.current = activePresetId;

      if (activePreset?.category === 'custom') {
        setSearchQuery('');
        setCategoryFilter((cur) => (cur === 'all' || cur === 'custom' ? cur : 'all'));
        setPage(0);
        return;
      }

      const idxInFiltered = filteredPresets.findIndex((p) => p.id === activePresetId);
      if (idxInFiltered >= 0) {
        setPage(Math.floor(idxInFiltered / PAGE_SIZE));
      }
    }
  }, [activePreset?.category, activePresetId, filteredPresets]);

  const handleSelectCategory = (nextCat: CategoryFilter) => {
    setCategoryFilter(nextCat);
    setPage(0);
  };

  const handleSearchChange = (nextVal: string) => {
    setSearchQuery(nextVal);
    setPage(0);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setPage(0);
    searchInputRef.current?.focus();
  };

  const handleClearFilter = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setPage(0);
  };

  const handlePrevPage = () => {
    if (totalPages <= 1) return;
    setPage((cur) => {
      const clamped = Math.min(cur, totalPages - 1);
      return (clamped - 1 + totalPages) % totalPages;
    });
  };

  const handleNextPage = () => {
    if (totalPages <= 1) return;
    setPage((cur) => {
      const clamped = Math.min(cur, totalPages - 1);
      return (clamped + 1) % totalPages;
    });
  };

  const handleRandomFromFiltered = () => {
    if (filteredPresets.length === 0) return;
    const pool =
      filteredPresets.length > 1
        ? filteredPresets.filter((p) => p.id !== activePresetId)
        : filteredPresets;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (!chosen) return;
    const idx = filteredPresets.findIndex((p) => p.id === chosen.id);
    if (idx >= 0) {
      setPage(Math.floor(idx / PAGE_SIZE));
    }
    onSelectPreset(chosen);
  };

  const handleGridWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (totalPages <= 1) return;
    const el = e.currentTarget;
    // Allow natural touch/vertical scroll on compact mobile drawers when grid overflows
    if (el.scrollHeight > el.clientHeight + 2) return;
    if (Math.abs(e.deltaY) < 4) return;
    const now = performance.now();
    if (now - lastWheelFlipRef.current < WHEEL_THROTTLE_MS) return;
    lastWheelFlipRef.current = now;
    if (e.deltaY > 0) {
      handleNextPage();
    } else {
      handlePrevPage();
    }
  };

  const hasSearchText = searchQuery.length > 0;

  return (
    <aside
      className={`subject-rail${open ? '' : ' is-closed'}${dragOver ? ' is-dragover' : ''}`}
      aria-label="Sacred subjects archival contact sheet"
      aria-hidden={!open}
      onWheel={(e) => e.stopPropagation()}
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
          <span
            className="rail-head-count"
            title={`Specimen ${activeIndex + 1} of ${presets.length}`}
          >
            {activeIndex + 1}/{presets.length}
          </span>
          <span className="acc-pill">{(activePreset?.code || 'CIA-001').toUpperCase()}</span>
        </div>
      </div>

      <div className="rail-filter-row" role="group" aria-label="Filter artwork category">
        {categoryButtons.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`rail-cat-btn${categoryFilter === cat.id ? ' is-active' : ''}`}
            onClick={() => handleSelectCategory(cat.id)}
            title={cat.title}
            aria-label={cat.ariaLabel}
            aria-pressed={categoryFilter === cat.id}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="rail-search-wrap">
        <div className={`rail-search-box${hasSearchText ? ' has-value' : ''}`}>
          <Search className="rail-search-icon" size={11} strokeWidth={2.1} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            className="rail-search-input"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if (searchQuery.length > 0) {
                  setSearchQuery('');
                  setPage(0);
                } else {
                  e.currentTarget.blur();
                }
              } else if (e.key === 'Enter' && searchQuery.trim() && filteredPresets.length > 0) {
                e.preventDefault();
                onSelectPreset(filteredPresets[0]);
              }
            }}
            placeholder={`SEARCH ${presets.length} WORKS...`}
            aria-label={`Search ${presets.length} curated artworks and symbols`}
            spellCheck={false}
            autoComplete="off"
          />
          {hasSearchText && (
            <button
              type="button"
              className="rail-search-clear"
              onClick={handleClearSearch}
              aria-label="Clear search query"
              title="Clear search"
            >
              <X size={11} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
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
          <Upload size={11} strokeWidth={2.2} aria-hidden="true" />
          <span>UPLOAD IMAGE</span>
        </button>
      </div>

      {filteredPresets.length === 0 ? (
        <div className="rail-empty-state" role="status">
          <span className="rail-empty-code">00 // ARCHIVE</span>
          <span className="rail-empty-title">NO MATCHING WORKS</span>
          <span className="rail-empty-sub">
            {searchQuery.trim()
              ? `No results for "${searchQuery.trim()}"`
              : 'No works in this category'}
          </span>
          <button
            type="button"
            className="rail-empty-btn"
            onClick={handleClearFilter}
          >
            CLEAR FILTER
          </button>
        </div>
      ) : (
        <div className="subject-grid" onWheel={handleGridWheel}>
          {visiblePresets.map((preset) => {
            const isActive = preset.id === activePresetId;
            const isSymbol = Boolean(preset.proceduralId);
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
                    className={`subject-card-img${isSymbol ? ' is-symbol' : ''}`}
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
                  <span className="subject-card-artist">{preset.artist}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="rail-pager" role="navigation" aria-label="Contact sheet pagination">
        <button
          type="button"
          className="rail-pager-btn"
          onClick={handlePrevPage}
          disabled={totalPages <= 1 || filteredPresets.length === 0}
          aria-label="Previous sheet"
          title="Previous contact sheet (or mouse-wheel up)"
        >
          <ChevronLeft size={13} strokeWidth={2.2} aria-hidden="true" />
        </button>

        <div className="rail-pager-status" aria-live="polite">
          {filteredPresets.length === 0 ? (
            <span className="rail-pager-pages">00 / 00</span>
          ) : (
            <span className="rail-pager-pages">
              <strong>{String(safePage + 1).padStart(2, '0')}</strong>
              <span> / {String(totalPages).padStart(2, '0')}</span>
            </span>
          )}
          <span className="rail-pager-sep" aria-hidden="true">·</span>
          <span className="rail-pager-total">{filteredPresets.length}</span>
        </div>

        <button
          type="button"
          className="rail-pager-rnd"
          onClick={handleRandomFromFiltered}
          disabled={filteredPresets.length === 0}
          aria-label="Select random work from current view"
          title={`Select random work from ${filteredPresets.length} matching specimens`}
        >
          <Dices size={11} strokeWidth={2.1} aria-hidden="true" />
          <span>RND</span>
        </button>

        <button
          type="button"
          className="rail-pager-btn"
          onClick={handleNextPage}
          disabled={totalPages <= 1 || filteredPresets.length === 0}
          aria-label="Next sheet"
          title="Next contact sheet (or mouse-wheel down)"
        >
          <ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
