import type { GlyphSetId } from '../types';

export const ATLAS_SLOTS = 24;
export const ATLAS_DENSITY_LEVELS = 16;
export const ATLAS_EDGE_OFFSET = 16;
export const ATLAS_GLITCH_OFFSET = 20;
export const ATLAS_CELL_SIZE = 64;
export const ATLAS_WIDTH = ATLAS_SLOTS * ATLAS_CELL_SIZE; // 1536
export const ATLAS_HEIGHT = ATLAS_CELL_SIZE; // 64

const atlasCache = new Map<GlyphSetId, HTMLCanvasElement>();

function setupSlotContext(
  ctx: CanvasRenderingContext2D,
  slot: number,
  draw: (c: CanvasRenderingContext2D, s: number, half: number) => void
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(slot * ATLAS_CELL_SIZE, 0, ATLAS_CELL_SIZE, ATLAS_CELL_SIZE);
  ctx.clip();
  ctx.translate(slot * ATLAS_CELL_SIZE, 0);
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  draw(ctx, ATLAS_CELL_SIZE, ATLAS_CELL_SIZE * 0.5);
  ctx.restore();
}

/**
 * Draws a centered filled rectangle with integer coordinates for razor-sharp edges.
 */
function fillCenteredRect(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number
): void {
  ctx.fillRect(Math.round(cx - w * 0.5), Math.round(cy - h * 0.5), Math.round(w), Math.round(h));
}

/**
 * Draws slots 16..19: 4 crisp Sobel directional edge strokes:
 *  16 = '|' vertical
 *  17 = '-' horizontal
 *  18 = '/' forward slash (bottom-left to top-right)
 *  19 = '\' backslash (top-left to bottom-right)
 */
function drawDirectionalEdgeSlots(
  ctx: CanvasRenderingContext2D,
  strokeWidth = 7.5
): void {
  // Slot 16: vertical '|'
  setupSlotContext(ctx, 16, (c, s, h) => {
    fillCenteredRect(c, h, h, strokeWidth, s - 8);
  });

  // Slot 17: horizontal '-'
  setupSlotContext(ctx, 17, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 8, strokeWidth);
  });

  // Slot 18: forward slash '/'
  setupSlotContext(ctx, 18, (c, s) => {
    c.lineWidth = strokeWidth;
    c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(9, s - 9);
    c.lineTo(s - 9, 9);
    c.stroke();
  });

  // Slot 19: backslash '\'
  setupSlotContext(ctx, 19, (c, s) => {
    c.lineWidth = strokeWidth;
    c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(9, 9);
    c.lineTo(s - 9, s - 9);
    c.stroke();
  });
}

/**
 * Draws a centered geometric diamond path (filled or stroked).
 */
function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: boolean,
  lineWidth = 4
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  if (fill) {
    ctx.fill();
  } else {
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/**
 * Draws a crisp 4-point liturgical star centered at (cx, cy).
 */
function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Draws an 8-point Byzantine star centered at (cx, cy).
 */
function drawEightPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const angle = (i * Math.PI) / 8 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Draws a crisp vector Chi-Rho monogram centered in a 64x64 slot.
 */
function drawChiRho(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  strokeWidth: number
): void {
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  // Vertical Rho stem
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22);
  ctx.lineTo(cx, cy + 23);
  ctx.stroke();

  // Rho upper right loop (crisp architectural D-curve)
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22);
  ctx.lineTo(cx + 8, cy - 22);
  ctx.arc(cx + 8, cy - 13, 9, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(cx, cy - 4);
  ctx.stroke();

  // Chi diagonal X crossing below the loop
  ctx.beginPath();
  ctx.moveTo(cx - 17, cy - 7);
  ctx.lineTo(cx + 17, cy + 20);
  ctx.moveTo(cx + 17, cy - 7);
  ctx.lineTo(cx - 17, cy + 20);
  ctx.stroke();
}

/**
 * Draws a single character optically centered inside a 64x64 slot using
 * Canvas2D TextMetrics bounding boxes with a graceful fallback.
 */
