import type { OverlayMeta } from '../types';

/**
 * Formats seconds into crisp broadcast/telemetry timecode `MM:SS.d` (e.g. `00:04.2`).
 */
export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `${mm}:${ss}.${tenths}`;
}

/**
 * Deterministic 32-bit FNV-1a hash for specimen barcode generation.
 */
function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Truncates text cleanly with an ellipsis so text never exceeds `maxWidth`.
 */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 20) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? text.slice(0, lo) + ellipsis : '';
}

/**
 * Draws a crisp rectangular plate with 1px architectural border.
 */
function drawPlate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  border: string,
  lineWidth: number
): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = lineWidth;
  ctx.strokeRect(x + lineWidth * 0.5, y + lineWidth * 0.5, w - lineWidth, h - lineWidth);
}

/**
 * Draws a deterministic industrial Code-128 style vector barcode strip.
 */
function drawSpecimenBarcode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seedText: string,
  inkColor: string,
  accentColor: string
): void {
  let state = hashString(seedText) || 0x1337beef;
  const nextBit = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967295;
  };

  // Start guard bars
  const unit = Math.max(1, w / 56);
  let cursor = x;
  const end = x + w;

  ctx.fillStyle = accentColor;
  ctx.fillRect(cursor, y, unit * 1.6, h);
  cursor += unit * 3.0;
  ctx.fillStyle = inkColor;
  ctx.fillRect(cursor, y, unit * 1.1, h);
  cursor += unit * 2.4;

  let index = 0;
  while (cursor < end - unit * 5) {
    const r = nextBit();
    const barW = r > 0.72 ? unit * 2.4 : r > 0.36 ? unit * 1.4 : unit * 0.85;
    const gapW = nextBit() > 0.55 ? unit * 1.6 : unit * 0.95;
    if (cursor + barW > end - unit * 4.5) break;
    // Accent surgical tick every 11th bar
    ctx.fillStyle = index === 11 ? accentColor : inkColor;
    ctx.fillRect(cursor, y, barW, h);
    cursor += barW + gapW;
    index++;
  }

  // End guard bars
  ctx.fillStyle = inkColor;
  ctx.fillRect(end - unit * 3.8, y, unit * 1.1, h);
  ctx.fillStyle = accentColor;
  ctx.fillRect(end - unit * 1.8, y, unit * 1.8, h);
}

/**
 * Draws crisp diagonal hazard stripes inside a clipped rectangle.
 */
