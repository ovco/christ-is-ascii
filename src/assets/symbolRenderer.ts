import type { ProceduralSymbolId } from '../types';

const BG_OBSIDIAN = '#050507';
const thumbCache = new Map<string, string>();

/**
 * Draws a sculpted radial ambient glow and optional etched sunburst rays
 * onto an obsidian background so WebGPU ordered dithering and micrographic
 * ASCII ramps catch rich midtone transitions instead of flat 1-bit shapes.
 */
function drawSacredBackdrop(
  ctx: CanvasRenderingContext2D,
  s: number,
  options: {
    coreColor?: string;
    midColor?: string;
    outerColor?: string;
    glowRadius?: number;
    rayCount?: number;
    rayInner?: number;
    rayOuter?: number;
    rayAlpha?: number;
    centerYOffset?: number;
  } = {},
): void {
  const cx = s * 0.5;
  const cy = s * (0.5 + (options.centerYOffset ?? 0));
  const r = s * (options.glowRadius ?? 0.46);

  ctx.fillStyle = BG_OBSIDIAN;
  ctx.fillRect(0, 0, s, s);

  // Soft sculptural radial nimbus
  const bgGrad = ctx.createRadialGradient(cx, cy, s * 0.02, cx, cy, r);
  bgGrad.addColorStop(0, options.coreColor ?? 'rgba(255, 250, 238, 0.34)');
  bgGrad.addColorStop(0.32, options.midColor ?? 'rgba(170, 178, 196, 0.16)');
  bgGrad.addColorStop(0.72, options.outerColor ?? 'rgba(54, 60, 74, 0.06)');
  bgGrad.addColorStop(1, 'rgba(5, 5, 7, 0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, s, s);

  // Fine etched liturgical sunburst rays
  const rayCount = options.rayCount ?? 0;
  if (rayCount > 0) {
    const inner = s * (options.rayInner ?? 0.08);
    const outer = s * (options.rayOuter ?? 0.46);
    const baseAlpha = options.rayAlpha ?? 0.24;

    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < rayCount; i++) {
      const angle = (i / rayCount) * Math.PI * 2;
      const isMajor = i % 2 === 0;
      const isCardinal = i % (rayCount / 4) === 0;
      const rayLen = outer * (isCardinal ? 1.04 : isMajor ? 0.96 : 0.78);
      const halfSpread = isMajor ? 0.011 : 0.0055;

      const grad = ctx.createLinearGradient(
        Math.cos(angle) * inner,
        Math.sin(angle) * inner,
        Math.cos(angle) * rayLen,
        Math.sin(angle) * rayLen,
      );
      grad.addColorStop(0, `rgba(255, 248, 232, ${baseAlpha * (isMajor ? 1.0 : 0.65)})`);
      grad.addColorStop(0.55, `rgba(210, 214, 224, ${baseAlpha * 0.38})`);
      grad.addColorStop(1, 'rgba(5, 5, 7, 0)');

      ctx.beginPath();
      ctx.moveTo(Math.cos(angle - halfSpread) * inner, Math.sin(angle - halfSpread) * inner);
      ctx.lineTo(Math.cos(angle) * rayLen, Math.sin(angle) * rayLen);
      ctx.lineTo(Math.cos(angle + halfSpread) * inner, Math.sin(angle + halfSpread) * inner);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Draws subtle Graphic Realism corner registration ticks for architectural framing.
 */
function drawCornerTicks(ctx: CanvasRenderingContext2D, s: number, alpha = 0.24): void {
  const m = s * 0.055;
  const len = s * 0.032;
  ctx.save();
  ctx.strokeStyle = `rgba(224, 228, 236, ${alpha})`;
  ctx.lineWidth = Math.max(1, s * 0.0018);

  const corners: [number, number, number, number][] = [
    [m, m, 1, 1],
    [s - m, m, -1, 1],
    [m, s - m, 1, -1],
    [s - m, s - m, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + dx * len, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * len);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Helper to draw a chiseled 4-facet beveled rectangle centered at (cx, cy).
 * Top & left facets catch directional upper-left key light; bottom & right facets shade cleanly.
 */
function drawBeveledBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ridgeInset: number,
  palette: {
    light: string;
    midLight: string;
    midDark: string;
    dark: string;
    ridge: string;
  },
): void {
  const inset = Math.min(ridgeInset, w * 0.45, h * 0.45);
  const ix0 = x + inset;
  const iy0 = y + inset;
  const ix1 = x + w - inset;
  const iy1 = y + h - inset;

  // Top facet (brightest)
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(ix1, iy0);
  ctx.lineTo(ix0, iy0);
  ctx.closePath();
  ctx.fillStyle = palette.light;
  ctx.fill();

  // Left facet (bright mid-light)
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ix0, iy0);
  ctx.lineTo(ix0, iy1);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fillStyle = palette.midLight;
  ctx.fill();

  // Right facet (shaded mid-dark)
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(ix1, iy1);
  ctx.lineTo(ix1, iy0);
  ctx.closePath();
  ctx.fillStyle = palette.midDark;
  ctx.fill();

  // Bottom facet (deepest shadow)
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(ix0, iy1);
  ctx.lineTo(ix1, iy1);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fillStyle = palette.dark;
  ctx.fill();

  // Center table / ridge plateau with subtle gradient
  const grad = ctx.createLinearGradient(ix0, iy0, ix1, iy1);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.55, palette.ridge);
  grad.addColorStop(1, palette.midDark);
  ctx.fillStyle = grad;
  ctx.fillRect(ix0, iy0, Math.max(0.5, ix1 - ix0), Math.max(0.5, iy1 - iy0));

  // Crisp highlight hairline along upper-left edge
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = Math.max(0.8, inset * 0.14);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
}

/**
 * Draws carved classical vector Greek Alpha (Α) centered at (cx, cy).
 */
function drawVectorAlpha(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number): void {
  const w = h * 0.84;
  const sw = h * 0.125;
  const halfH = h * 0.5;
  const halfW = w * 0.5;
  const serif = sw * 0.85;

  ctx.save();
  ctx.translate(cx, cy);

  // Soft outer glow
  ctx.shadowColor = 'rgba(255, 244, 214, 0.5)';
  ctx.shadowBlur = h * 0.22;

  const grad = ctx.createLinearGradient(-halfW, -halfH, halfW, halfH);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.5, '#E4DFD2');
  grad.addColorStop(1, '#8C909B');
  ctx.fillStyle = grad;

  // Left leg (slightly slimmer classical proportion)
  ctx.beginPath();
  ctx.moveTo(-sw * 0.35, -halfH);
  ctx.lineTo(sw * 0.2, -halfH);
  ctx.lineTo(-halfW + sw * 0.85, halfH);
  ctx.lineTo(-halfW, halfH);
  ctx.closePath();
  ctx.fill();

  // Right leg (stronger classical downstroke)
  ctx.beginPath();
  ctx.moveTo(-sw * 0.25, -halfH);
  ctx.lineTo(sw * 0.48, -halfH);
  ctx.lineTo(halfW, halfH);
  ctx.lineTo(halfW - sw * 1.15, halfH);
  ctx.closePath();
  ctx.fill();

  // Crossbar
  const barY = halfH * 0.24;
  ctx.fillRect(-halfW * 0.56, barY, w * 0.56, sw * 0.72);

  // Base serifs
  ctx.fillRect(-halfW - serif * 0.65, halfH - sw * 0.55, sw * 1.9, sw * 0.55);
  ctx.fillRect(halfW - sw * 1.45, halfH - sw * 0.55, sw * 2.1, sw * 0.55);

  ctx.restore();
}

/**
 * Draws carved classical vector Greek Omega (Ω) centered at (cx, cy).
 */
function drawVectorOmega(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number): void {
  const r = h * 0.43;
  const sw = h * 0.13;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(255, 244, 214, 0.5)';
  ctx.shadowBlur = h * 0.22;

  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.5, '#E4DFD2');
  grad.addColorStop(1, '#8C909B');

  // Horseshoe arch (open at bottom)
  ctx.strokeStyle = grad;
  ctx.lineWidth = sw;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(0, -h * 0.05, r, Math.PI * 0.68, Math.PI * 2.32, false);
  ctx.stroke();

  // Sculpted inner highlight arc
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = sw * 0.22;
  ctx.beginPath();
  ctx.arc(0, -h * 0.05, r - sw * 0.22, Math.PI * 0.85, Math.PI * 1.85, false);
  ctx.stroke();

  // Left & right pedestal feet with upward serif spurs
  const footY = h * 0.44;
  const footH = sw * 0.82;
  ctx.fillStyle = grad;

  // Left foot
  ctx.beginPath();
  ctx.moveTo(-r * 0.96, footY);
  ctx.lineTo(-r * 0.22, footY);
  ctx.lineTo(-r * 0.22, footY - footH);
  ctx.lineTo(-r * 0.82, footY - footH);
  ctx.lineTo(-r * 0.96, footY - footH * 1.75);
  ctx.closePath();
  ctx.fill();

  // Right foot
  ctx.beginPath();
  ctx.moveTo(r * 0.96, footY);
  ctx.lineTo(r * 0.22, footY);
  ctx.lineTo(r * 0.22, footY - footH);
  ctx.lineTo(r * 0.82, footY - footH);
  ctx.lineTo(r * 0.96, footY - footH * 1.75);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/**
 * 1. CHI-RHO LABARUM (☧ + Α Ω)
 * Monumental interlocked flared-serif Chi-Rho flanked by Greek Alpha & Omega
 * inside a precision double-ring astrolabe/compass reticle with etched nimbus rays.
 */
function drawChiRho(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 248, 232, 0.36)',
    midColor: 'rgba(182, 188, 206, 0.16)',
    outerColor: 'rgba(52, 58, 72, 0.06)',
    glowRadius: 0.48,
    rayCount: 72,
    rayInner: 0.06,
    rayOuter: 0.44,
    rayAlpha: 0.24,
  });
  drawCornerTicks(ctx, s, 0.26);

  ctx.save();
  ctx.translate(cx, cy);

  // Double-ring tactical astrolabe / compass reticle
  const outerR = s * 0.425;
  const innerR = s * 0.392;
  const guideR = s * 0.305;

  // Outer sculpted ring
  const ringGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
  ringGrad.addColorStop(0, 'rgba(255, 252, 244, 0.92)');
  ringGrad.addColorStop(0.5, 'rgba(185, 190, 202, 0.72)');
  ringGrad.addColorStop(1, 'rgba(92, 98, 114, 0.65)');

  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = s * 0.009;
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(215, 220, 232, 0.55)';
  ctx.lineWidth = s * 0.0032;
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // Inner subtle dashed construction circle
  ctx.save();
  ctx.setLineDash([s * 0.008, s * 0.012]);
  ctx.strokeStyle = 'rgba(200, 206, 222, 0.26)';
  ctx.lineWidth = s * 0.0022;
  ctx.beginPath();
  ctx.arc(0, 0, guideR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 72 precision compass degree ticks
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const isCardinal = i % 18 === 0;
    const isMajor = i % 6 === 0;
    const r0 = isCardinal ? innerR - s * 0.018 : isMajor ? innerR : innerR + s * 0.01;
    const r1 = isCardinal ? outerR + s * 0.022 : outerR;
    ctx.strokeStyle = isCardinal
      ? 'rgba(255, 255, 255, 0.92)'
      : isMajor
        ? 'rgba(225, 230, 240, 0.68)'
        : 'rgba(175, 182, 198, 0.38)';
    ctx.lineWidth = isCardinal ? s * 0.0045 : isMajor ? s * 0.0028 : s * 0.0015;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }

  // Helper to draw a flared-serif chiseled stroke between two points (two beveled halves)
  const drawFlaredBevelArm = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    midHalfW: number,
    endHalfW: number,
    endSerifLen: number,
  ) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    const p1 = (t: number, offset: number): [number, number] => [
      x1 + ux * t + nx * offset,
      y1 + uy * t + ny * offset,
    ];

    const s0 = endSerifLen;
    const s1 = len - endSerifLen;

    // Lit side facet (+n)
    ctx.beginPath();
    ctx.moveTo(...p1(0, 0));
    ctx.lineTo(...p1(0, endHalfW));
    ctx.quadraticCurveTo(...p1(s0, midHalfW), ...p1(len * 0.5, midHalfW));
    ctx.quadraticCurveTo(...p1(s1, midHalfW), ...p1(len, endHalfW));
    ctx.lineTo(...p1(len, 0));
    ctx.closePath();
    const lightGrad = ctx.createLinearGradient(x1, y1, x2, y2);
    lightGrad.addColorStop(0, '#FFFFFF');
    lightGrad.addColorStop(0.5, '#EAE6DA');
    lightGrad.addColorStop(1, '#C9C6BC');
    ctx.fillStyle = lightGrad;
    ctx.fill();

    // Shaded side facet (-n)
    ctx.beginPath();
    ctx.moveTo(...p1(0, 0));
    ctx.lineTo(...p1(0, -endHalfW));
    ctx.quadraticCurveTo(...p1(s0, -midHalfW), ...p1(len * 0.5, -midHalfW));
    ctx.quadraticCurveTo(...p1(s1, -midHalfW), ...p1(len, -endHalfW));
    ctx.lineTo(...p1(len, 0));
    ctx.closePath();
    const darkGrad = ctx.createLinearGradient(x1, y1, x2, y2);
    darkGrad.addColorStop(0, '#B8BCC6');
    darkGrad.addColorStop(0.5, '#787E8C');
    darkGrad.addColorStop(1, '#4C515E');
    ctx.fillStyle = darkGrad;
    ctx.fill();

    // Crisp central ridge highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(1, s * 0.0022);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  // Sculptural ambient shadow beneath the Chi-Rho monogram
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = s * 0.03;

  // CHI (Χ): two monumental flared diagonals crossing at center (0, s*0.03)
  const chiCenterY = s * 0.03;
  const chiDx = s * 0.195;
  const chiDy = s * 0.215;

  drawFlaredBevelArm(
    -chiDx,
    chiCenterY - chiDy,
    chiDx,
    chiCenterY + chiDy,
    s * 0.023,
    s * 0.044,
    s * 0.06,
  );
  drawFlaredBevelArm(
    chiDx,
    chiCenterY - chiDy,
    -chiDx,
    chiCenterY + chiDy,
    s * 0.023,
    s * 0.044,
    s * 0.06,
  );

  // RHO (Ρ) Loop: sculpted curved bowl rising from top of vertical stem
  const stemTopY = -s * 0.345;
  const stemBotY = s * 0.355;
  const bowlCenterY = -s * 0.228;
  const bowlRx = s * 0.128;
  const bowlRy = s * 0.116;

  // Outer bowl path (filled with metallic radial bevel, then inner counter punched cleanly)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, stemTopY);
  ctx.bezierCurveTo(
    bowlRx * 1.48,
    stemTopY - s * 0.006,
    bowlRx * 1.52,
    bowlCenterY + bowlRy * 1.05,
    0,
    bowlCenterY + bowlRy,
  );
  ctx.lineTo(0, bowlCenterY + bowlRy * 0.56);
  ctx.bezierCurveTo(
    bowlRx * 0.92,
    bowlCenterY + bowlRy * 0.62,
    bowlRx * 0.9,
    stemTopY + s * 0.048,
    0,
    stemTopY + s * 0.052,
  );
  ctx.closePath();

  const bowlGrad = ctx.createLinearGradient(0, stemTopY, bowlRx * 1.2, bowlCenterY + bowlRy);
  bowlGrad.addColorStop(0, '#FFFFFF');
  bowlGrad.addColorStop(0.38, '#E6E2D6');
  bowlGrad.addColorStop(0.72, '#999FA9');
  bowlGrad.addColorStop(1, '#585E6C');
  ctx.fillStyle = bowlGrad;
  ctx.fill();

  // Bright inner rim highlight on Rho loop
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = s * 0.003;
  ctx.stroke();
  ctx.restore();

  // RHO (Ρ) Vertical Staff (drawn on top with flared pedestal & capital)
  drawFlaredBevelArm(0, stemTopY, 0, stemBotY, s * 0.027, s * 0.052, s * 0.065);
  ctx.restore();

  // Luminous central diamond facet at the heart of the Chi-Rho
  ctx.save();
  ctx.translate(0, chiCenterY);
  const d = s * 0.032;
  ctx.beginPath();
  ctx.moveTo(0, -d);
  ctx.lineTo(d * 0.75, 0);
  ctx.lineTo(0, d);
  ctx.lineTo(-d * 0.75, 0);
  ctx.closePath();
  const jewelGrad = ctx.createRadialGradient(-d * 0.2, -d * 0.2, 0, 0, 0, d);
  jewelGrad.addColorStop(0, '#FFFFFF');
  jewelGrad.addColorStop(0.65, '#ECE7D5');
  jewelGrad.addColorStop(1, '#8E94A4');
  ctx.fillStyle = jewelGrad;
  ctx.fill();
  ctx.restore();

  // Flanked Alpha (Α) on left and Omega (Ω) on right
  drawVectorAlpha(ctx, -s * 0.245, s * 0.03, s * 0.118);
  drawVectorOmega(ctx, s * 0.245, s * 0.03, s * 0.118);

  ctx.restore();
}

/**
 * 2. JERUSALEM CROSS
 * Architectural 16×16 Cross Potent + four quadrant Greek crosslets with
 * chiseled 3D beveled luminance facets and fine hair-line registration grid ticks.
 */
function drawJerusalemCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 249, 236, 0.34)',
    midColor: 'rgba(162, 170, 188, 0.14)',
    outerColor: 'rgba(42, 46, 58, 0.05)',
    glowRadius: 0.47,
    rayCount: 48,
    rayInner: 0.05,
    rayOuter: 0.45,
    rayAlpha: 0.18,
  });
  drawCornerTicks(ctx, s, 0.34);

  // Subtle architectural 16x16 modular registration grid
  const gridSize = s * 0.76;
  const g0 = (s - gridSize) * 0.5;
  const u = gridSize / 16;

  ctx.save();
  for (let i = 0; i <= 16; i++) {
    const pos = g0 + i * u;
    const isAxis = i === 8;
    const isMajor = i % 4 === 0;
    ctx.strokeStyle = isAxis
      ? 'rgba(235, 240, 250, 0.22)'
      : isMajor
        ? 'rgba(205, 212, 228, 0.12)'
        : 'rgba(180, 188, 205, 0.055)';
    ctx.lineWidth = isAxis ? Math.max(1, s * 0.0018) : Math.max(0.75, s * 0.0011);

    ctx.beginPath();
    ctx.moveTo(pos, g0 - u * 0.35);
    ctx.lineTo(pos, g0 + gridSize + u * 0.35);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(g0 - u * 0.35, pos);
    ctx.lineTo(g0 + gridSize + u * 0.35, pos);
    ctx.stroke();
  }

  // Fine perimeter ruler ticks
  ctx.strokeStyle = 'rgba(225, 230, 242, 0.34)';
  ctx.lineWidth = Math.max(1, s * 0.0016);
  for (let i = 0; i <= 16; i++) {
    const pos = g0 + i * u;
    const tick = i % 4 === 0 ? u * 0.38 : u * 0.18;
    ctx.beginPath();
    ctx.moveTo(pos, g0 - tick);
    ctx.lineTo(pos, g0);
    ctx.moveTo(pos, g0 + gridSize);
    ctx.lineTo(pos, g0 + gridSize + tick);
    ctx.moveTo(g0 - tick, pos);
    ctx.lineTo(g0, pos);
    ctx.moveTo(g0 + gridSize, pos);
    ctx.lineTo(g0 + gridSize + tick, pos);
    ctx.stroke();
  }
  ctx.restore();

  const stoneBevel = {
    light: '#FFFFFF',
    midLight: '#DDDAD0',
    midDark: '#7C8290',
    dark: '#404552',
    ridge: '#F3EFE4',
  };

  const crossletBevel = {
    light: '#FAF7EE',
    midLight: '#CFCBC0',
    midDark: '#6B7180',
    dark: '#383D4A',
    ridge: '#E5E0D2',
  };

  // Drop shadow behind main Cross Potent
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = s * 0.028;

  // Main Cross Potent stems (width = 2.4u, span = 14u)
  const stemW = u * 2.35;
  const span = u * 13.6;
  const capW = u * 6.2;
  const capT = u * 1.9;

  // Vertical & horizontal shafts
  drawBeveledBar(ctx, cx - stemW * 0.5, cy - span * 0.5, stemW, span, u * 0.55, stoneBevel);
  drawBeveledBar(ctx, cx - span * 0.5, cy - stemW * 0.5, span, stemW, u * 0.55, stoneBevel);

  // 4 Potent crutch end-caps
  // Top cap
  drawBeveledBar(ctx, cx - capW * 0.5, cy - span * 0.5, capW, capT, u * 0.45, stoneBevel);
  // Bottom cap
  drawBeveledBar(ctx, cx - capW * 0.5, cy + span * 0.5 - capT, capW, capT, u * 0.45, stoneBevel);
  // Left cap
  drawBeveledBar(ctx, cx - span * 0.5, cy - capW * 0.5, capT, capW, u * 0.45, stoneBevel);
  // Right cap
  drawBeveledBar(ctx, cx + span * 0.5 - capT, cy - capW * 0.5, capT, capW, u * 0.45, stoneBevel);

  // Central chiseled pyramidal boss (clean intersection join)
  const boss = stemW * 1.12;
  const bx = cx - boss * 0.5;
  const by = cy - boss * 0.5;
  // 4 pyramid triangles meeting at center
  const drawTri = (x1: number, y1: number, x2: number, y2: number, fill: string) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  drawTri(bx, by, bx + boss, by, '#FFFFFF');
  drawTri(bx, by, bx, by + boss, '#DAD6CA');
  drawTri(bx + boss, by, bx + boss, by + boss, '#7B8190');
  drawTri(bx, by + boss, bx + boss, by + boss, '#464B59');

  // Four quadrant Greek crosslets (each centered at ±4.45u)
  const qOff = u * 4.45;
  const cSpan = u * 3.7;
  const cThick = u * 1.12;
  const quadrants: [number, number][] = [
    [cx - qOff, cy - qOff],
    [cx + qOff, cy - qOff],
    [cx - qOff, cy + qOff],
    [cx + qOff, cy + qOff],
  ];

  for (const [qx, qy] of quadrants) {
    // Subtle halo behind each crosslet
    const qGlow = ctx.createRadialGradient(qx, qy, 0, qx, qy, u * 2.5);
    qGlow.addColorStop(0, 'rgba(255, 248, 232, 0.24)');
    qGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = qGlow;
    ctx.beginPath();
    ctx.arc(qx, qy, u * 2.5, 0, Math.PI * 2);
    ctx.fill();

    drawBeveledBar(ctx, qx - cThick * 0.5, qy - cSpan * 0.5, cThick, cSpan, u * 0.28, crossletBevel);
    drawBeveledBar(ctx, qx - cSpan * 0.5, qy - cThick * 0.5, cSpan, cThick, u * 0.28, crossletBevel);

    // Mini center pyramid on crosslet
    const mb = cThick * 0.95;
    const mx = qx - mb * 0.5;
    const my = qy - mb * 0.5;
    const qTri = (x1: number, y1: number, x2: number, y2: number, fill: string) => {
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    qTri(mx, my, mx + mb, my, '#FFFFFF');
    qTri(mx, my, mx, my + mb, '#D3CFC4');
    qTri(mx + mb, my, mx + mb, my + mb, '#6C7282');
    qTri(mx, my + mb, mx + mb, my + mb, '#3B404E');
  }

  ctx.restore();
}

/**
 * 3. SACRED HEART & CROWN OF THORNS
 * Sculptural glowing Sacred Heart encircled by a woven crown of thorns,
 * crowned by a glowing Latin Cross and rising stylized halftone flame rays.
 */
function drawSacredHeart(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const heartCy = s * 0.58;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 210, 150, 0.36)',
    midColor: 'rgba(220, 74, 48, 0.18)',
    outerColor: 'rgba(72, 16, 18, 0.08)',
    glowRadius: 0.49,
    rayCount: 64,
    rayInner: 0.07,
    rayOuter: 0.47,
    rayAlpha: 0.26,
    centerYOffset: -0.05,
  });
  drawCornerTicks(ctx, s, 0.22);

  // Rising liturgical flames from heart cleft (behind the cross)
  const drawFlameTongue = (
    baseX: number,
    baseY: number,
    tipX: number,
    tipY: number,
    width: number,
    alpha: number,
  ) => {
    const grad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
    grad.addColorStop(0, `rgba(255, 252, 240, ${alpha})`);
    grad.addColorStop(0.45, `rgba(255, 180, 76, ${alpha * 0.92})`);
    grad.addColorStop(0.82, `rgba(224, 68, 36, ${alpha * 0.72})`);
    grad.addColorStop(1, 'rgba(60, 10, 12, 0)');

    ctx.beginPath();
    ctx.moveTo(baseX - width * 0.5, baseY);
    ctx.bezierCurveTo(
      baseX - width * 0.9,
      (baseY + tipY) * 0.55,
      tipX - width * 0.35,
      tipY + (baseY - tipY) * 0.25,
      tipX,
      tipY,
    );
    ctx.bezierCurveTo(
      tipX + width * 0.4,
      tipY + (baseY - tipY) * 0.3,
      baseX + width * 0.85,
      (baseY + tipY) * 0.52,
      baseX + width * 0.5,
      baseY,
    );
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  };

  const flameBaseY = s * 0.42;
  drawFlameTongue(cx - s * 0.07, flameBaseY, cx - s * 0.14, s * 0.22, s * 0.068, 0.82);
  drawFlameTongue(cx + s * 0.07, flameBaseY, cx + s * 0.14, s * 0.21, s * 0.068, 0.82);
  drawFlameTongue(cx - s * 0.035, flameBaseY, cx - s * 0.065, s * 0.15, s * 0.075, 0.9);
  drawFlameTongue(cx + s * 0.035, flameBaseY, cx + s * 0.065, s * 0.145, s * 0.075, 0.9);
  drawFlameTongue(cx, flameBaseY + s * 0.01, cx, s * 0.11, s * 0.105, 0.96);

  // Glowing Latin Cross emerging above the flame crown
  ctx.save();
  ctx.shadowColor = 'rgba(255, 240, 200, 0.85)';
  ctx.shadowBlur = s * 0.035;
  const crossBevel = {
    light: '#FFFFFF',
    midLight: '#FFF0CE',
    midDark: '#C49A5A',
    dark: '#6D4A26',
    ridge: '#FFFDF5',
  };
  const cw = s * 0.034;
  const ch = s * 0.265;
  const crossTop = s * 0.088;
  drawBeveledBar(ctx, cx - cw * 0.5, crossTop, cw, ch, s * 0.008, crossBevel);
  drawBeveledBar(
    ctx,
    cx - s * 0.095,
    crossTop + s * 0.062,
    s * 0.19,
    cw * 0.94,
    s * 0.008,
    crossBevel,
  );
  ctx.restore();

  // Helper: symmetric sculptural Heart Path
  const buildHeartPath = (scale = 1.0) => {
    const hw = s * 0.255 * scale;
    const topY = heartCy - s * 0.155 * scale;
    const cleftY = heartCy - s * 0.115 * scale;
    const tipY = heartCy + s * 0.285 * scale;

    ctx.beginPath();
    ctx.moveTo(cx, cleftY);
    // Left upper lobe -> bottom apex
    ctx.bezierCurveTo(
      cx - hw * 0.58,
      topY - s * 0.075 * scale,
      cx - hw * 1.24,
      heartCy - s * 0.015 * scale,
      cx - hw * 0.86,
      heartCy + s * 0.115 * scale,
    );
    ctx.bezierCurveTo(
      cx - hw * 0.56,
      heartCy + s * 0.205 * scale,
      cx - hw * 0.14,
      tipY - s * 0.03 * scale,
      cx,
      tipY,
    );
    // Bottom apex -> right upper lobe
    ctx.bezierCurveTo(
      cx + hw * 0.14,
      tipY - s * 0.03 * scale,
      cx + hw * 0.56,
      heartCy + s * 0.205 * scale,
      cx + hw * 0.86,
      heartCy + s * 0.115 * scale,
    );
    ctx.bezierCurveTo(
      cx + hw * 1.24,
      heartCy - s * 0.015 * scale,
      cx + hw * 0.58,
      topY - s * 0.075 * scale,
      cx,
      cleftY,
    );
    ctx.closePath();
  };

  // Back arc of the Crown of Thorns (drawn behind heart edges)
  ctx.save();
  ctx.strokeStyle = 'rgba(84, 72, 64, 0.78)';
  ctx.lineWidth = s * 0.018;
  ctx.beginPath();
  ctx.ellipse(cx, heartCy + s * 0.01, s * 0.275, s * 0.072, -0.14, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Sculptural 3D Heart Volume
  ctx.save();
  buildHeartPath(1.0);
  ctx.shadowColor = 'rgba(255, 110, 64, 0.45)';
  ctx.shadowBlur = s * 0.04;

  // Primary directional body shading (rich crimson -> luminous warm highlight -> deep velvet shadow)
  const heartGrad = ctx.createRadialGradient(
    cx - s * 0.085,
    heartCy - s * 0.07,
    s * 0.018,
    cx + s * 0.02,
    heartCy + s * 0.06,
    s * 0.34,
  );
  heartGrad.addColorStop(0, '#FFF8EA');
  heartGrad.addColorStop(0.24, '#F5A47A');
  heartGrad.addColorStop(0.54, '#D64531');
  heartGrad.addColorStop(0.82, '#6A1618');
  heartGrad.addColorStop(1, '#26080B');
  ctx.fillStyle = heartGrad;
  ctx.fill();
  ctx.restore();

  // Secondary specular lobe highlights + right-side rim bounce light clipped inside heart
  ctx.save();
  buildHeartPath(1.0);
  ctx.clip();

  // Right lobe secondary sculpted glow
  const rightLobe = ctx.createRadialGradient(
    cx + s * 0.1,
    heartCy - s * 0.055,
    s * 0.008,
    cx + s * 0.09,
    heartCy - s * 0.03,
    s * 0.14,
  );
  rightLobe.addColorStop(0, 'rgba(255, 240, 212, 0.72)');
  rightLobe.addColorStop(0.55, 'rgba(230, 102, 68, 0.24)');
  rightLobe.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rightLobe;
  ctx.fillRect(0, 0, s, s);

  // Subtle lance wound mark emitting faint white radiance on lower right
  ctx.save();
  ctx.translate(cx + s * 0.095, heartCy + s * 0.115);
  ctx.rotate(-0.62);
  const wGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.055);
  wGlow.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
  wGlow.addColorStop(0.45, 'rgba(255, 190, 140, 0.28)');
  wGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = wGlow;
  ctx.fillRect(-s * 0.06, -s * 0.06, s * 0.12, s * 0.12);
  ctx.fillStyle = '#190507';
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.032, s * 0.006, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Ambient occlusion shadow band cast by the front crown of thorns onto the heart
  ctx.strokeStyle = 'rgba(12, 4, 6, 0.68)';
  ctx.lineWidth = s * 0.044;
  ctx.beginPath();
  ctx.ellipse(cx, heartCy + s * 0.025, s * 0.285, s * 0.075, -0.14, 0.02, Math.PI - 0.02);
  ctx.stroke();

  ctx.restore();

  // Crisp luminous rim around heart silhouette
  ctx.save();
  buildHeartPath(1.0);
  ctx.strokeStyle = 'rgba(255, 232, 200, 0.55)';
  ctx.lineWidth = s * 0.0032;
  ctx.stroke();
  ctx.restore();

  // Woven Crown of Thorns (front braided triple-strand vine + sharp specular thorns)
  ctx.save();
  ctx.translate(cx, heartCy + s * 0.012);
  ctx.rotate(-0.14);

  const rx = s * 0.282;
  const ry = s * 0.072;

  // Draw 3 braided vine strands across front arc (0..PI)
  const strandConfigs = [
    { phase: 0, amp: s * 0.014, width: s * 0.015, color: '#EAE5D8' },
    { phase: (Math.PI * 2) / 3, amp: s * 0.015, width: s * 0.013, color: '#B4B0A8' },
    { phase: (Math.PI * 4) / 3, amp: s * 0.013, width: s * 0.011, color: '#787570' },
  ];

  const steps = 64;
  for (const strand of strandConfigs) {
    // Dark outline for strong separation against glowing heart
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI;
      const x = Math.cos(t) * rx;
      const y = Math.sin(t) * ry + Math.sin(t * 7 + strand.phase) * strand.amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#120C0C';
    ctx.lineWidth = strand.width + s * 0.007;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.strokeStyle = strand.color;
    ctx.lineWidth = strand.width;
    ctx.stroke();
  }

  // Sharp radiating thorns along the crown
  const thornAngles = [0.18, 0.42, 0.72, 1.05, 1.38, 1.72, 2.04, 2.38, 2.68, 2.94];
  thornAngles.forEach((t, idx) => {
    const bx = Math.cos(t) * rx;
    const by = Math.sin(t) * ry;
    const dir = idx % 2 === 0 ? -1 : 1;
    const len = s * (0.044 + (idx % 3) * 0.008);
    const angle = (dir < 0 ? -Math.PI * 0.42 : Math.PI * 0.45) + (t - Math.PI * 0.5) * 0.45;
    const tx = bx + Math.cos(angle) * len;
    const ty = by + Math.sin(angle) * len;
    const perpX = -Math.sin(angle) * s * 0.0085;
    const perpY = Math.cos(angle) * s * 0.0085;

    ctx.beginPath();
    ctx.moveTo(bx - perpX, by - perpY);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx + perpX, by + perpY);
    ctx.closePath();

    const tGrad = ctx.createLinearGradient(bx, by, tx, ty);
    tGrad.addColorStop(0, '#5A5450');
    tGrad.addColorStop(0.55, '#DDD7CA');
    tGrad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = tGrad;
    ctx.fill();
    ctx.strokeStyle = '#140E0E';
    ctx.lineWidth = s * 0.002;
    ctx.stroke();
  });

  ctx.restore();
}