function drawCenteredChar(
  ctx: CanvasRenderingContext2D,
  ch: string,
  h: number,
  font: string,
  strokeWidth: number,
  extraYOffset = 0,
  scaleX = 1
): void {
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const metrics = ctx.measureText(ch);
  let dx = 0;
  let dy = extraYOffset;

  if (
    typeof metrics.actualBoundingBoxAscent === 'number' &&
    typeof metrics.actualBoundingBoxDescent === 'number' &&
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent > 0.5
  ) {
    dy += (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) * 0.5;
  }
  if (
    typeof metrics.actualBoundingBoxLeft === 'number' &&
    typeof metrics.actualBoundingBoxRight === 'number' &&
    metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight > 0.5
  ) {
    dx += (metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) * 0.5;
  }

  ctx.save();
  ctx.translate(h + dx, h + dy);
  if (scaleX !== 1) {
    ctx.scale(scaleX, 1);
  }
  if (strokeWidth > 0.05) {
    ctx.lineWidth = strokeWidth;
    ctx.strokeText(ch, 0, 0);
  }
  ctx.fillText(ch, 0, 0);
  ctx.restore();
}

/**
 * Draws typographic directional edge strokes (slots 16..19: '|', '-', '/', '\')
 * in the active typeface family so Sobel contours harmonize with pure-character sets.
 */
function drawTypographicEdgeSlots(
  ctx: CanvasRenderingContext2D,
  fontFamily: string,
  weight = 700,
  fontSize = 56,
  strokeWidth = 2.6
): void {
  const edgeChars = ['|', '-', '/', '\\'] as const;
  for (let i = 0; i < 4; i++) {
    const ch = edgeChars[i];
    setupSlotContext(ctx, ATLAS_EDGE_OFFSET + i, (c, _s, h) => {
      const sz = ch === '-' ? fontSize + 4 : fontSize;
      drawCenteredChar(c, ch, h, `${weight} ${sz}px ${fontFamily}`, strokeWidth, 0, ch === '-' ? 1.15 : 1);
    });
  }
}

interface PureAsciiRampStyle {
  chars: readonly string[];
  fontFamily: string;
  baseWeight: number;
  heavyWeight: number;
  minSize: number;
  maxSize: number;
  minStroke: number;
  maxStroke: number;
  accentChars: readonly [string, string, string, string];
  useTypographicEdges: boolean;
  edgeStrokeWidth?: number;
}

/**
 * Renders a 16-level pure-character ASCII atlas (slot 0 = blank, slots 1..15 = pure characters,
 * slots 16..19 = directional edges, slots 20..23 = typographic accents) with firm optical weight
 * and monotonic luminance progression down to 4px-8px cells.
 */
function drawPureAsciiSet(ctx: CanvasRenderingContext2D, style: PureAsciiRampStyle): void {
  for (let slot = 1; slot <= 15; slot++) {
    const ch = style.chars[slot] ?? '@';
    const progress = (slot - 1) / 14; // 0..1 monotonic ramp progression

    setupSlotContext(ctx, slot, (c, _s, h) => {
      // Progressive optical sizing & stroke reinforcement so every step stays crisp at 4-8px
      // and monotonically increases ink coverage from slot 1 -> slot 15.
      const weight = slot >= 11 ? style.heavyWeight : style.baseWeight;
      let fontSize = Math.round(style.minSize + (style.maxSize - style.minSize) * progress);
      let strokeW = style.minStroke + (style.maxStroke - style.minStroke) * Math.pow(progress, 1.15);
      let extraY = 0;
      let scaleX = 1;

      if (ch === '.' || ch === '·') {
        fontSize = Math.min(style.maxSize, fontSize + 4);
        strokeW = Math.max(strokeW, 2.2);
      } else if (ch === ',') {
        extraY = 3;
        strokeW = Math.max(strokeW, 1.9);
      } else if (ch === "'") {
        extraY = -4;
        strokeW = Math.max(strokeW, 1.9);
      } else if (ch === '~' || ch === '-') {
        scaleX = 1.08;
      } else if (ch === 'W' || ch === 'M' || ch === '@' || ch === '#') {
        fontSize = Math.min(56, fontSize + 2);
        strokeW = Math.max(strokeW, style.maxStroke);
      }

      drawCenteredChar(c, ch, h, `${weight} ${fontSize}px ${style.fontFamily}`, strokeW, extraY, scaleX);
    });
  }

  if (style.useTypographicEdges) {
    drawTypographicEdgeSlots(
      ctx,
      style.fontFamily,
      style.heavyWeight,
      54,
      style.edgeStrokeWidth ?? 2.6
    );
  } else {
    drawDirectionalEdgeSlots(ctx, style.edgeStrokeWidth ?? 9.0);
  }

  for (let i = 0; i < 4; i++) {
    const ch = style.accentChars[i];
    setupSlotContext(ctx, ATLAS_GLITCH_OFFSET + i, (c, _s, h) => {
      drawCenteredChar(c, ch, h, `${style.heavyWeight} 52px ${style.fontFamily}`, 2.6);
    });
  }
}

