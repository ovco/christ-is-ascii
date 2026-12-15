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

/**
 * Draws any of the 6 curated procedural sacred symbols onto a 2D canvas context.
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
