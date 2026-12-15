import type { PresetItem } from '../types';
import { renderProceduralSymbol, renderProceduralThumb } from './symbolRenderer';

export const HERO_PRESET_ID = 'velazquez-christ-crucified';

export const PRESETS: PresetItem[] = [
  // =========================================================================
  // A. CHIAROSCURO PAINTINGS (CIA-01 .. CIA-06)
  // =========================================================================
  {
    id: 'velazquez-christ-crucified',
    code: 'CIA-01',
    title: 'Christ Crucified',
    subtitle: 'Cristo crucificado',
    artist: 'Diego Velázquez',
    year: 'c. 1632',
    category: 'paintings',
    license: 'Public Domain (PD-Art)',
    attribution: 'Museo del Prado, Madrid · Public Domain',
    aspectRatio: 0.6707,
    src: '/assets/presets/velazquez-christ-crucified.jpg',
    thumbSrc: '/assets/thumbs/velazquez-christ-crucified.jpg',
    defaultPalette: 'tau-ceti',
    defaultForce: 'ripple',
  },
  {
    id: 'caravaggio-calling-matthew',
    code: 'CIA-02',
    title: 'The Calling of Saint Matthew',
    artist: 'Caravaggio',
    year: '1599–1600',
    category: 'paintings',
    license: 'CC0 / Public Domain',
    attribution: 'San Luigi dei Francesi, Rome · Public Domain',
    aspectRatio: 1.059,
    src: '/assets/presets/caravaggio-calling-matthew.jpg',
    thumbSrc: '/assets/thumbs/caravaggio-calling-matthew.jpg',
    defaultPalette: 'tau-ceti',
    defaultForce: 'scan-beam',
  },
  {
    id: 'caravaggio-incredulity-thomas',
    code: 'CIA-03',
    title: 'The Incredulity of Saint Thomas',
    artist: 'Caravaggio',
    year: 'c. 1601–1602',
    category: 'paintings',
    license: 'Public Domain (PD-Art)',
    attribution: 'Bildergalerie Sanssouci, Potsdam · Public Domain',
    aspectRatio: 1.3527,
    src: '/assets/presets/caravaggio-incredulity-thomas.jpg',
    thumbSrc: '/assets/thumbs/caravaggio-incredulity-thomas.jpg',
    defaultPalette: 'traxus',
    defaultForce: 'ripple',
  },
  {
    id: 'rembrandt-storm-galilee',
    code: 'CIA-04',
    title: 'The Storm on the Sea of Galilee',
    artist: 'Rembrandt van Rijn',
    year: '1633',
    category: 'paintings',
    license: 'Public Domain (PD-Art)',
    attribution: 'Isabella Stewart Gardner Museum · Public Domain',
    aspectRatio: 0.8043,
    src: '/assets/presets/rembrandt-storm-galilee.jpg',
    thumbSrc: '/assets/thumbs/rembrandt-storm-galilee.jpg',
    defaultPalette: 'uesc',
    defaultForce: 'caustic',
  },
  {
    id: 'rembrandt-prodigal-son',
    code: 'CIA-05',
    title: 'The Return of the Prodigal Son',
    artist: 'Rembrandt van Rijn',
    year: 'c. 1668–1669',
    category: 'paintings',
    license: 'Public Domain (PD-Art)',
    attribution: 'State Hermitage Museum · Public Domain',
    aspectRatio: 0.7664,
    src: '/assets/presets/rembrandt-prodigal-son.jpg',
    thumbSrc: '/assets/thumbs/rembrandt-prodigal-son.jpg',
    defaultPalette: 'traxus',
    defaultForce: 'wake',
  },
  {
    id: 'el-greco-carrying-cross',
    code: 'CIA-06',
    title: 'Christ Carrying the Cross',
    artist: 'El Greco',
    year: 'c. 1577–1587',
    category: 'paintings',
    license: 'CC0 (Met Open Access)',
    attribution: 'The Metropolitan Museum of Art (Acc. 1975.1.145) · CC0',
    aspectRatio: 0.7229,
    src: '/assets/presets/el-greco-carrying-cross.jpg',
    thumbSrc: '/assets/thumbs/el-greco-carrying-cross.jpg',
    defaultPalette: 'sanctum',
    defaultForce: 'harmonic',
  },

  // =========================================================================
  // B. CHIAROSCURO ENGRAVINGS & DRYPOINTS (CIA-07 .. CIA-08)
  // =========================================================================
  {
    id: 'dore-creation-of-light',
    code: 'CIA-07',
    title: 'The Creation of Light',
    subtitle: 'Genesis 1:3',
    artist: 'Gustave Doré',
    year: '1866',
    category: 'engravings',
    license: 'Public Domain (PD-old-100)',
    attribution: 'La Grande Bible de Tours · Public Domain',
    aspectRatio: 0.7936,
    src: '/assets/presets/dore-creation-of-light.jpg',
    thumbSrc: '/assets/thumbs/dore-creation-of-light.jpg',
    defaultPalette: 'sekiguchi',
    defaultForce: 'tide',
  },
  {
    id: 'rembrandt-three-crosses',
    code: 'CIA-08',
    title: 'The Three Crosses',
    subtitle: 'State IV Drypoint',
    artist: 'Rembrandt van Rijn',
    year: 'c. 1660',
    category: 'engravings',
    license: 'CC0 (Met Open Access)',
    attribution: 'The Metropolitan Museum of Art (ID 359757) · CC0',
    aspectRatio: 1.1551,
    src: '/assets/presets/rembrandt-three-crosses.jpg',
    thumbSrc: '/assets/thumbs/rembrandt-three-crosses.jpg',
    defaultPalette: 'sekiguchi',
    defaultForce: 'scan-beam',
  },

  // =========================================================================
  // C. SACRED ICON & SCULPTURE (CIA-09 .. CIA-10)
  // =========================================================================
  {
    id: 'sinai-christ-pantocrator',
    code: 'CIA-09',
    title: 'Christ Pantocrator',
    subtitle: 'Mount Sinai',
    artist: 'Byzantine Master',
    year: '6th Century',
    category: 'icons',
    license: 'Public Domain (PD-old-100)',
    attribution: "St. Catherine's Monastery, Mount Sinai · Public Domain",
    aspectRatio: 0.5357,
    src: '/assets/presets/sinai-christ-pantocrator.jpg',
    thumbSrc: '/assets/thumbs/sinai-christ-pantocrator.jpg',
    defaultPalette: 'aureate',
    defaultForce: 'caustic',
  },
  {
    id: 'michelangelo-pieta',
    code: 'CIA-10',
    title: 'Pietà',
    subtitle: 'Carrara Marble',
    artist: 'Michelangelo Buonarroti',
    year: '1498–1499',
    category: 'icons',
    license: 'Sculpture PD · Photo CC BY 2.5',
    attribution: "St. Peter's Basilica · Photo: Stanislav Traykov (CC BY 2.5)",
    aspectRatio: 1.0,
    src: '/assets/presets/michelangelo-pieta.jpg',
    thumbSrc: '/assets/thumbs/michelangelo-pieta.jpg',
    defaultPalette: 'tau-ceti',
    defaultForce: 'ripple',
  },

  // =========================================================================
  // D. PROCEDURAL HIGH-DPI SACRED VECTOR SYMBOLS (CIA-11 .. CIA-16)
  // =========================================================================
  {
    id: 'symbol-chi-rho',
    code: 'CIA-11',
    title: 'Chi-Rho Labarum',
    subtitle: '☧ · Alpha & Omega',
    artist: 'Procedural Sacred Vector',
    year: '4th Century Motif',
    category: 'symbols',
    license: 'Procedural Geometry (CC0)',
    attribution: 'Procedural Vector Canvas · 1024px',
    aspectRatio: 1.0,
    proceduralId: 'chi-rho',
    defaultPalette: 'tau-ceti',
    defaultForce: 'ripple',
  },
  {
    id: 'symbol-jerusalem-cross',
    code: 'CIA-12',
    title: 'Jerusalem Cross',
    subtitle: 'Cross Potent & Four Crosslets',
    artist: 'Procedural Sacred Vector',
    year: '11th Century Motif',
    category: 'symbols',
    license: 'Procedural Geometry (CC0)',
    attribution: 'Procedural Vector Canvas · 1024px',
    aspectRatio: 1.0,
    proceduralId: 'jerusalem-cross',
    defaultPalette: 'traxus',
    defaultForce: 'tide',
  },
  {
    id: 'symbol-sacred-heart',
    code: 'CIA-13',
    title: 'Sacred Heart',
    subtitle: 'Crown of Thorns & Flame',
    artist: 'Procedural Sacred Vector',
    year: 'Devotional Emblem',
    category: 'symbols',
    license: 'Procedural Geometry (CC0)',
    attribution: 'Procedural Vector Canvas · 1024px',
    aspectRatio: 1.0,
    proceduralId: 'sacred-heart',
    defaultPalette: 'traxus',
    defaultForce: 'harmonic',
  },
  {
    id: 'symbol-rose-window',
    code: 'CIA-14',
    title: 'Cathedral Rose Window',
    subtitle: '12-Fold Gothic Tracery',
    artist: 'Procedural Sacred Vector',
    year: '13th Century Motif',
    category: 'symbols',
    license: 'Procedural Geometry (CC0)',
    attribution: 'Procedural Vector Canvas · 1024px',
    aspectRatio: 1.0,
    proceduralId: 'rose-window',
    defaultPalette: 'sanctum',
    defaultForce: 'caustic',
  },
  {
    id: 'symbol-ichthys',
    code: 'CIA-15',
    title: 'Ichthys',
    subtitle: 'ΙΧΘΥΣ · Vesica Arc',
    artist: 'Procedural Sacred Vector',
    year: '2nd Century Motif',
    category: 'symbols',
    license: 'Procedural Geometry (CC0)',
    attribution: 'Procedural Vector Canvas · 1024px',
    aspectRatio: 1.0,
    proceduralId: 'ichthys',
    defaultPalette: 'uesc',
    defaultForce: 'wake',
  },
  {
    id: 'symbol-orthodox-cross',
    code: 'CIA-16',
    title: 'Orthodox Three-Bar Cross',
    subtitle: 'Titulus · Patibulum · Suppedaneum',
    artist: 'Procedural Sacred Vector',
    year: 'Byzantine Motif',
    category: 'symbols',
    license: 'Procedural Geometry (CC0)',
    attribution: 'Procedural Vector Canvas · 1024px',
    aspectRatio: 1.0,
    proceduralId: 'orthodox-cross',
    defaultPalette: 'aureate',
    defaultForce: 'scan-beam',
  },
];