function drawMicroAsciiSet(ctx: CanvasRenderingContext2D): void {
  // G-01 MICRO: Balanced micrographic pure ASCII ramp (16 pure characters, zero solid blocks)
  drawPureAsciiSet(ctx, {
    chars: [' ', '.', ',', ':', ';', '-', '=', '+', '*', 'x', 'X', '%', '&', '$', '#', '@'],
    fontFamily: '"JetBrains Mono", "Cascadia Mono", "Consolas", "SF Mono", monospace',
    baseWeight: 700,
    heavyWeight: 800,
    minSize: 47,
    maxSize: 55,
    minStroke: 2.0,
    maxStroke: 3.8,
    accentChars: ['+', '×', '*', '#'],
    useTypographicEdges: false,
    edgeStrokeWidth: 8.5,
  });
}

function drawSerifRomanSet(ctx: CanvasRenderingContext2D): void {
  // G-02 SERIF: Pure classical Roman serif characters + serif directional strokes
  drawPureAsciiSet(ctx, {
    chars: [' ', '.', ',', "'", ':', ';', 'i', 'l', 't', 'r', 'c', 'v', 'n', 'u', 'm', 'W'],
    fontFamily: '"Georgia", "Times New Roman", "Palatino Linotype", "Book Antiqua", serif',
    baseWeight: 600,
    heavyWeight: 700,
    minSize: 46,
    maxSize: 55,
    minStroke: 1.7,
    maxStroke: 3.1,
    accentChars: ['†', '‡', '§', '¶'],
    useTypographicEdges: true,
    edgeStrokeWidth: 2.4,
  });
}

function drawCodeMonoSet(ctx: CanvasRenderingContext2D): void {
  // G-03 CODE: Pure architectural monospace code symbols & syntax punctuation
  drawPureAsciiSet(ctx, {
    chars: [' ', '.', "'", ':', ';', '!', '/', '(', ')', '[', ']', '{', '}', '=', '#', '@'],
    fontFamily: '"JetBrains Mono", "Fira Code", "Cascadia Mono", "Consolas", "SF Mono", monospace',
    baseWeight: 700,
    heavyWeight: 800,
    minSize: 45,
    maxSize: 54,
    minStroke: 1.6,
    maxStroke: 3.5,
    accentChars: ['<', '>', '$', '&'],
    useTypographicEdges: true,
    edgeStrokeWidth: 2.5,
  });
}

function drawLatinCapsSet(ctx: CanvasRenderingContext2D): void {
  // G-04 LATIN: Pure Roman epigraphic capitals (classic liturgical stone inscription feel)
  drawPureAsciiSet(ctx, {
    chars: [' ', '·', ',', ':', 'I', 'T', 'L', 'V', 'C', 'S', 'A', 'O', 'R', 'H', 'E', 'M'],
    fontFamily: '"Cinzel", "Palatino Linotype", "Book Antiqua", "Georgia", "Times New Roman", serif',
    baseWeight: 700,
    heavyWeight: 800,
    minSize: 46,
    maxSize: 55,
    minStroke: 1.8,
    maxStroke: 3.2,
    accentChars: ['X', 'P', 'I', 'N'],
    useTypographicEdges: true,
    edgeStrokeWidth: 2.5,
  });
}