function drawHazardStripes(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fg: string,
  bg: string,
  stripeWidth: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = fg;
  const span = w + h + stripeWidth * 4;
  for (let offset = -h; offset < span; offset += stripeWidth * 2) {
    ctx.beginPath();
    ctx.moveTo(x + offset, y + h);
    ctx.lineTo(x + offset + stripeWidth, y + h);
    ctx.lineTo(x + offset + stripeWidth + h, y);
    ctx.lineTo(x + offset + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Converts a 3- or 6-digit hex color string into an `rgba(...)` CSS color string.
 */
function hexToRgba(hex: string | undefined, alpha: number, fallback: [number, number, number]): string {
  let r = fallback[0];
  let g = fallback[1];
  let b = fallback[2];
  if (hex) {
    const clean = hex.replace('#', '').trim();
    const expanded =
      clean.length === 3
        ? clean
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : clean;
    if (/^[0-9a-fA-F]{6}$/.test(expanded)) {
      const num = Number.parseInt(expanded, 16);
      r = (num >> 16) & 255;
      g = (num >> 8) & 255;
      b = num & 255;
    }
  }
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/**
 * Renders the Bungie Marathon Graphic Realism pure Canvas2D vector telemetry overlay.
 * Scales cleanly from 720p to 4K, adapts dynamically to all 6 dark & 6 light palettes,
 * and uses zero DOM / html2canvas operations.
 */
export function drawGraphicRealismOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meta: OverlayMeta
): void {
  ctx.save();

  const minDim = Math.min(w, h);
  const s = Math.max(0.68, minDim / 1080);
  const isLight = Boolean(meta.isLight);
  const modeLabel = isLight ? 'LIGHT' : 'DARK';

  const margin = Math.round(28 * s);
  const innerPad = Math.round(14 * s);
  const strokeThin = Math.max(1, Math.round(1 * s));
  const strokeMark = Math.max(1.5, 1.8 * s);
  const cornerArm = Math.round(22 * s);

  const ink = meta.inkHex || (isLight ? '#0E1012' : '#EBEAE4');
  const accent = meta.accentHex || (isLight ? '#1E4BFF' : '#C0FE04');
  const bgFallback: [number, number, number] = isLight ? [242, 241, 236] : [9, 10, 12];
  const inkFallback: [number, number, number] = isLight ? [14, 16, 18] : [235, 234, 228];
  const plateFill = hexToRgba(meta.bgHex, isLight ? 0.91 : 0.87, bgFallback);
  const borderSubtle = hexToRgba(meta.inkHex, isLight ? 0.22 : 0.2, inkFallback);
  const borderHairline = hexToRgba(meta.inkHex, isLight ? 0.12 : 0.1, inkFallback);
  const inkMuted = hexToRgba(meta.inkHex, isLight ? 0.68 : 0.66, inkFallback);
  const recRed = '#FF3B1D';

  const displayFont = '"Space Grotesk", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace';

  // 1. Subtle architectural outer hairline perimeter + midpoint registration ticks
  ctx.strokeStyle = borderHairline;
  ctx.lineWidth = strokeThin;
  ctx.strokeRect(
    margin + strokeThin * 0.5,
    margin + strokeThin * 0.5,
    w - margin * 2 - strokeThin,
    h - margin * 2 - strokeThin
  );

  // Midpoint calibration ticks on all 4 edges
  const tickLen = Math.round(8 * s);
  ctx.strokeStyle = borderSubtle;
  ctx.lineWidth = strokeThin;
  ctx.beginPath();
  // Top & bottom center ticks
  ctx.moveTo(w * 0.5, margin);
  ctx.lineTo(w * 0.5, margin + tickLen);
  ctx.moveTo(w * 0.5, h - margin);
  ctx.lineTo(w * 0.5, h - margin - tickLen);
  // Left & right center ticks
  ctx.moveTo(margin, h * 0.5);
  ctx.lineTo(margin + tickLen, h * 0.5);
  ctx.moveTo(w - margin, h * 0.5);
  ctx.lineTo(w - margin - tickLen, h * 0.5);
  // Quarter hairline edge ruler ticks along left/right
  const quarterOff = Math.round(4 * s);
  for (const frac of [0.25, 0.75]) {
    ctx.moveTo(margin, h * frac);
    ctx.lineTo(margin + quarterOff, h * frac);
    ctx.moveTo(w - margin, h * frac);
    ctx.lineTo(w - margin - quarterOff, h * frac);
  }
  ctx.stroke();

  // 2. Corner registration crop marks (⌜ ⌝ ⌞ ⌟)
  ctx.strokeStyle = accent;
  ctx.lineWidth = strokeMark;
  ctx.lineCap = 'square';
  ctx.beginPath();
  // Top-left ⌜
  ctx.moveTo(margin, margin + cornerArm);
  ctx.lineTo(margin, margin);
  ctx.lineTo(margin + cornerArm, margin);
  // Top-right ⌝
  ctx.moveTo(w - margin - cornerArm, margin);
  ctx.lineTo(w - margin, margin);
  ctx.lineTo(w - margin, margin + cornerArm);
  // Bottom-left ⌞
  ctx.moveTo(margin, h - margin - cornerArm);
  ctx.lineTo(margin, h - margin);
  ctx.lineTo(margin + cornerArm, h - margin);
  // Bottom-right ⌟
  ctx.moveTo(w - margin - cornerArm, h - margin);
  ctx.lineTo(w - margin, h - margin);
  ctx.lineTo(w - margin, h - margin - cornerArm);
  ctx.stroke();

  const insetX = margin + innerPad;
  const insetY = margin + innerPad;
  const usableW = w - insetX * 2;

  // 3. Top-left: CHRIST IS ASCii wordmark + [WEBGPU // WGSL] or [WEBGL2] spec pill
  const topBarH = Math.round(34 * s);
  const wordSize = Math.round(16 * s);
  const pillFontSize = Math.round(10.5 * s);
  const padX = Math.round(12 * s);
  const accentStripW = Math.max(3, Math.round(3.5 * s));

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  ctx.font = `700 ${wordSize}px ${displayFont}`;
  const brandPrefix = 'CHRIST IS ASC';
  const brandSuffix = 'ii';
  const prefixW = ctx.measureText(brandPrefix).width;
  const suffixW = ctx.measureText(brandSuffix).width;
  const wordmarkW = prefixW + suffixW;

  const backendText = meta.backend === 'webgpu' ? '[WEBGPU // WGSL]' : '[WEBGL2]';
  ctx.font = `600 ${pillFontSize}px ${monoFont}`;
  const backendTextW = ctx.measureText(backendText).width;

  const gapBetween = Math.round(12 * s);
  const topLeftW = accentStripW + padX + wordmarkW + gapBetween + backendTextW + padX;
  const topLeftX = insetX;
  const topLeftY = insetY;

  drawPlate(ctx, topLeftX, topLeftY, topLeftW, topBarH, plateFill, borderSubtle, strokeThin);
  ctx.fillStyle = accent;
  ctx.fillRect(topLeftX, topLeftY, accentStripW, topBarH);

  // Wordmark text
  const textMidY = topLeftY + topBarH * 0.5 + 0.5 * s;
  ctx.font = `700 ${wordSize}px ${displayFont}`;
  ctx.fillStyle = ink;
  ctx.fillText(brandPrefix, topLeftX + accentStripW + padX, textMidY);
  ctx.fillStyle = accent;
  ctx.fillText(brandSuffix, topLeftX + accentStripW + padX + prefixW, textMidY);

  // Vertical divider between wordmark and backend pill
  const divX = topLeftX + accentStripW + padX + wordmarkW + gapBetween * 0.5;
  ctx.strokeStyle = borderSubtle;
  ctx.lineWidth = strokeThin;
  ctx.beginPath();
  ctx.moveTo(divX, topLeftY + 6 * s);
  ctx.lineTo(divX, topLeftY + topBarH - 6 * s);
  ctx.stroke();

  // Backend spec label
  ctx.font = `600 ${pillFontSize}px ${monoFont}`;
  ctx.fillStyle = meta.backend === 'webgpu' ? accent : isLight ? '#B45309' : '#F59E0B';
  ctx.fillText(backendText, topLeftX + accentStripW + padX + wordmarkW + gapBetween, textMidY);

  // 4. Top-right: If recording -> hazard-accent `● REC 00:04.2`; else palette + dither + force spec codes
  const maxTopRightW = Math.max(120 * s, usableW - topLeftW - Math.round(14 * s));

  if (meta.isRecording) {
    const recLabel = `REC ${formatTimecode(meta.recordingTimeSec ?? 0)}`;
    const hazardW = Math.round(14 * s);
    const dotR = Math.max(3, 3.8 * s);
    ctx.font = `600 ${Math.round(11.5 * s)}px ${monoFont}`;
    const recTextW = ctx.measureText(recLabel).width;
    const recPlateW = hazardW + padX + dotR * 2 + Math.round(8 * s) + recTextW + padX;
    const recPlateX = w - insetX - recPlateW;
    const recPlateY = insetY;

    drawPlate(ctx, recPlateX, recPlateY, recPlateW, topBarH, plateFill, recRed, Math.max(1.2, 1.4 * s));
    drawHazardStripes(
      ctx,
      recPlateX + strokeThin,
      recPlateY + strokeThin,
      hazardW,
      topBarH - strokeThin * 2,
      recRed,
      isLight ? '#0E1012' : '#090A0C',
      Math.max(3, 4 * s)
    );

    // Solid broadcast red dot
    const dotCx = recPlateX + hazardW + padX + dotR;
    const dotCy = recPlateY + topBarH * 0.5;
    ctx.fillStyle = recRed;
    ctx.beginPath();
    ctx.arc(dotCx, dotCy, dotR, 0, Math.PI * 2);
    ctx.fill();

    // REC timecode text
    ctx.fillStyle = ink;
    ctx.fillText(recLabel, dotCx + dotR + Math.round(8 * s), textMidY);
  } else {
    const paletteLabel = meta.paletteName.toUpperCase().includes(modeLabel)
      ? meta.paletteName
      : `${meta.paletteName} · ${modeLabel}`;
    const specRaw = `${paletteLabel}  /  ${meta.ditherLabel}  /  ${meta.forceLabel}`.toUpperCase();
    ctx.font = `500 ${pillFontSize}px ${monoFont}`;
    const specFitted = fitText(ctx, specRaw, maxTopRightW - padX * 2);
    if (specFitted) {
      const specTextW = ctx.measureText(specFitted).width;
      const specW = specTextW + padX * 2;
      const specX = w - insetX - specW;
      const specY = insetY;

      drawPlate(ctx, specX, specY, specW, topBarH, plateFill, borderSubtle, strokeThin);
      ctx.fillStyle = inkMuted;
      ctx.fillText(specFitted, specX + padX, textMidY);
    }
  }

  // 5. Bottom-right: Vector barcode strip + cell count telemetry
  const barcodeW = Math.round(122 * s);
  const barcodeH = Math.round(18 * s);
  const brFontSize = Math.round(10 * s);
  const cellText = `CELLS ${meta.cellCount.toLocaleString('en-US')}`;
  const resText = `${w}×${h}`;

  ctx.font = `500 ${brFontSize}px ${monoFont}`;
  const telemetryLine = `${cellText} · ${resText}`;
  const telemetryW = ctx.measureText(telemetryLine).width;
  const brContentW = Math.max(barcodeW, telemetryW);
  const brPlateW = brContentW + padX * 2;
  const brPlateH = Math.round(48 * s);
  const brPlateX = w - insetX - brPlateW;
  const brPlateY = h - insetY - brPlateH;

  drawPlate(ctx, brPlateX, brPlateY, brPlateW, brPlateH, plateFill, borderSubtle, strokeThin);

  // Barcode aligned right inside bottom-right plate
  drawSpecimenBarcode(
    ctx,
    brPlateX + brPlateW - padX - barcodeW,
    brPlateY + Math.round(8 * s),
    barcodeW,
    barcodeH,
    `${meta.code}|${meta.title}|${meta.paletteName}|${modeLabel}`,
    ink,
    accent
  );

  // Telemetry line beneath barcode
  ctx.font = `500 ${brFontSize}px ${monoFont}`;
  ctx.fillStyle = inkMuted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(telemetryLine, brPlateX + brPlateW - padX, brPlateY + brPlateH - Math.round(6 * s));

  // 6. Bottom-left: Museum specimen placard + attribution credit line
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const hasAttribution = Boolean(meta.attribution && meta.attribution.trim().length > 0);
  const blPlateH = hasAttribution ? Math.round(52 * s) : Math.round(36 * s);
  const maxBlPlateW = Math.max(180 * s, usableW - brPlateW - Math.round(14 * s));

  const codeTag = (meta.code || 'CIA-00').toUpperCase();
  const artistClean = (meta.artist || 'UNKNOWN').toUpperCase();
  const titleClean = (meta.title || 'UNTITLED').toUpperCase();
  const yearPart = meta.year ? ` (${meta.year})` : '';
  const specimenHeadline = `${codeTag} · ${artistClean} — ${titleClean}${yearPart}`;

  const headlineFontSize = Math.round(11.5 * s);
  const attrFontSize = Math.round(9.5 * s);

  ctx.font = `600 ${headlineFontSize}px ${monoFont}`;
  const headlineFitted = fitText(ctx, specimenHeadline, maxBlPlateW - padX * 2 - accentStripW);
  const headlineW = ctx.measureText(headlineFitted).width;

  let attrFitted = '';
  let attrW = 0;
  if (hasAttribution && meta.attribution) {
    ctx.font = `400 ${attrFontSize}px ${monoFont}`;
    attrFitted = fitText(ctx, meta.attribution.trim(), maxBlPlateW - padX * 2 - accentStripW);
    attrW = ctx.measureText(attrFitted).width;
  }

  const blPlateW = Math.min(maxBlPlateW, accentStripW + padX + Math.max(headlineW, attrW) + padX);
  const blPlateX = insetX;
  const blPlateY = h - insetY - blPlateH;

  drawPlate(ctx, blPlateX, blPlateY, blPlateW, blPlateH, plateFill, borderSubtle, strokeThin);
  ctx.fillStyle = accent;
  ctx.fillRect(blPlateX, blPlateY, accentStripW, blPlateH);

  const blTextX = blPlateX + accentStripW + padX;
  if (hasAttribution && attrFitted) {
    ctx.font = `600 ${headlineFontSize}px ${monoFont}`;
    ctx.fillStyle = ink;
    ctx.fillText(headlineFitted, blTextX, blPlateY + Math.round(18 * s));

    ctx.font = `400 ${attrFontSize}px ${monoFont}`;
    ctx.fillStyle = inkMuted;
    ctx.fillText(attrFitted, blTextX, blPlateY + Math.round(36 * s));
  } else {
    ctx.font = `600 ${headlineFontSize}px ${monoFont}`;
    ctx.fillStyle = ink;
    ctx.fillText(headlineFitted, blTextX, blPlateY + blPlateH * 0.5 + 0.5 * s);
  }

  ctx.restore();
}