/**
 * 4. GOTHIC CATHEDRAL ROSE WINDOW
 * 12-fold rotational cathedral stained-glass mandala: dark sculpted stone tracery
 * mullions framing glowing cobalt, crimson, amber-gold, and violet petals & trefoils
 * around a luminous central Chi-Rho core.
 */
function drawRoseWindow(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 224, 150, 0.32)',
    midColor: 'rgba(64, 108, 220, 0.16)',
    outerColor: 'rgba(92, 28, 128, 0.08)',
    glowRadius: 0.49,
    rayCount: 24,
    rayInner: 0.42,
    rayOuter: 0.49,
    rayAlpha: 0.14,
  });
  drawCornerTicks(ctx, s, 0.22);

  ctx.save();
  ctx.translate(cx, cy);

  const outerR = s * 0.445;
  const rimInnerR = s * 0.405;
  const midRingR = s * 0.278;
  const coreRingR = s * 0.118;

  // Heavy outer dark carved stone surround with subtle cathedral edge highlight
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.fillStyle = '#090A0E';
  ctx.fill();

  const stoneRimGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
  stoneRimGrad.addColorStop(0, '#C8CDD8');
  stoneRimGrad.addColorStop(0.5, '#4A505E');
  stoneRimGrad.addColorStop(1, '#1A1D26');
  ctx.strokeStyle = stoneRimGrad;
  ctx.lineWidth = s * 0.012;
  ctx.stroke();

  // Jewel stained-glass palette cycling across the 12 cathedral bays
  const glassColors = [
    { core: '#FFF2C6', mid: '#F59E0B', edge: '#78350F' }, // Amber-Gold
    { core: '#D8F3FF', mid: '#2563EB', edge: '#172554' }, // Cobalt
    { core: '#FFD8DC', mid: '#E11D48', edge: '#5C0B1E' }, // Crimson
    { core: '#F3D8FF', mid: '#9333EA', edge: '#3B0764' }, // Violet
  ];

  // 12-fold cathedral bays
  const bays = 12;
  const step = (Math.PI * 2) / bays;

  for (let i = 0; i < bays; i++) {
    const a0 = i * step - Math.PI * 0.5;
    const aMid = a0 + step * 0.5;
    const paletteA = glassColors[i % glassColors.length];
    const paletteB = glassColors[(i + 2) % glassColors.length];

    // A) Inner pointed lancet petal (between coreRingR and midRingR)
    ctx.save();
    ctx.rotate(aMid);
    const pInner = coreRingR + s * 0.014;
    const pOuter = midRingR - s * 0.012;
    const halfSpread = s * 0.048;

    ctx.beginPath();
    ctx.moveTo(pInner, 0);
    ctx.quadraticCurveTo((pInner + pOuter) * 0.52, -halfSpread, pOuter, 0);
    ctx.quadraticCurveTo((pInner + pOuter) * 0.52, halfSpread, pInner, 0);
    ctx.closePath();

    const pGrad = ctx.createRadialGradient(
      (pInner + pOuter) * 0.5,
      0,
      s * 0.006,
      (pInner + pOuter) * 0.5,
      0,
      s * 0.095,
    );
    pGrad.addColorStop(0, paletteA.core);
    pGrad.addColorStop(0.55, paletteA.mid);
    pGrad.addColorStop(1, paletteA.edge);
    ctx.fillStyle = pGrad;
    ctx.fill();

    // Dark stone lead outline + inner highlight cusp
    ctx.strokeStyle = '#07080B';
    ctx.lineWidth = s * 0.008;
    ctx.stroke();

    // B) Outer Gothic pointed arch lancet bay (between midRingR and rimInnerR)
    const oInner = midRingR + s * 0.012;
    const oOuter = rimInnerR - s * 0.012;
    const wIn = Math.tan(step * 0.42) * oInner;
    const wOut = Math.tan(step * 0.42) * (oOuter - s * 0.045);

    ctx.beginPath();
    ctx.moveTo(oInner, -wIn);
    ctx.lineTo(oOuter - s * 0.048, -wOut);
    ctx.quadraticCurveTo(oOuter - s * 0.012, -wOut * 0.42, oOuter, 0);
    ctx.quadraticCurveTo(oOuter - s * 0.012, wOut * 0.42, oOuter - s * 0.048, wOut);
    ctx.lineTo(oInner, wIn);
    ctx.closePath();

    const oGrad = ctx.createRadialGradient(
      (oInner + oOuter) * 0.5,
      0,
      s * 0.01,
      (oInner + oOuter) * 0.5,
      0,
      s * 0.105,
    );
    oGrad.addColorStop(0, paletteB.core);
    oGrad.addColorStop(0.52, paletteB.mid);
    oGrad.addColorStop(1, paletteB.edge);
    ctx.fillStyle = oGrad;
    ctx.fill();

    ctx.strokeStyle = '#07080B';
    ctx.lineWidth = s * 0.009;
    ctx.stroke();

    // C) Luminous circular trefoil / oculus medallion near the arch crown
    const oculusR = s * 0.032;
    const oculusX = (oInner + oOuter) * 0.56;
    ctx.beginPath();
    ctx.arc(oculusX, 0, oculusR, 0, Math.PI * 2);
    const ocGrad = ctx.createRadialGradient(oculusX, 0, 0, oculusX, 0, oculusR);
    ocGrad.addColorStop(0, '#FFFFFF');
    ocGrad.addColorStop(0.52, paletteA.core);
    ocGrad.addColorStop(0.85, paletteA.mid);
    ocGrad.addColorStop(1, '#12131A');
    ctx.fillStyle = ocGrad;
    ctx.fill();
    ctx.strokeStyle = '#08090D';
    ctx.lineWidth = s * 0.0065;
    ctx.stroke();

    // D) Outer perimeter trefoil pearl jewel between bays
    ctx.restore();

    // Spandrel rosette pearl aligned on bay divider a0
    ctx.save();
    ctx.rotate(a0);
    const pearlR = s * 0.022;
    const pearlX = rimInnerR - s * 0.022;
    ctx.beginPath();
    ctx.arc(pearlX, 0, pearlR, 0, Math.PI * 2);
    const prGrad = ctx.createRadialGradient(pearlX, 0, 0, pearlX, 0, pearlR);
    prGrad.addColorStop(0, '#FFFFFF');
    prGrad.addColorStop(0.6, glassColors[(i + 1) % glassColors.length].mid);
    prGrad.addColorStop(1, '#090A0E');
    ctx.fillStyle = prGrad;
    ctx.fill();
    ctx.strokeStyle = '#08090D';
    ctx.lineWidth = s * 0.0055;
    ctx.stroke();
    ctx.restore();
  }

  // Sculpted stone structural rings (midRingR and rimInnerR) with beveled highlights
  const drawStoneRing = (radius: number, thickness: number) => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#090A0E';
    ctx.lineWidth = thickness;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, radius - thickness * 0.16, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(220, 226, 238, 0.55)';
    ctx.lineWidth = Math.max(1, thickness * 0.16);
    ctx.stroke();
  };

  drawStoneRing(rimInnerR, s * 0.017);
  drawStoneRing(midRingR, s * 0.015);

  // 12 radial sculpted Gothic stone mullions with highlight edges
  for (let i = 0; i < bays; i++) {
    const a = i * step - Math.PI * 0.5;
    const x0 = Math.cos(a) * coreRingR;
    const y0 = Math.sin(a) * coreRingR;
    const x1 = Math.cos(a) * rimInnerR;
    const y1 = Math.sin(a) * rimInnerR;

    ctx.strokeStyle = '#08090D';
    ctx.lineWidth = s * 0.013;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(225, 230, 240, 0.52)';
    ctx.lineWidth = s * 0.0022;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Central luminous Chi-Rho golden medallion core
  ctx.beginPath();
  ctx.arc(0, 0, coreRingR, 0, Math.PI * 2);
  const coreGrad = ctx.createRadialGradient(-coreRingR * 0.2, -coreRingR * 0.2, 0, 0, 0, coreRingR);
  coreGrad.addColorStop(0, '#FFFFFF');
  coreGrad.addColorStop(0.42, '#FFE8A3');
  coreGrad.addColorStop(0.78, '#D9822B');
  coreGrad.addColorStop(1, '#3B1E08');
  ctx.fillStyle = coreGrad;
  ctx.fill();
  drawStoneRing(coreRingR, s * 0.014);

  // Crisp dark-leaded mini Chi-Rho inside the glowing golden core
  const cr = coreRingR * 0.62;
  ctx.strokeStyle = '#090A0E';
  ctx.lineWidth = s * 0.013;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -cr);
  ctx.lineTo(0, cr);
  ctx.moveTo(-cr * 0.72, -cr * 0.5);
  ctx.lineTo(cr * 0.72, cr * 0.65);
  ctx.moveTo(cr * 0.72, -cr * 0.5);
  ctx.lineTo(-cr * 0.72, cr * 0.65);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cr * 0.24, -cr * 0.62, cr * 0.34, -Math.PI * 0.55, Math.PI * 0.55);
  ctx.stroke();

  ctx.restore();
}

/**
 * Helper to draw carved vector Greek letters Ι Χ Θ Υ Σ inside the Ichthys body.
 */
function drawIchthysInscription(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number): void {
  const letters = 5;
  const spacing = h * 0.92;
  const startX = cx - ((letters - 1) * spacing) * 0.5;
  const halfH = h * 0.48;
  const sw = Math.max(1.5, h * 0.13);

  ctx.save();
  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = sw;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.shadowColor = 'rgba(180, 240, 255, 0.75)';
  ctx.shadowBlur = h * 0.35;

  // 1. Ι (Iota)
  const x0 = startX;
  ctx.beginPath();
  ctx.moveTo(x0, cy - halfH);
  ctx.lineTo(x0, cy + halfH);
  ctx.moveTo(x0 - sw * 1.1, cy - halfH);
  ctx.lineTo(x0 + sw * 1.1, cy - halfH);
  ctx.moveTo(x0 - sw * 1.1, cy + halfH);
  ctx.lineTo(x0 + sw * 1.1, cy + halfH);
  ctx.stroke();

  // 2. Χ (Chi)
  const x1 = startX + spacing;
  const w1 = h * 0.34;
  ctx.beginPath();
  ctx.moveTo(x1 - w1, cy - halfH);
  ctx.lineTo(x1 + w1, cy + halfH);
  ctx.moveTo(x1 + w1, cy - halfH);
  ctx.lineTo(x1 - w1, cy + halfH);
  ctx.stroke();

  // 3. Θ (Theta)
  const x2 = startX + spacing * 2;
  const rx = h * 0.34;
  const ry = halfH;
  ctx.beginPath();
  ctx.ellipse(x2, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2 - rx * 0.72, cy);
  ctx.lineTo(x2 + rx * 0.72, cy);
  ctx.stroke();

  // 4. Υ (Upsilon)
  const x3 = startX + spacing * 3;
  const w3 = h * 0.36;
  ctx.beginPath();
  ctx.moveTo(x3 - w3, cy - halfH);
  ctx.lineTo(x3, cy + halfH * 0.06);
  ctx.lineTo(x3 + w3, cy - halfH);
  ctx.moveTo(x3, cy + halfH * 0.06);
  ctx.lineTo(x3, cy + halfH);
  ctx.stroke();

  // 5. Σ (Sigma)
  const x4 = startX + spacing * 4;
  const w4 = h * 0.34;
  ctx.beginPath();
  ctx.moveTo(x4 + w4, cy - halfH);
  ctx.lineTo(x4 - w4, cy - halfH);
  ctx.lineTo(x4 + w4 * 0.25, cy);
  ctx.lineTo(x4 - w4, cy + halfH);
  ctx.lineTo(x4 + w4, cy + halfH);
  ctx.stroke();

  ctx.restore();
}

/**
 * 5. ICHTHYS (ΙΧΘΥΣ)
 * Monumental luminous double-arc Ichthys symbol with beveled interior radiance,
 * Greek ΙΧΘΥΣ micro-inscription, and concentric water wave ripples.
 */
function drawIchthys(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(218, 246, 255, 0.34)',
    midColor: 'rgba(66, 152, 196, 0.16)',
    outerColor: 'rgba(18, 42, 68, 0.08)',
    glowRadius: 0.49,
    rayCount: 0,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Concentric elliptical water wave ripples radiating outward
  ctx.save();
  ctx.translate(cx - s * 0.04, cy);
  for (let i = 1; i <= 9; i++) {
    const rx = s * (0.12 + i * 0.044);
    const ry = s * (0.065 + i * 0.036);
    const alpha = Math.max(0.04, 0.34 - i * 0.032);
    ctx.strokeStyle = `rgba(195, 232, 248, ${alpha})`;
    ctx.lineWidth = Math.max(1, s * (0.0038 - i * 0.00025));
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Horizontal liturgical horizon axis hairlines
  ctx.save();
  ctx.strokeStyle = 'rgba(200, 224, 240, 0.16)';
  ctx.lineWidth = Math.max(1, s * 0.0015);
  ctx.beginPath();
  ctx.moveTo(s * 0.06, cy);
  ctx.lineTo(s * 0.94, cy);
  ctx.stroke();
  ctx.restore();

  // Geometry coordinates for the Ichthys double-arc
  const noseX = s * 0.115;
  const tailX = s * 0.885;
  const tailSpread = s * 0.168;
  const bodyCtrlX1 = s * 0.33;
  const bodyCtrlX2 = s * 0.64;
  const bodyArcY = s * 0.265;

  // Interior luminous vesica radiance (body cavity between nose and tail crossing)
  const crossX = s * 0.749;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(noseX, cy);
  ctx.bezierCurveTo(bodyCtrlX1, cy - bodyArcY * 0.84, bodyCtrlX2, cy - bodyArcY * 0.62, crossX, cy);
  ctx.bezierCurveTo(bodyCtrlX2, cy + bodyArcY * 0.62, bodyCtrlX1, cy + bodyArcY * 0.84, noseX, cy);
  ctx.closePath();

  const bodyGrad = ctx.createRadialGradient(
    s * 0.41,
    cy - s * 0.025,
    s * 0.02,
    s * 0.44,
    cy,
    s * 0.31,
  );
  bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.48)');
  bodyGrad.addColorStop(0.45, 'rgba(154, 212, 236, 0.24)');
  bodyGrad.addColorStop(0.85, 'rgba(42, 82, 114, 0.12)');
  bodyGrad.addColorStop(1, 'rgba(5, 5, 7, 0.02)');
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.restore();

  // Helper to stroke one sculpted beveled Ichthys arc (layered shadow -> metallic body -> bright specular ridge)
  const drawIchthysArc = (sign: -1 | 1) => {
    const traceArc = () => {
      ctx.beginPath();
      ctx.moveTo(noseX, cy);
      ctx.bezierCurveTo(
        bodyCtrlX1,
        cy + sign * bodyArcY,
        bodyCtrlX2,
        cy + sign * bodyArcY * 0.82,
        tailX,
        cy - sign * tailSpread,
      );
    };

    // Deep recessed obsidian separation border (creates clean interlacing at tail crossing)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    traceArc();
    ctx.strokeStyle = '#050507';
    ctx.lineWidth = s * 0.056;
    ctx.stroke();

    // Base metallic shaded ribbon
    traceArc();
    const ribGrad = ctx.createLinearGradient(noseX, cy - s * 0.2, tailX, cy + s * 0.2);
    ribGrad.addColorStop(0, '#FFFFFF');
    ribGrad.addColorStop(0.42, '#DCEAF2');
    ribGrad.addColorStop(0.78, '#889BAE');
    ribGrad.addColorStop(1, '#586778');
    ctx.strokeStyle = ribGrad;
    ctx.lineWidth = s * 0.04;
    ctx.stroke();

    // Inner bevel shadow offset
    ctx.save();
    ctx.translate(0, sign * s * 0.005);
    traceArc();
    ctx.strokeStyle = 'rgba(28, 36, 48, 0.45)';
    ctx.lineWidth = s * 0.016;
    ctx.stroke();
    ctx.restore();

    // Bright specular ridge along top of the ribbon
    ctx.save();
    ctx.translate(0, -s * 0.005);
    traceArc();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = s * 0.011;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  };

  // Lower-to-upper arc first, then upper-to-lower arc crossing cleanly on top
  drawIchthysArc(1);
  drawIchthysArc(-1);

  // Subtle sculpted luminous eye dot near the nose
  ctx.save();
  const eyeX = s * 0.235;
  const eyeY = cy - s * 0.022;
  const eyeR = s * 0.014;
  const eyeGrad = ctx.createRadialGradient(eyeX - eyeR * 0.3, eyeY - eyeR * 0.3, 0, eyeX, eyeY, eyeR * 1.8);
  eyeGrad.addColorStop(0, '#FFFFFF');
  eyeGrad.addColorStop(0.55, '#CBE8F6');
  eyeGrad.addColorStop(1, 'rgba(120, 190, 220, 0)');
  ctx.fillStyle = eyeGrad;
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, eyeR * 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp Greek ΙΧΘΥΣ inscription centered in the luminous body
  drawIchthysInscription(ctx, s * 0.465, cy, s * 0.072);
}

/**
 * 6. ORTHODOX THREE-BAR CROSS (Byzantine / Russian Cross)
 * Tall sculpted Three-Bar Cross (top titulus, main crossbar, slanted footstool suppedaneum)
 * with radiant mandorla halo beams and subtle architectural iconostasis framing lines.
 */
function drawOrthodoxCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 240, 196, 0.38)',
    midColor: 'rgba(196, 152, 74, 0.16)',
    outerColor: 'rgba(54, 42, 24, 0.06)',
    glowRadius: 0.48,
    rayCount: 48,
    rayInner: 0.05,
    rayOuter: 0.45,
    rayAlpha: 0.24,
    centerYOffset: -0.08,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Subtle architectural iconostasis border & arched apse frame
  ctx.save();
  const m = s * 0.085;
  ctx.strokeStyle = 'rgba(232, 214, 174, 0.24)';
  ctx.lineWidth = Math.max(1, s * 0.002);
  ctx.strokeRect(m, m, s - m * 2, s - m * 2);

  // Inner double hairline border
  const m2 = s * 0.102;
  ctx.strokeStyle = 'rgba(232, 214, 174, 0.12)';
  ctx.lineWidth = Math.max(0.8, s * 0.0014);
  ctx.strokeRect(m2, m2, s - m2 * 2, s - m2 * 2);

  // Radiant Byzantine Mandorla (almond-shaped glory aura behind the cross)
  const mandorlaCy = s * 0.45;
  for (let i = 3; i >= 1; i--) {
    const mw = s * (0.145 + i * 0.062);
    const mh = s * (0.235 + i * 0.062);
    ctx.beginPath();
    ctx.moveTo(cx, mandorlaCy - mh);
    ctx.quadraticCurveTo(cx + mw * 1.15, mandorlaCy, cx, mandorlaCy + mh);
    ctx.quadraticCurveTo(cx - mw * 1.15, mandorlaCy, cx, mandorlaCy - mh);
    ctx.closePath();

    const mGrad = ctx.createRadialGradient(cx, mandorlaCy - s * 0.04, 0, cx, mandorlaCy, mh);
    mGrad.addColorStop(0, `rgba(255, 246, 214, ${0.14 / i})`);
    mGrad.addColorStop(0.65, `rgba(218, 172, 84, ${0.08 / i})`);
    mGrad.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = mGrad;
    ctx.fill();

    ctx.strokeStyle = `rgba(242, 224, 184, ${0.26 - i * 0.05})`;
    ctx.lineWidth = Math.max(1, s * 0.0018);
    ctx.stroke();
  }

  // Circular Byzantine nimbus behind the main crossbar intersection
  const haloCy = s * 0.395;
  const haloR = s * 0.155;
  ctx.strokeStyle = 'rgba(255, 244, 210, 0.42)';
  ctx.lineWidth = s * 0.003;
  ctx.beginPath();
  ctx.arc(cx, haloCy, haloR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Stepped Golgotha pedestal base softly rising at bottom
  const pedestalBevel = {
    light: '#B6B1A4',
    midLight: '#848078',
    midDark: '#48484F',
    dark: '#22232A',
    ridge: '#948F84',
  };
  drawBeveledBar(ctx, cx - s * 0.18, s * 0.855, s * 0.36, s * 0.036, s * 0.008, pedestalBevel);
  drawBeveledBar(ctx, cx - s * 0.12, s * 0.822, s * 0.24, s * 0.036, s * 0.008, pedestalBevel);

  // Aureate / Ivory sculpted bevel palette for the Three-Bar Cross
  const crossBevel = {
    light: '#FFFFFF',
    midLight: '#F3E7C8',
    midDark: '#9D8354',
    dark: '#4F3E24',
    ridge: '#FFF7E0',
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.032;

  const beamW = s * 0.056;
  const topY = s * 0.125;
  const botY = s * 0.825;

  // 1. Tall vertical main shaft
  drawBeveledBar(ctx, cx - beamW * 0.5, topY, beamW, botY - topY, s * 0.015, crossBevel);

  // 2. Top Titulus bar (INRI plaque)
  const titulusW = s * 0.22;
  const titulusH = s * 0.044;
  const titulusY = s * 0.215;
  drawBeveledBar(ctx, cx - titulusW * 0.5, titulusY, titulusW, titulusH, s * 0.012, crossBevel);

  // 3. Main Patibulum crossbar
  const mainW = s * 0.48;
  const mainH = s * 0.056;
  const mainY = s * 0.367;
  drawBeveledBar(ctx, cx - mainW * 0.5, mainY, mainW, mainH, s * 0.015, crossBevel);

  // 4. Slanted Suppedaneum (footrest — higher on viewer's left, lower on viewer's right)
  const suppW = s * 0.245;
  const suppH = s * 0.046;
  const suppY = s * 0.675;
  ctx.save();
  ctx.translate(cx, suppY);
  ctx.rotate(0.46); // ~26.3 deg downward to the right (upward to viewer's left)
  drawBeveledBar(ctx, -suppW * 0.5, -suppH * 0.5, suppW, suppH, s * 0.012, crossBevel);
  ctx.restore();

  // Central sculpted golden boss at main intersection
  const bossR = beamW * 0.56;
  const bossCy = mainY + mainH * 0.5;
  ctx.beginPath();
  ctx.arc(cx, bossCy, bossR, 0, Math.PI * 2);
  const bGrad = ctx.createRadialGradient(
    cx - bossR * 0.28,
    bossCy - bossR * 0.28,
    0,
    cx,
    bossCy,
    bossR,
  );
  bGrad.addColorStop(0, '#FFFFFF');
  bGrad.addColorStop(0.55, '#F5E4B8');
  bGrad.addColorStop(1, '#7D633A');
  ctx.fillStyle = bGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = s * 0.0025;
  ctx.stroke();

  ctx.restore();

  // Delicate architectural registration cross-ticks flanking upper crossbar (evoking IC / XC placement)
  ctx.save();
  ctx.strokeStyle = 'rgba(244, 232, 200, 0.52)';
  ctx.lineWidth = Math.max(1, s * 0.0022);
  const markY = s * 0.31;
  const markSpan = s * 0.022;
  for (const mx of [cx - s * 0.165, cx + s * 0.165]) {
    // Small geometric cross-tick + titlo overline
    ctx.beginPath();
    ctx.moveTo(mx - markSpan, markY - s * 0.018);
    ctx.quadraticCurveTo(mx, markY - s * 0.028, mx + markSpan, markY - s * 0.018);
    ctx.moveTo(mx - markSpan * 0.5, markY);
    ctx.lineTo(mx + markSpan * 0.5, markY);
    ctx.moveTo(mx, markY - markSpan * 0.5);
    ctx.lineTo(mx, markY + markSpan * 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

// ============================================================================
// SHARED SCULPTURAL CHIAROSCURO PRIMITIVES (Symbols 7 .. 34)
// ============================================================================

interface BevelPalette {
  light: string;
  midLight: string;
  midDark: string;
  dark: string;
  ridge: string;
}

const BEVEL_GOLD: BevelPalette = {
  light: '#FFFFFF',
  midLight: '#F4E5BE',
  midDark: '#A68344',
  dark: '#4D391A',
  ridge: '#FFF6DC',
};

const BEVEL_STONE: BevelPalette = {
  light: '#FFFFFF',
  midLight: '#DDDAD0',
  midDark: '#7C8290',
  dark: '#3E4350',
  ridge: '#F3EFE4',
};

const BEVEL_SILVER: BevelPalette = {
  light: '#FFFFFF',
  midLight: '#DCE4EE',
  midDark: '#77859A',
  dark: '#384150',
  ridge: '#EFF4FA',
};

const BEVEL_BRONZE: BevelPalette = {
  light: '#FFF3DC',
  midLight: '#D8B380',
  midDark: '#825B34',
  dark: '#3A2514',
  ridge: '#EACC9D',
};

const BEVEL_CRIMSON: BevelPalette = {
  light: '#FFE2DC',
  midLight: '#E85A4A',
  midDark: '#8A1C22',
  dark: '#38090D',
  ridge: '#F57A66',
};

const BEVEL_OBSIDIAN: BevelPalette = {
  light: '#687082',
  midLight: '#3C414E',
  midDark: '#1A1D25',
  dark: '#090A0E',
  ridge: '#2B303B',
};

/**
 * Draws an architectural double-ring halo/astrolabe with directional metallic gradient
 * and optional compass/liturgical registration ticks.
 */
function drawEngravedHalo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  tickCount: number,
  s: number,
  rgb = '238, 228, 202',
  alpha = 0.6,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  const ringGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
  ringGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, alpha * 1.4)})`);
  ringGrad.addColorStop(0.5, `rgba(${rgb}, ${alpha})`);
  ringGrad.addColorStop(1, `rgba(88, 92, 108, ${alpha * 0.72})`);

  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = Math.max(1.2, s * 0.0072);
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.65})`;
  ctx.lineWidth = Math.max(1, s * 0.0028);
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  if (tickCount > 0) {
    const cardinalStep = Math.max(1, Math.round(tickCount / 4));
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2 - Math.PI * 0.5;
      const isCard = i % cardinalStep === 0;
      const isMaj = i % Math.max(1, Math.round(cardinalStep / 3)) === 0;
      const r0 = isCard ? innerR - s * 0.014 : isMaj ? innerR : innerR + (outerR - innerR) * 0.35;
      const r1 = isCard ? outerR + s * 0.016 : outerR;
      ctx.strokeStyle = isCard
        ? `rgba(255, 255, 255, ${Math.min(1, alpha * 1.45)})`
        : isMaj
          ? `rgba(${rgb}, ${alpha * 0.9})`
          : `rgba(${rgb}, ${alpha * 0.48})`;
      ctx.lineWidth = isCard ? s * 0.004 : isMaj ? s * 0.0024 : s * 0.0014;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draws a 4-facet chiseled square pyramidal boss centered at (cx, cy).
 */
function drawPyramidalBoss(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  palette: BevelPalette,
  rotation = 0,
): void {
  const h = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  const tri = (x1: number, y1: number, x2: number, y2: number, fill: string) => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  tri(-h, -h, h, -h, palette.light);
  tri(-h, -h, -h, h, palette.midLight);
  tri(h, -h, h, h, palette.midDark);
  tri(-h, h, h, h, palette.dark);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = Math.max(0.8, size * 0.025);
  ctx.beginPath();
  ctx.moveTo(-h, h);
  ctx.lineTo(-h, -h);
  ctx.lineTo(h, -h);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a sculpted hemispherical metallic/stone medallion boss at (cx, cy).
 */
function drawCircularBoss(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  palette: BevelPalette,
  rimAlpha = 0.78,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.05, cx, cy, r);
  g.addColorStop(0, palette.light);
  g.addColorStop(0.42, palette.ridge);
  g.addColorStop(0.76, palette.midDark);
  g.addColorStop(1, palette.dark);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = `rgba(255, 255, 255, ${rimAlpha})`;
  ctx.lineWidth = Math.max(0.9, r * 0.09);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a directionally lit 3D beveled convex polygon around (cx, cy).
 * Each edge facet picks light/midLight/midDark/dark by outward normal dot (-0.707, -0.707).
 */
function drawBeveledPolygon(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  cx: number,
  cy: number,
  palette: BevelPalette,
  insetRatio = 0.24,
): void {
  const n = pts.length;
  if (n < 3) return;
  const inner: [number, number][] = pts.map(([px, py]) => [
    px + (cx - px) * insetRatio,
    py + (cy - py) * insetRatio,
  ]);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of pts) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }

  // Outer beveled edge facets
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    const [ix0, iy0] = inner[i];
    const [ix1, iy1] = inner[(i + 1) % n];

    const mx = (x0 + x1) * 0.5 - cx;
    const my = (y0 + y1) * 0.5 - cy;
    const ml = Math.hypot(mx, my) || 1;
    // Dot outward facet normal against upper-left key light (-0.707, -0.707)
    const dot = (mx / ml) * -0.7071 + (my / ml) * -0.7071;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(ix1, iy1);
    ctx.lineTo(ix0, iy0);
    ctx.closePath();
    ctx.fillStyle =
      dot > 0.35
        ? palette.light
        : dot > -0.1
          ? palette.midLight
          : dot > -0.55
            ? palette.midDark
            : palette.dark;
    ctx.fill();
  }

  // Inner beveled table plateau
  ctx.beginPath();
  ctx.moveTo(inner[0][0], inner[0][1]);
  for (let i = 1; i < n; i++) {
    ctx.lineTo(inner[i][0], inner[i][1]);
  }
  ctx.closePath();
  const plateauGrad = ctx.createLinearGradient(minX, minY, maxX, maxY);
  plateauGrad.addColorStop(0, palette.light);
  plateauGrad.addColorStop(0.5, palette.ridge);
  plateauGrad.addColorStop(1, palette.midDark);
  ctx.fillStyle = plateauGrad;
  ctx.fill();

  // Crisp subtle rim contour
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < n; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.lineWidth = Math.max(0.9, (maxX - minX) * 0.008);
  ctx.stroke();
}

/**
 * Draws a razor-faceted 2-half compass-rose / solar lance ray from (cx, cy).
 */
function drawFacetedRay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  innerR: number,
  outerR: number,
  baseHalfWidth: number,
  litColor: string,
  shadedColor: string,
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const nx = -sin;
  const ny = cos;

  const bx = cx + cos * innerR;
  const by = cy + sin * innerR;
  const tx = cx + cos * outerR;
  const ty = cy + sin * outerR;

  // Lit side
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + nx * baseHalfWidth, by + ny * baseHalfWidth);
  ctx.lineTo(tx, ty);
  ctx.closePath();
  ctx.fillStyle = litColor;
  ctx.fill();

  // Shaded side
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx - nx * baseHalfWidth, by - ny * baseHalfWidth);
  ctx.lineTo(tx, ty);
  ctx.closePath();
  ctx.fillStyle = shadedColor;
  ctx.fill();
}

/**
 * Draws a sculpted organic chiaroscuro flame tongue rising from base to tip.
 */
function drawSculptedFlame(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  tipX: number,
  tipY: number,
  width: number,
  alpha: number,
  mode: 'gold' | 'crimson' = 'gold',
): void {
  const grad = ctx.createLinearGradient(baseX, baseY + width * 0.22, tipX, tipY);
  if (mode === 'gold') {
    grad.addColorStop(0, `rgba(255, 196, 86, ${alpha * 0.12})`);
    grad.addColorStop(0.16, `rgba(255, 253, 242, ${alpha})`);
    grad.addColorStop(0.45, `rgba(255, 206, 102, ${alpha * 0.94})`);
    grad.addColorStop(0.8, `rgba(218, 92, 34, ${alpha * 0.72})`);
    grad.addColorStop(1, 'rgba(64, 16, 12, 0)');
  } else {
    grad.addColorStop(0, `rgba(180, 48, 22, ${alpha * 0.08})`);
    grad.addColorStop(0.18, `rgba(255, 228, 174, ${alpha * 0.94})`);
    grad.addColorStop(0.48, `rgba(236, 98, 44, ${alpha * 0.88})`);
    grad.addColorStop(0.84, `rgba(148, 24, 22, ${alpha * 0.62})`);
    grad.addColorStop(1, 'rgba(36, 6, 8, 0)');
  }

  ctx.beginPath();
  ctx.moveTo(baseX - width * 0.48, baseY);
  ctx.bezierCurveTo(
    baseX - width * 0.94,
    baseY + (tipY - baseY) * 0.44,
    tipX - width * 0.36,
    tipY + (baseY - tipY) * 0.28,
    tipX,
    tipY,
  );
  ctx.bezierCurveTo(
    tipX + width * 0.38,
    tipY + (baseY - tipY) * 0.3,
    baseX + width * 0.88,
    baseY + (tipY - baseY) * 0.42,
    baseX + width * 0.48,
    baseY,
  );
  ctx.quadraticCurveTo(baseX, baseY + width * 0.36, baseX - width * 0.48, baseY);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
}

/**
 * Strokes a sculpted 3D interlaced ribbon along a traced path:
 * deep obsidian separation border -> metallic body -> shaded lower edge -> crisp specular ridge.
 */