function drawDenseAsciiSet(ctx: CanvasRenderingContext2D): void {
  // G-05 DENSE: 16-step pure classic fine ASCII typography (progressive density, zero solid blocks)
  drawPureAsciiSet(ctx, {
    chars: [' ', '.', '~', ':', '-', '+', '=', '*', 'v', 'x', 'X', '%', '&', '$', '#', '@'],
    fontFamily: '"IBM Plex Mono", "SF Mono", "Courier New", "Consolas", monospace',
    baseWeight: 600,
    heavyWeight: 700,
    minSize: 44,
    maxSize: 54,
    minStroke: 1.5,
    maxStroke: 3.0,
    accentChars: ['+', 'x', '%', '@'],
    useTypographicEdges: true,
    edgeStrokeWidth: 2.2,
  });
}

function drawMarathonTechSet(ctx: CanvasRenderingContext2D): void {
  // Pure procedural vector geometry — Marathon Graphic Realism tactical micrographics
  // Optically reinforced stroke weights for crisp legibility down to 4px-6px cells.

  // Slot 1: firm micro pixel dot
  setupSlotContext(ctx, 1, (c, _s, h) => {
    fillCenteredRect(c, h, h, 11, 11);
  });

  // Slot 2: paired diagonal telemetry ticks
  setupSlotContext(ctx, 2, (c, _s, h) => {
    fillCenteredRect(c, h - 9, h - 9, 9.5, 9.5);
    fillCenteredRect(c, h + 9, h + 9, 9.5, 9.5);
  });

  // Slot 3: precision horizontal dash
  setupSlotContext(ctx, 3, (c, _s, h) => {
    fillCenteredRect(c, h, h, 30, 8);
  });

  // Slot 4: crisp crosshair plus
  setupSlotContext(ctx, 4, (c, _s, h) => {
    fillCenteredRect(c, h, h, 7.5, 34);
    fillCenteredRect(c, h, h, 34, 7.5);
  });

  // Slot 5: corner registration bracket pair (⌜ ⌟)
  setupSlotContext(ctx, 5, (c, s) => {
    c.lineWidth = 7.0;
    c.beginPath();
    c.moveTo(11, 25);
    c.lineTo(11, 11);
    c.lineTo(25, 11);
    c.moveTo(s - 11, s - 25);
    c.lineTo(s - 11, s - 11);
    c.lineTo(s - 25, s - 11);
    c.stroke();
  });

  // Slot 6: tactical diagonal tick + micro node
  setupSlotContext(ctx, 6, (c, s, h) => {
    c.lineWidth = 7.5;
    c.beginPath();
    c.moveTo(13, s - 13);
    c.lineTo(s - 13, 13);
    c.stroke();
    fillCenteredRect(c, h - 12, h - 12, 9, 9);
    fillCenteredRect(c, h + 12, h + 12, 9, 9);
  });

  // Slot 7: open architectural square frame
  setupSlotContext(ctx, 7, (c, _s, h) => {
    c.lineWidth = 7.5;
    c.strokeRect(h - 18, h - 18, 36, 36);
  });

  // Slot 8: gapped optical reticle with center dot
  setupSlotContext(ctx, 8, (c, s, h) => {
    fillCenteredRect(c, h, h, 10, 10);
    fillCenteredRect(c, h, 12, 7.5, 16);
    fillCenteredRect(c, h, s - 12, 7.5, 16);
    fillCenteredRect(c, 12, h, 16, 7.5);
    fillCenteredRect(c, s - 12, h, 16, 7.5);
  });

  // Slot 9: frame with inner crosshair
  setupSlotContext(ctx, 9, (c, _s, h) => {
    c.lineWidth = 7.0;
    c.strokeRect(h - 20, h - 20, 40, 40);
    fillCenteredRect(c, h, h, 7, 24);
    fillCenteredRect(c, h, h, 24, 7);
  });

  // Slot 10: bold hazard X
  setupSlotContext(ctx, 10, (c, s) => {
    c.lineWidth = 10.0;
    c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(9, 9);
    c.lineTo(s - 9, s - 9);
    c.moveTo(s - 9, 9);
    c.lineTo(9, s - 9);
    c.stroke();
  });

  // Slot 11: twin bold telemetry bars
  setupSlotContext(ctx, 11, (c, s, h) => {
    fillCenteredRect(c, h - 12, h, 15, s - 12);
    fillCenteredRect(c, h + 12, h, 15, s - 12);
  });

  // Slot 12: heavy framed square with solid inner core
  setupSlotContext(ctx, 12, (c, _s, h) => {
    c.lineWidth = 8.0;
    c.strokeRect(h - 22, h - 22, 44, 44);
    fillCenteredRect(c, h, h, 22, 22);
  });

  // Slot 13: 2x2 modular quad blocks
  setupSlotContext(ctx, 13, (c, _s, h) => {
    fillCenteredRect(c, h - 13, h - 13, 22, 22);
    fillCenteredRect(c, h + 13, h - 13, 22, 22);
    fillCenteredRect(c, h - 13, h + 13, 22, 22);
    fillCenteredRect(c, h + 13, h + 13, 22, 22);
  });

  // Slot 14: solid tactical plate with crisp center pinhole cutout
  setupSlotContext(ctx, 14, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 8, s - 8);
    c.clearRect(h - 8, h - 8, 16, 16);
  });

  // Slot 15: solid architectural fill block
  setupSlotContext(ctx, 15, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 6, s - 6);
  });

  // Slots 16..19: crisp directional strokes
  drawDirectionalEdgeSlots(ctx, 9.0);

  // Slots 20..23: Marathon kinetic telemetry glitch accents
  // Slot 20: bold corner-bracketed target reticle
  setupSlotContext(ctx, 20, (c, s, h) => {
    c.lineWidth = 7.5;
    c.beginPath();
    c.moveTo(8, 22); c.lineTo(8, 8); c.lineTo(22, 8);
    c.moveTo(s - 22, 8); c.lineTo(s - 8, 8); c.lineTo(s - 8, 22);
    c.moveTo(8, s - 22); c.lineTo(8, s - 8); c.lineTo(22, s - 8);
    c.moveTo(s - 22, s - 8); c.lineTo(s - 8, s - 8); c.lineTo(s - 8, s - 22);
    c.stroke();
    fillCenteredRect(c, h, h, 14, 14);
  });

  // Slot 21: double tactical chevron (>>)
  setupSlotContext(ctx, 21, (c, _s, h) => {
    c.lineWidth = 8.5;
    c.lineCap = 'butt';
    c.lineJoin = 'miter';
    c.beginPath();
    c.moveTo(10, 12); c.lineTo(28, h); c.lineTo(10, 52);
    c.moveTo(30, 12); c.lineTo(48, h); c.lineTo(30, 52);
    c.stroke();
  });

  // Slot 22: triple horizontal scan bars
  setupSlotContext(ctx, 22, (c, s, h) => {
    fillCenteredRect(c, h, h - 16, s - 10, 8.5);
    fillCenteredRect(c, h, h, s - 10, 8.5);
    fillCenteredRect(c, h, h + 16, s - 10, 8.5);
  });

  // Slot 23: concentric diamond ping
  setupSlotContext(ctx, 23, (c, _s, h) => {
    drawDiamond(c, h, h, 24, 24, false, 7.5);
    drawDiamond(c, h, h, 11, 11, true);
  });
}