const MAX_UPLOAD_EDGE = 2048;
const blobCache = new Map<string, Blob>();
const proceduralCanvasCache = new Map<string, HTMLCanvasElement>();

function resolvePublicAssetUrl(src: string): string {
  if (/^(https?:|data:|blob:)/i.test(src)) {
    return src;
  }
  const base = import.meta.env.BASE_URL ?? '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanSrc = src.startsWith('/') ? src.slice(1) : src;
  return `${cleanBase}${cleanSrc}`;
}

export function getPresetById(id: string): PresetItem | undefined {
  return PRESETS.find((preset) => preset.id === id);
}

export function getPresetThumbSrc(preset: PresetItem): string {
  if (preset.proceduralId) {
    return renderProceduralThumb(preset.proceduralId, 256);
  }
  return preset.thumbSrc ? resolvePublicAssetUrl(preset.thumbSrc) : '';
}

/**
 * Decodes a Blob into an orientation-corrected ImageBitmap with zero CORS tainting.
 * Falls back cleanly to Image + Canvas2D if createImageBitmap options are unsupported.
 */
async function decodeBlobToBitmap(blob: Blob, maxEdge?: number): Promise<ImageBitmap> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'from-image',
        premultiplyAlpha: 'none',
      });
      if (!maxEdge || Math.max(bitmap.width, bitmap.height) <= maxEdge) {
        return bitmap;
      }
      const scale = maxEdge / Math.max(bitmap.width, bitmap.height);
      const targetW = Math.max(2, Math.round(bitmap.width * scale));
      const targetH = Math.max(2, Math.round(bitmap.height * scale));
      try {
        const resized = await createImageBitmap(bitmap, {
          resizeWidth: targetW,
          resizeHeight: targetH,
          resizeQuality: 'high',
        });
        bitmap.close();
        return resized;
      } catch {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(bitmap, 0, 0, targetW, targetH);
          bitmap.close();
          return await createImageBitmap(canvas);
        }
        return bitmap;
      }
    } catch {
      // Fallback below if browser rejects createImageBitmap options dict
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image blob'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const scale = maxEdge ? Math.min(1, maxEdge / Math.max(natW, natH)) : 1;
    const targetW = Math.max(2, Math.round(natW * scale));
    const targetH = Math.max(2, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D context for image decode fallback');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Loads a curated preset into a GPU-ready, zero-CORS-taint ImageBitmap or HTMLCanvasElement.
 */
export async function loadPresetSource(
  preset: PresetItem,
): Promise<ImageBitmap | HTMLCanvasElement> {
  if (preset.proceduralId) {
    const cached = proceduralCanvasCache.get(preset.proceduralId);
    if (cached) return cached;
    const canvas = renderProceduralSymbol(preset.proceduralId, 1024);
    proceduralCanvasCache.set(preset.proceduralId, canvas);
    return canvas;
  }

  if (!preset.src) {
    throw new Error(`Preset "${preset.id}" has neither proceduralId nor src.`);
  }

  const url = resolvePublicAssetUrl(preset.src);
  let blob = blobCache.get(url);
  if (!blob) {
    const response = await fetch(url, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`Failed to fetch preset asset "${preset.id}" (${response.status})`);
    }
    blob = await response.blob();
    blobCache.set(url, blob);
  }

  return decodeBlobToBitmap(blob);
}

/**
 * Safely loads a user-uploaded image File into an EXIF-oriented, capped-dimension
 * ImageBitmap with proper ObjectURL cleanup and zero canvas tainting.
 */
export async function loadUserImageFile(
  file: File,
): Promise<{ source: ImageBitmap; aspectRatio: number; name: string }> {
  const isImageMime = file.type.startsWith('image/');
  const isImageExt = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i.test(file.name);
  if (!isImageMime && !isImageExt) {
    throw new Error('Unsupported file type. Please choose a PNG, JPG, WebP, AVIF, or SVG image.');
  }

  const source = await decodeBlobToBitmap(file, MAX_UPLOAD_EDGE);
  const aspectRatio =
    source.height > 0 ? Number((source.width / source.height).toFixed(4)) : 1.0;
  const cleanedName = file.name.replace(/\.[^/.]+$/, '').trim() || 'Custom Upload';

  return {
    source,
    aspectRatio,
    name: cleanedName,
  };
}