function drawRibbonStroke(
  ctx: CanvasRenderingContext2D,
  tracePath: () => void,
  width: number,
  borderW: number,
  bodyStroke: string | CanvasGradient,
  s: number,
  highlightAlpha = 0.88,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Recessed obsidian separation halo for sharp over/under weaving
  tracePath();
  ctx.strokeStyle = BG_OBSIDIAN;
  ctx.lineWidth = width + borderW * 2;
  ctx.stroke();

  // Main metallic/stone ribbon body
  tracePath();
  ctx.strokeStyle = bodyStroke;
  ctx.lineWidth = width;
  ctx.stroke();

  // Lower-right ambient shade groove
  ctx.save();
  ctx.translate(s * 0.0028, s * 0.0036);
  tracePath();
  ctx.strokeStyle = 'rgba(18, 22, 30, 0.44)';
  ctx.lineWidth = width * 0.36;
  ctx.stroke();
  ctx.restore();

  // Upper-left bright specular ridge
  ctx.save();
  ctx.translate(-s * 0.0024, -s * 0.0032);
  tracePath();
  ctx.strokeStyle = `rgba(255, 255, 255, ${highlightAlpha})`;
  ctx.lineWidth = Math.max(1, width * 0.26);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

/**
 * Draws carved classical serif vector monograms (I, H, S, N, R) with metallic relief
 * so Christograms and Titulus inscriptions render identically across every OS/browser.
 */
function drawChiseledVectorGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: 'I' | 'H' | 'S' | 'N' | 'R',
  cx: number,
  cy: number,
  h: number,
  palette: BevelPalette,
): void {
  const halfH = h * 0.5;
  const sw = h * 0.145;
  const serifW = sw * 1.15;
  const serifH = sw * 0.42;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = h * 0.14;
  ctx.shadowOffsetY = h * 0.03;

  const grad = ctx.createLinearGradient(-h * 0.42, -halfH, h * 0.42, halfH);
  grad.addColorStop(0, palette.light);
  grad.addColorStop(0.45, palette.ridge);
  grad.addColorStop(0.82, palette.midDark);
  grad.addColorStop(1, palette.dark);
  ctx.fillStyle = grad;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = Math.max(0.8, h * 0.015);

  const drawStemWithSerifs = (x: number, yTop: number, yBot: number, w = sw) => {
    const hw = w * 0.5;
    ctx.beginPath();
    ctx.moveTo(x - hw - serifW * 0.45, yTop);
    ctx.lineTo(x + hw + serifW * 0.45, yTop);
    ctx.lineTo(x + hw + serifW * 0.45, yTop + serifH);
    ctx.quadraticCurveTo(x + hw, yTop + serifH * 1.1, x + hw, yTop + serifH * 2.1);
    ctx.lineTo(x + hw, yBot - serifH * 2.1);
    ctx.quadraticCurveTo(x + hw, yBot - serifH * 1.1, x + hw + serifW * 0.45, yBot - serifH);
    ctx.lineTo(x + hw + serifW * 0.45, yBot);
    ctx.lineTo(x - hw - serifW * 0.45, yBot);
    ctx.lineTo(x - hw - serifW * 0.45, yBot - serifH);
    ctx.quadraticCurveTo(x - hw, yBot - serifH * 1.1, x - hw, yBot - serifH * 2.1);
    ctx.lineTo(x - hw, yTop + serifH * 2.1);
    ctx.quadraticCurveTo(x - hw, yTop + serifH * 1.1, x - hw - serifW * 0.45, yTop + serifH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  if (glyph === 'I') {
    drawStemWithSerifs(0, -halfH, halfH, sw * 1.05);
  } else if (glyph === 'H') {
    const halfW = h * 0.34;
    drawStemWithSerifs(-halfW, -halfH, halfH, sw * 0.96);
    drawStemWithSerifs(halfW, -halfH, halfH, sw * 0.96);
    ctx.fillRect(-halfW, -sw * 0.42, halfW * 2, sw * 0.84);
    ctx.strokeRect(-halfW, -sw * 0.42, halfW * 2, sw * 0.84);
  } else if (glyph === 'N') {
    const halfW = h * 0.33;
    drawStemWithSerifs(-halfW, -halfH, halfH, sw * 0.88);
    drawStemWithSerifs(halfW, -halfH, halfH, sw * 0.88);
    ctx.beginPath();
    ctx.moveTo(-halfW - sw * 0.35, -halfH);
    ctx.lineTo(-halfW + sw * 0.62, -halfH);
    ctx.lineTo(halfW + sw * 0.35, halfH);
    ctx.lineTo(halfW - sw * 0.62, halfH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (glyph === 'R') {
    const leftX = -h * 0.28;
    drawStemWithSerifs(leftX, -halfH, halfH, sw * 0.96);
    // Upper bowl
    ctx.beginPath();
    ctx.moveTo(leftX, -halfH);
    ctx.lineTo(h * 0.04, -halfH);
    ctx.bezierCurveTo(h * 0.38, -halfH, h * 0.38, h * 0.05, h * 0.04, h * 0.05);
    ctx.lineTo(leftX, h * 0.05);
    ctx.lineTo(leftX, h * 0.05 - sw * 0.78);
    ctx.lineTo(h * 0.01, h * 0.05 - sw * 0.78);
    ctx.bezierCurveTo(h * 0.21, h * 0.05 - sw * 0.78, h * 0.21, -halfH + sw * 0.78, h * 0.01, -halfH + sw * 0.78);
    ctx.lineTo(leftX, -halfH + sw * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Diagonal leg
    ctx.beginPath();
    ctx.moveTo(h * 0.0, h * 0.01);
    ctx.lineTo(h * 0.14, h * 0.01);
    ctx.lineTo(h * 0.37, halfH);
    ctx.lineTo(h * 0.2, halfH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Foot serif
    ctx.fillRect(h * 0.16, halfH - serifH, h * 0.26, serifH);
  } else if (glyph === 'S') {
    // Classic sculpted double-curve S with top/bottom serif terminals
    ctx.strokeStyle = grad;
    ctx.lineWidth = sw * 0.98;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(h * 0.26, -halfH * 0.74);
    ctx.bezierCurveTo(h * 0.18, -halfH * 1.04, -h * 0.26, -halfH * 1.02, -h * 0.25, -halfH * 0.5);
    ctx.bezierCurveTo(-h * 0.24, -halfH * 0.05, h * 0.26, -halfH * 0.02, h * 0.26, halfH * 0.46);
    ctx.bezierCurveTo(h * 0.26, halfH * 0.98, -h * 0.2, halfH * 1.04, -h * 0.28, halfH * 0.72);
    ctx.stroke();

    // Inner specular highlight along S spine
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(1, sw * 0.22);
    ctx.stroke();

    // Top & bottom classical serif spurs
    ctx.fillStyle = grad;
    ctx.fillRect(h * 0.19, -halfH * 0.92, sw * 0.65, h * 0.22);
    ctx.fillRect(-h * 0.31, halfH * 0.62, sw * 0.65, h * 0.25);
  }

  ctx.restore();
}

/**
 * Helper to draw a volumetric sculpted heart (used in Luther Rose).
 */
function drawSculptedHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  mode: 'crimson' | 'gold' = 'crimson',
): void {
  const trace = () => {
    const hw = r * 1.02;
    const topY = cy - r * 0.62;
    const cleftY = cy - r * 0.44;
    const tipY = cy + r * 1.08;
    ctx.beginPath();
    ctx.moveTo(cx, cleftY);
    ctx.bezierCurveTo(cx - hw * 0.58, topY - r * 0.28, cx - hw * 1.24, cy - r * 0.08, cx - hw * 0.86, cy + r * 0.42);
    ctx.bezierCurveTo(cx - hw * 0.56, cy + r * 0.78, cx - hw * 0.14, tipY - r * 0.12, cx, tipY);
    ctx.bezierCurveTo(cx + hw * 0.14, tipY - r * 0.12, cx + hw * 0.56, cy + r * 0.78, cx + hw * 0.86, cy + r * 0.42);
    ctx.bezierCurveTo(cx + hw * 1.24, cy - r * 0.08, cx + hw * 0.58, topY - r * 0.28, cx, cleftY);
    ctx.closePath();
  };

  ctx.save();
  trace();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = r * 0.22;
  const g = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.25, r * 0.06, cx + r * 0.08, cy + r * 0.22, r * 1.35);
  if (mode === 'crimson') {
    g.addColorStop(0, '#FFD4C6');
    g.addColorStop(0.28, '#E63946');
    g.addColorStop(0.72, '#9B111E');
    g.addColorStop(1, '#3B060B');
  } else {
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.4, '#F4DFAA');
    g.addColorStop(0.8, '#9A7434');
    g.addColorStop(1, '#422E10');
  }
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 224, 210, 0.65)';
  ctx.lineWidth = Math.max(1, r * 0.035);
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// 7. ALPHA & OMEGA (Α · + · Ω)
// ============================================================================
function drawAlphaOmega(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 245, 210, 0.38)',
    midColor: 'rgba(202, 162, 82, 0.16)',
    outerColor: 'rgba(54, 44, 26, 0.06)',
    glowRadius: 0.48,
    rayCount: 64,
    rayInner: 0.06,
    rayOuter: 0.45,
    rayAlpha: 0.24,
  });
  drawCornerTicks(ctx, s, 0.28);

  drawEngravedHalo(ctx, cx, cy, s * 0.435, s * 0.406, 48, s, '244, 228, 186', 0.62);

  // Cardinal diamond finials on the outer halo
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5;
    const fx = cx + Math.cos(a) * s * 0.435;
    const fy = cy + Math.sin(a) * s * 0.435;
    drawPyramidalBoss(ctx, fx, fy, s * 0.032, BEVEL_GOLD, Math.PI * 0.25);
  }
  ctx.restore();

  // Inner concentric nimbus behind central Greek Cross
  const nimbusR = s * 0.158;
  ctx.save();
  const nGlow = ctx.createRadialGradient(cx, cy, s * 0.01, cx, cy, nimbusR * 1.25);
  nGlow.addColorStop(0, 'rgba(255, 252, 238, 0.42)');
  nGlow.addColorStop(0.6, 'rgba(222, 180, 96, 0.18)');
  nGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
  ctx.fillStyle = nGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, nimbusR * 1.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 244, 212, 0.65)';
  ctx.lineWidth = s * 0.0042;
  ctx.beginPath();
  ctx.arc(cx, cy, nimbusR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([s * 0.007, s * 0.009]);
  ctx.strokeStyle = 'rgba(235, 218, 174, 0.34)';
  ctx.lineWidth = s * 0.0022;
  ctx.beginPath();
  ctx.arc(cx, cy, nimbusR * 0.84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Upper & lower horizontal architectural registration brackets framing Α · + · Ω
  ctx.save();
  ctx.strokeStyle = 'rgba(242, 224, 180, 0.34)';
  ctx.lineWidth = s * 0.0026;
  for (const sign of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.315, sign < 0 ? -Math.PI * 0.72 : Math.PI * 0.28, sign < 0 ? -Math.PI * 0.28 : Math.PI * 0.72);
    ctx.stroke();
  }
  ctx.restore();

  // Central chiseled Greek Cross inside the nimbus
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.03;
  const cSpan = s * 0.26;
  const cBeam = s * 0.044;
  const cCapW = s * 0.072;
  const cCapT = s * 0.022;

  drawBeveledBar(ctx, cx - cBeam * 0.5, cy - cSpan * 0.5, cBeam, cSpan, s * 0.011, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - cSpan * 0.5, cy - cBeam * 0.5, cSpan, cBeam, s * 0.011, BEVEL_GOLD);
  // Stepped architectural cross caps
  drawBeveledBar(ctx, cx - cCapW * 0.5, cy - cSpan * 0.5, cCapW, cCapT, s * 0.006, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - cCapW * 0.5, cy + cSpan * 0.5 - cCapT, cCapW, cCapT, s * 0.006, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - cSpan * 0.5, cy - cCapW * 0.5, cCapT, cCapW, s * 0.006, BEVEL_GOLD);
  drawBeveledBar(ctx, cx + cSpan * 0.5 - cCapT, cy - cCapW * 0.5, cCapT, cCapW, s * 0.006, BEVEL_GOLD);
  drawPyramidalBoss(ctx, cx, cy, cBeam * 1.18, BEVEL_GOLD, 0);
  ctx.restore();

  // Luminous interpunct diamond separators flanking the nimbus
  drawPyramidalBoss(ctx, cx - s * 0.182, cy, s * 0.022, BEVEL_GOLD, Math.PI * 0.25);
  drawPyramidalBoss(ctx, cx + s * 0.182, cy, s * 0.022, BEVEL_GOLD, Math.PI * 0.25);

  // Monumental carved Alpha (left) and Omega (right)
  drawVectorAlpha(ctx, cx - s * 0.285, cy, s * 0.215);
  drawVectorOmega(ctx, cx + s * 0.285, cy, s * 0.215);

  // Subtle horizontal pedestal anchor bars beneath Alpha & Omega
  drawBeveledBar(ctx, cx - s * 0.355, cy + s * 0.145, s * 0.14, s * 0.012, s * 0.003, BEVEL_GOLD);
  drawBeveledBar(ctx, cx + s * 0.215, cy + s * 0.145, s * 0.14, s * 0.012, s * 0.003, BEVEL_GOLD);
}

// ============================================================================
// 8. IHS CHRISTOGRAM (Jesuit / St. Bernardino Solar Glory, Rising Cross & 3 Nails)
// ============================================================================
function drawIhsChristogram(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 240, 184, 0.4)',
    midColor: 'rgba(218, 152, 54, 0.2)',
    outerColor: 'rgba(66, 36, 14, 0.08)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.22,
    rayOuter: 0.48,
    rayAlpha: 0.18,
  });
  drawCornerTicks(ctx, s, 0.26);

  const medR = s * 0.252;
  const rayOuterStraight = s * 0.452;
  const rayOuterFlame = s * 0.415;

  // 32 alternating Jesuit Solar Rays (16 faceted straight spears + 16 wavy serpentine flame rays)
  ctx.save();
  ctx.translate(cx, cy);
  const totalRays = 32;
  for (let i = 0; i < totalRays; i++) {
    const a = (i / totalRays) * Math.PI * 2 - Math.PI * 0.5;
    if (i % 2 === 0) {
      // Razor-faceted straight solar lance
      const len = i % 4 === 0 ? rayOuterStraight : rayOuterStraight * 0.94;
      drawFacetedRay(ctx, 0, 0, a, medR * 0.94, len, s * 0.022, '#FFF9E4', '#A67E38');
    } else {
      // Undulating baroque serpentine flame ray
      ctx.save();
      ctx.rotate(a);
      const r0 = medR * 0.94;
      const r1 = rayOuterFlame;
      const w = s * 0.018;
      const mid1 = r0 + (r1 - r0) * 0.35;
      const mid2 = r0 + (r1 - r0) * 0.72;

      const fGrad = ctx.createLinearGradient(r0, 0, r1, 0);
      fGrad.addColorStop(0, '#FFF5D0');
      fGrad.addColorStop(0.55, '#DFAC52');
      fGrad.addColorStop(1, '#6C4A1B');

      ctx.beginPath();
      ctx.moveTo(r0, -w);
      ctx.bezierCurveTo(mid1, -w * 1.75, mid2, w * 1.15, r1, 0);
      ctx.bezierCurveTo(mid2, w * 1.85, mid1, -w * 0.55, r0, w);
      ctx.closePath();
      ctx.fillStyle = fGrad;
      ctx.fill();

      // Bright sinuous highlight crest
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = s * 0.0022;
      ctx.beginPath();
      ctx.moveTo(r0, -w * 0.25);
      ctx.bezierCurveTo(mid1, -w * 1.05, mid2, w * 1.25, r1, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();

  // Recessed central obsidian-bronze medallion ringed with chiseled double gold bezel
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.032;
  ctx.beginPath();
  ctx.arc(cx, cy, medR, 0, Math.PI * 2);
  const innerBg = ctx.createRadialGradient(cx, cy - s * 0.04, s * 0.015, cx, cy, medR);
  innerBg.addColorStop(0, '#2A2218');
  innerBg.addColorStop(0.55, '#121014');
  innerBg.addColorStop(1, '#07070A');
  ctx.fillStyle = innerBg;
  ctx.fill();
  ctx.restore();

  // Beveled golden medallion rim
  ctx.save();
  const bezelGrad = ctx.createLinearGradient(cx - medR, cy - medR, cx + medR, cy + medR);
  bezelGrad.addColorStop(0, '#FFFFFF');
  bezelGrad.addColorStop(0.35, '#F4DFAA');
  bezelGrad.addColorStop(0.75, '#9F7A38');
  bezelGrad.addColorStop(1, '#4C3716');
  ctx.strokeStyle = bezelGrad;
  ctx.lineWidth = s * 0.018;
  ctx.beginPath();
  ctx.arc(cx, cy, medR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 248, 224, 0.62)';
  ctx.lineWidth = s * 0.003;
  ctx.beginPath();
  ctx.arc(cx, cy, medR - s * 0.017, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Rising Latin Cross emerging cleanly above the crossbar of the central H
  ctx.save();
  ctx.shadowColor = 'rgba(255, 236, 176, 0.72)';
  ctx.shadowBlur = s * 0.024;
  const crossW = s * 0.025;
  const crossTop = cy - s * 0.195;
  const crossBot = cy + s * 0.01;
  drawBeveledBar(ctx, cx - crossW * 0.5, crossTop, crossW, crossBot - crossTop, s * 0.006, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - s * 0.068, crossTop + s * 0.042, s * 0.136, crossW * 0.94, s * 0.006, BEVEL_GOLD);
  ctx.restore();

  // Sculpted I · H · S monograms across medallion center
  const letterY = cy + s * 0.02;
  const letterH = s * 0.162;
  drawChiseledVectorGlyph(ctx, 'I', cx - s * 0.132, letterY, letterH, BEVEL_GOLD);
  drawChiseledVectorGlyph(ctx, 'H', cx, letterY, letterH, BEVEL_GOLD);
  drawChiseledVectorGlyph(ctx, 'S', cx + s * 0.132, letterY, letterH, BEVEL_GOLD);

  // Three Forged Passion Nails converging cleanly below the H
  const apexX = cx;
  const apexY = cy + s * 0.214;
  const nailAngles = [-0.46, 0, 0.46];
  for (const ang of nailAngles) {
    const len = ang === 0 ? s * 0.088 : s * 0.098;
    const headX = apexX + Math.sin(ang) * len;
    const headY = apexY - Math.cos(ang) * len;
    const nx = Math.cos(ang);
    const ny = Math.sin(ang);

    // Tapered faceted nail shank
    ctx.beginPath();
    ctx.moveTo(apexX, apexY);
    ctx.lineTo(headX - nx * s * 0.0095, headY - ny * s * 0.0095);
    ctx.lineTo(headX, headY);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(apexX, apexY);
    ctx.lineTo(headX + nx * s * 0.0095, headY + ny * s * 0.0095);
    ctx.lineTo(headX, headY);
    ctx.closePath();
    ctx.fillStyle = '#858E9E';
    ctx.fill();

    // Pyramidal forged nail head
    drawPyramidalBoss(ctx, headX, headY, s * 0.025, BEVEL_GOLD, ang + Math.PI * 0.25);
  }
}

// ============================================================================
// 9. TITULUS CRUCIS (INRI Scroll Tablet over Upper Cross Beam)
// ============================================================================
function drawInriTitulus(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 242, 206, 0.36)',
    midColor: 'rgba(182, 146, 94, 0.16)',
    outerColor: 'rgba(48, 36, 22, 0.06)',
    glowRadius: 0.49,
    rayCount: 56,
    rayInner: 0.06,
    rayOuter: 0.46,
    rayAlpha: 0.22,
    centerYOffset: -0.1,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Subtle circular glory nimbus behind cross intersection
  const crossCy = s * 0.605;
  drawEngravedHalo(ctx, cx, crossCy, s * 0.215, s * 0.194, 36, s, '244, 226, 182', 0.42);

  // Monumental upper Latin Cross timbers (chiseled bronze/timber)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.032;

  const vBeamW = s * 0.094;
  const hBeamH = s * 0.088;
  const topY = s * 0.095;
  const botY = s * 0.905;
  const armSpan = s * 0.78;

  drawBeveledBar(ctx, cx - vBeamW * 0.5, topY, vBeamW, botY - topY, s * 0.02, BEVEL_BRONZE);
  drawBeveledBar(ctx, cx - armSpan * 0.5, crossCy - hBeamH * 0.5, armSpan, hBeamH, s * 0.02, BEVEL_BRONZE);

  // Subtle carved grain lines along timbers
  ctx.strokeStyle = 'rgba(255, 240, 210, 0.18)';
  ctx.lineWidth = s * 0.0018;
  for (let i = -2; i <= 2; i++) {
    const gx = cx + i * s * 0.012;
    ctx.beginPath();
    ctx.moveTo(gx, topY + s * 0.02);
    ctx.lineTo(gx, botY - s * 0.02);
    ctx.stroke();
  }
  for (let i = -2; i <= 2; i++) {
    const gy = crossCy + i * s * 0.011;
    ctx.beginPath();
    ctx.moveTo(cx - armSpan * 0.47, gy);
    ctx.lineTo(cx + armSpan * 0.47, gy);
    ctx.stroke();
  }

  // Central chiseled pyramidal cross boss
  drawPyramidalBoss(ctx, cx, crossCy, vBeamW * 1.06, BEVEL_GOLD, 0);
  ctx.restore();

  // Sculpted Titulus Scroll Tablet mounted across upper cross beam
  const tabY = s * 0.315;
  const tabW = s * 0.62;
  const tabH = s * 0.195;
  const x0 = cx - tabW * 0.5;
  const x1 = cx + tabW * 0.5;
  const y0 = tabY - tabH * 0.5;
  const y1 = tabY + tabH * 0.5;
  const curlW = s * 0.056;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
  ctx.shadowBlur = s * 0.036;
  ctx.shadowOffsetY = s * 0.012;

  // Back curled scroll flaps (top-right & bottom-left depth)
  const drawScrollRoll = (rx: number, side: -1 | 1) => {
    const rGrad = ctx.createLinearGradient(rx - curlW * 0.6, y0, rx + curlW * 0.6, y0);
    if (side < 0) {
      rGrad.addColorStop(0, '#5A5854');
      rGrad.addColorStop(0.35, '#EFECE2');
      rGrad.addColorStop(0.7, '#B4AEA2');
      rGrad.addColorStop(1, '#3A3A40');
    } else {
      rGrad.addColorStop(0, '#3A3A40');
      rGrad.addColorStop(0.3, '#B4AEA2');
      rGrad.addColorStop(0.65, '#EFECE2');
      rGrad.addColorStop(1, '#4C4A48');
    }

    ctx.beginPath();
    ctx.moveTo(rx - curlW * 0.45, y0 + s * 0.016);
    ctx.quadraticCurveTo(rx, y0 - s * 0.008, rx + curlW * 0.45, y0 + s * 0.016);
    ctx.lineTo(rx + curlW * 0.45, y1 - s * 0.016);
    ctx.quadraticCurveTo(rx, y1 + s * 0.008, rx - curlW * 0.45, y1 - s * 0.016);
    ctx.closePath();
    ctx.fillStyle = rGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = s * 0.0022;
    ctx.stroke();

    // Inner rolled scroll spiral shadows
    ctx.fillStyle = '#141316';
    ctx.beginPath();
    ctx.ellipse(rx, y0 + s * 0.018, curlW * 0.22, s * 0.008, 0, 0, Math.PI * 2);
    ctx.ellipse(rx, y1 - s * 0.018, curlW * 0.22, s * 0.008, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  drawScrollRoll(x0, -1);
  drawScrollRoll(x1, 1);

  // Main chiseled tablet panel with gentle parchment wave
  ctx.beginPath();
  ctx.moveTo(x0 + curlW * 0.35, y0 + s * 0.012);
  ctx.bezierCurveTo(cx - tabW * 0.18, y0 - s * 0.012, cx + tabW * 0.18, y0 + s * 0.018, x1 - curlW * 0.35, y0 + s * 0.006);
  ctx.lineTo(x1 - curlW * 0.35, y1 - s * 0.006);
  ctx.bezierCurveTo(cx + tabW * 0.18, y1 + s * 0.014, cx - tabW * 0.18, y1 - s * 0.014, x0 + curlW * 0.35, y1 - s * 0.012);
  ctx.closePath();

  const tabGrad = ctx.createLinearGradient(x0, y0, x1, y1);
  tabGrad.addColorStop(0, '#FFFFFF');
  tabGrad.addColorStop(0.28, '#EDE7D8');
  tabGrad.addColorStop(0.72, '#B6B0A4');
  tabGrad.addColorStop(1, '#686A74');
  ctx.fillStyle = tabGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = s * 0.0032;
  ctx.stroke();
  ctx.restore();

  // Recessed inner tablet molding border
  ctx.save();
  const padX = curlW * 0.65;
  const padY = s * 0.024;
  ctx.strokeStyle = 'rgba(32, 28, 26, 0.58)';
  ctx.lineWidth = s * 0.0034;
  ctx.strokeRect(x0 + padX, y0 + padY, tabW - padX * 2, tabH - padY * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = s * 0.0018;
  ctx.strokeRect(x0 + padX + s * 0.004, y0 + padY + s * 0.004, tabW - padX * 2 - s * 0.008, tabH - padY * 2 - s * 0.008);
  ctx.restore();

  // Forged iron fastening studs pinning the Titulus to the cross beam
  drawCircularBoss(ctx, cx, y0 + s * 0.022, s * 0.011, BEVEL_OBSIDIAN, 0.6);
  drawCircularBoss(ctx, cx, y1 - s * 0.022, s * 0.011, BEVEL_OBSIDIAN, 0.6);

  // Deeply chiseled INRI serif inscription (obsidian-cut relief with bright bevel edge!)
  const inriH = s * 0.104;
  const xs = [cx - s * 0.175, cx - s * 0.062, cx + s * 0.066, cx + s * 0.175];
  const letters: ('I' | 'N' | 'R')[] = ['I', 'N', 'R', 'I'];
  for (let i = 0; i < 4; i++) {
    drawChiseledVectorGlyph(ctx, letters[i], xs[i], tabY + s * 0.003, inriH, BEVEL_OBSIDIAN);
  }
  // Engraved diamond interpuncts between letters
  for (const ix of [cx - s * 0.122, cx + s * 0.002, cx + s * 0.125]) {
    drawPyramidalBoss(ctx, ix, tabY + s * 0.004, s * 0.013, BEVEL_OBSIDIAN, Math.PI * 0.25);
  }
}

// ============================================================================
// 10. CELTIC HIGH CROSS (Sculpted Stone Ringed Cross & Knotwork Relief)
// ============================================================================
function drawCelticHighCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const armCy = s * 0.375;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(244, 246, 252, 0.34)',
    midColor: 'rgba(138, 152, 174, 0.16)',
    outerColor: 'rgba(38, 46, 62, 0.06)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.18,
    centerYOffset: -0.1,
  });
  drawCornerTicks(ctx, s, 0.28);

  const ringOuterR = s * 0.228;
  const ringInnerR = s * 0.16;
  const ringMidR = (ringOuterR + ringInnerR) * 0.5;

  // Stepped carved trapezoidal stone plinth at bottom
  drawBeveledBar(ctx, cx - s * 0.215, s * 0.855, s * 0.43, s * 0.048, s * 0.01, BEVEL_STONE);
  drawBeveledBar(ctx, cx - s * 0.155, s * 0.805, s * 0.31, s * 0.055, s * 0.011, BEVEL_STONE);

  // 1. Sculpted Stone Circular Nimbus Ring (behind the cross arms!)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.028;

  const ringGrad = ctx.createLinearGradient(cx - ringOuterR, armCy - ringOuterR, cx + ringOuterR, armCy + ringOuterR);
  ringGrad.addColorStop(0, '#FFFFFF');
  ringGrad.addColorStop(0.45, '#D2CFC6');
  ringGrad.addColorStop(0.8, '#7A808E');
  ringGrad.addColorStop(1, '#3A3F4C');

  ctx.beginPath();
  ctx.arc(cx, armCy, ringOuterR, 0, Math.PI * 2);
  ctx.arc(cx, armCy, ringInnerR, 0, Math.PI * 2, true);
  ctx.fillStyle = ringGrad;
  ctx.fill();

  // Outer & inner stone moldings on the ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.lineWidth = s * 0.0032;
  ctx.beginPath();
  ctx.arc(cx, armCy, ringOuterR - s * 0.004, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#1A1D24';
  ctx.lineWidth = s * 0.0055;
  ctx.beginPath();
  ctx.arc(cx, armCy, ringInnerR + s * 0.003, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Braided Celtic wave cable engraved around the circular ring
  ctx.save();
  ctx.translate(cx, armCy);
  const braidSteps = 120;
  for (const phase of [0, Math.PI]) {
    ctx.beginPath();
    for (let i = 0; i <= braidSteps; i++) {
      const a = (i / braidSteps) * Math.PI * 2;
      const r = ringMidR + Math.sin(a * 16 + phase) * s * 0.015;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#181B22';
    ctx.lineWidth = s * 0.012;
    ctx.stroke();
    ctx.strokeStyle = phase === 0 ? '#EAE6DC' : '#A6ACB8';
    ctx.lineWidth = s * 0.0062;
    ctx.stroke();
  }
  ctx.restore();

  // 2. Sculpted Stone Cross Shaft & Outstretched Arms (passing OVER the ring)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
  ctx.shadowBlur = s * 0.03;

  const shaftTopY = s * 0.102;
  const shaftBotY = s * 0.81;
  const shaftWTop = s * 0.118;
  const shaftWBot = s * 0.148;
  const armW = s * 0.65;
  const armH = s * 0.126;

  // Tapering vertical shaft (beveled trapezoid)
  drawBeveledPolygon(
    ctx,
    [
      [cx - shaftWTop * 0.5, shaftTopY],
      [cx + shaftWTop * 0.5, shaftTopY],
      [cx + shaftWBot * 0.5, shaftBotY],
      [cx - shaftWBot * 0.5, shaftBotY],
    ],
    cx,
    (shaftTopY + shaftBotY) * 0.5,
    BEVEL_STONE,
    0.16,
  );

  // Horizontal arms
  drawBeveledBar(ctx, cx - armW * 0.5, armCy - armH * 0.5, armW, armH, s * 0.018, BEVEL_STONE);

  // Authentic recessed circular armpit hollows (carved dark scallops at inner corners)
  const pitOff = s * 0.088;
  const pitR = s * 0.032;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = cx + sx * pitOff;
      const py = armCy + sy * pitOff;
      ctx.beginPath();
      ctx.arc(px, py, pitR, 0, Math.PI * 2);
      ctx.fillStyle = '#07080B';
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 224, 232, 0.45)';
      ctx.lineWidth = s * 0.0028;
      ctx.stroke();
    }
  }
  ctx.restore();

  // 3. Recessed Knotwork Panels on Shaft & Arms
  const drawKnotPanel = (x: number, y: number, w: number, h: number, vertical: boolean) => {
    ctx.save();
    ctx.fillStyle = '#14171F';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(245, 242, 232, 0.55)';
    ctx.lineWidth = s * 0.0024;
    ctx.strokeRect(x, y, w, h);

    // Interlaced twin-strand figure-8 plait inside panel
    ctx.beginPath();
    ctx.rect(x + s * 0.004, y + s * 0.004, w - s * 0.008, h - s * 0.008);
    ctx.clip();

    const len = vertical ? h : w;
    const thick = vertical ? w : h;
    const cycles = Math.max(2, Math.round(len / (thick * 0.72)));
    const steps = cycles * 24;

    for (const phase of [0, Math.PI]) {
      const tracePlait = () => {
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const along = t * len;
          const across = thick * 0.5 + Math.sin(t * cycles * Math.PI * 2 + phase) * thick * 0.31;
          const px = vertical ? x + across : x + along;
          const py = vertical ? y + along : y + across;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      };
      drawRibbonStroke(ctx, tracePlait, thick * 0.17, thick * 0.05, phase === 0 ? '#ECE8DC' : '#B8BECB', s, 0.65);
    }
    ctx.restore();
  };

  // Lower shaft main knotwork panel
  drawKnotPanel(cx - s * 0.044, armCy + s * 0.115, s * 0.088, s * 0.295, true);
  // Upper shaft panel
  drawKnotPanel(cx - s * 0.036, shaftTopY + s * 0.028, s * 0.072, s * 0.132, true);
  // Left & right arm panels
  drawKnotPanel(cx - armW * 0.455, armCy - s * 0.036, s * 0.17, s * 0.072, false);
  drawKnotPanel(cx + armW * 0.455 - s * 0.17, armCy - s * 0.036, s * 0.17, s * 0.072, false);

  // 4. Sculpted Central High Boss & 4 Cardinal Rivet Bosses
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = s * 0.022;
  drawCircularBoss(ctx, cx, armCy, s * 0.068, BEVEL_STONE, 0.85);
  drawCircularBoss(ctx, cx, armCy, s * 0.038, BEVEL_GOLD, 0.9);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    drawCircularBoss(ctx, cx + Math.cos(a) * s * 0.065, armCy + Math.sin(a) * s * 0.065, s * 0.015, BEVEL_STONE, 0.72);
  }
  ctx.restore();
}

// ============================================================================
// 11. MALTESE CROSS (Razor-Faceted 8-Pointed Four-V Arrowhead Cross)
// ============================================================================
function drawMalteseCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(244, 248, 255, 0.36)',
    midColor: 'rgba(130, 152, 184, 0.16)',
    outerColor: 'rgba(32, 42, 62, 0.06)',
    glowRadius: 0.48,
    rayCount: 32,
    rayInner: 0.06,
    rayOuter: 0.46,
    rayAlpha: 0.22,
  });
  drawCornerTicks(ctx, s, 0.3);

  // Crisp octagonal + circular heraldic architectural reticle
  drawEngravedHalo(ctx, cx, cy, s * 0.438, s * 0.415, 32, s, '218, 228, 244', 0.45);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.032;

  const rTip = s * 0.422;
  const rNotch = s * 0.288;
  const halfAng = 0.415; // ~23.8 deg half-spread of each V-arrowhead arm

  // Helper to evaluate directional lighting color for any triangular facet
  const facetColor = (nx: number, ny: number): string => {
    const len = Math.hypot(nx, ny) || 1;
    const dot = (nx / len) * -0.7071 + (ny / len) * -0.7071;
    if (dot > 0.52) return '#FFFFFF';
    if (dot > 0.18) return '#E6ECF5';
    if (dot > -0.15) return '#B8C2D2';
    if (dot > -0.5) return '#758298';
    return '#3D4657';
  };

  for (let i = 0; i < 4; i++) {
    const baseA = i * Math.PI * 0.5 - Math.PI * 0.5;
    const aL = baseA - halfAng;
    const aR = baseA + halfAng;

    const tipL: [number, number] = [Math.cos(aL) * rTip, Math.sin(aL) * rTip];
    const tipR: [number, number] = [Math.cos(aR) * rTip, Math.sin(aR) * rTip];
    const notch: [number, number] = [Math.cos(baseA) * rNotch, Math.sin(baseA) * rNotch];
    const spineMid: [number, number] = [Math.cos(baseA) * (rNotch * 0.62), Math.sin(baseA) * (rNotch * 0.62)];

    // Left outer wing bevel facet
    const nL = [Math.cos(baseA - Math.PI * 0.42), Math.sin(baseA - Math.PI * 0.42)];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tipL[0], tipL[1]);
    ctx.lineTo(spineMid[0], spineMid[1]);
    ctx.closePath();
    ctx.fillStyle = facetColor(nL[0], nL[1]);
    ctx.fill();

    // Right outer wing bevel facet
    const nR = [Math.cos(baseA + Math.PI * 0.42), Math.sin(baseA + Math.PI * 0.42)];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(spineMid[0], spineMid[1]);
    ctx.lineTo(tipR[0], tipR[1]);
    ctx.closePath();
    ctx.fillStyle = facetColor(nR[0], nR[1]);
    ctx.fill();

    // Left V-notch inner bevel facet
    const nNL = [Math.cos(baseA - 0.18), Math.sin(baseA - 0.18)];
    ctx.beginPath();
    ctx.moveTo(spineMid[0], spineMid[1]);
    ctx.lineTo(tipL[0], tipL[1]);
    ctx.lineTo(notch[0], notch[1]);
    ctx.closePath();
    ctx.fillStyle = facetColor(nNL[0] * 0.7 + nL[0] * 0.3, nNL[1] * 0.7 + nL[1] * 0.3);
    ctx.fill();

    // Right V-notch inner bevel facet
    const nNR = [Math.cos(baseA + 0.18), Math.sin(baseA + 0.18)];
    ctx.beginPath();
    ctx.moveTo(spineMid[0], spineMid[1]);
    ctx.lineTo(notch[0], notch[1]);
    ctx.lineTo(tipR[0], tipR[1]);
    ctx.closePath();
    ctx.fillStyle = facetColor(nNR[0] * 0.7 + nR[0] * 0.3, nNR[1] * 0.7 + nR[1] * 0.3);
    ctx.fill();

    // Recessed inner V-border engraving
    const sc = 0.84;
    ctx.strokeStyle = 'rgba(18, 22, 32, 0.52)';
    ctx.lineWidth = s * 0.0042;
    ctx.beginPath();
    ctx.moveTo(Math.cos(baseA) * s * 0.065, Math.sin(baseA) * s * 0.065);
    ctx.lineTo(tipL[0] * sc, tipL[1] * sc);
    ctx.lineTo(notch[0] * 0.91, notch[1] * 0.91);
    ctx.lineTo(tipR[0] * sc, tipR[1] * sc);
    ctx.closePath();
    ctx.stroke();

    // Crisp outer specular rim & central ridge spine highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = s * 0.0026;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tipL[0], tipL[1]);
    ctx.lineTo(notch[0], notch[1]);
    ctx.lineTo(tipR[0], tipR[1]);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = s * 0.0024;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(notch[0], notch[1]);
    ctx.stroke();
  }

  // Faceted octagonal central reliquary boss
  const octPts: [number, number][] = [];
  const octR = s * 0.072;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    octPts.push([Math.cos(a) * octR, Math.sin(a) * octR]);
  }
  drawBeveledPolygon(ctx, octPts, 0, 0, BEVEL_SILVER, 0.38);
  drawCircularBoss(ctx, 0, 0, s * 0.032, BEVEL_GOLD, 0.9);
  ctx.restore();
}