function drawSwissBlockSet(ctx: CanvasRenderingContext2D): void {
  // Pure procedural vector geometry — Swiss Neo-Brutalist grid, box rules, and silkscreen blocks
  // Optically reinforced stroke weights for crisp legibility down to 4px-6px cells.

  // Slot 1: centered micro point
  setupSlotContext(ctx, 1, (c, _s, h) => {
    fillCenteredRect(c, h, h, 11, 11);
  });

  // Slot 2: horizontal rule
  setupSlotContext(ctx, 2, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 12, 8);
  });

  // Slot 3: vertical rule
  setupSlotContext(ctx, 3, (c, s, h) => {
    fillCenteredRect(c, h, h, 8, s - 12);
  });

  // Slot 4: architectural L-corner (┌)
  setupSlotContext(ctx, 4, (c, s, h) => {
    c.lineWidth = 8.5;
    c.beginPath();
    c.moveTo(h, s - 9);
    c.lineTo(h, h);
    c.lineTo(s - 9, h);
    c.stroke();
  });

  // Slot 5: Swiss grid intersection (┼)
  setupSlotContext(ctx, 5, (c, s, h) => {
    fillCenteredRect(c, h, h, 8, s - 8);
    fillCenteredRect(c, h, h, s - 8, 8);
  });

  // Slot 6: light 25% 2x2 dot screen (░)
  setupSlotContext(ctx, 6, (c) => {
    const pts = [16, 48];
    for (const x of pts) {
      for (const y of pts) {
        fillCenteredRect(c, x, y, 12, 12);
      }
    }
  });

  // Slot 7: lower architectural bar (▂)
  setupSlotContext(ctx, 7, (c, s, h) => {
    fillCenteredRect(c, h, s - 15, s - 8, 19);
  });

  // Slot 8: bold Swiss hollow box
  setupSlotContext(ctx, 8, (c, _s, h) => {
    c.lineWidth = 8.5;
    c.strokeRect(h - 21, h - 21, 42, 42);
  });

  // Slot 9: 50% diagonal Swiss checker screen (▒)
  setupSlotContext(ctx, 9, (c) => {
    const step = 14;
    const start = 4;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        if ((row + col) % 2 === 0) {
          c.fillRect(start + col * step, start + row * step, step - 1, step - 1);
        }
      }
    }
  });

  // Slot 10: twin bold architectural columns
  setupSlotContext(ctx, 10, (c, s, h) => {
    fillCenteredRect(c, h - 13, h, 15, s - 8);
    fillCenteredRect(c, h + 13, h, 15, s - 8);
  });

  // Slot 11: lower 58% solid block (▄)
  setupSlotContext(ctx, 11, (c, s, h) => {
    fillCenteredRect(c, h, s - 22, s - 6, 34);
  });

  // Slot 12: dense 75% halftone grid screen (▓)
  setupSlotContext(ctx, 12, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 8, s - 8);
    const holes = [18, 32, 46];
    for (let i = 0; i < holes.length; i++) {
      for (let j = 0; j < holes.length; j++) {
        if ((i + j) % 2 === 0) {
          c.clearRect(holes[i] - 3.5, holes[j] - 3.5, 7, 7);
        }
      }
    }
  });

  // Slot 13: bold Swiss H-beam
  setupSlotContext(ctx, 13, (c, s, h) => {
    fillCenteredRect(c, h, h - 17, s - 8, 16);
    fillCenteredRect(c, h, h + 17, s - 8, 16);
    fillCenteredRect(c, h, h, 20, s - 12);
  });

  // Slot 14: heavy solid block with vertical architectural slit
  setupSlotContext(ctx, 14, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 6, s - 6);
    c.clearRect(h - 4, 12, 8, s - 24);
  });

  // Slot 15: solid architectural block (█)
  setupSlotContext(ctx, 15, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 6, s - 6);
  });

  // Slots 16..19: crisp directional strokes
  drawDirectionalEdgeSlots(ctx, 9.5);

  // Slots 20..23: Swiss registration & print glitch glyphs
  // Slot 20: Swiss registration mark (square + cross)
  setupSlotContext(ctx, 20, (c, s, h) => {
    c.lineWidth = 7.0;
    c.strokeRect(h - 17, h - 17, 34, 34);
    fillCenteredRect(c, h, h, 6.5, s - 8);
    fillCenteredRect(c, h, h, s - 8, 6.5);
  });

  // Slot 21: diagonally split half-block
  setupSlotContext(ctx, 21, (c, s) => {
    c.beginPath();
    c.moveTo(5, 5);
    c.lineTo(s - 5, 5);
    c.lineTo(5, s - 5);
    c.closePath();
    c.fill();
  });

  // Slot 22: bold corner notch block
  setupSlotContext(ctx, 22, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 8, s - 8);
    c.clearRect(h, h, s * 0.5, s * 0.5);
  });

  // Slot 23: inverted grid cross
  setupSlotContext(ctx, 23, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 8, s - 8);
    c.clearRect(h - 5, 4, 10, s - 8);
    c.clearRect(4, h - 5, s - 8, 10);
  });
}