// ============================================================================
// 12. CROSS PATTÉE (Concave Flared Templar / Cathedral Cross & Medallion)
// ============================================================================
function drawCrossPattee(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 232, 198, 0.34)',
    midColor: 'rgba(186, 62, 54, 0.16)',
    outerColor: 'rgba(54, 18, 22, 0.06)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.2,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Outer cathedral seal ring with 12 gilt nailhead bosses
  drawEngravedHalo(ctx, cx, cy, s * 0.442, s * 0.418, 0, s, '236, 214, 174', 0.58);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
    drawCircularBoss(ctx, cx + Math.cos(a) * s * 0.43, cy + Math.sin(a) * s * 0.43, s * 0.011, BEVEL_GOLD, 0.72);
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.032;

  const rOuter = s * 0.398;
  const halfArc = 0.455; // ~26 deg half flare
  const waist = s * 0.044;

  // Draw 4 concave-flared Cross Pattée arms
  for (let i = 0; i < 4; i++) {
    const baseA = i * Math.PI * 0.5 - Math.PI * 0.5;
    ctx.save();
    ctx.rotate(baseA);

    const traceArm = (scaleOuter: number, scaleWaist: number) => {
      const ro = rOuter * scaleOuter;
      const w = waist * scaleWaist;
      const aSpan = halfArc * (scaleOuter < 1 ? 0.86 : 1);
      const ex = Math.cos(aSpan) * ro;
      const ey = Math.sin(aSpan) * ro;

      ctx.beginPath();
      ctx.moveTo(0, -w);
      ctx.quadraticCurveTo(ro * 0.46, -w * 1.08, ex, -ey);
      ctx.arc(0, 0, ro, -aSpan, aSpan, false);
      ctx.quadraticCurveTo(ro * 0.46, w * 1.08, 0, w);
      ctx.closePath();
    };

    // Outer metallic gold/ivory beveled arm body
    traceArm(1.0, 1.0);
    const armGrad = ctx.createLinearGradient(0, -rOuter * 0.45, rOuter, rOuter * 0.45);
    armGrad.addColorStop(0, '#FFFFFF');
    armGrad.addColorStop(0.42, '#EADEC4');
    armGrad.addColorStop(0.78, '#9A7D49');
    armGrad.addColorStop(1, '#4C391D');
    ctx.fillStyle = armGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = s * 0.003;
    ctx.stroke();

    // Recessed inner crimson enamel bay
    traceArm(0.915, 0.62);
    const enamelGrad = ctx.createRadialGradient(rOuter * 0.52, -s * 0.025, s * 0.01, rOuter * 0.52, 0, rOuter * 0.45);
    enamelGrad.addColorStop(0, '#FFAE96');
    enamelGrad.addColorStop(0.4, '#C82C36');
    enamelGrad.addColorStop(0.82, '#6A121A');
    enamelGrad.addColorStop(1, '#2B070B');
    ctx.fillStyle = enamelGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(12, 8, 10, 0.72)';
    ctx.lineWidth = s * 0.004;
    ctx.stroke();

    // Engraved concentric cathedral arcs inside enamel field
    ctx.strokeStyle = 'rgba(255, 232, 194, 0.45)';
    ctx.lineWidth = s * 0.0022;
    for (const frac of [0.58, 0.74]) {
      ctx.beginPath();
      ctx.arc(0, 0, rOuter * frac, -halfArc * 0.54, halfArc * 0.54);
      ctx.stroke();
    }

    // Raised longitudinal sculpted spine ridge down arm center
    ctx.beginPath();
    ctx.moveTo(s * 0.08, 0);
    ctx.lineTo(rOuter * 0.92, -s * 0.008);
    ctx.lineTo(rOuter * 0.95, 0);
    ctx.lineTo(rOuter * 0.92, s * 0.008);
    ctx.closePath();
    ctx.fillStyle = '#FFF5DB';
    ctx.fill();

    ctx.restore();
  }

  // Engraved Concentric Central Cathedral Medallion
  const medR = s * 0.122;
  drawCircularBoss(ctx, 0, 0, medR, BEVEL_GOLD, 0.85);

  ctx.beginPath();
  ctx.arc(0, 0, medR * 0.78, 0, Math.PI * 2);
  ctx.fillStyle = '#120D10';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 240, 200, 0.72)';
  ctx.lineWidth = s * 0.0032;
  ctx.stroke();

  // 16 pearl studs around medallion ring
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * medR * 0.88, Math.sin(a) * medR * 0.88, s * 0.0042, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF6DC';
    ctx.fill();
  }

  // Crisp luminous mini Greek crosslet at medallion heart
  const mSpan = medR * 1.1;
  const mBeam = medR * 0.24;
  drawBeveledBar(ctx, -mBeam * 0.5, -mSpan * 0.5, mBeam, mSpan, s * 0.005, BEVEL_GOLD);
  drawBeveledBar(ctx, -mSpan * 0.5, -mBeam * 0.5, mSpan, mBeam, s * 0.005, BEVEL_GOLD);
  drawPyramidalBoss(ctx, 0, 0, mBeam * 1.1, BEVEL_GOLD, 0);
  ctx.restore();
}

// ============================================================================
// 13. CROSS FLEURY (Beveled Cross Terminating in Sculpted Fleur-de-Lis Buds)
// ============================================================================
function drawCrossFleury(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 248, 224, 0.38)',
    midColor: 'rgba(202, 168, 92, 0.16)',
    outerColor: 'rgba(48, 40, 24, 0.06)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.07,
    rayOuter: 0.46,
    rayAlpha: 0.22,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Subtle Gothic quatrefoil hairline compass frame
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(240, 224, 184, 0.28)';
  ctx.lineWidth = s * 0.0024;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * s * 0.22, Math.sin(a) * s * 0.22, s * 0.215, a - Math.PI * 0.62, a + Math.PI * 0.62);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.44, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(240, 224, 184, 0.18)';
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.03;

  const armReach = s * 0.255;
  const beamW = s * 0.072;

  // Main 4-facet beveled cross stems
  drawBeveledBar(ctx, -beamW * 0.5, -armReach, beamW, armReach * 2, s * 0.018, BEVEL_GOLD);
  drawBeveledBar(ctx, -armReach, -beamW * 0.5, armReach * 2, beamW, s * 0.018, BEVEL_GOLD);

  // Sculpted diagonal corner leaf-spurs tucked at cross armpits
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    drawFacetedRay(ctx, 0, 0, a, s * 0.052, s * 0.138, s * 0.016, '#FFF7DF', '#8F703B');
  }

  // Sculpted Tri-Petal Fleur-de-Lis Terminal Bud on all 4 arms
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI * 0.5);

    const colY = -armReach;
    const tipY = -s * 0.435;

    // Central spear petal (split light left / shaded right)
    ctx.beginPath();
    ctx.moveTo(0, colY + s * 0.005);
    ctx.bezierCurveTo(-s * 0.048, colY - s * 0.06, -s * 0.036, tipY + s * 0.06, 0, tipY);
    ctx.lineTo(0, colY + s * 0.005);
    ctx.closePath();
    const pLit = ctx.createLinearGradient(-s * 0.04, colY, 0, tipY);
    pLit.addColorStop(0, '#FFFDF5');
    pLit.addColorStop(0.5, '#F4E3B6');
    pLit.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = pLit;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, colY + s * 0.005);
    ctx.bezierCurveTo(s * 0.048, colY - s * 0.06, s * 0.036, tipY + s * 0.06, 0, tipY);
    ctx.lineTo(0, colY + s * 0.005);
    ctx.closePath();
    const pShade = ctx.createLinearGradient(0, tipY, s * 0.04, colY);
    pShade.addColorStop(0, '#D4B678');
    pShade.addColorStop(0.6, '#8F6F36');
    pShade.addColorStop(1, '#4C3819');
    ctx.fillStyle = pShade;
    ctx.fill();

    // Two gracefully out-curling lateral scroll petals
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * s * 0.012, colY);
      ctx.bezierCurveTo(
        side * s * 0.055,
        colY - s * 0.135,
        side * s * 0.145,
        colY - s * 0.105,
        side * s * 0.125,
        colY - s * 0.012,
      );
      ctx.bezierCurveTo(
        side * s * 0.115,
        colY + s * 0.025,
        side * s * 0.075,
        colY + s * 0.018,
        side * s * 0.078,
        colY - s * 0.015,
      );
      ctx.bezierCurveTo(
        side * s * 0.088,
        colY - s * 0.058,
        side * s * 0.045,
        colY - s * 0.072,
        side * s * 0.025,
        colY + s * 0.008,
      );
      ctx.closePath();

      const latGrad = ctx.createLinearGradient(0, colY - s * 0.12, side * s * 0.13, colY + s * 0.02);
      latGrad.addColorStop(0, side < 0 ? '#FFFFFF' : '#EFE0B8');
      latGrad.addColorStop(0.55, side < 0 ? '#DFC78E' : '#9B7A3E');
      latGrad.addColorStop(1, '#4D3818');
      ctx.fillStyle = latGrad;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = s * 0.0022;
      ctx.stroke();

      // Luminous terminal curl pearl
      drawCircularBoss(ctx, side * s * 0.095, colY - s * 0.004, s * 0.013, BEVEL_GOLD, 0.8);
    }

    // Heraldic beveled collar binding the bud to the arm
    drawBeveledBar(ctx, -beamW * 0.72, colY - s * 0.013, beamW * 1.44, s * 0.026, s * 0.006, BEVEL_GOLD);
    drawCircularBoss(ctx, 0, colY, s * 0.013, BEVEL_GOLD, 0.9);
    ctx.restore();
  }

  // Central diamond-faceted reliquary boss
  drawPyramidalBoss(ctx, 0, 0, beamW * 1.24, BEVEL_GOLD, Math.PI * 0.25);
  drawCircularBoss(ctx, 0, 0, s * 0.024, BEVEL_GOLD, 0.92);
  ctx.restore();
}

// ============================================================================
// 14. TAU CROSS (Franciscan T-Cross with Timber Grain & Knotted Cord Halo)
// ============================================================================
function drawTauCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 232, 184, 0.36)',
    midColor: 'rgba(178, 122, 58, 0.18)',
    outerColor: 'rgba(54, 34, 16, 0.07)',
    glowRadius: 0.49,
    rayCount: 40,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.2,
    centerYOffset: -0.04,
  });
  drawCornerTicks(ctx, s, 0.28);

  // 1. Franciscan Knotted Cincture Cord Halo (braided double-strand circular rope + 3 vow knots)
  const cordR = s * 0.405;
  ctx.save();
  ctx.translate(cx, cy);
  const steps = 160;
  for (const strand of [
    { phase: 0, color: '#EFE5CE' },
    { phase: Math.PI, color: '#A6885E' },
  ]) {
    const traceCord = () => {
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const r = cordR + Math.sin(a * 28 + strand.phase) * s * 0.008;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    drawRibbonStroke(ctx, traceCord, s * 0.015, s * 0.004, strand.color, s, 0.62);
  }

  // Three iconic Franciscan triple-wrapped vow knots along the lower arc (Poverty, Chastity, Obedience)
  const knotAngles = [Math.PI * 0.28, Math.PI * 0.5, Math.PI * 0.72];
  for (const ka of knotAngles) {
    ctx.save();
    ctx.rotate(ka);
    ctx.translate(cordR, 0);
    // 3 tight corded barrel coils stacked along tangent
    for (const offY of [-s * 0.016, 0, s * 0.016]) {
      ctx.beginPath();
      ctx.ellipse(0, offY, s * 0.023, s * 0.01, 0, 0, Math.PI * 2);
      const kGrad = ctx.createLinearGradient(-s * 0.022, offY - s * 0.008, s * 0.022, offY + s * 0.008);
      kGrad.addColorStop(0, '#FFFFFF');
      kGrad.addColorStop(0.45, '#DFC89F');
      kGrad.addColorStop(1, '#584126');
      ctx.fillStyle = kGrad;
      ctx.fill();
      ctx.strokeStyle = '#140F0B';
      ctx.lineWidth = s * 0.003;
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  // Subtle concentric devotional inner ring
  ctx.save();
  ctx.strokeStyle = 'rgba(235, 210, 168, 0.25)';
  ctx.lineWidth = s * 0.0022;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.345, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 2. Monumental Franciscan Tau (Τ) Cross in Chiseled Timber
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.036;

  // Slightly flared antique Assisi vertical stipes
  const stemPts: [number, number][] = [
    [cx - s * 0.056, s * 0.275],
    [cx + s * 0.056, s * 0.275],
    [cx + s * 0.078, s * 0.805],
    [cx - s * 0.078, s * 0.805],
  ];
  drawBeveledPolygon(ctx, stemPts, cx, s * 0.54, BEVEL_BRONZE, 0.22);

  // Flared horizontal top patibulum beam
  const topPts: [number, number][] = [
    [cx - s * 0.315, s * 0.225],
    [cx + s * 0.315, s * 0.225],
    [cx + s * 0.292, s * 0.352],
    [cx - s * 0.292, s * 0.352],
  ];
  drawBeveledPolygon(ctx, topPts, cx, s * 0.288, BEVEL_BRONZE, 0.22);
  ctx.restore();

  // Chiseled directional timber-grain striations clipped inside the Tau silhouette
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(stemPts[0][0], stemPts[0][1]);
  for (let i = 1; i < stemPts.length; i++) ctx.lineTo(stemPts[i][0], stemPts[i][1]);
  ctx.closePath();
  ctx.clip();
  for (let i = -5; i <= 5; i++) {
    const gx = cx + i * s * 0.013;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 244, 220, 0.16)' : 'rgba(28, 16, 8, 0.28)';
    ctx.lineWidth = s * 0.0024;
    ctx.beginPath();
    ctx.moveTo(gx, s * 0.33);
    ctx.bezierCurveTo(gx + s * 0.008 * Math.sin(i), s * 0.52, gx - s * 0.006 * Math.cos(i), s * 0.68, gx * 1.003, s * 0.81);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(topPts[0][0], topPts[0][1]);
  for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i][0], topPts[i][1]);
  ctx.closePath();
  ctx.clip();
  for (let i = -4; i <= 4; i++) {
    const gy = s * 0.288 + i * s * 0.012;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 244, 220, 0.17)' : 'rgba(28, 16, 8, 0.28)';
    ctx.lineWidth = s * 0.0024;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.31, gy);
    ctx.bezierCurveTo(cx - s * 0.1, gy + s * 0.006 * Math.sin(i), cx + s * 0.1, gy - s * 0.006 * Math.cos(i), cx + s * 0.31, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Mortise timber dowel pegs + radiant incised Greek crosslet at the T-junction heart
  const jY = s * 0.292;
  drawCircularBoss(ctx, cx - s * 0.22, jY, s * 0.012, BEVEL_GOLD, 0.72);
  drawCircularBoss(ctx, cx + s * 0.22, jY, s * 0.012, BEVEL_GOLD, 0.72);
  drawCircularBoss(ctx, cx, s * 0.715, s * 0.013, BEVEL_GOLD, 0.72);

  // Incised radiant gold crosslet at junction
  const icSpan = s * 0.068;
  const icBeam = s * 0.016;
  drawBeveledBar(ctx, cx - icBeam * 0.5, jY - icSpan * 0.5, icBeam, icSpan, s * 0.004, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - icSpan * 0.5, jY - icBeam * 0.5, icSpan, icBeam, s * 0.004, BEVEL_GOLD);
}

// ============================================================================
// 15. ANCHOR CROSS (Crux Dissimulata — Early Catacomb Anchor-Cross & Rope)
// ============================================================================
function drawAnchorCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(222, 244, 255, 0.34)',
    midColor: 'rgba(72, 134, 178, 0.18)',
    outerColor: 'rgba(20, 42, 68, 0.07)',
    glowRadius: 0.49,
    rayCount: 36,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.16,
    centerYOffset: -0.02,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Outer catacomb seal circle & subtle wave arcs
  drawEngravedHalo(ctx, cx, cy, s * 0.438, s * 0.415, 48, s, '196, 224, 242', 0.48);

  // Helper to trace the sinuous coiled maritime rope
  const traceRopeBack = () => {
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.036, s * 0.188);
    ctx.bezierCurveTo(cx + s * 0.18, s * 0.21, cx + s * 0.19, s * 0.34, cx + s * 0.02, s * 0.415);
    ctx.bezierCurveTo(cx - s * 0.145, s * 0.485, cx - s * 0.165, s * 0.61, cx + s * 0.01, s * 0.665);
    ctx.bezierCurveTo(cx + s * 0.165, s * 0.715, cx + s * 0.245, s * 0.665, cx + s * 0.265, s * 0.585);
  };

  const ropeGrad = ctx.createLinearGradient(cx - s * 0.2, s * 0.18, cx + s * 0.25, s * 0.72);
  ropeGrad.addColorStop(0, '#FFF8E4');
  ropeGrad.addColorStop(0.5, '#D4BA8B');
  ropeGrad.addColorStop(1, '#6E5634');

  // Draw rope back layer first
  drawRibbonStroke(ctx, traceRopeBack, s * 0.026, s * 0.006, ropeGrad, s, 0.68);

  // 1. Anchor Cross Main Forged Metal Body
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.032;

  // Top mooring ring
  const ringCy = s * 0.172;
  const ringR = s * 0.056;
  const ringGrad = ctx.createLinearGradient(cx - ringR, ringCy - ringR, cx + ringR, ringCy + ringR);
  ringGrad.addColorStop(0, '#FFFFFF');
  ringGrad.addColorStop(0.5, '#C8D6E6');
  ringGrad.addColorStop(1, '#4C596B');
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = s * 0.024;
  ctx.beginPath();
  ctx.arc(cx, ringCy, ringR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = s * 0.004;
  ctx.beginPath();
  ctx.arc(cx, ringCy, ringR - s * 0.005, Math.PI * 0.9, Math.PI * 1.9);
  ctx.stroke();

  // Vertical shank (subtly tapering broader toward crown)
  const shankTop = s * 0.215;
  const shankBot = s * 0.785;
  drawBeveledPolygon(
    ctx,
    [
      [cx - s * 0.024, shankTop],
      [cx + s * 0.024, shankTop],
      [cx + s * 0.034, shankBot],
      [cx - s * 0.034, shankBot],
    ],
    cx,
    (shankTop + shankBot) * 0.5,
    BEVEL_SILVER,
    0.26,
  );

  // Prominent Latin Crossbar Stock
  const barY = s * 0.32;
  const barW = s * 0.455;
  const barH = s * 0.048;
  drawBeveledBar(ctx, cx - barW * 0.5, barY - barH * 0.5, barW, barH, s * 0.012, BEVEL_SILVER);
  // Collared end knobs on crossbar
  drawCircularBoss(ctx, cx - barW * 0.5, barY, s * 0.026, BEVEL_SILVER, 0.85);
  drawCircularBoss(ctx, cx + barW * 0.5, barY, s * 0.026, BEVEL_SILVER, 0.85);

  // Sweeping Crescent Anchor Crown & Curved Arms
  const crownY = s * 0.775;
  const armSpanX = s * 0.285;
  const flukeY = s * 0.575;
  const traceArms = () => {
    ctx.beginPath();
    ctx.moveTo(cx - armSpanX, flukeY);
    ctx.bezierCurveTo(cx - s * 0.255, s * 0.725, cx - s * 0.145, crownY + s * 0.02, cx, crownY);
    ctx.bezierCurveTo(cx + s * 0.145, crownY + s * 0.02, cx + s * 0.255, s * 0.725, cx + armSpanX, flukeY);
  };
  const armMetal = ctx.createLinearGradient(cx - armSpanX, flukeY, cx + armSpanX, crownY);
  armMetal.addColorStop(0, '#FFFFFF');
  armMetal.addColorStop(0.45, '#DCE6F2');
  armMetal.addColorStop(0.82, '#7B8A9F');
  armMetal.addColorStop(1, '#444F61');
  drawRibbonStroke(ctx, traceArms, s * 0.044, s * 0.005, armMetal, s, 0.9);

  // Sharp Barbed Triangular Flukes (Palms) at left & right tips
  for (const side of [-1, 1]) {
    const fx = cx + side * armSpanX;
    const fy = flukeY;
    const tipX = fx + side * s * 0.028;
    const tipY = fy - s * 0.072;
    const barbOutX = fx + side * s * 0.056;
    const barbOutY = fy + s * 0.036;
    const barbInX = fx - side * s * 0.048;
    const barbInY = fy + s * 0.015;
    drawBeveledPolygon(
      ctx,
      [
        [tipX, tipY],
        [barbOutX, barbOutY],
        [fx, fy + s * 0.012],
        [barbInX, barbInY],
      ],
      fx,
      fy - s * 0.01,
      BEVEL_SILVER,
      0.34,
    );
  }

  // Lower crown finial boss & central cross intersection boss
  drawPyramidalBoss(ctx, cx, crownY + s * 0.015, s * 0.054, BEVEL_SILVER, Math.PI * 0.25);
  drawPyramidalBoss(ctx, cx, barY, s * 0.068, BEVEL_GOLD, Math.PI * 0.25);
  ctx.restore();

  // Over-weave clip: rope passes OVER the vertical shank around mid-height (y = 0.42 & 0.65)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, s * 0.422, s * 0.072, 0, Math.PI * 2);
  ctx.arc(cx, s * 0.662, s * 0.075, 0, Math.PI * 2);
  ctx.clip();
  drawRibbonStroke(ctx, traceRopeBack, s * 0.026, s * 0.006, ropeGrad, s, 0.72);
  ctx.restore();
}

// ============================================================================
// 16. PATRIARCHAL CROSS (Double-Barred Lorraine / Archiepiscopal Cross)
// ============================================================================
function drawPatriarchalCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 245, 210, 0.38)',
    midColor: 'rgba(198, 158, 78, 0.17)',
    outerColor: 'rgba(54, 40, 20, 0.06)',
    glowRadius: 0.49,
    rayCount: 56,
    rayInner: 0.06,
    rayOuter: 0.46,
    rayAlpha: 0.22,
    centerYOffset: -0.07,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Architectural pointed cathedral frame border
  ctx.save();
  const m = s * 0.1;
  ctx.strokeStyle = 'rgba(240, 222, 180, 0.26)';
  ctx.lineWidth = s * 0.0022;
  ctx.beginPath();
  ctx.moveTo(m, s - m);
  ctx.lineTo(m, s * 0.34);
  ctx.quadraticCurveTo(m, s * 0.12, cx, s * 0.075);
  ctx.quadraticCurveTo(s - m, s * 0.12, s - m, s * 0.34);
  ctx.lineTo(s - m, s - m);
  ctx.closePath();
  ctx.stroke();

  // Twin circular glory rings behind upper & lower intersections
  const upperY = s * 0.282;
  const lowerY = s * 0.475;
  ctx.strokeStyle = 'rgba(255, 244, 210, 0.38)';
  ctx.lineWidth = s * 0.0028;
  ctx.beginPath();
  ctx.arc(cx, upperY, s * 0.115, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, lowerY, s * 0.175, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Two-stepped Calvary base pedestal
  drawBeveledBar(ctx, cx - s * 0.2, s * 0.858, s * 0.4, s * 0.04, s * 0.009, BEVEL_STONE);
  drawBeveledBar(ctx, cx - s * 0.135, s * 0.822, s * 0.27, s * 0.04, s * 0.009, BEVEL_STONE);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.032;

  const beamW = s * 0.056;
  const topY = s * 0.115;
  const botY = s * 0.826;
  const upperW = s * 0.345;
  const upperH = s * 0.05;
  const lowerW = s * 0.56;
  const lowerH = s * 0.056;

  // Vertical stipes
  drawBeveledBar(ctx, cx - beamW * 0.5, topY, beamW, botY - topY, s * 0.015, BEVEL_GOLD);
  // Upper shorter crossbar
  drawBeveledBar(ctx, cx - upperW * 0.5, upperY - upperH * 0.5, upperW, upperH, s * 0.013, BEVEL_GOLD);
  // Lower main crossbar
  drawBeveledBar(ctx, cx - lowerW * 0.5, lowerY - lowerH * 0.5, lowerW, lowerH, s * 0.015, BEVEL_GOLD);

  // Beveled stepped architectural terminal caps on all 5 exposed ends
  const drawTerminalCap = (tx: number, ty: number, vertical: boolean, span: number) => {
    const capT = s * 0.022;
    const capW = span * 1.48;
    if (vertical) {
      drawBeveledBar(ctx, tx - capW * 0.5, ty - capT * 0.5, capW, capT, s * 0.006, BEVEL_GOLD);
      drawCircularBoss(ctx, tx, ty - capT * 0.9, s * 0.014, BEVEL_GOLD, 0.88);
    } else {
      drawBeveledBar(ctx, tx - capT * 0.5, ty - capW * 0.5, capT, capW, s * 0.006, BEVEL_GOLD);
      const dir = tx < cx ? -1 : 1;
      drawCircularBoss(ctx, tx + dir * capT * 0.9, ty, s * 0.014, BEVEL_GOLD, 0.88);
    }
  };

  drawTerminalCap(cx, topY + s * 0.008, true, beamW);
  drawTerminalCap(cx - upperW * 0.5, upperY, false, upperH);
  drawTerminalCap(cx + upperW * 0.5, upperY, false, upperH);
  drawTerminalCap(cx - lowerW * 0.5, lowerY, false, lowerH);
  drawTerminalCap(cx + lowerW * 0.5, lowerY, false, lowerH);

  // Sculpted intersection bosses
  drawPyramidalBoss(ctx, cx, upperY, beamW * 1.18, BEVEL_GOLD, Math.PI * 0.25);
  drawCircularBoss(ctx, cx, upperY, s * 0.018, BEVEL_GOLD, 0.9);
  drawPyramidalBoss(ctx, cx, lowerY, beamW * 1.32, BEVEL_GOLD, Math.PI * 0.25);
  drawCircularBoss(ctx, cx, lowerY, s * 0.024, BEVEL_GOLD, 0.92);
  ctx.restore();
}

// ============================================================================
// 17. PAPAL CROSS (Triple-Barred Ceremonial Ferula with Graduated Arms)
// ============================================================================
function drawPapalCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 244, 198, 0.42)',
    midColor: 'rgba(214, 162, 68, 0.19)',
    outerColor: 'rgba(72, 24, 24, 0.08)',
    glowRadius: 0.49,
    rayCount: 72,
    rayInner: 0.05,
    rayOuter: 0.47,
    rayAlpha: 0.24,
    centerYOffset: -0.09,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Ceremonial liturgical mandorla glory rings behind the three graduated bars
  ctx.save();
  for (let i = 0; i < 2; i++) {
    ctx.strokeStyle = i === 0 ? 'rgba(255, 244, 206, 0.44)' : 'rgba(232, 204, 148, 0.22)';
    ctx.lineWidth = i === 0 ? s * 0.003 : s * 0.0018;
    ctx.beginPath();
    ctx.ellipse(cx, s * 0.39, s * (0.295 + i * 0.042), s * (0.315 + i * 0.042), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Three-tiered ceremonial reliquary pedestal
  drawBeveledBar(ctx, cx - s * 0.215, s * 0.865, s * 0.43, s * 0.036, s * 0.008, BEVEL_STONE);
  drawBeveledBar(ctx, cx - s * 0.155, s * 0.832, s * 0.31, s * 0.036, s * 0.008, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - s * 0.098, s * 0.802, s * 0.196, s * 0.034, s * 0.008, BEVEL_GOLD);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.034;

  const beamW = s * 0.048;
  const topY = s * 0.11;
  const botY = s * 0.806;

  // Main ceremonial vertical staff
  drawBeveledBar(ctx, cx - beamW * 0.5, topY, beamW, botY - topY, s * 0.013, BEVEL_GOLD);

  // Three graduated crossbars (Teacher · Priest · Shepherd)
  const bars = [
    { y: s * 0.228, w: s * 0.245, h: s * 0.04, orbR: s * 0.02 },
    { y: s * 0.365, w: s * 0.395, h: s * 0.044, orbR: s * 0.022 },
    { y: s * 0.515, w: s * 0.555, h: s * 0.048, orbR: s * 0.024 },
  ];

  for (const b of bars) {
    drawBeveledBar(ctx, cx - b.w * 0.5, b.y - b.h * 0.5, b.w, b.h, s * 0.012, BEVEL_GOLD);
    // Collared orb finials on left & right ends
    for (const side of [-1, 1]) {
      const ex = cx + side * b.w * 0.5;
      drawBeveledBar(ctx, ex - s * 0.008, b.y - b.h * 0.7, s * 0.016, b.h * 1.4, s * 0.004, BEVEL_GOLD);
      drawCircularBoss(ctx, ex + side * (b.orbR * 0.82), b.y, b.orbR, BEVEL_GOLD, 0.88);
    }
  }

  // Apex finial collar + gleaming orb
  drawBeveledBar(ctx, cx - beamW * 0.72, topY - s * 0.008, beamW * 1.44, s * 0.018, s * 0.004, BEVEL_GOLD);
  drawCircularBoss(ctx, cx, topY - s * 0.022, s * 0.022, BEVEL_GOLD, 0.92);

  // Ceremonial jeweled medallions at all three bar intersections
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const outerR = s * (0.032 + i * 0.005);
    drawCircularBoss(ctx, cx, b.y, outerR, BEVEL_GOLD, 0.88);
    drawCircularBoss(ctx, cx, b.y, outerR * 0.56, i === 2 ? BEVEL_CRIMSON : BEVEL_GOLD, 0.9);
  }
  ctx.restore();
}