function drawSacredMicroSet(ctx: CanvasRenderingContext2D): void {
  // Pure procedural vector geometry — liturgical crosses, Chi-Rho, Byzantine stars & diamonds
  // Optically reinforced stroke weights for crisp legibility down to 4px-6px cells.

  // Slot 1: firm sacred diamond point
  setupSlotContext(ctx, 1, (c, _s, h) => {
    drawDiamond(c, h, h, 7.5, 7.5, true);
  });

  // Slot 2: four-point spark
  setupSlotContext(ctx, 2, (c, _s, h) => {
    drawFourPointStar(c, h, h, 17, 5.5);
  });

  // Slot 3: Latin cross
  setupSlotContext(ctx, 3, (c, _s, h) => {
    fillCenteredRect(c, h, h + 1, 8, 42);
    fillCenteredRect(c, h, h - 7, 30, 8);
  });

  // Slot 4: hollow liturgical diamond
  setupSlotContext(ctx, 4, (c, _s, h) => {
    drawDiamond(c, h, h, 19, 23, false, 7.5);
  });

  // Slot 5: crisp 4-point liturgical star
  setupSlotContext(ctx, 5, (c, _s, h) => {
    drawFourPointStar(c, h, h, 26, 8);
  });

  // Slot 6: bold Latin cross
  setupSlotContext(ctx, 6, (c, _s, h) => {
    fillCenteredRect(c, h, h + 1, 11, 48);
    fillCenteredRect(c, h, h - 8, 38, 11);
  });

  // Slot 7: Jerusalem cross (cross potent + 4 corner crosslets/dots)
  setupSlotContext(ctx, 7, (c, _s, h) => {
    fillCenteredRect(c, h, h, 9.5, 46);
    fillCenteredRect(c, h, h, 46, 9.5);
    fillCenteredRect(c, h, 10, 20, 6.5);
    fillCenteredRect(c, h, 54, 20, 6.5);
    fillCenteredRect(c, 10, h, 6.5, 20);
    fillCenteredRect(c, 54, h, 6.5, 20);
    fillCenteredRect(c, 16, 16, 8.5, 8.5);
    fillCenteredRect(c, 48, 16, 8.5, 8.5);
    fillCenteredRect(c, 16, 48, 8.5, 8.5);
    fillCenteredRect(c, 48, 48, 8.5, 8.5);
  });

  // Slot 8: Chi-Rho vector monogram
  setupSlotContext(ctx, 8, (c, _s, h) => {
    drawChiRho(c, h, h, 8.0);
  });

  // Slot 9: 8-point Byzantine star
  setupSlotContext(ctx, 9, (c, _s, h) => {
    drawEightPointStar(c, h, h, 26, 12);
  });

  // Slot 10: framed diamond with inner cross
  setupSlotContext(ctx, 10, (c, _s, h) => {
    drawDiamond(c, h, h, 25, 25, false, 7.5);
    fillCenteredRect(c, h, h, 8, 30);
    fillCenteredRect(c, h, h, 30, 8);
  });

  // Slot 11: three-bar Orthodox cross
  setupSlotContext(ctx, 11, (c, _s, h) => {
    fillCenteredRect(c, h, h, 10, 52);
    fillCenteredRect(c, h, 16, 24, 7.5);
    fillCenteredRect(c, h, 28, 42, 9);
    // Slanted suppedaneum foot bar
    c.lineWidth = 7.5;
    c.lineCap = 'square';
    c.beginPath();
    c.moveTo(h - 12, 48);
    c.lineTo(h + 12, 40);
    c.stroke();
  });

  // Slot 12: solid diamond with negative-space cross cutout
  setupSlotContext(ctx, 12, (c, _s, h) => {
    drawDiamond(c, h, h, 28, 28, true);
    c.clearRect(h - 3.5, h - 15, 7, 30);
    c.clearRect(h - 13, h - 4.5, 26, 7);
  });

  // Slot 13: heavy Byzantine cross-rosette fill
  setupSlotContext(ctx, 13, (c, _s, h) => {
    drawEightPointStar(c, h, h, 29, 18.5);
    c.clearRect(h - 4, h - 4, 8, 8);
  });

  // Slot 14: solid architectural tile with crisp negative-space Latin cross cutout
  setupSlotContext(ctx, 14, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 6, s - 6);
    c.clearRect(h - 4.25, 12, 8.5, s - 24);
    c.clearRect(16, h - 11, s - 32, 8.5);
  });

  // Slot 15: solid architectural block
  setupSlotContext(ctx, 15, (c, s, h) => {
    fillCenteredRect(c, h, h, s - 6, s - 6);
  });

  // Slots 16..19: crisp directional strokes
  drawDirectionalEdgeSlots(ctx, 9.0);

  // Slots 20..23: kinetic sacred glitch accents
  // Slot 20: patriarchal double cross
  setupSlotContext(ctx, 20, (c, _s, h) => {
    fillCenteredRect(c, h, h, 9, 50);
    fillCenteredRect(c, h, h - 12, 26, 7.5);
    fillCenteredRect(c, h, h + 1, 40, 8.5);
  });

  // Slot 21: radiant starburst
  setupSlotContext(ctx, 21, (c, _s, h) => {
    drawEightPointStar(c, h, h, 28, 8.5);
  });

  // Slot 22: bold Chi-Rho flare
  setupSlotContext(ctx, 22, (c, _s, h) => {
    drawChiRho(c, h, h, 8.5);
  });

  // Slot 23: sacred diamond reticle
  setupSlotContext(ctx, 23, (c, s, h) => {
    drawDiamond(c, h, h, 22, 22, false, 7.5);
    fillCenteredRect(c, h, h, 11, 11);
    fillCenteredRect(c, 9, 9, 7.5, 7.5);
    fillCenteredRect(c, s - 9, 9, 7.5, 7.5);
    fillCenteredRect(c, 9, s - 9, 7.5, 7.5);
    fillCenteredRect(c, s - 9, s - 9, 7.5, 7.5);
  });
}

/**
 * Generates (and caches) a procedural 24x1 (1536x64 px, 64x64 per slot)
 * crisp high-DPI white-on-transparent Canvas2D glyph atlas for any GlyphSetId.
 */
export function buildGlyphAtlas(glyphSet: GlyphSetId): HTMLCanvasElement {
  const cached = atlasCache.get(glyphSet);
  if (cached) {
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = ATLAS_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for glyph atlas generation.');
  }

  ctx.clearRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  switch (glyphSet) {
    case 'micro-ascii':
      drawMicroAsciiSet(ctx);
      break;
    case 'serif-roman':
      drawSerifRomanSet(ctx);
      break;
    case 'code-mono':
      drawCodeMonoSet(ctx);
      break;
    case 'latin-caps':
      drawLatinCapsSet(ctx);
      break;
    case 'dense-ascii':
      drawDenseAsciiSet(ctx);
      break;
    case 'marathon-tech':
      drawMarathonTechSet(ctx);
      break;
    case 'swiss-block':
      drawSwissBlockSet(ctx);
      break;
    case 'sacred-micro':
      drawSacredMicroSet(ctx);
      break;
  }

  atlasCache.set(glyphSet, canvas);
  return canvas;
}