// ============================================================================
// 18. CANTERBURY CROSS (Anglo-Saxon Four Triangular Flare-Arms & Inscribed Circle)
// ============================================================================
function drawCanterburyCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(250, 246, 232, 0.36)',
    midColor: 'rgba(164, 158, 146, 0.16)',
    outerColor: 'rgba(42, 46, 58, 0.06)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.18,
  });
  drawCornerTicks(ctx, s, 0.3);

  const rOuter = s * 0.422;
  const rInnerRim = s * 0.398;
  const sqHalf = s * 0.072;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.032;

  // 1. Inscribed Outer Circular Beveled Brooch Rim (connecting all 4 arm corners!)
  const rimGrad = ctx.createLinearGradient(-rOuter, -rOuter, rOuter, rOuter);
  rimGrad.addColorStop(0, '#FFFFFF');
  rimGrad.addColorStop(0.42, '#DDD8CC');
  rimGrad.addColorStop(0.78, '#848A98');
  rimGrad.addColorStop(1, '#3D424F');
  ctx.beginPath();
  ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
  ctx.arc(0, 0, rInnerRim, 0, Math.PI * 2, true);
  ctx.fillStyle = rimGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.lineWidth = s * 0.0026;
  ctx.beginPath();
  ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
  ctx.stroke();

  // 2. Four Broad Triangular Anglo-Saxon Flare-Arms meeting the Central Square
  const armHalfAng = 0.59; // ~33.8 deg half-spread along the inscribed circle
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI * 0.5);

    const ex = Math.sin(armHalfAng) * rOuter;
    const ey = -Math.cos(armHalfAng) * rOuter;

    // Outer silver-gold beveled triangular arm
    ctx.beginPath();
    ctx.moveTo(-sqHalf, -sqHalf);
    ctx.lineTo(-ex, ey);
    ctx.arc(0, 0, rOuter, -Math.PI * 0.5 - armHalfAng, -Math.PI * 0.5 + armHalfAng, false);
    ctx.lineTo(sqHalf, -sqHalf);
    ctx.closePath();

    const armGrad = ctx.createLinearGradient(-ex, ey, ex, -sqHalf);
    armGrad.addColorStop(0, '#FFFFFF');
    armGrad.addColorStop(0.45, '#E4DFD2');
    armGrad.addColorStop(0.82, '#8E94A2');
    armGrad.addColorStop(1, '#4A505E');
    ctx.fillStyle = armGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = s * 0.003;
    ctx.stroke();

    // Recessed dark Anglo-Saxon niello triangular inlay panel
    const inAng = armHalfAng * 0.78;
    const inR = rOuter * 0.9;
    const inSq = sqHalf * 0.68;
    const ix = Math.sin(inAng) * inR;
    const iy = -Math.cos(inAng) * inR;
    ctx.beginPath();
    ctx.moveTo(-inSq, -sqHalf - s * 0.022);
    ctx.lineTo(-ix, iy);
    ctx.arc(0, 0, inR, -Math.PI * 0.5 - inAng, -Math.PI * 0.5 + inAng, false);
    ctx.lineTo(inSq, -sqHalf - s * 0.022);
    ctx.closePath();
    ctx.fillStyle = '#12151C';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 224, 174, 0.68)';
    ctx.lineWidth = s * 0.003;
    ctx.stroke();

    // Sculpted gilded Anglo-Saxon triquetra-chevron filigree inside the niello field
    const triTopY = -rOuter * 0.82;
    const triBotY = -sqHalf - s * 0.058;
    const triMidY = (triTopY + triBotY) * 0.52;
    const triHalfW = s * 0.12;

    const traceFiligree = () => {
      ctx.beginPath();
      ctx.moveTo(0, triBotY);
      ctx.quadraticCurveTo(-triHalfW * 0.9, triMidY + s * 0.02, -triHalfW, triTopY + s * 0.032);
      ctx.quadraticCurveTo(0, triTopY - s * 0.022, triHalfW, triTopY + s * 0.032);
      ctx.quadraticCurveTo(triHalfW * 0.9, triMidY + s * 0.02, 0, triBotY);
      ctx.closePath();
    };
    drawRibbonStroke(ctx, traceFiligree, s * 0.014, s * 0.0035, '#F4E2B6', s, 0.85);

    // Inner vertical gold spear & 3 filigree pearls inside the triquetra panel
    drawCircularBoss(ctx, 0, triTopY + s * 0.068, s * 0.017, BEVEL_GOLD, 0.88);
    drawCircularBoss(ctx, -triHalfW * 0.52, triTopY + s * 0.042, s * 0.011, BEVEL_GOLD, 0.8);
    drawCircularBoss(ctx, triHalfW * 0.52, triTopY + s * 0.042, s * 0.011, BEVEL_GOLD, 0.8);

    ctx.restore();
  }

  // 3. Central Sculpted Square Panel with Recessed Niello & Golden Boss
  const sqSize = sqHalf * 2.15;
  drawBeveledBar(ctx, -sqSize * 0.5, -sqSize * 0.5, sqSize, sqSize, s * 0.016, BEVEL_GOLD);
  ctx.fillStyle = '#11141B';
  ctx.fillRect(-sqHalf * 0.72, -sqHalf * 0.72, sqHalf * 1.44, sqHalf * 1.44);
  ctx.strokeStyle = 'rgba(255, 240, 200, 0.75)';
  ctx.lineWidth = s * 0.0026;
  ctx.strokeRect(-sqHalf * 0.72, -sqHalf * 0.72, sqHalf * 1.44, sqHalf * 1.44);

  drawCircularBoss(ctx, 0, 0, s * 0.036, BEVEL_GOLD, 0.92);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      drawCircularBoss(ctx, sx * sqHalf * 0.52, sy * sqHalf * 0.52, s * 0.0085, BEVEL_SILVER, 0.8);
    }
  }
  ctx.restore();
}

// ============================================================================
// 19. ST. BRIGID'S CROSS (Woven Four-Arm Diamond-Center Reed Cross)
// ============================================================================
function drawBrigidCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 238, 186, 0.36)',
    midColor: 'rgba(196, 146, 64, 0.17)',
    outerColor: 'rgba(56, 38, 16, 0.06)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.19,
  });
  drawCornerTicks(ctx, s, 0.28);

  drawEngravedHalo(ctx, cx, cy, s * 0.44, s * 0.418, 48, s, '236, 208, 152', 0.42);

  // Authentic pinwheel-woven reed construction: 5 concentric woven reed layers (k = 0 inner .. 4 outer)
  const layers = 5;
  const reedW = s * 0.0365;
  const eyeHalf = s * 0.022;
  const armLen = s * 0.425;

  // Helper: draws one sculpted cylindrical reed stalk in local arm coords (extending from x0..x1 at center y)
  const drawReedStalk = (x0: number, x1: number, yCenter: number, shadeIndex: number) => {
    const rw = reedW * 0.86;
    const y0 = yCenter - rw * 0.5;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + rw);
    if (shadeIndex % 2 === 0) {
      g.addColorStop(0, '#FFF9E6');
      g.addColorStop(0.28, '#EBD29B');
      g.addColorStop(0.68, '#B68A44');
      g.addColorStop(1, '#4C3517');
    } else {
      g.addColorStop(0, '#F5E7C4');
      g.addColorStop(0.32, '#D8B779');
      g.addColorStop(0.72, '#9A7034');
      g.addColorStop(1, '#3D2910');
    }

    // Recessed obsidian border for crisp woven separation
    ctx.fillStyle = '#0B0908';
    ctx.fillRect(x0 - s * 0.002, y0 - s * 0.0035, x1 - x0 + s * 0.004, rw + s * 0.007);

    // Cylindrical reed body
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, x1 - x0, rw);

    // Fine bright reed fiber specular line
    ctx.fillStyle = 'rgba(255, 252, 238, 0.62)';
    ctx.fillRect(x0, y0 + rw * 0.16, x1 - x0, rw * 0.14);

    // Subtle oblique bevel cut at outer tip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(x1 - s * 0.006, y0, s * 0.006, rw);
  };

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = s * 0.026;

  // Draw concentric woven layers from innermost (k=0) to outermost (k=4)
  // In each layer k, 4 arms at 0, 90, 180, 270 deg emerge tangentially around the center square
  for (let k = 0; k < layers; k++) {
    const offset = eyeHalf + (k + 0.5) * reedW;
    const startX = -(eyeHalf + (k + 1) * reedW);
    const tipX = armLen - Math.abs(k - 2) * s * 0.007;

    // Pass 1: draw all 4 stalks in rotational sequence (0 -> 1 -> 2 -> 3)
    for (let dir = 0; dir < 4; dir++) {
      ctx.save();
      ctx.rotate(dir * Math.PI * 0.5);
      drawReedStalk(startX, tipX, offset, k + dir);
      ctx.restore();
    }

    // Pass 2: true over/under corner close — re-draw the beginning of dir=0 OVER dir=3's tail crossing
    ctx.save();
    ctx.beginPath();
    ctx.rect(-offset - reedW * 0.54, offset - reedW * 0.54, reedW * 1.08, reedW * 1.08);
    ctx.clip();
    drawReedStalk(startX, tipX, offset, k);
    ctx.restore();
  }

  // Sculpted double-wrapped twine binding ties cinching each of the 4 reed arms near their tips
  const tieX = s * 0.342;
  const armSpanY = layers * reedW;
  const tieTopY = eyeHalf - s * 0.004;
  const tieBotY = eyeHalf + armSpanY + s * 0.004;
  for (let dir = 0; dir < 4; dir++) {
    ctx.save();
    ctx.rotate(dir * Math.PI * 0.5);
    for (const dx of [-s * 0.011, s * 0.011]) {
      drawBeveledBar(ctx, tieX + dx - s * 0.0085, tieTopY, s * 0.017, tieBotY - tieTopY, s * 0.004, BEVEL_BRONZE);
    }
    // Crossed diagonal cord lash between the twin bands
    ctx.strokeStyle = '#FFF0CC';
    ctx.lineWidth = s * 0.004;
    ctx.beginPath();
    ctx.moveTo(tieX - s * 0.011, tieTopY + s * 0.012);
    ctx.lineTo(tieX + s * 0.011, tieBotY - s * 0.012);
    ctx.moveTo(tieX + s * 0.011, tieTopY + s * 0.012);
    ctx.lineTo(tieX - s * 0.011, tieBotY - s * 0.012);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp obsidian recessed square eye + luminous golden focal boss at the heart
  ctx.fillStyle = BG_OBSIDIAN;
  ctx.fillRect(-eyeHalf, -eyeHalf, eyeHalf * 2, eyeHalf * 2);
  drawPyramidalBoss(ctx, 0, 0, eyeHalf * 1.72, BEVEL_GOLD, 0);
  ctx.restore();
}

// ============================================================================
// 20. ST. ANDREW'S SALTIRE (Monumental Diagonal Beveled X-Cross)
// ============================================================================
function drawSaltireCross(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(228, 242, 255, 0.36)',
    midColor: 'rgba(54, 106, 188, 0.2)',
    outerColor: 'rgba(18, 36, 76, 0.08)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.06,
    rayOuter: 0.47,
    rayAlpha: 0.2,
  });
  drawCornerTicks(ctx, s, 0.3);

  // Dramatic etched diagonal glory shafts reinforcing the 45° X-axis
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    drawFacetedRay(
      ctx,
      0,
      0,
      a,
      s * 0.04,
      s * 0.47,
      s * 0.082,
      'rgba(192, 224, 255, 0.16)',
      'rgba(52, 98, 172, 0.08)',
    );
  }
  ctx.restore();

  // Architectural heraldic double-square framing border
  ctx.save();
  const m1 = s * 0.095;
  const m2 = s * 0.116;
  ctx.strokeStyle = 'rgba(218, 232, 250, 0.42)';
  ctx.lineWidth = s * 0.003;
  ctx.strokeRect(m1, m1, s - m1 * 2, s - m1 * 2);
  ctx.strokeStyle = 'rgba(182, 206, 238, 0.2)';
  ctx.lineWidth = s * 0.0018;
  ctx.strokeRect(m2, m2, s - m2 * 2, s - m2 * 2);
  ctx.restore();

  // Monumental Diagonal Beveled X-Cross (Crux Decussata)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.036;

  const span = s * 0.86;
  const beamW = s * 0.114;
  const capW = s * 0.148;
  const capT = s * 0.032;

  for (const ang of [Math.PI * 0.25, -Math.PI * 0.25]) {
    ctx.save();
    ctx.rotate(ang);
    drawBeveledBar(ctx, -span * 0.5, -beamW * 0.5, span, beamW, s * 0.025, BEVEL_SILVER);

    // Flared stepped architectural caps on each diagonal arm end
    drawBeveledBar(ctx, -span * 0.5, -capW * 0.5, capT, capW, s * 0.008, BEVEL_SILVER);
    drawBeveledBar(ctx, span * 0.5 - capT, -capW * 0.5, capT, capW, s * 0.008, BEVEL_SILVER);

    // Recessed double-fluted medial channel along arm
    ctx.strokeStyle = 'rgba(34, 46, 68, 0.42)';
    ctx.lineWidth = s * 0.004;
    ctx.beginPath();
    ctx.moveTo(-span * 0.43, 0);
    ctx.lineTo(span * 0.43, 0);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = s * 0.0022;
    ctx.beginPath();
    ctx.moveTo(-span * 0.43, -s * 0.003);
    ctx.lineTo(span * 0.43, -s * 0.003);
    ctx.stroke();
    ctx.restore();
  }

  // Monumental central chiseled diamond lozenge boss resolving the X intersection
  drawPyramidalBoss(ctx, 0, 0, beamW * 1.42, BEVEL_SILVER, Math.PI * 0.25);
  drawCircularBoss(ctx, 0, 0, s * 0.038, BEVEL_SILVER, 0.92);
  ctx.restore();
}

// ============================================================================
// 21. TRIQUETRA (Interlaced Three-Arc Trinity Knot & Luminous Eternity Ring)
// ============================================================================
function drawTriquetra(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.525;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(232, 255, 246, 0.36)',
    midColor: 'rgba(64, 168, 142, 0.17)',
    outerColor: 'rgba(18, 52, 48, 0.07)',
    glowRadius: 0.49,
    rayCount: 36,
    rayInner: 0.06,
    rayOuter: 0.46,
    rayAlpha: 0.2,
    centerYOffset: 0.02,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Exact mathematical Triquetra geometry:
  // 3 circular arcs of radius R centered at β_k = π/2 + k*2π/3 at distance D from (cx, cy).
  const D = s * 0.23;
  const R = s * 0.345;
  const rRing = s * 0.244;
  const bandW = s * 0.04;
  const borderW = s * 0.0095;

  // Subtle architectural outer construction circle
  drawEngravedHalo(ctx, cx, cy, s * 0.435, s * 0.415, 36, s, '212, 244, 234', 0.36);

  ctx.save();
  ctx.translate(cx, cy);

  // Compute exact geometric tip angles on each circle C_k
  const h = D * Math.sqrt(3) * 0.5;
  const q = Math.sqrt(R * R - h * h);
  const rTip = D * 0.5 + q;
  const rCross = q - D * 0.5;
  const halfSpan = Math.asin(Math.min(1, (rTip * Math.sqrt(3) * 0.5) / R));

  const ringGrad = ctx.createLinearGradient(-rRing, -rRing, rRing, rRing);
  ringGrad.addColorStop(0, '#FFFFFF');
  ringGrad.addColorStop(0.45, '#E8DFC8');
  ringGrad.addColorStop(0.8, '#968258');
  ringGrad.addColorStop(1, '#4C3E24');

  const knotGrad = ctx.createLinearGradient(-rTip, -rTip, rTip, rTip);
  knotGrad.addColorStop(0, '#FFFFFF');
  knotGrad.addColorStop(0.42, '#DCEFE8');
  knotGrad.addColorStop(0.78, '#7A9E96');
  knotGrad.addColorStop(1, '#3A4F4E');

  const traceRing = () => {
    ctx.beginPath();
    ctx.arc(0, 0, rRing, 0, Math.PI * 2);
  };

  const traceArc = (k: number) => {
    const beta = Math.PI * 0.5 + (k * Math.PI * 2) / 3;
    const ox = Math.cos(beta) * D;
    const oy = Math.sin(beta) * D;
    // The arc faces inward across the center along direction (beta + π)
    const midA = beta + Math.PI;
    ctx.beginPath();
    ctx.arc(ox, oy, R, midA - halfSpan, midA + halfSpan, false);
  };

  // Base pass: draw Eternity Ring, then all 3 Triquetra arcs cleanly
  drawRibbonStroke(ctx, traceRing, bandW * 0.86, borderW, ringGrad, s, 0.88);
  for (let k = 0; k < 3; k++) {
    drawRibbonStroke(ctx, () => traceArc(k), bandW, borderW, knotGrad, s, 0.92);
  }

  // Exact analytical OVER/UNDER weaving at all 9 crossings (6 ring-knot + 3 self-crossings):
  // 1) Ring-knot crossings: cos(phi) = (rRing^2 + D^2 - R^2) / (2 * rRing * D)
  const cosPhi = (rRing * rRing + D * D - R * R) / (2 * rRing * D);
  const phi = Math.acos(Math.max(-1, Math.min(1, cosPhi)));
  const patchR = bandW * 0.72;

  for (let k = 0; k < 3; k++) {
    const beta = Math.PI * 0.5 + (k * Math.PI * 2) / 3;
    // Crossing at (beta - phi): Ring passes OVER arc C_k
    const aRingOver = beta - phi;
    const rx = Math.cos(aRingOver) * rRing;
    const ry = Math.sin(aRingOver) * rRing;
    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, patchR, 0, Math.PI * 2);
    ctx.clip();
    drawRibbonStroke(ctx, traceRing, bandW * 0.86, borderW, ringGrad, s, 0.88);
    ctx.restore();

    // Crossing at (beta + phi): Arc C_k passes OVER Ring
    const aArcOver = beta + phi;
    const ax = Math.cos(aArcOver) * rRing;
    const ay = Math.sin(aArcOver) * rRing;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ax, ay, patchR, 0, Math.PI * 2);
    ctx.clip();
    drawRibbonStroke(ctx, () => traceArc(k), bandW, borderW, knotGrad, s, 0.92);
    ctx.restore();
  }

  // 2) Self-crossings between C_k and C_{(k+1)%3} at radius rCross:
  // Re-draw C_0 OVER C_1 (at -30 deg), C_1 OVER C_2 (at +90 deg), C_2 OVER C_0 (at +210 deg)
  const selfCrossAngles = [-Math.PI / 6, Math.PI * 0.5, (Math.PI * 7) / 6];
  for (let k = 0; k < 3; k++) {
    const ca = selfCrossAngles[k];
    const ix = Math.cos(ca) * rCross;
    const iy = Math.sin(ca) * rCross;

    ctx.save();
    ctx.beginPath();
    ctx.arc(ix, iy, patchR, 0, Math.PI * 2);
    ctx.clip();
    drawRibbonStroke(ctx, () => traceArc(k), bandW, borderW, knotGrad, s, 0.92);
    ctx.restore();
  }

  // Crisp sculpted Trinity cusp caps sealing the 3 outer pointed tips cleanly
  for (let k = 0; k < 3; k++) {
    const tipA = -Math.PI * 0.5 + (k * Math.PI * 2) / 3;
    const tx = Math.cos(tipA) * rTip;
    const ty = Math.sin(tipA) * rTip;
    drawPyramidalBoss(ctx, tx, ty, bandW * 0.82, BEVEL_SILVER, tipA + Math.PI * 0.25);
  }

  // Subtle luminous tri-fold star jewel at the exact geometric center of the Trinity knot
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 3;
    drawFacetedRay(ctx, 0, 0, a, 0, s * 0.056, s * 0.012, '#FFFFFF', '#98C4B8');
  }
  drawCircularBoss(ctx, 0, 0, s * 0.018, BEVEL_GOLD, 0.92);
  ctx.restore();
}

// ============================================================================
// 22. SCUTUM FIDEI (Medieval Shield of the Trinity Heraldic Diagram)
// ============================================================================
function drawShieldTrinity(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 240, 200, 0.34)',
    midColor: 'rgba(168, 138, 78, 0.16)',
    outerColor: 'rgba(42, 34, 24, 0.06)',
    glowRadius: 0.49,
    rayCount: 36,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.18,
  });
  drawCornerTicks(ctx, s, 0.28);

  // 1. Sculpted Gothic Heater Shield Frame
  const topY = s * 0.105;
  const botY = s * 0.905;
  const halfW = s * 0.375;
  const sideStraightY = s * 0.455;

  const traceShield = (inset = 0) => {
    const hw = halfW - inset;
    const ty = topY + inset;
    const by = botY - inset * 1.15;
    const sy = sideStraightY;
    ctx.beginPath();
    ctx.moveTo(cx - hw, ty);
    ctx.quadraticCurveTo(cx, ty - s * 0.014, cx + hw, ty);
    ctx.lineTo(cx + hw, sy);
    ctx.bezierCurveTo(cx + hw, s * 0.72, cx + hw * 0.44, by - s * 0.08, cx, by);
    ctx.bezierCurveTo(cx - hw * 0.44, by - s * 0.08, cx - hw, s * 0.72, cx - hw, sy);
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
  ctx.shadowBlur = s * 0.036;
  traceShield(0);
  const rimGrad = ctx.createLinearGradient(cx - halfW, topY, cx + halfW, botY);
  rimGrad.addColorStop(0, '#FFFFFF');
  rimGrad.addColorStop(0.38, '#ECD8A6');
  rimGrad.addColorStop(0.76, '#94743B');
  rimGrad.addColorStop(1, '#443217');
  ctx.fillStyle = rimGrad;
  ctx.fill();
  ctx.restore();

  // Recessed deep heraldic slate-velvet shield field
  ctx.save();
  traceShield(s * 0.024);
  const fieldGrad = ctx.createRadialGradient(cx, s * 0.44, s * 0.02, cx, s * 0.48, s * 0.44);
  fieldGrad.addColorStop(0, '#232028');
  fieldGrad.addColorStop(0.6, '#12131A');
  fieldGrad.addColorStop(1, '#08090D');
  ctx.fillStyle = fieldGrad;
  ctx.fill();

  traceShield(s * 0.035);
  ctx.strokeStyle = 'rgba(240, 222, 176, 0.32)';
  ctx.lineWidth = s * 0.0022;
  ctx.stroke();
  ctx.restore();

  // 2. Scutum Fidei Coordinates
  const pPater: [number, number] = [s * 0.28, s * 0.265];
  const pFilius: [number, number] = [s * 0.72, s * 0.265];
  const pSpiritus: [number, number] = [s * 0.5, s * 0.74];
  const pDeus: [number, number] = [s * 0.5, s * 0.445];

  // Helper to draw a sculpted straight heraldic band with centered serif inscription
  const drawHeraldicBand = (
    a: [number, number],
    b: [number, number],
    label: string,
    width: number,
    isEst: boolean,
    keepHorizontal = false,
  ) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    // Keep text right-side-up for clean readability
    let textAng = ang;
    if (textAng > Math.PI * 0.5) textAng -= Math.PI;
    if (textAng < -Math.PI * 0.5) textAng += Math.PI;

    const mx = (a[0] + b[0]) * 0.5;
    const my = (a[1] + b[1]) * 0.5;

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    drawBeveledBar(ctx, -len * 0.5, -width * 0.5, len, width, width * 0.16, isEst ? BEVEL_GOLD : BEVEL_STONE);
    // Dark inner engraved ribbon groove for crisp letter contrast
    ctx.fillStyle = isEst ? '#1E160B' : '#12151E';
    ctx.fillRect(-len * 0.48, -width * 0.36, len * 0.96, width * 0.72);
    ctx.restore();

    // Crisp classical serif lettering along the band
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(keepHorizontal ? 0 : textAng);
    const fontPx = Math.round(width * (keepHorizontal ? 0.44 : 0.54));
    ctx.font = `700 ${fontPx}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isEst ? '#FFF9DF' : '#F4F8FF';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = s * 0.006;
    ctx.fillText(label, 0, s * 0.001);
    ctx.restore();
  };

  // Outer NON EST perimeter bands (inverted equilateral triangle)
  drawHeraldicBand(pPater, pFilius, 'NON EST', s * 0.058, false);
  drawHeraldicBand(pFilius, pSpiritus, 'NON EST', s * 0.058, false);
  drawHeraldicBand(pSpiritus, pPater, 'NON EST', s * 0.058, false);

  // Inner EST spokes linking all three Persons to DEUS
  drawHeraldicBand(pPater, pDeus, 'EST', s * 0.054, true);
  drawHeraldicBand(pFilius, pDeus, 'EST', s * 0.054, true);
  drawHeraldicBand(pSpiritus, pDeus, 'EST', s * 0.056, true, true);

  // 3. Four Sculpted Circular Node Medallions
  const drawNode = (
    pos: [number, number],
    r: number,
    lines: string[],
    isCentral: boolean,
  ) => {
    const [nx, ny] = pos;
    ctx.save();
    ctx.shadowColor = isCentral ? 'rgba(255, 224, 140, 0.55)' : 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = isCentral ? s * 0.036 : s * 0.022;

    // Outer beveled gold bezel
    drawCircularBoss(ctx, nx, ny, r, BEVEL_GOLD, 0.88);

    // Inner recessed disk
    ctx.beginPath();
    ctx.arc(nx, ny, r * 0.82, 0, Math.PI * 2);
    const innerG = ctx.createRadialGradient(nx - r * 0.2, ny - r * 0.2, 0, nx, ny, r * 0.82);
    if (isCentral) {
      innerG.addColorStop(0, '#FFF8DF');
      innerG.addColorStop(0.55, '#DFBA6E');
      innerG.addColorStop(1, '#583F1A');
    } else {
      innerG.addColorStop(0, '#272936');
      innerG.addColorStop(0.72, '#13151E');
      innerG.addColorStop(1, '#090A0F');
    }
    ctx.fillStyle = innerG;
    ctx.fill();
    ctx.strokeStyle = isCentral ? 'rgba(255, 255, 255, 0.82)' : 'rgba(244, 226, 180, 0.65)';
    ctx.lineWidth = s * 0.0028;
    ctx.stroke();

    // Classical serif title inside medallion
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (lines.length === 1) {
      const fSize = Math.round(r * (isCentral ? 0.44 : 0.38));
      ctx.font = `700 ${fSize}px Georgia, "Times New Roman", serif`;
      ctx.fillStyle = isCentral ? '#160F06' : '#FFF8E6';
      ctx.fillText(lines[0], nx, ny + s * 0.002);
    } else {
      const fSize = Math.round(r * 0.275);
      ctx.font = `700 ${fSize}px Georgia, "Times New Roman", serif`;
      ctx.fillStyle = '#FFF8E6';
      ctx.fillText(lines[0], nx, ny - r * 0.2);
      ctx.fillText(lines[1], nx, ny + r * 0.22);
    }
    ctx.restore();
  };

  drawNode(pPater, s * 0.088, ['PATER'], false);
  drawNode(pFilius, s * 0.088, ['FILIUS'], false);
  drawNode(pSpiritus, s * 0.094, ['SPIRITUS', 'SANCTUS'], false);
  drawNode(pDeus, s * 0.104, ['DEUS'], true);
}

// ============================================================================
// 23. CROWN OF THORNS (Braided Organic Thorn Wreath & Dramatic Glowing Core)
// ============================================================================
function drawCrownOfThorns(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 244, 214, 0.52)',
    midColor: 'rgba(188, 72, 42, 0.22)',
    outerColor: 'rgba(54, 18, 16, 0.08)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.04,
    rayOuter: 0.46,
    rayAlpha: 0.22,
  });
  drawCornerTicks(ctx, s, 0.26);

  // Intense radiant luminous core inside the crown opening
  ctx.save();
  const coreGlow = ctx.createRadialGradient(cx, cy, s * 0.015, cx, cy, s * 0.28);
  coreGlow.addColorStop(0, 'rgba(255, 252, 242, 0.65)');
  coreGlow.addColorStop(0.42, 'rgba(255, 212, 148, 0.28)');
  coreGlow.addColorStop(0.8, 'rgba(148, 42, 26, 0.1)');
  coreGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.28, 0, Math.PI * 2);
  ctx.fill();

  // Subtle ghosted cruciform light shimmer inside the glowing core
  for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
    drawFacetedRay(
      ctx,
      cx,
      cy,
      ang,
      0,
      s * 0.23,
      s * 0.016,
      'rgba(255, 250, 232, 0.22)',
      'rgba(255, 214, 152, 0.09)',
    );
  }
  ctx.restore();

  // Monumental 4-strand braided organic circular thorn wreath
  const baseR = s * 0.315;
  const steps = 180;
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle ambient shadow halo under wreath
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.lineWidth = s * 0.085;
  ctx.beginPath();
  ctx.arc(0, 0, baseR, 0, Math.PI * 2);
  ctx.stroke();

  const strands = [
    { freq: 6, phase: 0.0, amp: s * 0.025, w: s * 0.021, c0: '#4A392E', c1: '#8D745F' },
    { freq: 7, phase: 1.55, amp: s * 0.022, w: s * 0.019, c0: '#624E3F', c1: '#BA9F82' },
    { freq: 6, phase: 3.14, amp: s * 0.026, w: s * 0.018, c0: '#7C6552', c1: '#DDD0BC' },
    { freq: 7, phase: 4.72, amp: s * 0.019, w: s * 0.016, c0: '#9B846E', c1: '#FFF6E4' },
  ];

  for (const st of strands) {
    const traceVine = () => {
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const organicWobble = Math.sin(a * 3 + st.phase) * s * 0.008;
        const r = baseR + Math.sin(a * st.freq + st.phase) * st.amp + organicWobble;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    const vineGrad = ctx.createLinearGradient(-baseR, -baseR, baseR, baseR);
    vineGrad.addColorStop(0, st.c1);
    vineGrad.addColorStop(0.52, st.c0);
    vineGrad.addColorStop(1, '#261C18');
    drawRibbonStroke(ctx, traceVine, st.w, s * 0.0055, vineGrad, s, 0.56);
  }

  // 24 sharp sculpted organic thorns radiating both outward and inward around the wreath
  const thornCount = 24;
  for (let i = 0; i < thornCount; i++) {
    const a = (i / thornCount) * Math.PI * 2 + 0.12;
    const isOuter = i % 3 !== 1; // 16 outer dramatic thorns + 8 inner thorns pointing into the glow
    const dir = isOuter ? 1 : -1;
    const rAnchor = baseR + dir * s * 0.016 + Math.sin(a * 6) * s * 0.012;
    const bx = Math.cos(a) * rAnchor;
    const by = Math.sin(a) * rAnchor;

    const tangentTilt = (i % 2 === 0 ? 1 : -1) * 0.42;
    const tAng = a + (isOuter ? tangentTilt : Math.PI + tangentTilt * 0.85);
    const tLen = s * (isOuter ? 0.072 + (i % 3) * 0.014 : 0.056 + (i % 2) * 0.012);
    const halfBase = s * 0.0105;

    const tx = bx + Math.cos(tAng) * tLen;
    const ty = by + Math.sin(tAng) * tLen;
    const nx = -Math.sin(tAng) * halfBase;
    const ny = Math.cos(tAng) * halfBase;

    // Dark separation outline
    ctx.beginPath();
    ctx.moveTo(bx - nx, by - ny);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx + nx, by + ny);
    ctx.closePath();
    ctx.strokeStyle = '#0D0908';
    ctx.lineWidth = s * 0.005;
    ctx.stroke();

    // Split-faceted chiaroscuro thorn halves
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - nx, by - ny);
    ctx.lineTo(tx, ty);
    ctx.closePath();
    const litG = ctx.createLinearGradient(bx, by, tx, ty);
    litG.addColorStop(0, '#9B8570');
    litG.addColorStop(0.5, '#EDE5D5');
    litG.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = litG;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + nx, by + ny);
    ctx.lineTo(tx, ty);
    ctx.closePath();
    const darkG = ctx.createLinearGradient(bx, by, tx, ty);
    darkG.addColorStop(0, '#2F231E');
    darkG.addColorStop(0.6, '#645042');
    darkG.addColorStop(1, '#B8AB9A');
    ctx.fillStyle = darkG;
    ctx.fill();
  }
  ctx.restore();
}

// ============================================================================
// 24. CHALICE & RADIANT HOST (Gothic Liturgical Chalice & Sunburst Eucharist)
// ============================================================================
function drawChaliceHost(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const hostCy = s * 0.268;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 250, 224, 0.48)',
    midColor: 'rgba(224, 174, 78, 0.2)',
    outerColor: 'rgba(58, 38, 16, 0.07)',
    glowRadius: 0.49,
    rayCount: 64,
    rayInner: 0.04,
    rayOuter: 0.46,
    rayAlpha: 0.28,
    centerYOffset: -0.23,
  });
  drawCornerTicks(ctx, s, 0.28);

  // 1. Radiant Eucharist Host Disk & Concentric Glory Halo
  const hostR = s * 0.132;
  ctx.save();
  // Engraved glory halo around Host
  ctx.strokeStyle = 'rgba(255, 246, 212, 0.5)';
  ctx.lineWidth = s * 0.0028;
  ctx.beginPath();
  ctx.arc(cx, hostCy, hostR * 1.24, 0, Math.PI * 2);
  ctx.stroke();

  // Luminous Host wafer disk
  ctx.shadowColor = 'rgba(255, 240, 190, 0.78)';
  ctx.shadowBlur = s * 0.04;
  ctx.beginPath();
  ctx.arc(cx, hostCy, hostR, 0, Math.PI * 2);
  const hostGrad = ctx.createRadialGradient(
    cx - hostR * 0.28,
    hostCy - hostR * 0.28,
    hostR * 0.06,
    cx,
    hostCy,
    hostR,
  );
  hostGrad.addColorStop(0, '#FFFFFF');
  hostGrad.addColorStop(0.55, '#FAF3DF');
  hostGrad.addColorStop(0.86, '#D8C7A2');
  hostGrad.addColorStop(1, '#9E8962');
  ctx.fillStyle = hostGrad;
  ctx.fill();
  ctx.restore();

  // Milled wafer rim & embossed cross inside the Host
  ctx.save();
  ctx.strokeStyle = 'rgba(130, 108, 72, 0.48)';
  ctx.lineWidth = s * 0.0028;
  ctx.beginPath();
  ctx.arc(cx, hostCy, hostR * 0.88, 0, Math.PI * 2);
  ctx.stroke();

  const hCrossH = hostR * 1.16;
  const hCrossW = hostR * 0.86;
  const hCrossT = hostR * 0.16;
  drawBeveledBar(ctx, cx - hCrossT * 0.5, hostCy - hCrossH * 0.52, hCrossT, hCrossH, s * 0.004, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - hCrossW * 0.5, hostCy - hCrossH * 0.18, hCrossW, hCrossT, s * 0.004, BEVEL_GOLD);
  ctx.restore();

  // 2. Sculpted Gothic Liturgical Chalice
  const cupTopY = s * 0.44;
  const cupBotY = s * 0.642;
  const lipHalfW = s * 0.168;
  const stemHalfW = s * 0.025;
  const knopCy = s * 0.715;
  const footTopY = s * 0.79;
  const footBotY = s * 0.895;
  const footHalfW = s * 0.174;

  // Metallic horizontal cylindrical gold shader (catches vertical cathedral specular light!)
  const makeGoldCylGrad = (halfWidth: number) => {
    const g = ctx.createLinearGradient(cx - halfWidth, 0, cx + halfWidth, 0);
    g.addColorStop(0, '#4E3919');
    g.addColorStop(0.16, '#C8A358');
    g.addColorStop(0.34, '#FFFFFF');
    g.addColorStop(0.5, '#F5E2B2');
    g.addColorStop(0.76, '#8F6A2E');
    g.addColorStop(0.92, '#3D2B11');
    g.addColorStop(1, '#B48F4A');
    return g;
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.032;

  // A) Sweeping Gothic Pedestal Foot
  ctx.beginPath();
  ctx.moveTo(cx - stemHalfW * 1.25, footTopY);
  ctx.bezierCurveTo(cx - stemHalfW * 2.2, footTopY + s * 0.045, cx - footHalfW * 0.88, footBotY - s * 0.032, cx - footHalfW, footBotY - s * 0.012);
  ctx.lineTo(cx - footHalfW, footBotY);
  ctx.lineTo(cx + footHalfW, footBotY);
  ctx.lineTo(cx + footHalfW, footBotY - s * 0.012);
  ctx.bezierCurveTo(cx + footHalfW * 0.88, footBotY - s * 0.032, cx + stemHalfW * 2.2, footTopY + s * 0.045, cx + stemHalfW * 1.25, footTopY);
  ctx.closePath();
  ctx.fillStyle = makeGoldCylGrad(footHalfW);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 250, 232, 0.55)';
  ctx.lineWidth = s * 0.0024;
  ctx.stroke();

  // Turned pedestal base molding lip
  drawBeveledBar(ctx, cx - footHalfW * 1.03, footBotY - s * 0.016, footHalfW * 2.06, s * 0.018, s * 0.004, BEVEL_GOLD);

  // B) Octagonal Chalice Stem
  ctx.fillStyle = makeGoldCylGrad(stemHalfW * 1.4);
  ctx.fillRect(cx - stemHalfW, cupBotY - s * 0.01, stemHalfW * 2, footTopY - cupBotY + s * 0.02);

  // Upper & lower turned collar rings on stem
  for (const ry of [cupBotY + s * 0.014, footTopY - s * 0.006]) {
    ctx.beginPath();
    ctx.ellipse(cx, ry, stemHalfW * 1.65, s * 0.011, 0, 0, Math.PI * 2);
    ctx.fillStyle = makeGoldCylGrad(stemHalfW * 1.7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.lineWidth = s * 0.002;
    ctx.stroke();
  }

  // C) Sculpted Flared Gothic Knop with Faceted Jewel Bosses
  ctx.beginPath();
  ctx.ellipse(cx, knopCy, s * 0.072, s * 0.038, 0, 0, Math.PI * 2);
  ctx.fillStyle = makeGoldCylGrad(s * 0.074);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 252, 238, 0.68)';
  ctx.lineWidth = s * 0.0026;
  ctx.stroke();

  // 3 gothic lozenge jewel studs around knop equator
  drawPyramidalBoss(ctx, cx - s * 0.048, knopCy, s * 0.022, BEVEL_GOLD, Math.PI * 0.25);
  drawPyramidalBoss(ctx, cx + s * 0.048, knopCy, s * 0.022, BEVEL_GOLD, Math.PI * 0.25);
  drawPyramidalBoss(ctx, cx, knopCy, s * 0.028, BEVEL_CRIMSON, Math.PI * 0.25);

  // D) Tulip-Bell Gothic Cup / Bowl
  ctx.beginPath();
  ctx.moveTo(cx - lipHalfW, cupTopY);
  ctx.bezierCurveTo(cx - lipHalfW * 0.94, cupTopY + s * 0.115, cx - s * 0.115, cupBotY - s * 0.005, cx - stemHalfW * 1.2, cupBotY);
  ctx.lineTo(cx + stemHalfW * 1.2, cupBotY);
  ctx.bezierCurveTo(cx + s * 0.115, cupBotY - s * 0.005, cx + lipHalfW * 0.94, cupTopY + s * 0.115, cx + lipHalfW, cupTopY);
  ctx.closePath();
  ctx.fillStyle = makeGoldCylGrad(lipHalfW);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 252, 236, 0.62)';
  ctx.lineWidth = s * 0.0028;
  ctx.stroke();

  // Deep gleaming interior ellipse at chalice mouth
  ctx.beginPath();
  ctx.ellipse(cx, cupTopY, lipHalfW, s * 0.026, 0, 0, Math.PI * 2);
  const mouthGrad = ctx.createRadialGradient(cx, cupTopY - s * 0.006, s * 0.01, cx, cupTopY, lipHalfW);
  mouthGrad.addColorStop(0, '#FFE4A2');
  mouthGrad.addColorStop(0.55, '#684418');
  mouthGrad.addColorStop(1, '#1E1208');
  ctx.fillStyle = mouthGrad;
  ctx.fill();
  ctx.strokeStyle = '#FFF7DE';
  ctx.lineWidth = s * 0.0045;
  ctx.stroke();

  // Gothic engraved calyx arches cupping the lower third of the bowl
  ctx.strokeStyle = 'rgba(62, 40, 14, 0.52)';
  ctx.lineWidth = s * 0.003;
  for (let i = -2; i <= 2; i++) {
    const ax = cx + i * s * 0.044;
    ctx.beginPath();
    ctx.arc(ax, cupBotY - s * 0.036, s * 0.024, Math.PI, Math.PI * 2);
    ctx.stroke();
  }

  // Tiny sculpted cross engraved on the chalice foot apron
  const fcY = s * 0.844;
  drawBeveledBar(ctx, cx - s * 0.0055, fcY - s * 0.022, s * 0.011, s * 0.044, s * 0.0025, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - s * 0.017, fcY - s * 0.009, s * 0.034, s * 0.01, s * 0.0025, BEVEL_GOLD);
  ctx.restore();
}

// ============================================================================
// 25. DESCENDING DOVE (Holy Spirit Dove Descending Through Golden Glory Shafts)
// ============================================================================
function drawDescendingDove(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 250, 232, 0.44)',
    midColor: 'rgba(210, 186, 128, 0.19)',
    outerColor: 'rgba(42, 54, 78, 0.08)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.05,
    rayOuter: 0.48,
    rayAlpha: 0.22,
    centerYOffset: -0.18,
  });
  drawCornerTicks(ctx, s, 0.26);

  // 1. Dramatic Cathedral Glory Shafts Streaming Downward from Heaven
  ctx.save();
  const originY = s * 0.02;
  const shafts = [-0.62, -0.44, -0.28, -0.14, 0, 0.14, 0.28, 0.44, 0.62];
  for (let i = 0; i < shafts.length; i++) {
    const ang = Math.PI * 0.5 + shafts[i];
    const isCenter = Math.abs(shafts[i]) < 0.2;
    const len = s * (isCenter ? 0.94 : 0.82);
    const spread = isCenter ? 0.052 : 0.032;

    const grad = ctx.createLinearGradient(cx, originY, cx + Math.cos(ang) * len, originY + Math.sin(ang) * len);
    grad.addColorStop(0, `rgba(255, 252, 238, ${isCenter ? 0.34 : 0.18})`);
    grad.addColorStop(0.55, `rgba(246, 224, 172, ${isCenter ? 0.14 : 0.08})`);
    grad.addColorStop(1, 'rgba(5, 5, 7, 0)');

    ctx.beginPath();
    ctx.moveTo(cx, originY);
    ctx.lineTo(cx + Math.cos(ang - spread) * len, originY + Math.sin(ang - spread) * len);
    ctx.lineTo(cx + Math.cos(ang + spread) * len, originY + Math.sin(ang + spread) * len);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }
  ctx.restore();

  // 2. Luminous Nimbus Halo Around the Dove's Descending Head
  const headCy = s * 0.635;
  ctx.save();
  const haloGlow = ctx.createRadialGradient(cx, headCy, s * 0.01, cx, headCy, s * 0.13);
  haloGlow.addColorStop(0, 'rgba(255, 252, 236, 0.62)');
  haloGlow.addColorStop(0.55, 'rgba(244, 212, 134, 0.24)');
  haloGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
  ctx.fillStyle = haloGlow;
  ctx.beginPath();
  ctx.arc(cx, headCy, s * 0.13, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 246, 212, 0.72)';
  ctx.lineWidth = s * 0.0034;
  ctx.beginPath();
  ctx.arc(cx, headCy, s * 0.088, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle tri-rayed glory inside nimbus
  for (const a of [0, Math.PI * 0.5, Math.PI]) {
    drawFacetedRay(ctx, cx, headCy, a, s * 0.025, s * 0.086, s * 0.008, 'rgba(255, 250, 226, 0.72)', 'rgba(220, 184, 108, 0.45)');
  }
  ctx.restore();

  // 3. Sculpted Descending Holy Spirit Dove
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
  ctx.shadowBlur = s * 0.028;

  // Helper to draw a sculpted feathered plume with lit upper edge & shaded lower vane
  const drawFeather = (
    x0: number,
    y0: number,
    cx1: number,
    cy1: number,
    tx: number,
    ty: number,
    halfW: number,
    bright = 1.0,
  ) => {
    const dx = tx - x0;
    const dy = ty - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx1 + nx, cy1 + ny, tx, ty);
    ctx.quadraticCurveTo(cx1 - nx, cy1 - ny, x0, y0);
    ctx.closePath();

    const fGrad = ctx.createLinearGradient(x0, y0, tx, ty);
    fGrad.addColorStop(0, bright > 0.85 ? '#FFFFFF' : '#E8ECF4');
    fGrad.addColorStop(0.55, bright > 0.85 ? '#EAECE8' : '#BDC6D4');
    fGrad.addColorStop(1, bright > 0.85 ? '#FFFFFF' : '#8A95A8');
    ctx.fillStyle = fGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(24, 30, 42, 0.52)';
    ctx.lineWidth = s * 0.0024;
    ctx.stroke();

    // Central luminous feather quill highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = s * 0.0018;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx1, cy1, tx, ty);
    ctx.stroke();
  };

  // A) Fanned Upward Tail Plumes (7 overlapping feathers rising from body to y = 0.17)
  const tailBaseY = s * 0.39;
  for (let i = -3; i <= 3; i++) {
    const frac = i / 3;
    const tipX = cx + frac * s * 0.145;
    const tipY = s * (0.175 + Math.abs(frac) * 0.042);
    drawFeather(cx + frac * s * 0.018, tailBaseY, cx + frac * s * 0.075, s * 0.285, tipX, tipY, s * 0.025, 0.92 - Math.abs(frac) * 0.12);
  }

  // B) Outstretched Symmetrical Arched Wings (Left & Right)
  for (const side of [-1, 1]) {
    // 7 sweeping primary flight plumes per wing (drawn back-to-front for natural overlap)
    const plumes = [
      { tx: 0.415, ty: 0.245, cy: 0.275, w: 0.028, b: 0.98 },
      { tx: 0.402, ty: 0.312, cy: 0.325, w: 0.029, b: 0.94 },
      { tx: 0.376, ty: 0.378, cy: 0.375, w: 0.029, b: 0.9 },
      { tx: 0.338, ty: 0.438, cy: 0.422, w: 0.028, b: 0.86 },
      { tx: 0.292, ty: 0.49, cy: 0.465, w: 0.026, b: 0.82 },
      { tx: 0.238, ty: 0.532, cy: 0.502, w: 0.024, b: 0.78 },
      { tx: 0.178, ty: 0.562, cy: 0.525, w: 0.022, b: 0.74 },
    ];
    for (let i = plumes.length - 1; i >= 0; i--) {
      const p = plumes[i];
      drawFeather(
        cx + side * s * 0.042,
        s * (0.435 + i * 0.014),
        cx + side * s * (p.tx * 0.54),
        s * p.cy,
        cx + side * s * p.tx,
        s * p.ty,
        s * p.w,
        p.b,
      );
    }

    // Sculpted wing-shoulder covert arc (layered luminous plumage mantle)
    ctx.beginPath();
    ctx.moveTo(cx + side * s * 0.032, s * 0.455);
    ctx.bezierCurveTo(
      cx + side * s * 0.14,
      s * 0.315,
      cx + side * s * 0.29,
      s * 0.265,
      cx + side * s * 0.365,
      s * 0.275,
    );
    ctx.bezierCurveTo(
      cx + side * s * 0.28,
      s * 0.39,
      cx + side * s * 0.165,
      s * 0.485,
      cx + side * s * 0.048,
      s * 0.535,
    );
    ctx.closePath();
    const shGrad = ctx.createLinearGradient(cx, s * 0.28, cx + side * s * 0.35, s * 0.52);
    shGrad.addColorStop(0, '#FFFFFF');
    shGrad.addColorStop(0.5, '#F0EEE8');
    shGrad.addColorStop(1, '#9BA4B5');
    ctx.fillStyle = shGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = s * 0.0025;
    ctx.stroke();
  }

  // C) Volumetric Sculpted Dove Body, Breast & Descending Head
  ctx.beginPath();
  ctx.moveTo(cx, s * 0.34);
  ctx.bezierCurveTo(cx + s * 0.078, s * 0.395, cx + s * 0.072, s * 0.545, cx + s * 0.032, s * 0.608);
  ctx.bezierCurveTo(cx + s * 0.044, s * 0.635, cx + s * 0.038, s * 0.676, cx, s * 0.695);
  ctx.bezierCurveTo(cx - s * 0.038, s * 0.676, cx - s * 0.044, s * 0.635, cx - s * 0.032, s * 0.608);
  ctx.bezierCurveTo(cx - s * 0.072, s * 0.545, cx - s * 0.078, s * 0.395, cx, s * 0.34);
  ctx.closePath();

  const bodyGrad = ctx.createRadialGradient(cx - s * 0.022, s * 0.48, s * 0.01, cx, s * 0.52, s * 0.19);
  bodyGrad.addColorStop(0, '#FFFFFF');
  bodyGrad.addColorStop(0.55, '#EFECE2');
  bodyGrad.addColorStop(0.88, '#9DA6B8');
  bodyGrad.addColorStop(1, '#586173');
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = s * 0.0026;
  ctx.stroke();

  // Golden Beak Pointing Gracefully Downward
  drawBeveledPolygon(
    ctx,
    [
      [cx - s * 0.016, s * 0.688],
      [cx + s * 0.016, s * 0.688],
      [cx, s * 0.742],
    ],
    cx,
    s * 0.706,
    BEVEL_GOLD,
    0.3,
  );

  // Subtle sculpted eyes on either side of the descending crown
  ctx.fillStyle = '#181B24';
  ctx.beginPath();
  ctx.arc(cx - s * 0.017, s * 0.654, s * 0.0052, 0, Math.PI * 2);
  ctx.arc(cx + s * 0.017, s * 0.654, s * 0.0052, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx - s * 0.0185, s * 0.6525, s * 0.0018, 0, Math.PI * 2);
  ctx.arc(cx + s * 0.0155, s * 0.6525, s * 0.0018, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ============================================================================
// 26. KEYS OF SAINT PETER (Crossed Ornate Gold & Silver Cathedral Keys & Cord)
// ============================================================================
function drawKeysOfPeter(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 244, 206, 0.36)',
    midColor: 'rgba(176, 152, 108, 0.17)',
    outerColor: 'rgba(42, 46, 62, 0.07)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.07,
    rayOuter: 0.46,
    rayAlpha: 0.2,
  });
  drawCornerTicks(ctx, s, 0.28);

  drawEngravedHalo(ctx, cx, cy, s * 0.442, s * 0.418, 48, s, '236, 224, 192', 0.46);

  // Helper to draw one ornate Gothic cathedral key in local vertical coordinates
  // (Bow at +y bottom, Pierced Cross Bit at -y top projecting toward `bitDir`)
  const drawCathedralKey = (palette: BevelPalette, bitDir: -1 | 1) => {
    const shaftW = s * 0.036;
    const shaftTop = -s * 0.335;
    const shaftBot = s * 0.205;

    // 1. Ornate Pierced Key Bit (Ward Plate with Pierced Greek Cross!)
    const bitW = s * 0.138;
    const bitH = s * 0.145;
    const bitY = -s * 0.31;
    const bx = bitDir > 0 ? shaftW * 0.35 : -shaftW * 0.35 - bitW;

    drawBeveledBar(ctx, bx, bitY, bitW, bitH, s * 0.012, palette);

    // Ward edge teeth notches along outer face
    const notchX = bitDir > 0 ? bx + bitW - s * 0.022 : bx;
    ctx.fillStyle = BG_OBSIDIAN;
    ctx.fillRect(notchX, bitY + bitH * 0.24, s * 0.024, bitH * 0.14);
    ctx.fillRect(notchX, bitY + bitH * 0.62, s * 0.024, bitH * 0.14);

    // Crisp Pierced Greek Cross cut-out inside ward plate
    const pcx = bx + bitW * 0.46;
    const pcy = bitY + bitH * 0.5;
    const pcSpan = bitH * 0.54;
    const pcThick = bitH * 0.18;
    ctx.fillStyle = BG_OBSIDIAN;
    ctx.fillRect(pcx - pcThick * 0.5, pcy - pcSpan * 0.5, pcThick, pcSpan);
    ctx.fillRect(pcx - pcSpan * 0.5, pcy - pcThick * 0.5, pcSpan, pcThick);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.lineWidth = s * 0.0022;
    ctx.strokeRect(pcx - pcThick * 0.5, pcy - pcSpan * 0.5, pcThick, pcSpan);
    ctx.strokeRect(pcx - pcSpan * 0.5, pcy - pcThick * 0.5, pcSpan, pcThick);

    // 2. Turned Cylindrical Key Shaft + Sculpted Collars
    drawBeveledBar(ctx, -shaftW * 0.5, shaftTop, shaftW, shaftBot - shaftTop, s * 0.01, palette);
    for (const cyRing of [-s * 0.145, -s * 0.04, s * 0.165]) {
      drawBeveledBar(ctx, -shaftW * 0.82, cyRing - s * 0.012, shaftW * 1.64, s * 0.024, s * 0.005, palette);
    }
    // Crowned apex orb finial
    drawCircularBoss(ctx, 0, shaftTop - s * 0.016, s * 0.022, palette, 0.9);

    // 3. Ornate Pierced Gothic Quatrefoil Bow (Handle at bottom)
    const bowY = s * 0.292;
    const lobeR = s * 0.052;
    const lobeOff = s * 0.044;

    const traceQuatrefoil = (r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        const lx = Math.cos(a) * lobeOff;
        const ly = bowY + Math.sin(a) * lobeOff;
        ctx.moveTo(lx + r, ly);
        ctx.arc(lx, ly, r, 0, Math.PI * 2);
      }
    };

    // Outer beveled Gothic quatrefoil body
    traceQuatrefoil(lobeR);
    const bowGrad = ctx.createLinearGradient(-s * 0.1, bowY - s * 0.1, s * 0.1, bowY + s * 0.1);
    bowGrad.addColorStop(0, palette.light);
    bowGrad.addColorStop(0.45, palette.ridge);
    bowGrad.addColorStop(0.8, palette.midDark);
    bowGrad.addColorStop(1, palette.dark);
    ctx.fillStyle = bowGrad;
    ctx.fill();

    // Inner pierced dark quatrefoil cutout
    traceQuatrefoil(lobeR * 0.58);
    ctx.fillStyle = BG_OBSIDIAN;
    ctx.fill();

    // Specular rim arcs on the 4 lobes
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = s * 0.003;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * lobeOff, bowY + Math.sin(a) * lobeOff, lobeR * 0.88, a - Math.PI * 0.55, a + Math.PI * 0.55);
      ctx.stroke();
    }

    // Center bow jewel boss
    drawCircularBoss(ctx, 0, bowY, s * 0.022, palette, 0.85);
  };

  // Back liturgical crimson cord loops draping down toward the bows
  const cordGrad = ctx.createLinearGradient(cx - s * 0.25, cy, cx + s * 0.25, s * 0.88);
  cordGrad.addColorStop(0, '#FFAE9A');
  cordGrad.addColorStop(0.45, '#D4363E');
  cordGrad.addColorStop(0.85, '#78141C');
  cordGrad.addColorStop(1, '#3B080D');

  const traceCordLoop = () => {
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.02);
    ctx.bezierCurveTo(cx - s * 0.2, cy + s * 0.1, cx - s * 0.27, s * 0.72, cx - s * 0.16, s * 0.75);
    ctx.bezierCurveTo(cx - s * 0.08, s * 0.77, cx - s * 0.04, s * 0.72, cx, s * 0.78);
    ctx.bezierCurveTo(cx + s * 0.04, s * 0.72, cx + s * 0.08, s * 0.77, cx + s * 0.16, s * 0.75);
    ctx.bezierCurveTo(cx + s * 0.27, s * 0.72, cx + s * 0.2, cy + s * 0.1, cx, cy + s * 0.02);
  };
  drawRibbonStroke(ctx, traceCordLoop, s * 0.016, s * 0.004, cordGrad, s, 0.65);

  // Draw Crossed Keys in Saltire (±41 deg)
  // 1. Silver Key of Earth (lower-right bow -> upper-left bit)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.72);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.03;
  drawCathedralKey(BEVEL_SILVER, -1);
  ctx.restore();

  // 2. Gold Key of Heaven (lower-left bow -> upper-right bit, crossing OVER Silver Key)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.72);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.032;
  drawCathedralKey(BEVEL_GOLD, 1);
  ctx.restore();

  // Foreground liturgical binding knot at the saltire crossing + twin hanging tassels
  ctx.save();
  drawCircularBoss(ctx, cx, cy, s * 0.038, BEVEL_CRIMSON, 0.8);
  // Diagonal crimson lashing bands binding the crossed shafts
  ctx.strokeStyle = '#FFD0C2';
  ctx.lineWidth = s * 0.0045;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.024, cy - s * 0.022);
  ctx.lineTo(cx + s * 0.024, cy + s * 0.022);
  ctx.moveTo(cx + s * 0.024, cy - s * 0.022);
  ctx.lineTo(cx - s * 0.024, cy + s * 0.022);
  ctx.stroke();

  // Twin hanging liturgical tassels at bottom center
  for (const side of [-1, 1]) {
    const tx = cx + side * s * 0.058;
    const ty = s * 0.805;
    drawCircularBoss(ctx, tx, ty - s * 0.015, s * 0.014, BEVEL_GOLD, 0.85);
    ctx.beginPath();
    ctx.moveTo(tx - s * 0.012, ty);
    ctx.lineTo(tx + s * 0.012, ty);
    ctx.lineTo(tx + s * 0.028, ty + s * 0.072);
    ctx.lineTo(tx - s * 0.028, ty + s * 0.072);
    ctx.closePath();
    ctx.fillStyle = cordGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 224, 198, 0.45)';
    ctx.lineWidth = s * 0.002;
    ctx.stroke();
    // Fringe lines on tassel
    for (let f = -2; f <= 2; f++) {
      ctx.beginPath();
      ctx.moveTo(tx + f * s * 0.0045, ty + s * 0.012);
      ctx.lineTo(tx + f * s * 0.009, ty + s * 0.07);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ============================================================================
// 27. AGNUS DEI BANNER (Processional Cross-Staff, Flowing Pennon & Paschal Seal)
// ============================================================================
function drawAgnusDei(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const sealCy = s * 0.555;
  const sealR = s * 0.345;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 244, 206, 0.42)',
    midColor: 'rgba(208, 128, 62, 0.18)',
    outerColor: 'rgba(64, 20, 22, 0.08)',
    glowRadius: 0.49,
    rayCount: 64,
    rayInner: 0.06,
    rayOuter: 0.47,
    rayAlpha: 0.24,
    centerYOffset: 0.03,
  });
  drawCornerTicks(ctx, s, 0.28);

  // 1. Radiant Paschal Nimbus Seal Medallion
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.034;

  // Outer golden seal disk
  ctx.beginPath();
  ctx.arc(cx, sealCy, sealR, 0, Math.PI * 2);
  const sealBg = ctx.createRadialGradient(cx, sealCy - s * 0.05, s * 0.02, cx, sealCy, sealR);
  sealBg.addColorStop(0, '#3C1B1A');
  sealBg.addColorStop(0.55, '#1D1014');
  sealBg.addColorStop(1, '#09070B');
  ctx.fillStyle = sealBg;
  ctx.fill();
  ctx.restore();

  drawEngravedHalo(ctx, cx, sealCy, sealR, sealR - s * 0.024, 36, s, '246, 224, 172', 0.78);
  // 24 golden pearl studs ringing the Paschal Seal
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    drawCircularBoss(
      ctx,
      cx + Math.cos(a) * (sealR - s * 0.012),
      sealCy + Math.sin(a) * (sealR - s * 0.012),
      s * 0.0065,
      BEVEL_GOLD,
      0.8,
    );
  }

  // 2. Book of Seven Seals Pedestal (inside lower Paschal medallion)
  const bookW = s * 0.34;
  const bookH = s * 0.054;
  const bookY = sealCy + s * 0.145;
  drawBeveledBar(ctx, cx - bookW * 0.5, bookY, bookW, bookH, s * 0.011, BEVEL_GOLD);
  ctx.fillStyle = '#2A1812';
  ctx.fillRect(cx - bookW * 0.44, bookY + s * 0.011, bookW * 0.88, bookH - s * 0.022);
  // Seven gleaming circular seals hanging beneath the Gospel book
  for (let i = 0; i < 7; i++) {
    const sx = cx - bookW * 0.36 + (i / 6) * bookW * 0.72;
    ctx.strokeStyle = 'rgba(244, 214, 146, 0.7)';
    ctx.lineWidth = s * 0.002;
    ctx.beginPath();
    ctx.moveTo(sx, bookY + bookH - s * 0.004);
    ctx.lineTo(sx, bookY + bookH + s * 0.022);
    ctx.stroke();
    drawCircularBoss(ctx, sx, bookY + bookH + s * 0.028, s * 0.011, BEVEL_CRIMSON, 0.85);
  }

  // 3. Flowing Swallowtail Resurrection Pennon Banner (billowing proudly across upper field)
  const staffBotX = s * 0.35;
  const staffBotY = bookY + s * 0.006;
  const staffTopX = s * 0.685;
  const staffTopY = s * 0.135;

  // Attachment points along upper staff
  const attTopX = staffBotX + (staffTopX - staffBotX) * 0.72;
  const attTopY = staffBotY + (staffTopY - staffBotY) * 0.72;
  const attBotX = staffBotX + (staffTopX - staffBotX) * 0.5;
  const attBotY = staffBotY + (staffTopY - staffBotY) * 0.5;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.032;

  // Billowing silk swallowtail banner shape sweeping left from the staff
  const traceBanner = () => {
    ctx.beginPath();
    ctx.moveTo(attTopX, attTopY);
    ctx.bezierCurveTo(s * 0.44, s * 0.16, s * 0.31, s * 0.28, s * 0.125, s * 0.215);
    // Swallowtail V-fork cutout on left fly
    ctx.lineTo(s * 0.215, s * 0.305);
    ctx.lineTo(s * 0.115, s * 0.385);
    ctx.bezierCurveTo(s * 0.3, s * 0.425, s * 0.41, s * 0.31, attBotX, attBotY);
    ctx.closePath();
  };

  traceBanner();
  // Chiaroscuro 3D silk wave shading across fabric folds
  const silkGrad = ctx.createLinearGradient(s * 0.12, s * 0.22, attTopX, attBotY);
  silkGrad.addColorStop(0, '#F4F1E8');
  silkGrad.addColorStop(0.24, '#8A909E');
  silkGrad.addColorStop(0.46, '#FFFFFF');
  silkGrad.addColorStop(0.68, '#A6AAB6');
  silkGrad.addColorStop(0.86, '#FFFDF7');
  silkGrad.addColorStop(1, '#C6C2B8');
  ctx.fillStyle = silkGrad;
  ctx.fill();

  // Clip crimson Resurrection Cross cleanly onto the billowing silk banner!
  ctx.save();
  traceBanner();
  ctx.clip();
  // Horizontal crimson cross arm following the banner wave
  ctx.strokeStyle = '#C81D2E';
  ctx.lineWidth = s * 0.036;
  ctx.beginPath();
  ctx.moveTo(s * 0.16, s * 0.3);
  ctx.bezierCurveTo(s * 0.32, s * 0.355, s * 0.42, s * 0.245, attTopX, (attTopY + attBotY) * 0.5);
  ctx.stroke();
  // Vertical crimson cross bar inside banner hoist
  ctx.beginPath();
  ctx.moveTo(s * 0.435, s * 0.16);
  ctx.lineTo(s * 0.385, s * 0.42);
  ctx.stroke();
  // Subtle crimson specular fold highlight
  ctx.strokeStyle = 'rgba(255, 190, 175, 0.45)';
  ctx.lineWidth = s * 0.008;
  ctx.beginPath();
  ctx.moveTo(s * 0.18, s * 0.295);
  ctx.bezierCurveTo(s * 0.32, s * 0.348, s * 0.42, s * 0.24, attTopX, (attTopY + attBotY) * 0.5 - s * 0.005);
  ctx.stroke();
  ctx.restore();

  // Golden embroidered trim along banner edges
  traceBanner();
  ctx.strokeStyle = '#F5DFAA';
  ctx.lineWidth = s * 0.005;
  ctx.stroke();
  ctx.restore();

  // 4. Sculpted Paschal Lamb (Agnus Dei) with Cruciform Halo inside Seal
  const lambCx = s * 0.51;
  const lambCy = s * 0.615;
  const headX = s * 0.43;
  const headY = s * 0.502;

  // Cruciform golden halo behind the Lamb's head
  ctx.save();
  ctx.beginPath();
  ctx.arc(headX, headY, s * 0.072, 0, Math.PI * 2);
  const lhGrad = ctx.createRadialGradient(headX, headY, 0, headX, headY, s * 0.072);
  lhGrad.addColorStop(0, 'rgba(255, 250, 224, 0.85)');
  lhGrad.addColorStop(0.68, 'rgba(218, 174, 82, 0.45)');
  lhGrad.addColorStop(1, 'rgba(130, 88, 28, 0.15)');
  ctx.fillStyle = lhGrad;
  ctx.fill();
  ctx.strokeStyle = '#FFF5D4';
  ctx.lineWidth = s * 0.0038;
  ctx.stroke();
  // Cruciform bars inside the Lamb's halo
  ctx.strokeStyle = '#FFF9E4';
  ctx.lineWidth = s * 0.011;
  ctx.beginPath();
  ctx.moveTo(headX, headY - s * 0.07);
  ctx.lineTo(headX, headY + s * 0.01);
  ctx.moveTo(headX - s * 0.07, headY);
  ctx.lineTo(headX + s * 0.07, headY);
  ctx.stroke();
  ctx.restore();

  // Sculpted ivory relief Paschal Lamb body, legs & head
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
  ctx.shadowBlur = s * 0.02;
  const fleeceGrad = ctx.createRadialGradient(lambCx - s * 0.03, lambCy - s * 0.05, s * 0.015, lambCx, lambCy, s * 0.16);
  fleeceGrad.addColorStop(0, '#FFFFFF');
  fleeceGrad.addColorStop(0.5, '#EBE6DA');
  fleeceGrad.addColorStop(0.85, '#9698A2');
  fleeceGrad.addColorStop(1, '#4C505C');

  // Standing hind legs & supporting foreleg resting on the Book
  ctx.strokeStyle = fleeceGrad;
  ctx.lineWidth = s * 0.022;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  // Hind leg
  ctx.moveTo(lambCx + s * 0.072, lambCy + s * 0.01);
  ctx.lineTo(lambCx + s * 0.092, lambCy + s * 0.058);
  ctx.lineTo(lambCx + s * 0.075, bookY + s * 0.002);
  // Secondary hind leg
  ctx.moveTo(lambCx + s * 0.045, lambCy + s * 0.018);
  ctx.lineTo(lambCx + s * 0.052, bookY + s * 0.002);
  // Supporting front leg
  ctx.moveTo(lambCx - s * 0.045, lambCy + s * 0.015);
  ctx.lineTo(lambCx - s * 0.052, bookY + s * 0.002);
  ctx.stroke();

  // Sculpted woolly torso (overlapping fleece clouds for rich relief)
  const fleecePuffs: [number, number, number][] = [
    [lambCx - s * 0.042, lambCy - s * 0.012, s * 0.052],
    [lambCx + s * 0.012, lambCy - s * 0.018, s * 0.058],
    [lambCx + s * 0.068, lambCy - s * 0.006, s * 0.05],
    [lambCx + s * 0.025, lambCy + s * 0.018, s * 0.048],
    [lambCx - s * 0.022, lambCy + s * 0.015, s * 0.046],
    [lambCx + s * 0.112, lambCy + s * 0.008, s * 0.022], // Tail puff
  ];
  ctx.fillStyle = fleeceGrad;
  for (const [px, py, pr] of fleecePuffs) {
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = s * 0.0022;
  ctx.beginPath();
  ctx.arc(lambCx + s * 0.012, lambCy - s * 0.018, s * 0.056, Math.PI * 1.05, Math.PI * 1.9);
  ctx.stroke();

  // Graceful neck & sculpted Lamb head turning gently toward the Cross-Staff
  ctx.beginPath();
  ctx.moveTo(lambCx - s * 0.065, lambCy - s * 0.01);
  ctx.quadraticCurveTo(lambCx - s * 0.08, s * 0.54, headX - s * 0.022, headY + s * 0.012);
  ctx.lineTo(headX + s * 0.024, headY + s * 0.018);
  ctx.quadraticCurveTo(lambCx - s * 0.02, s * 0.56, lambCx - s * 0.015, lambCy - s * 0.02);
  ctx.closePath();
  ctx.fillStyle = fleeceGrad;
  ctx.fill();

  // Lamb head silhouette + sculpted ear
  ctx.beginPath();
  ctx.ellipse(headX + s * 0.008, headY + s * 0.004, s * 0.042, s * 0.028, -0.22, 0, Math.PI * 2);
  ctx.fillStyle = fleeceGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.lineWidth = s * 0.0022;
  ctx.stroke();

  // Ear
  ctx.beginPath();
  ctx.ellipse(headX - s * 0.026, headY + s * 0.008, s * 0.018, s * 0.009, 0.65, 0, Math.PI * 2);
  ctx.fillStyle = '#D8D4C8';
  ctx.fill();

  // Eye dot
  ctx.fillStyle = '#14161E';
  ctx.beginPath();
  ctx.arc(headX + s * 0.018, headY - s * 0.004, s * 0.0048, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 5. Triumphant Diagonal Cruciform Processional Cross-Staff (passing cleanly across Lamb's shoulder)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.022;
  const staffDx = staffTopX - staffBotX;
  const staffDy = staffTopY - staffBotY;
  const staffLen = Math.hypot(staffDx, staffDy);
  const staffAng = Math.atan2(staffDy, staffDx);

  ctx.translate(staffBotX, staffBotY);
  ctx.rotate(staffAng);
  drawBeveledBar(ctx, 0, -s * 0.011, staffLen, s * 0.022, s * 0.005, BEVEL_GOLD);

  // Sculpted Golden Cross Finial crowning the Processional Staff
  const finX = staffLen;
  drawBeveledBar(ctx, finX - s * 0.012, -s * 0.068, s * 0.024, s * 0.136, s * 0.006, BEVEL_GOLD);
  drawBeveledBar(ctx, finX - s * 0.056, -s * 0.012, s * 0.112, s * 0.024, s * 0.006, BEVEL_GOLD);
  drawCircularBoss(ctx, finX, 0, s * 0.018, BEVEL_GOLD, 0.92);
  drawCircularBoss(ctx, finX, -s * 0.068, s * 0.011, BEVEL_GOLD, 0.88);
  drawCircularBoss(ctx, finX, s * 0.068, s * 0.011, BEVEL_GOLD, 0.88);
  drawCircularBoss(ctx, finX + s * 0.056, 0, s * 0.011, BEVEL_GOLD, 0.88);
  ctx.restore();

  // Raised bent Paschal foreleg clasping OVER the Cross-Staff!
  ctx.save();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = s * 0.021;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(lambCx - s * 0.056, lambCy - s * 0.005);
  ctx.lineTo(lambCx - s * 0.095, lambCy + s * 0.005);
  ctx.lineTo(lambCx - s * 0.072, lambCy + s * 0.045);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(20, 22, 30, 0.55)';
  ctx.lineWidth = s * 0.003;
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// 28. THE BURNING BUSH (Sacred Stylized Branches in Blazing Layered Flames)
// ============================================================================
function drawBurningBush(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 240, 178, 0.48)',
    midColor: 'rgba(232, 102, 36, 0.24)',
    outerColor: 'rgba(84, 18, 12, 0.09)',
    glowRadius: 0.49,
    rayCount: 56,
    rayInner: 0.06,
    rayOuter: 0.47,
    rayAlpha: 0.24,
    centerYOffset: -0.05,
  });
  drawCornerTicks(ctx, s, 0.26);

  // Subtle sacred Sinai halo ring framing the burning canopy
  drawEngravedHalo(ctx, cx, s * 0.475, s * 0.41, s * 0.39, 36, s, '255, 214, 140', 0.38);

  // 1. Back Layer: Towering Organic Crimson-Orange & Gold Flame Canopy (cradled smoothly around bush!)
  const baseFlameY = s * 0.77;
  // Soft rounded glowing ember aura cradle under flame base so edges melt organically into halo
  const cradleGrad = ctx.createRadialGradient(cx, s * 0.66, s * 0.05, cx, s * 0.64, s * 0.33);
  cradleGrad.addColorStop(0, 'rgba(255, 224, 130, 0.55)');
  cradleGrad.addColorStop(0.55, 'rgba(220, 88, 28, 0.32)');
  cradleGrad.addColorStop(1, 'rgba(64, 14, 10, 0)');
  ctx.fillStyle = cradleGrad;
  ctx.beginPath();
  ctx.arc(cx, s * 0.64, s * 0.33, 0, Math.PI * 2);
  ctx.fill();

  // Outer sweeping crimson-amber tongues emerging organically from the bush canopy
  drawSculptedFlame(ctx, cx - s * 0.16, s * 0.73, cx - s * 0.28, s * 0.35, s * 0.135, 0.76, 'crimson');
  drawSculptedFlame(ctx, cx + s * 0.16, s * 0.73, cx + s * 0.28, s * 0.34, s * 0.135, 0.76, 'crimson');
  drawSculptedFlame(ctx, cx - s * 0.11, s * 0.76, cx - s * 0.19, s * 0.21, s * 0.15, 0.85, 'crimson');
  drawSculptedFlame(ctx, cx + s * 0.11, s * 0.76, cx + s * 0.19, s * 0.215, s * 0.15, 0.85, 'crimson');

  // Mid incandescent golden flame tongues
  drawSculptedFlame(ctx, cx - s * 0.075, baseFlameY, cx - s * 0.12, s * 0.155, s * 0.145, 0.92, 'gold');
  drawSculptedFlame(ctx, cx + s * 0.075, baseFlameY, cx + s * 0.12, s * 0.16, s * 0.145, 0.92, 'gold');
  drawSculptedFlame(ctx, cx, baseFlameY + s * 0.015, cx, s * 0.1, s * 0.18, 0.96, 'gold');

  // Intense glowing white-gold core behind the center of the unconsumed bush
  const coreGlow = ctx.createRadialGradient(cx, s * 0.54, s * 0.02, cx, s * 0.52, s * 0.28);
  coreGlow.addColorStop(0, 'rgba(255, 254, 240, 0.72)');
  coreGlow.addColorStop(0.5, 'rgba(255, 198, 92, 0.32)');
  coreGlow.addColorStop(1, 'rgba(255, 90, 24, 0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(cx, s * 0.52, s * 0.28, 0, Math.PI * 2);
  ctx.fill();

  // 2. Chiseled Rocky Sinai Mound Base
  drawBeveledPolygon(
    ctx,
    [
      [cx - s * 0.22, s * 0.885],
      [cx - s * 0.145, s * 0.81],
      [cx + s * 0.145, s * 0.81],
      [cx + s * 0.22, s * 0.885],
    ],
    cx,
    s * 0.855,
    BEVEL_BRONZE,
    0.26,
  );

  // 3. Sculpted Unconsumed Sacred Thorn Bush (dark-bordered metallic bronze/ivory relief against the fire!)
  const branchGrad = ctx.createLinearGradient(cx - s * 0.26, s * 0.28, cx + s * 0.26, s * 0.82);
  branchGrad.addColorStop(0, '#FFF5D8');
  branchGrad.addColorStop(0.45, '#A87C46');
  branchGrad.addColorStop(0.85, '#4A2F18');
  branchGrad.addColorStop(1, '#26170C');

  const drawBough = (pts: [number, number, number, number, number, number, number, number], width: number) => {
    const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = pts;
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1);
    };
    drawRibbonStroke(ctx, trace, width, s * 0.0055, branchGrad, s, 0.72);
  };

  // Central gnarled trunk
  drawBough([cx, s * 0.825, cx - s * 0.015, s * 0.71, cx + s * 0.015, s * 0.56, cx, s * 0.305], s * 0.025);
  // Inner symmetric arching boughs
  drawBough([cx - s * 0.005, s * 0.72, cx - s * 0.06, s * 0.58, cx - s * 0.13, s * 0.45, cx - s * 0.155, s * 0.315], s * 0.018);
  drawBough([cx + s * 0.005, s * 0.72, cx + s * 0.06, s * 0.58, cx + s * 0.13, s * 0.45, cx + s * 0.155, s * 0.315], s * 0.018);
  // Outer sweeping lower boughs
  drawBough([cx - s * 0.008, s * 0.75, cx - s * 0.12, s * 0.68, cx - s * 0.22, s * 0.59, cx - s * 0.265, s * 0.465], s * 0.016);
  drawBough([cx + s * 0.008, s * 0.75, cx + s * 0.12, s * 0.68, cx + s * 0.22, s * 0.59, cx + s * 0.265, s * 0.465], s * 0.016);
  // Secondary branching twigs
  drawBough([cx - s * 0.075, s * 0.52, cx - s * 0.055, s * 0.45, cx - s * 0.04, s * 0.4, cx - s * 0.055, s * 0.345], s * 0.011);
  drawBough([cx + s * 0.075, s * 0.52, cx + s * 0.055, s * 0.45, cx + s * 0.04, s * 0.4, cx + s * 0.055, s * 0.345], s * 0.011);
  drawBough([cx - s * 0.165, s * 0.61, cx - s * 0.19, s * 0.54, cx - s * 0.185, s * 0.48, cx - s * 0.17, s * 0.43], s * 0.011);
  drawBough([cx + s * 0.165, s * 0.61, cx + s * 0.19, s * 0.54, cx + s * 0.185, s * 0.48, cx + s * 0.17, s * 0.43], s * 0.011);

  // Sculpted pointed botanical leaves (catching incandescent fire-rim highlights!)
  const drawLeaf = (lx: number, ly: number, ang: number, len: number) => {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.48, -len * 0.36, len, 0);
    ctx.quadraticCurveTo(len * 0.48, len * 0.36, 0, 0);
    ctx.closePath();
    const lg = ctx.createLinearGradient(0, -len * 0.25, len, len * 0.25);
    lg.addColorStop(0, '#3C2414');
    lg.addColorStop(0.5, '#C89B54');
    lg.addColorStop(1, '#FFF8DF');
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = '#140B07';
    ctx.lineWidth = s * 0.003;
    ctx.stroke();
    ctx.restore();
  };

  const leaves: [number, number, number, number][] = [
    [cx, s * 0.305, -Math.PI * 0.5, s * 0.068],
    [cx - s * 0.005, s * 0.39, -Math.PI * 0.78, s * 0.058],
    [cx + s * 0.005, s * 0.39, -Math.PI * 0.22, s * 0.058],
    [cx - s * 0.005, s * 0.49, -Math.PI * 0.82, s * 0.055],
    [cx + s * 0.005, s * 0.49, -Math.PI * 0.18, s * 0.055],
    [cx - s * 0.155, s * 0.315, -Math.PI * 0.65, s * 0.064],
    [cx + s * 0.155, s * 0.315, -Math.PI * 0.35, s * 0.064],
    [cx - s * 0.11, s * 0.425, -Math.PI * 0.88, s * 0.056],
    [cx + s * 0.11, s * 0.425, -Math.PI * 0.12, s * 0.056],
    [cx - s * 0.265, s * 0.465, -Math.PI * 0.75, s * 0.062],
    [cx + s * 0.265, s * 0.465, -Math.PI * 0.25, s * 0.062],
    [cx - s * 0.205, s * 0.56, -Math.PI * 0.94, s * 0.055],
    [cx + s * 0.205, s * 0.56, -Math.PI * 0.06, s * 0.055],
    [cx - s * 0.125, s * 0.655, Math.PI * 0.88, s * 0.052],
    [cx + s * 0.125, s * 0.655, Math.PI * 0.12, s * 0.052],
    [cx - s * 0.055, s * 0.345, -Math.PI * 0.58, s * 0.052],
    [cx + s * 0.055, s * 0.345, -Math.PI * 0.42, s * 0.052],
    [cx - s * 0.17, s * 0.43, -Math.PI * 0.52, s * 0.05],
    [cx + s * 0.17, s * 0.43, -Math.PI * 0.48, s * 0.05],
  ];
  for (const [lx, ly, ang, len] of leaves) {
    drawLeaf(lx, ly, ang, len);
  }

  // 4. Translucent Foreground Lick-Flames & Rising Luminous Ember Sparks
  drawSculptedFlame(ctx, cx - s * 0.11, s * 0.77, cx - s * 0.15, s * 0.56, s * 0.075, 0.52, 'gold');
  drawSculptedFlame(ctx, cx + s * 0.11, s * 0.77, cx + s * 0.145, s * 0.55, s * 0.075, 0.52, 'gold');
  drawSculptedFlame(ctx, cx, s * 0.79, cx + s * 0.015, s * 0.52, s * 0.088, 0.48, 'gold');

  const embers: [number, number, number][] = [
    [0.34, 0.24, 0.0055],
    [0.66, 0.22, 0.0055],
    [0.44, 0.16, 0.0045],
    [0.57, 0.15, 0.0048],
    [0.25, 0.35, 0.0045],
    [0.75, 0.36, 0.0045],
    [0.5, 0.095, 0.006],
  ];
  for (const [ex, ey, er] of embers) {
    const eg = ctx.createRadialGradient(s * ex, s * ey, 0, s * ex, s * ey, s * er * 2.5);
    eg.addColorStop(0, '#FFFFFF');
    eg.addColorStop(0.5, 'rgba(255, 206, 98, 0.65)');
    eg.addColorStop(1, 'rgba(255, 92, 24, 0)');
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(s * ex, s * ey, s * er * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ============================================================================
// 29. SEVEN-BRANCHED LAMPSTAND (Classical Sacred Menorah & Flame Aureoles)
// ============================================================================
function drawMenorahLampstand(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const lampY = s * 0.345;
  const arcCenterY = s * 0.435;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 246, 204, 0.44)',
    midColor: 'rgba(218, 168, 72, 0.2)',
    outerColor: 'rgba(56, 38, 16, 0.07)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.08,
    rayOuter: 0.46,
    rayAlpha: 0.2,
    centerYOffset: -0.14,
  });
  drawCornerTicks(ctx, s, 0.28);

  // 1. Stepped Three-Tier Temple Pedestal Base
  drawBeveledBar(ctx, cx - s * 0.225, s * 0.858, s * 0.45, s * 0.038, s * 0.009, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - s * 0.165, s * 0.822, s * 0.33, s * 0.04, s * 0.009, BEVEL_GOLD);
  drawBeveledBar(ctx, cx - s * 0.1, s * 0.788, s * 0.2, s * 0.038, s * 0.009, BEVEL_GOLD);

  // 2. Three Concentric Semicircular Sweeping Golden Branch Pairs
  const radii = [s * 0.105, s * 0.21, s * 0.315];
  const branchGrad = ctx.createLinearGradient(cx - s * 0.34, lampY, cx + s * 0.34, s * 0.76);
  branchGrad.addColorStop(0, '#FFFFFF');
  branchGrad.addColorStop(0.32, '#F7E5B4');
  branchGrad.addColorStop(0.68, '#B88F42');
  branchGrad.addColorStop(1, '#583F1A');

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.026;

  for (const r of radii) {
    const traceBranch = () => {
      ctx.beginPath();
      ctx.moveTo(cx - r, lampY);
      ctx.lineTo(cx - r, arcCenterY);
      ctx.arc(cx, arcCenterY, r, Math.PI, 0, true);
      ctx.lineTo(cx + r, lampY);
    };
    drawRibbonStroke(ctx, traceBranch, s * 0.025, s * 0.005, branchGrad, s, 0.88);

    // Sculpted decorative almond-blossom knop beads along each sweeping branch curve
    for (const ang of [Math.PI * 0.76, Math.PI * 0.24]) {
      drawCircularBoss(ctx, cx + Math.cos(ang) * r, arcCenterY + Math.sin(ang) * r, s * 0.016, BEVEL_GOLD, 0.9);
    }
  }

  // 3. Central Vertical Temple Shaft & Sculpted Almond Knops
  const shaftW = s * 0.036;
  drawBeveledBar(ctx, cx - shaftW * 0.5, lampY, shaftW, s * 0.794 - lampY, s * 0.009, BEVEL_GOLD);
  for (const ky of [arcCenterY + radii[0], arcCenterY + radii[1], arcCenterY + radii[2], s * 0.43]) {
    drawCircularBoss(ctx, cx, ky, s * 0.024, BEVEL_GOLD, 0.92);
  }
  ctx.restore();

  // 4. Seven Flared Golden Oil-Lamp Cups & Glowing Flame Aureoles
  const lampXs = [
    cx - radii[2],
    cx - radii[1],
    cx - radii[0],
    cx,
    cx + radii[0],
    cx + radii[1],
    cx + radii[2],
  ];

  for (let i = 0; i < lampXs.length; i++) {
    const lx = lampXs[i];
    const isCenter = i === 3;
    const flameTipY = lampY - s * (isCenter ? 0.165 : 0.135);

    // Soft radial golden flame aureole halo
    const auraR = s * (isCenter ? 0.115 : 0.088);
    const auraG = ctx.createRadialGradient(lx, lampY - s * 0.068, s * 0.006, lx, lampY - s * 0.068, auraR);
    auraG.addColorStop(0, 'rgba(255, 254, 240, 0.72)');
    auraG.addColorStop(0.45, 'rgba(255, 210, 108, 0.3)');
    auraG.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = auraG;
    ctx.beginPath();
    ctx.arc(lx, lampY - s * 0.068, auraR, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted upward sanctuary flame tongue
    drawSculptedFlame(ctx, lx, lampY - s * 0.022, lx, flameTipY, s * (isCenter ? 0.056 : 0.044), 0.96, 'gold');

    // Inner incandescent white core wick flame
    ctx.beginPath();
    ctx.ellipse(lx, lampY - s * 0.048, s * 0.009, s * 0.024, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    // Flared golden lamp calyx cup
    drawBeveledPolygon(
      ctx,
      [
        [lx - s * 0.032, lampY - s * 0.026],
        [lx + s * 0.032, lampY - s * 0.026],
        [lx + s * 0.017, lampY + s * 0.014],
        [lx - s * 0.017, lampY + s * 0.014],
      ],
      lx,
      lampY - s * 0.006,
      BEVEL_GOLD,
      0.26,
    );
  }
}

// ============================================================================
// 30. STAR OF BETHLEHEM (Elongated 8-Point Faceted Epiphany Star & Rings)
// ============================================================================
function drawStarOfBethlehem(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const starY = s * 0.355;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(246, 252, 255, 0.48)',
    midColor: 'rgba(84, 146, 224, 0.22)',
    outerColor: 'rgba(18, 34, 72, 0.09)',
    glowRadius: 0.49,
    rayCount: 48,
    rayInner: 0.04,
    rayOuter: 0.45,
    rayAlpha: 0.2,
    centerYOffset: -0.14,
  });
  drawCornerTicks(ctx, s, 0.28);

  // 1. Engraved Celestial Astrolabe Rings centered on the Epiphany Star
  drawEngravedHalo(ctx, cx, starY, s * 0.265, s * 0.248, 48, s, '204, 228, 255', 0.48);
  ctx.save();
  ctx.strokeStyle = 'rgba(196, 222, 252, 0.26)';
  ctx.lineWidth = s * 0.002;
  ctx.setLineDash([s * 0.007, s * 0.01]);
  ctx.beginPath();
  ctx.arc(cx, starY, s * 0.155, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(180, 210, 248, 0.22)';
  ctx.lineWidth = s * 0.0018;
  ctx.beginPath();
  ctx.arc(cx, starY, s * 0.365, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Descending vertical heavenly light trail beam guiding down toward Bethlehem
  ctx.save();
  const beamGrad = ctx.createLinearGradient(cx, starY, cx, s * 0.94);
  beamGrad.addColorStop(0, 'rgba(255, 252, 238, 0.46)');
  beamGrad.addColorStop(0.45, 'rgba(190, 224, 255, 0.2)');
  beamGrad.addColorStop(1, 'rgba(18, 32, 68, 0)');
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.045, starY);
  ctx.lineTo(cx + s * 0.045, starY);
  ctx.lineTo(cx + s * 0.125, s * 0.94);
  ctx.lineTo(cx - s * 0.125, s * 0.94);
  ctx.closePath();
  ctx.fillStyle = beamGrad;
  ctx.fill();
  ctx.restore();

  // Subtle companion stars across the night sky
  const stars: [number, number, number][] = [
    [0.2, 0.22, 0.018],
    [0.8, 0.22, 0.018],
    [0.16, 0.56, 0.015],
    [0.84, 0.56, 0.015],
    [0.28, 0.72, 0.016],
    [0.72, 0.72, 0.016],
    [0.34, 0.14, 0.012],
    [0.66, 0.14, 0.012],
  ];
  for (const [sx, sy, sr] of stars) {
    for (let k = 0; k < 4; k++) {
      drawFacetedRay(ctx, s * sx, s * sy, k * Math.PI * 0.5, 0, s * sr, s * sr * 0.2, '#FFFFFF', '#8AAAE0');
    }
  }

  // 2. Monumental Faceted 8-Pointed Elongated Epiphany Star
  ctx.save();
  ctx.translate(cx, starY);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
  ctx.shadowBlur = s * 0.028;

  // Tertiary 8 needle rays at 22.5 deg offsets
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    drawFacetedRay(ctx, 0, 0, a, 0, s * 0.145, s * 0.013, '#E8F2FF', '#647EA8');
  }

  // Diagonal 4 secondary rays at 45 deg
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    drawFacetedRay(ctx, 0, 0, a, 0, s * 0.225, s * 0.028, '#FFF9E8', '#7C93B8');
  }

  // Cardinal 4 major diamond-faceted rays (North, East, West, and dramatic elongated South shaft!)
  drawFacetedRay(ctx, 0, 0, -Math.PI * 0.5, 0, s * 0.27, s * 0.044, '#FFFFFF', '#9DB2D2');
  drawFacetedRay(ctx, 0, 0, 0, 0, s * 0.355, s * 0.044, '#FFFFFF', '#9DB2D2');
  drawFacetedRay(ctx, 0, 0, Math.PI, 0, s * 0.355, s * 0.044, '#FFFFFF', '#9DB2D2');
  drawFacetedRay(ctx, 0, 0, Math.PI * 0.5, 0, s * 0.565, s * 0.052, '#FFFFFF', '#95ACC9');

  // Incandescent luminous star core + central faceted diamond jewel
  const coreG = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.1);
  coreG.addColorStop(0, '#FFFFFF');
  coreG.addColorStop(0.42, 'rgba(255, 250, 224, 0.85)');
  coreG.addColorStop(1, 'rgba(180, 220, 255, 0)');
  ctx.fillStyle = coreG;
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
  ctx.fill();

  drawPyramidalBoss(ctx, 0, 0, s * 0.056, BEVEL_GOLD, Math.PI * 0.25);
  ctx.restore();
}

// ============================================================================
// 31. CHARTRES LABYRINTH (Authentic 11-Circuit Unicursal Gothic Labyrinth)
// ============================================================================
function drawChartresLabyrinth(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(250, 244, 226, 0.3)',
    midColor: 'rgba(156, 150, 138, 0.14)',
    outerColor: 'rgba(38, 40, 48, 0.06)',
    glowRadius: 0.49,
    rayCount: 0,
  });
  drawCornerTicks(ctx, s, 0.28);

  const rCore = s * 0.106;
  const rOuter = s * 0.412;
  const tracks = 11;
  const step = (rOuter - rCore) / tracks; // ~0.0278 * s per circuit
  const rTrack = (t: number) => rOuter - (t - 0.5) * step; // t=1 outermost .. t=11 innermost

  ctx.save();
  ctx.translate(cx, cy);

  // 1. Sculpted Dark Cathedral Floor Stone & Iconic Chartres Scalloped Lunations Ring
  const lunationCount = 72;
  const lunBaseR = rOuter + s * 0.008;
  const lunTipR = rOuter + s * 0.032;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = s * 0.03;

  // Dark recessed labyrinth masonry base disk
  ctx.beginPath();
  ctx.arc(0, 0, lunBaseR, 0, Math.PI * 2);
  ctx.fillStyle = '#0D1017';
  ctx.fill();

  // Iconic Chartres exterior cog/lunation scallops around perimeter (excluding South entrance gap)
  for (let i = 0; i < lunationCount; i++) {
    const a = (i / lunationCount) * Math.PI * 2;
    // Leave clean opening at South entrance (+PI/2)
    const diffSouth = Math.abs(Math.atan2(Math.sin(a - Math.PI * 0.5), Math.cos(a - Math.PI * 0.5)));
    if (diffSouth < 0.085) continue;

    const halfA = (Math.PI / lunationCount) * 0.62;
    ctx.beginPath();
    ctx.arc(0, 0, lunBaseR, a - halfA, a + halfA, false);
    ctx.lineTo(Math.cos(a + halfA * 0.72) * lunTipR, Math.sin(a + halfA * 0.72) * lunTipR);
    ctx.lineTo(Math.cos(a - halfA * 0.72) * lunTipR, Math.sin(a - halfA * 0.72) * lunTipR);
    ctx.closePath();

    const dot = Math.cos(a) * -0.707 + Math.sin(a) * -0.707;
    ctx.fillStyle = dot > 0.25 ? '#EFECE2' : dot > -0.25 ? '#B6B2A6' : '#6A6C76';
    ctx.fill();
  }

  // Outer carved stone bezel ring (with South entry break)
  ctx.strokeStyle = '#DDD8CA';
  ctx.lineWidth = s * 0.0065;
  ctx.beginPath();
  ctx.arc(0, 0, lunBaseR, Math.PI * 0.5 + 0.075, Math.PI * 2.5 - 0.075, false);
  ctx.stroke();
  ctx.restore();

  // 2. Authentic Unicursal 11-Circuit Chartres Path (44 quadrant arcs, ZERO crossings!)
  // Constant linear axis clearances keep all 4 labrys cross walls straight & uniform!
  const axisGapEW = step * 0.54;
  const axisGapN = step * 0.54;
  const axisGapS = step * 1.05; // Leaves clean twin straight Entry (-0.48*step) & Exit (+0.48*step) corridors!

  const angOff = (t: number, gap: number) => Math.asin(Math.min(0.92, gap / rTrack(t)));

  // Helper to append a quadrant arc and smooth 180-deg hairpin turn to the single continuous unicursal path
  const traceUnicursalChartres = () => {
    const halfCorr = step * 0.48;

    const pt = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];

    // Add an arc on track `t` from angle `a0` to `a1` (`ccw` controls direction)
    const addArc = (t: number, a0: number, a1: number, ccw: boolean) => {
      ctx.arc(0, 0, rTrack(t), a0, a1, ccw);
    };

    // Smooth radial turn connector to track `tTo` along an axis side
    const addTurn = (tTo: number, angleTo: number) => {
      const [px, py] = pt(rTrack(tTo), angleTo);
      ctx.lineTo(px, py);
    };

    ctx.beginPath();
    // ENTRY: Straight up left side of South corridor from outside straight to Track 5
    const entryStartY = rOuter + step * 0.95;
    const sw5StartA = Math.PI * 0.5 + angOff(5, axisGapS);
    ctx.moveTo(-halfCorr, entryStartY);
    ctx.lineTo(-halfCorr, rTrack(5));
    ctx.lineTo(...pt(rTrack(5), sw5StartA));

    // PHASE 1: SW 5 -> 4 -> 3 -> 2 -> 1 -> cross W into NW-1
    // SW-5 (S -> W, CW = increasing angle PI/2 -> PI)
    addArc(5, sw5StartA, Math.PI - angOff(5, axisGapEW), false);
    addTurn(4, Math.PI - angOff(4, axisGapEW));
    // SW-4 (W -> S, CCW)
    addArc(4, Math.PI - angOff(4, axisGapEW), Math.PI * 0.5 + angOff(4, axisGapS), true);
    addTurn(3, Math.PI * 0.5 + angOff(3, axisGapS));
    // SW-3 (S -> W, CW)
    addArc(3, Math.PI * 0.5 + angOff(3, axisGapS), Math.PI - angOff(3, axisGapEW), false);
    addTurn(2, Math.PI - angOff(2, axisGapEW));
    // SW-2 (W -> S, CCW)
    addArc(2, Math.PI - angOff(2, axisGapEW), Math.PI * 0.5 + angOff(2, axisGapS), true);
    addTurn(1, Math.PI * 0.5 + angOff(1, axisGapS));
    // SW-1 -> CROSS W -> NW-1 (S -> N, CW: PI/2+ -> 3PI/2-)
    addArc(1, Math.PI * 0.5 + angOff(1, axisGapS), Math.PI * 1.5 - angOff(1, axisGapN), false);

    // PHASE 2: NW 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> cross W into SW-6
    addTurn(2, Math.PI * 1.5 - angOff(2, axisGapN));
    addArc(2, Math.PI * 1.5 - angOff(2, axisGapN), Math.PI + angOff(2, axisGapEW), true);
    addTurn(3, Math.PI + angOff(3, axisGapEW));
    addArc(3, Math.PI + angOff(3, axisGapEW), Math.PI * 1.5 - angOff(3, axisGapN), false);
    addTurn(4, Math.PI * 1.5 - angOff(4, axisGapN));
    addArc(4, Math.PI * 1.5 - angOff(4, axisGapN), Math.PI + angOff(4, axisGapEW), true);
    addTurn(5, Math.PI + angOff(5, axisGapEW));
    addArc(5, Math.PI + angOff(5, axisGapEW), Math.PI * 1.5 - angOff(5, axisGapN), false);
    addTurn(6, Math.PI * 1.5 - angOff(6, axisGapN));
    // NW-6 -> CROSS W -> SW-6 (N -> S, CCW: 3PI/2- -> PI/2+)
    addArc(6, Math.PI * 1.5 - angOff(6, axisGapN), Math.PI * 0.5 + angOff(6, axisGapS), true);

    // PHASE 3: SW 6 -> 7 -> 8 -> 9 -> 10 -> 11 -> cross W into NW-11
    addTurn(7, Math.PI * 0.5 + angOff(7, axisGapS));
    addArc(7, Math.PI * 0.5 + angOff(7, axisGapS), Math.PI - angOff(7, axisGapEW), false);
    addTurn(8, Math.PI - angOff(8, axisGapEW));
    addArc(8, Math.PI - angOff(8, axisGapEW), Math.PI * 0.5 + angOff(8, axisGapS), true);
    addTurn(9, Math.PI * 0.5 + angOff(9, axisGapS));
    addArc(9, Math.PI * 0.5 + angOff(9, axisGapS), Math.PI - angOff(9, axisGapEW), false);
    addTurn(10, Math.PI - angOff(10, axisGapEW));
    addArc(10, Math.PI - angOff(10, axisGapEW), Math.PI * 0.5 + angOff(10, axisGapS), true);
    addTurn(11, Math.PI * 0.5 + angOff(11, axisGapS));
    // SW-11 -> CROSS W -> NW-11 (S -> N, CW: PI/2+ -> 3PI/2-)
    addArc(11, Math.PI * 0.5 + angOff(11, axisGapS), Math.PI * 1.5 - angOff(11, axisGapN), false);

    // PHASE 4: NW 11 -> 10 -> 9 -> 8 -> 7 -> CROSS N -> NE-7
    addTurn(10, Math.PI * 1.5 - angOff(10, axisGapN));
    addArc(10, Math.PI * 1.5 - angOff(10, axisGapN), Math.PI + angOff(10, axisGapEW), true);
    addTurn(9, Math.PI + angOff(9, axisGapEW));
    addArc(9, Math.PI + angOff(9, axisGapEW), Math.PI * 1.5 - angOff(9, axisGapN), false);
    addTurn(8, Math.PI * 1.5 - angOff(8, axisGapN));
    addArc(8, Math.PI * 1.5 - angOff(8, axisGapN), Math.PI + angOff(8, axisGapEW), true);
    addTurn(7, Math.PI + angOff(7, axisGapEW));
    // NW-7 -> CROSS N -> NE-7 (W -> E, CW: PI+ -> 2PI-)
    addArc(7, Math.PI + angOff(7, axisGapEW), Math.PI * 2 - angOff(7, axisGapEW), false);

    // PHASE 5: NE 7 -> 8 -> 9 -> 10 -> 11 -> CROSS E -> SE-11
    addTurn(8, Math.PI * 2 - angOff(8, axisGapEW));
    addArc(8, Math.PI * 2 - angOff(8, axisGapEW), Math.PI * 1.5 + angOff(8, axisGapN), true);
    addTurn(9, Math.PI * 1.5 + angOff(9, axisGapN));
    addArc(9, Math.PI * 1.5 + angOff(9, axisGapN), Math.PI * 2 - angOff(9, axisGapEW), false);
    addTurn(10, Math.PI * 2 - angOff(10, axisGapEW));
    addArc(10, Math.PI * 2 - angOff(10, axisGapEW), Math.PI * 1.5 + angOff(10, axisGapN), true);
    addTurn(11, Math.PI * 1.5 + angOff(11, axisGapN));
    // NE-11 -> CROSS E -> SE-11 (N -> S, CW: 3PI/2+ -> 5PI/2-)
    addArc(11, Math.PI * 1.5 + angOff(11, axisGapN), Math.PI * 2.5 - angOff(11, axisGapS), false);

    // PHASE 6: SE 11 -> 10 -> 9 -> 8 -> 7 -> 6 -> CROSS E -> NE-6
    addTurn(10, Math.PI * 0.5 - angOff(10, axisGapS));
    addArc(10, Math.PI * 0.5 - angOff(10, axisGapS), angOff(10, axisGapEW), true);
    addTurn(9, angOff(9, axisGapEW));
    addArc(9, angOff(9, axisGapEW), Math.PI * 0.5 - angOff(9, axisGapS), false);
    addTurn(8, Math.PI * 0.5 - angOff(8, axisGapS));
    addArc(8, Math.PI * 0.5 - angOff(8, axisGapS), angOff(8, axisGapEW), true);
    addTurn(7, angOff(7, axisGapEW));
    addArc(7, angOff(7, axisGapEW), Math.PI * 0.5 - angOff(7, axisGapS), false);
    addTurn(6, Math.PI * 0.5 - angOff(6, axisGapS));
    // SE-6 -> CROSS E -> NE-6 (S -> N, CCW: PI/2- -> -PI/2+)
    addArc(6, Math.PI * 0.5 - angOff(6, axisGapS), -Math.PI * 0.5 + angOff(6, axisGapN), true);

    // PHASE 7: NE 6 -> 5 -> 4 -> 3 -> 2 -> 1 -> CROSS E -> SE-1
    addTurn(5, -Math.PI * 0.5 + angOff(5, axisGapN));
    addArc(5, -Math.PI * 0.5 + angOff(5, axisGapN), -angOff(5, axisGapEW), false);
    addTurn(4, -angOff(4, axisGapEW));
    addArc(4, -angOff(4, axisGapEW), -Math.PI * 0.5 + angOff(4, axisGapN), true);
    addTurn(3, -Math.PI * 0.5 + angOff(3, axisGapN));
    addArc(3, -Math.PI * 0.5 + angOff(3, axisGapN), -angOff(3, axisGapEW), false);
    addTurn(2, -angOff(2, axisGapEW));
    addArc(2, -angOff(2, axisGapEW), -Math.PI * 0.5 + angOff(2, axisGapN), true);
    addTurn(1, -Math.PI * 0.5 + angOff(1, axisGapN));
    // NE-1 -> CROSS E -> SE-1 (N -> S, CW: -PI/2+ -> PI/2-)
    addArc(1, -Math.PI * 0.5 + angOff(1, axisGapN), Math.PI * 0.5 - angOff(1, axisGapS), false);

    // PHASE 8: SE 1 -> 2 -> 3 -> 4 -> 5 -> Straight UP right side of South corridor into CENTER ROSETTE!
    addTurn(2, Math.PI * 0.5 - angOff(2, axisGapS));
    addArc(2, Math.PI * 0.5 - angOff(2, axisGapS), angOff(2, axisGapEW), true);
    addTurn(3, angOff(3, axisGapEW));
    addArc(3, angOff(3, axisGapEW), Math.PI * 0.5 - angOff(3, axisGapS), false);
    addTurn(4, Math.PI * 0.5 - angOff(4, axisGapS));
    addArc(4, Math.PI * 0.5 - angOff(4, axisGapS), angOff(4, axisGapEW), true);
    addTurn(5, angOff(5, axisGapEW));
    addArc(5, angOff(5, axisGapEW), Math.PI * 0.5 - angOff(5, axisGapS), false);

    // EXIT into central 6-petal rosette!
    ctx.lineTo(halfCorr, rTrack(5));
    ctx.lineTo(halfCorr, rCore * 0.72);
  };

  // Sculpted illuminated limestone paving path (negative space forms exact Chartres masonry walls!)
  const stonePathGrad = ctx.createLinearGradient(-rOuter, -rOuter, rOuter, rOuter);
  stonePathGrad.addColorStop(0, '#FFFFFF');
  stonePathGrad.addColorStop(0.45, '#E4DEC8');
  stonePathGrad.addColorStop(0.82, '#9A968B');
  stonePathGrad.addColorStop(1, '#686A74');

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  traceUnicursalChartres();
  ctx.strokeStyle = stonePathGrad;
  ctx.lineWidth = step * 0.62;
  ctx.stroke();

  // Delicate upper-left specular bevel along every stone paving track
  ctx.save();
  ctx.translate(-s * 0.0014, -s * 0.0016);
  traceUnicursalChartres();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = step * 0.16;
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // 3. Central Iconic Chartres 6-Petal Gothic Rosette Sanctuary
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, rCore, 0, Math.PI * 2);
  ctx.fillStyle = '#0D1017';
  ctx.fill();

  // 6 overlapping scalloped rosette lobes filled with luminous sanctuary gold-ivory
  const petalOff = rCore * 0.48;
  const petalR = rCore * 0.42;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
    const px = Math.cos(a) * petalOff;
    const py = Math.sin(a) * petalOff;
    ctx.moveTo(px + petalR, py);
    ctx.arc(px, py, petalR, 0, Math.PI * 2);
  }
  const rosGrad = ctx.createRadialGradient(-rCore * 0.2, -rCore * 0.2, 0, 0, 0, rCore);
  rosGrad.addColorStop(0, '#FFFFFF');
  rosGrad.addColorStop(0.55, '#F2E5C4');
  rosGrad.addColorStop(1, '#9E8550');
  ctx.fillStyle = rosGrad;
  ctx.fill();

  // Crisp petal separation outlines & central sanctuary medallion
  ctx.strokeStyle = 'rgba(18, 20, 28, 0.55)';
  ctx.lineWidth = s * 0.0032;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * petalOff, Math.sin(a) * petalOff, petalR, a - Math.PI * 0.52, a + Math.PI * 0.52);
    ctx.stroke();
  }
  drawCircularBoss(ctx, 0, 0, rCore * 0.34, BEVEL_GOLD, 0.92);
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// 32. SACRED MANDORLA (Luminous Almond Vesica Piscis Glory & Cruciform Stars)
// ============================================================================
function drawVesicaMandorla(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 250, 232, 0.44)',
    midColor: 'rgba(98, 128, 214, 0.22)',
    outerColor: 'rgba(26, 32, 74, 0.08)',
    glowRadius: 0.49,
    rayCount: 64,
    rayInner: 0.05,
    rayOuter: 0.47,
    rayAlpha: 0.22,
  });
  drawCornerTicks(ctx, s, 0.28);

  // Exact sacred Vesica Piscis geometry: two circles of radius R spaced by R (centers at cx ± R/2)
  const R = s * 0.292;
  const off = R * 0.5;
  const halfH = R * Math.sqrt(3) * 0.5; // Exact almond apex height = 0.253 * s -> span 0.506 * s
  const outerHalfH = s * 0.415; // Tall sculpted mandorla glory extending gracefully vertically
  const outerHalfW = s * 0.235;

  // 1. Engraved Intersecting Vesica Piscis Construction Circles & Sacred Chords
  ctx.save();
  ctx.translate(cx, cy);

  for (const side of [-1, 1]) {
    const gx = side * off;
    ctx.strokeStyle = 'rgba(218, 232, 252, 0.48)';
    ctx.lineWidth = s * 0.0036;
    ctx.beginPath();
    ctx.arc(gx, 0, R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(218, 232, 252, 0.18)';
    ctx.lineWidth = s * 0.0018;
    ctx.setLineDash([s * 0.006, s * 0.009]);
    ctx.beginPath();
    ctx.arc(gx, 0, R * 0.88, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compass center point dot
    drawCircularBoss(ctx, gx, 0, s * 0.009, BEVEL_SILVER, 0.85);
  }

  // Sacred equilateral diamond/triangle construction hairlines connecting centers & Vesica apexes
  ctx.strokeStyle = 'rgba(244, 232, 198, 0.28)';
  ctx.lineWidth = s * 0.0018;
  ctx.beginPath();
  ctx.moveTo(-off, 0);
  ctx.lineTo(off, 0);
  ctx.moveTo(0, -outerHalfH - s * 0.03);
  ctx.lineTo(0, outerHalfH + s * 0.03);
  ctx.moveTo(-off, 0);
  ctx.lineTo(0, -halfH);
  ctx.lineTo(off, 0);
  ctx.lineTo(0, halfH);
  ctx.closePath();
  ctx.stroke();

  // 2. Outer Flame-Ray Glory Ring Fringing the Mandorla
  const raySteps = 36;
  for (let i = 0; i < raySteps; i++) {
    const t = (i / raySteps) * Math.PI * 2;
    // Parametric almond boundary
    const bx = Math.sin(t) * outerHalfW * 0.84;
    const by = -Math.cos(t) * outerHalfH * 0.96;
    const ang = Math.atan2(by * 0.65, bx);
    const len = i % 2 === 0 ? s * 0.068 : s * 0.044;
    drawFacetedRay(ctx, bx, by, ang, 0, len, s * 0.009, 'rgba(255, 246, 212, 0.78)', 'rgba(182, 148, 86, 0.45)');
  }

  // Helper to trace a scaled almond Mandorla path
  const traceMandorla = (hw: number, hh: number) => {
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.quadraticCurveTo(hw * 1.48, 0, 0, hh);
    ctx.quadraticCurveTo(-hw * 1.48, 0, 0, -hh);
    ctx.closePath();
  };

  // 3. Four Nested Sculpted Concentric Mandorla Glory Bands
  const layers = [
    { scale: 1.0, c0: '#A5C2F5', c1: '#2C4A94', c2: '#0D1736', rim: '#EEF4FF', lw: s * 0.007 },
    { scale: 0.84, c0: '#FFF4D2', c1: '#C89B4C', c2: '#3D2A10', rim: '#FFF8E2', lw: s * 0.0055 },
    { scale: 0.68, c0: '#DCEEFF', c1: '#5280CE', c2: '#182A5C', rim: '#FFFFFF', lw: s * 0.0042 },
    { scale: 0.5, c0: '#FFFFFF', c1: '#FFF2C8', c2: '#C89F54', rim: '#FFFFFF', lw: s * 0.0036 },
  ];

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = s * 0.03;
  for (const layer of layers) {
    const hw = outerHalfW * layer.scale;
    const hh = outerHalfH * layer.scale;
    traceMandorla(hw, hh);
    const lg = ctx.createRadialGradient(-hw * 0.2, -hh * 0.15, 0, 0, 0, hh);
    lg.addColorStop(0, layer.c0);
    lg.addColorStop(0.6, layer.c1);
    lg.addColorStop(1, layer.c2);
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = layer.rim;
    ctx.lineWidth = layer.lw;
    ctx.stroke();
  }
  ctx.restore();

  // 4. Central 8-Pointed Cruciform Star of Glory & Twin Apex Cruciform Stars
  const drawGloryStar = (sx: number, sy: number, rMaj: number, rMin: number) => {
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5 + Math.PI * 0.25;
      drawFacetedRay(ctx, sx, sy, a, 0, rMin, rMin * 0.22, '#FFF7DF', '#9A7C42');
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      drawFacetedRay(ctx, sx, sy, a, 0, rMaj, rMaj * 0.18, '#FFFFFF', '#A8B8D4');
    }
    drawCircularBoss(ctx, sx, sy, rMaj * 0.17, BEVEL_GOLD, 0.94);
  };

  drawGloryStar(0, 0, s * 0.115, s * 0.068);
  drawGloryStar(0, -outerHalfH * 0.72, s * 0.044, s * 0.024);
  drawGloryStar(0, outerHalfH * 0.72, s * 0.044, s * 0.024);
  ctx.restore();
}

// ============================================================================
// 33. GOTHIC TRIFORIUM ARCH (Pointed Lancet Window, Tracery & Stained Glass)
// ============================================================================
function drawGothicLancet(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 224, 152, 0.3)',
    midColor: 'rgba(56, 102, 206, 0.18)',
    outerColor: 'rgba(84, 22, 62, 0.08)',
    glowRadius: 0.49,
    rayCount: 0,
  });
  drawCornerTicks(ctx, s, 0.26);

  const sillY = s * 0.865;
  const springY = s * 0.445;
  const apexY = s * 0.095;
  const outerHalfW = s * 0.34;
  const innerHalfW = s * 0.275;

  // Helper to trace a true Gothic pointed arch window opening
  const tracePointedArch = (xCenter: number, halfW: number, yBase: number, ySpring: number, yApex: number) => {
    ctx.beginPath();
    ctx.moveTo(xCenter - halfW, yBase);
    ctx.lineTo(xCenter - halfW, ySpring);
    ctx.quadraticCurveTo(xCenter - halfW, yApex + (ySpring - yApex) * 0.36, xCenter, yApex);
    ctx.quadraticCurveTo(xCenter + halfW, yApex + (ySpring - yApex) * 0.36, xCenter + halfW, ySpring);
    ctx.lineTo(xCenter + halfW, yBase);
    ctx.closePath();
  };

  // Helper to fill stained glass with jewel glow + leaded diamond quarry glazing
  const fillStainedGlassPane = (
    tracePane: () => void,
    cxGlow: number,
    cyGlow: number,
    rGlow: number,
    cCore: string,
    cMid: string,
    cEdge: string,
  ) => {
    ctx.save();
    tracePane();
    const g = ctx.createRadialGradient(cxGlow, cyGlow, rGlow * 0.06, cxGlow, cyGlow, rGlow);
    g.addColorStop(0, cCore);
    g.addColorStop(0.48, cMid);
    g.addColorStop(1, cEdge);
    ctx.fillStyle = g;
    ctx.fill();

    // Clip leaded diamond-quarry glazing lattice inside the pane!
    ctx.clip();
    const step = s * 0.036;
    ctx.strokeStyle = 'rgba(8, 10, 16, 0.72)';
    ctx.lineWidth = s * 0.0028;
    for (let x = 0; x <= s * 1.4; x += step) {
      ctx.beginPath();
      ctx.moveTo(x - s * 0.4, 0);
      ctx.lineTo(x + s * 0.4, s);
      ctx.moveTo(x + s * 0.4, 0);
      ctx.lineTo(x - s * 0.4, s);
      ctx.stroke();
    }
    // Subtle sunlit specular bloom inside glass
    const bloom = ctx.createRadialGradient(cxGlow, cyGlow, 0, cxGlow, cyGlow, rGlow * 0.65);
    bloom.addColorStop(0, 'rgba(255, 255, 240, 0.32)');
    bloom.addColorStop(1, 'rgba(255, 255, 240, 0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, s, s);
    ctx.restore();

    // Crisp leaded dark border
    ctx.save();
    tracePane();
    ctx.strokeStyle = '#08090E';
    ctx.lineWidth = s * 0.007;
    ctx.stroke();
    ctx.restore();
  };

  // 1. Sculpted Stepped Limestone Archivolts (Outer Cathedral Surround)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
  ctx.shadowBlur = s * 0.036;

  // Outer stone arch frame
  tracePointedArch(cx, outerHalfW, sillY, springY, apexY);
  const stoneGrad = ctx.createLinearGradient(cx - outerHalfW, apexY, cx + outerHalfW, sillY);
  stoneGrad.addColorStop(0, '#FFFFFF');
  stoneGrad.addColorStop(0.35, '#DDD8CC');
  stoneGrad.addColorStop(0.72, '#787E8C');
  stoneGrad.addColorStop(1, '#343946');
  ctx.fillStyle = stoneGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.lineWidth = s * 0.0032;
  ctx.stroke();

  // Middle stepped recessed archivolt molding
  tracePointedArch(cx, outerHalfW - s * 0.032, sillY, springY + s * 0.008, apexY + s * 0.038);
  const midStone = ctx.createLinearGradient(cx - outerHalfW, apexY, cx + outerHalfW, sillY);
  midStone.addColorStop(0, '#464C5A');
  midStone.addColorStop(0.5, '#969CA8');
  midStone.addColorStop(1, '#252933');
  ctx.fillStyle = midStone;
  ctx.fill();

  // Deep recessed stone tracery dark field inside the window
  tracePointedArch(cx, innerHalfW, sillY, springY + s * 0.015, apexY + s * 0.068);
  ctx.fillStyle = '#11141C';
  ctx.fill();
  ctx.strokeStyle = 'rgba(232, 228, 218, 0.58)';
  ctx.lineWidth = s * 0.003;
  ctx.stroke();
  ctx.restore();

  // 2. Twin Glowing Pointed Sub-Lancet Windows (Cobalt/Amber Left & Crimson/Amber Right)
  const subHalfW = s * 0.112;
  const subOffset = s * 0.132;
  const subSpringY = s * 0.585;
  const subApexY = s * 0.455;
  const subBaseY = sillY - s * 0.012;

  for (const side of [-1, 1]) {
    const sx = cx + side * subOffset;
    const traceSub = () => tracePointedArch(sx, subHalfW, subBaseY, subSpringY, subApexY);
    fillStainedGlassPane(
      traceSub,
      sx,
      s * 0.64,
      s * 0.25,
      '#FFF4C6',
      side < 0 ? '#2563EB' : '#E11D48',
      side < 0 ? '#111E4C' : '#4C0A1C',
    );

    // Pierced Gothic trefoil stone cusps integrated solidly into the sub-lancet arch crown
    ctx.save();
    traceSub();
    ctx.clip();
    ctx.fillStyle = '#12151E';
    ctx.strokeStyle = '#DDD8CC';
    ctx.lineWidth = s * 0.004;
    // Left & right inward-pointing Gothic limestone cusp horns
    for (const cSide of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx + cSide * subHalfW, subSpringY - s * 0.06);
      ctx.quadraticCurveTo(sx + cSide * s * 0.068, subSpringY - s * 0.055, sx + cSide * s * 0.044, subSpringY - s * 0.022);
      ctx.quadraticCurveTo(sx + cSide * s * 0.082, subSpringY - s * 0.008, sx + cSide * subHalfW, subSpringY + s * 0.025);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Outer beveled stone mullion rim framing the sub-lancet
    ctx.save();
    traceSub();
    ctx.strokeStyle = 'rgba(235, 230, 220, 0.78)';
    ctx.lineWidth = s * 0.0042;
    ctx.stroke();
    ctx.restore();
  }

  // 3. Upper Pierced Quatrefoil Rose Medallion Inside the Tympanum
  const roseCy = s * 0.32;
  const roseR = s * 0.106;

  // Stone collar framing the tympanum oculus
  ctx.beginPath();
  ctx.arc(cx, roseCy, roseR + s * 0.014, 0, Math.PI * 2);
  ctx.fillStyle = '#0D0F16';
  ctx.fill();
  ctx.strokeStyle = '#E6E2D6';
  ctx.lineWidth = s * 0.0055;
  ctx.stroke();

  // Four pierced glowing quatrefoil stained-glass petals
  const qOff = roseR * 0.44;
  const qRad = roseR * 0.47;
  const traceQuatrefoilGlass = () => {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      const px = cx + Math.cos(a) * qOff;
      const py = roseCy + Math.sin(a) * qOff;
      ctx.moveTo(px + qRad, py);
      ctx.arc(px, py, qRad, 0, Math.PI * 2);
    }
  };
  fillStainedGlassPane(traceQuatrefoilGlass, cx, roseCy, roseR * 1.15, '#FFFFFF', '#F59E0B', '#682B0C');

  // Sculpted dark stone cusps pinching the quatrefoil waist
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    drawPyramidalBoss(ctx, cx + Math.cos(a) * roseR * 0.62, roseCy + Math.sin(a) * roseR * 0.62, s * 0.022, BEVEL_STONE, a);
  }
  drawCircularBoss(ctx, cx, roseCy, s * 0.028, BEVEL_GOLD, 0.92);

  // Uppermost pointed dagger-light jewel right beneath the Gothic arch apex
  const traceTopDagger = () => {
    ctx.beginPath();
    ctx.moveTo(cx, apexY + s * 0.088);
    ctx.quadraticCurveTo(cx + s * 0.036, apexY + s * 0.135, cx, apexY + s * 0.165);
    ctx.quadraticCurveTo(cx - s * 0.036, apexY + s * 0.135, cx, apexY + s * 0.088);
    ctx.closePath();
  };
  fillStainedGlassPane(traceTopDagger, cx, apexY + s * 0.13, s * 0.05, '#FFF8DA', '#9333EA', '#36095E');

  // 4. Sculpted Central Stone Mullion Colonnette & Heavy Cathedral Window Sill
  drawBeveledBar(ctx, cx - s * 0.016, subApexY + s * 0.015, s * 0.032, subBaseY - subApexY - s * 0.01, s * 0.007, BEVEL_STONE);
  // Colonnette Gothic capital & base
  drawBeveledBar(ctx, cx - s * 0.028, subSpringY - s * 0.014, s * 0.056, s * 0.022, s * 0.005, BEVEL_STONE);
  drawBeveledBar(ctx, cx - s * 0.028, subBaseY - s * 0.022, s * 0.056, s * 0.024, s * 0.005, BEVEL_STONE);

  // Heavy stepped limestone window sill at bottom
  drawBeveledBar(ctx, cx - outerHalfW * 1.12, sillY - s * 0.005, outerHalfW * 2.24, s * 0.044, s * 0.01, BEVEL_STONE);
  drawBeveledBar(ctx, cx - outerHalfW * 1.04, sillY + s * 0.035, outerHalfW * 2.08, s * 0.024, s * 0.006, BEVEL_STONE);
}

// ============================================================================
// 34. LUTHER ROSE (Five-Petal White Rose, Crimson Heart, Black Cross & Gold Ring)
// ============================================================================
function drawLutherRose(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s * 0.5;
  const cy = s * 0.5;

  drawSacredBackdrop(ctx, s, {
    coreColor: 'rgba(255, 244, 206, 0.36)',
    midColor: 'rgba(66, 128, 218, 0.18)',
    outerColor: 'rgba(20, 38, 84, 0.08)',
    glowRadius: 0.49,
    rayCount: 40,
    rayInner: 0.41,
    rayOuter: 0.48,
    rayAlpha: 0.2,
  });
  drawCornerTicks(ctx, s, 0.28);

  const ringOuterR = s * 0.438;
  const ringInnerR = s * 0.374;

  ctx.save();
  ctx.translate(cx, cy);

  // 1. Deep Celestial Sky-Blue Enamel Field (symbolizing joy of heaven)
  ctx.beginPath();
  ctx.arc(0, 0, ringInnerR + s * 0.004, 0, Math.PI * 2);
  const skyGrad = ctx.createRadialGradient(-s * 0.08, -s * 0.08, s * 0.04, 0, 0, ringInnerR);
  skyGrad.addColorStop(0, '#60A5FA');
  skyGrad.addColorStop(0.55, '#2563EB');
  skyGrad.addColorStop(0.88, '#17377C');
  skyGrad.addColorStop(1, '#0C1A42');
  ctx.fillStyle = skyGrad;
  ctx.fill();

  // 2. Sculpted Golden Outer Seal Ring (symbolizing eternity)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
  ctx.shadowBlur = s * 0.028;
  const goldRingGrad = ctx.createLinearGradient(-ringOuterR, -ringOuterR, ringOuterR, ringOuterR);
  goldRingGrad.addColorStop(0, '#FFFFFF');
  goldRingGrad.addColorStop(0.32, '#F7E3AD');
  goldRingGrad.addColorStop(0.7, '#AE853B');
  goldRingGrad.addColorStop(1, '#4E3815');

  ctx.beginPath();
  ctx.arc(0, 0, ringOuterR, 0, Math.PI * 2);
  ctx.arc(0, 0, ringInnerR, 0, Math.PI * 2, true);
  ctx.fillStyle = goldRingGrad;
  ctx.fill();

  // Crisp inner & outer specular rim hairlines on golden ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = s * 0.0032;
  ctx.beginPath();
  ctx.arc(0, 0, ringOuterR - s * 0.003, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 246, 214, 0.72)';
  ctx.lineWidth = s * 0.0028;
  ctx.beginPath();
  ctx.arc(0, 0, ringInnerR + s * 0.003, 0, Math.PI * 2);
  ctx.stroke();

  // 40 fine beaded golden seal pearls around center of the golden ring
  const midRingR = (ringOuterR + ringInnerR) * 0.5;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    drawCircularBoss(ctx, Math.cos(a) * midRingR, Math.sin(a) * midRingR, s * 0.007, BEVEL_GOLD, 0.85);
  }
  ctx.restore();

  // 3. Five Pointed Green-Gold Calyx Sepals Peeking Between the Rose Petals
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.5 + (i + 0.5) * ((Math.PI * 2) / 5);
    drawFacetedRay(ctx, 0, 0, a, s * 0.16, s * 0.348, s * 0.036, '#A7E8B6', '#2D6B48');
  }

  // 4. Sculpted Five-Petal White Rose (lush notched ivory petals with 3D chiaroscuro cupping!)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = s * 0.022;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.5 + i * ((Math.PI * 2) / 5);
    ctx.save();
    ctx.rotate(a);

    const pTip = s * 0.344;
    const pHalfW = s * 0.158;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(s * 0.095, -pHalfW * 0.55, pTip * 0.76, -pHalfW * 1.18, pTip * 0.94, -pHalfW * 0.42);
    // Authentic heraldic heart-notched rose petal outer rim
    ctx.quadraticCurveTo(pTip * 1.04, -pHalfW * 0.12, pTip * 0.94, 0);
    ctx.quadraticCurveTo(pTip * 1.04, pHalfW * 0.12, pTip * 0.94, pHalfW * 0.42);
    ctx.bezierCurveTo(pTip * 0.76, pHalfW * 1.18, s * 0.095, pHalfW * 0.55, 0, 0);
    ctx.closePath();

    const pGrad = ctx.createRadialGradient(pTip * 0.58, -pHalfW * 0.18, s * 0.02, pTip * 0.48, 0, pTip * 0.72);
    pGrad.addColorStop(0, '#FFFFFF');
    pGrad.addColorStop(0.55, '#F2EFE6');
    pGrad.addColorStop(0.88, '#B8BECB');
    pGrad.addColorStop(1, '#788092');
    ctx.fillStyle = pGrad;
    ctx.fill();

    // Crisp recessed dark outline separating petals
    ctx.strokeStyle = 'rgba(18, 22, 34, 0.72)';
    ctx.lineWidth = s * 0.0052;
    ctx.stroke();

    // Subtle sculpted inner petal cleft shading line
    ctx.strokeStyle = 'rgba(128, 136, 152, 0.35)';
    ctx.lineWidth = s * 0.0024;
    ctx.beginPath();
    ctx.moveTo(s * 0.12, 0);
    ctx.lineTo(pTip * 0.88, 0);
    ctx.stroke();

    ctx.restore();
  }
  ctx.restore();

  // Golden inner stamen collar framing the heart
  ctx.save();
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2;
    drawCircularBoss(ctx, Math.cos(a) * s * 0.168, Math.sin(a) * s * 0.168, s * 0.01, BEVEL_GOLD, 0.85);
  }
  ctx.restore();

  // 5. Central Sculpted Crimson Heart
  drawSculptedHeart(ctx, 0, s * 0.008, s * 0.152, 'crimson');

  // 6. Chiseled Black Cross Centered Inside the Crimson Heart (with crisp specular edge!)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = s * 0.014;
  const crossH = s * 0.198;
  const crossW = s * 0.145;
  const beamW = s * 0.036;
  const topY = -s * 0.095;
  const barY = -s * 0.036;

  drawBeveledBar(ctx, -beamW * 0.5, topY, beamW, crossH, s * 0.008, BEVEL_OBSIDIAN);
  drawBeveledBar(ctx, -crossW * 0.5, barY, crossW, beamW, s * 0.008, BEVEL_OBSIDIAN);
  drawPyramidalBoss(ctx, 0, barY + beamW * 0.5, beamW * 1.05, BEVEL_OBSIDIAN, 0);

  // Subtle bright silver hairline outline around the black cross so it stays razor-sharp in ASCII
  ctx.strokeStyle = 'rgba(255, 232, 224, 0.58)';
  ctx.lineWidth = s * 0.002;
  ctx.strokeRect(-beamW * 0.5, topY, beamW, crossH);
  ctx.strokeRect(-crossW * 0.5, barY, crossW, beamW);
  ctx.restore();

  ctx.restore();
}

/**
 * Draws any of the 34 curated procedural sacred symbols onto a 2D canvas context.
 */
export function drawProceduralSymbolToCanvas(
  ctx: CanvasRenderingContext2D,
  id: ProceduralSymbolId,
  size: number,
): void {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  switch (id) {
    case 'chi-rho':
      drawChiRho(ctx, size);
      break;
    case 'jerusalem-cross':
      drawJerusalemCross(ctx, size);
      break;
    case 'sacred-heart':
      drawSacredHeart(ctx, size);
      break;
    case 'rose-window':
      drawRoseWindow(ctx, size);
      break;
    case 'ichthys':
      drawIchthys(ctx, size);
      break;
    case 'orthodox-cross':
      drawOrthodoxCross(ctx, size);
      break;
    case 'alpha-omega':
      drawAlphaOmega(ctx, size);
      break;
    case 'ihs-christogram':
      drawIhsChristogram(ctx, size);
      break;
    case 'inri-titulus':
      drawInriTitulus(ctx, size);
      break;
    case 'celtic-high-cross':
      drawCelticHighCross(ctx, size);
      break;
    case 'maltese-cross':
      drawMalteseCross(ctx, size);
      break;
    case 'cross-pattee':
      drawCrossPattee(ctx, size);
      break;
    case 'cross-fleury':
      drawCrossFleury(ctx, size);
      break;
    case 'tau-cross':
      drawTauCross(ctx, size);
      break;
    case 'anchor-cross':
      drawAnchorCross(ctx, size);
      break;
    case 'patriarchal-cross':
      drawPatriarchalCross(ctx, size);
      break;
    case 'papal-cross':
      drawPapalCross(ctx, size);
      break;
    case 'canterbury-cross':
      drawCanterburyCross(ctx, size);
      break;
    case 'brigid-cross':
      drawBrigidCross(ctx, size);
      break;
    case 'saltire-cross':
      drawSaltireCross(ctx, size);
      break;
    case 'triquetra':
      drawTriquetra(ctx, size);
      break;
    case 'shield-trinity':
      drawShieldTrinity(ctx, size);
      break;
    case 'crown-of-thorns':
      drawCrownOfThorns(ctx, size);
      break;
    case 'chalice-host':
      drawChaliceHost(ctx, size);
      break;
    case 'descending-dove':
      drawDescendingDove(ctx, size);
      break;
    case 'keys-of-peter':
      drawKeysOfPeter(ctx, size);
      break;
    case 'agnus-dei':
      drawAgnusDei(ctx, size);
      break;
    case 'burning-bush':
      drawBurningBush(ctx, size);
      break;
    case 'menorah-lampstand':
      drawMenorahLampstand(ctx, size);
      break;
    case 'star-of-bethlehem':
      drawStarOfBethlehem(ctx, size);
      break;
    case 'chartres-labyrinth':
      drawChartresLabyrinth(ctx, size);
      break;
    case 'vesica-mandorla':
      drawVesicaMandorla(ctx, size);
      break;
    case 'gothic-lancet':
      drawGothicLancet(ctx, size);
      break;
    case 'luther-rose':
      drawLutherRose(ctx, size);
      break;
    default: {
      const _exhaustive: never = id;
      throw new Error(`Unknown procedural symbol id: ${String(_exhaustive)}`);
    }
  }

  ctx.restore();
}

/**
 * Renders a high-DPI procedural sacred symbol to a fresh square HTMLCanvasElement (default 1024×1024).
 */
export function renderProceduralSymbol(id: ProceduralSymbolId, size = 1024): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error(`Unable to acquire 2D context for procedural symbol: ${id}`);
  }
  drawProceduralSymbolToCanvas(ctx, id, size);
  return canvas;
}

/**
 * Renders a supersampled, crisp DPR-aware thumbnail data URL (default 256×256)
 * for a procedural sacred symbol, memoized for zero repeated work.
 */
export function renderProceduralThumb(id: ProceduralSymbolId, size = 256): string {
  const cacheKey = `${id}:${size}`;
  const cached = thumbCache.get(cacheKey);
  if (cached) return cached;

  // Render at 2x resolution and downsample with HighQuality smoothing for razor-crisp edges
  const hiRes = renderProceduralSymbol(id, Math.min(1024, size * 2));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = size;
  thumbCanvas.height = size;
  const ctx = thumbCanvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error(`Unable to acquire 2D context for procedural thumb: ${id}`);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(hiRes, 0, 0, size, size);

  const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.92);
  thumbCache.set(cacheKey, dataUrl);
  return dataUrl;
}
