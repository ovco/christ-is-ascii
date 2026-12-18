// CHRIST IS ASCii — Real-Time 2D Incompressible Navier-Stokes + Hybrid PIC/FLIP Compute Solver (WGSL)
// 128 x 96 Eulerian Stable Fluids grid with 7 GPU compute stages + 3-scale Golden-Angle curl forcing:
//   1. cs_advect            : Semi-Lagrangian bilinear advect (vel & dye) + FLIP P2G particle momentum gather -> velPrev
//   2. cs_splat             : Brush-shaped SDF pointer jet, shockwave burst, buoyancy & multi-scale aperiodic forcing
//   3. cs_curl              : Scalar vorticity field (dv_y/dx - dv_x/dy)
//   4. cs_vorticity         : Vorticity confinement + strictly gated 3-scale Kolmogorov curl micro-forcing cascade
//   5. cs_divergence        : Velocity divergence + pressure warm-start decay
//   6. cs_pressure          : 12x Jacobi pressure projection iterations enforcing incompressibility (div v = 0)
//   7. cs_gradient_subtract : Pressure gradient subtraction + packed fluidOut vec4f(vx, vy, dye, curl)

struct FluidUniforms {
  // Row 0 (bytes 0..15)
  fluidW: u32,
  fluidH: u32,
  forceMode: u32,
  brushShape: u32,

  // Row 1 (bytes 16..31)
  cellCols: u32,
  cellRows: u32,
  pointerActive: u32,
  pointerDown: u32,

  // Row 2 (bytes 32..47)
  reformPulse: u32,
  ambientMotion: u32,
  _padU0: u32,
  _padU1: u32,

  // Row 3 (bytes 48..63)
  simSize: vec2f,
  dt: f32,
  elapsed: f32,

  // Row 4 (bytes 64..79)
  pointerPos: vec2f, // normalized [0..1]
  pointerVel: vec2f, // sim pixels / second

  // Row 5 (bytes 80..95)
  forceRadius: f32,  // normalized relative to min(simSize)
  forceStrength: f32,
  waveSpeed: f32,
  damping: f32,

  // Row 6 (bytes 96..111)
  turbulence: f32,
  brushHardness: f32,
  crossProportion: f32,
  crossThickness: f32,

  // Row 7 (bytes 112..127)
  displacement: f32,
  _padF0: f32,
  _padF1: f32,
  _padF2: f32,

  // Rows 8..11 (bytes 128..191): 4 active ripple/impulse slots vec4f(normX, normY, ageSec, strength)
  shocks: array<vec4f, 4>,
};

// Exact 48-byte CellState layout matching physics.wgsl for zero-atomic P2G momentum gather
struct CellState {
  height: f32,
  vel: f32,
  slope: vec2f,
  energy: f32,
  scale: f32,
  visHeight: f32,
  wake: f32,
  disp: vec2f,
  rot: f32,
  vorticity: f32,
};

@group(0) @binding(0) var<uniform> u: FluidUniforms;
@group(0) @binding(1) var<storage, read> velIn: array<vec2f>;
@group(0) @binding(2) var<storage, read> dyeIn: array<f32>;
@group(0) @binding(3) var<storage, read> cellStates: array<CellState>;
@group(0) @binding(4) var<storage, read_write> velOut: array<vec2f>;
@group(0) @binding(5) var<storage, read_write> dyeOut: array<f32>;
@group(0) @binding(6) var<storage, read_write> velPrevOut: array<vec2f>;
@group(0) @binding(7) var<storage, read_write> scalarOut: array<f32>;
@group(0) @binding(8) var<storage, read> scalarInA: array<f32>;
@group(0) @binding(9) var<storage, read_write> scalarOutB: array<f32>;
@group(0) @binding(10) var<storage, read> scalarInB: array<f32>;
@group(0) @binding(11) var<storage, read_write> fluidPackedOut: array<vec4f>;

fn gridIdx(x: i32, y: i32) -> u32 {
  let cx = clamp(x, 0, i32(u.fluidW) - 1);
  let cy = clamp(y, 0, i32(u.fluidH) - 1);
  return u32(cy) * u.fluidW + u32(cx);
}

fn bilerpVel(coord: vec2f) -> vec2f {
  let maxX = f32(u.fluidW) - 1.001;
  let maxY = f32(u.fluidH) - 1.001;
  let p = clamp(coord, vec2f(0.0, 0.0), vec2f(maxX, maxY));
  let i0 = vec2i(floor(p));
  let f = fract(p);
  let v00 = velIn[gridIdx(i0.x, i0.y)];
  let v10 = velIn[gridIdx(i0.x + 1, i0.y)];
  let v01 = velIn[gridIdx(i0.x, i0.y + 1)];
  let v11 = velIn[gridIdx(i0.x + 1, i0.y + 1)];
  return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
}

fn bilerpDye(coord: vec2f) -> f32 {
  let maxX = f32(u.fluidW) - 1.001;
  let maxY = f32(u.fluidH) - 1.001;
  let p = clamp(coord, vec2f(0.0, 0.0), vec2f(maxX, maxY));
  let i0 = vec2i(floor(p));
  let f = fract(p);
  let d00 = dyeIn[gridIdx(i0.x, i0.y)];
  let d10 = dyeIn[gridIdx(i0.x + 1, i0.y)];
  let d01 = dyeIn[gridIdx(i0.x, i0.y + 1)];
  let d11 = dyeIn[gridIdx(i0.x + 1, i0.y + 1)];
  return mix(mix(d00, d10, f.x), mix(d01, d11, f.x), f.y);
}

fn sdBox2D(q: vec2f, b: vec2f) -> f32 {
  let d = abs(q) - b;
  return length(max(d, vec2f(0.0, 0.0))) + min(max(d.x, d.y), 0.0);
}

fn crossSdf(delta: vec2f, r: f32) -> f32 {
  let p = delta / max(r, 1.0);
  let k = clamp(u.crossProportion, 0.0, 1.0);
  let t = clamp(u.crossThickness, 0.08, 0.55);
  let yTop = mix(-1.0, -0.82, k);
  let yBot = mix(1.0, 1.38, k);
  let yMidV = 0.5 * (yTop + yBot);
  let hV = 0.5 * (yBot - yTop);
  let sdV = sdBox2D(vec2f(p.x, p.y - yMidV), vec2f(t, hV));

  let yBar = mix(0.0, -0.34, k);
  let wH = mix(1.0, 0.88, k);
  let sdH = sdBox2D(vec2f(p.x, p.y - yBar), vec2f(wH, t));
  return min(sdV, sdH);
}

fn brushDist(delta: vec2f, radius: f32, shape: u32, hardness: f32) -> f32 {
  let r = max(radius, 1.0);
  let ax = abs(delta.x);
  let ay = abs(delta.y);
  if (shape == 1u) {
    let sd = crossSdf(delta, r);
    let t = clamp(u.crossThickness, 0.08, 0.55);
    if (sd <= 0.0) {
      return clamp(1.0 + sd / max(t, 0.08), 0.0, 1.0);
    }
    let featherDist = sd / mix(0.68, 0.04, clamp(hardness, 0.0, 1.0));
    return 1.0 + featherDist;
  }
  if (shape == 2u) {
    return (ax + ay) / (r * 1.25);
  }
  if (shape == 3u) {
    return max(ax / (r * 1.45), ay / (r * 0.22));
  }
  return length(delta) / r;
}

fn brushMask(d: f32, hardness: f32) -> f32 {
  let h = clamp(hardness, 0.0, 1.0);
  let softMask = exp(-d * d * 2.6) * (1.0 - smoothstep(0.95, 1.45, d));
  let inner = h * h * 0.90;
  let hardMask = 1.0 - smoothstep(inner, 1.0, d);
  let blend = select(0.0, pow(max(h, 0.0001), 0.72), h > 0.0001);
  return mix(softMask, hardMask, blend);
}

fn clampVel(v: vec2f, maxMag: f32) -> vec2f {
  let l = length(v);
  return select(v, v * (maxMag / max(l, 0.0001)), l > maxMag);
}

// ---------------------------------------------------------------------------
// 3-Scale Golden-Angle Cross-Warped Divergence-Free Curl Cascade (Fluid Grid)
// (Macro 0.45x @ 37° + Meso 1.15x @ 113° + Micro 2.95x @ 197°)
// ---------------------------------------------------------------------------

fn fHash22(p: vec2f) -> vec2f {
  var p3 = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973));
  p3 = p3 + vec3f(dot(p3, vec3f(p3.y, p3.z, p3.x) + vec3f(33.33)));
  return fract((vec2f(p3.x, p3.x) + vec2f(p3.y, p3.z)) * vec2f(p3.z, p3.y)) * 2.0 - vec2f(1.0);
}

fn fGnoiseGrad2D(p: vec2f) -> vec3f {
  let i = floor(p);
  let f = fract(p);
  let u2 = f * f;
  let u3 = u2 * f;
  let w = u3 * (f * (f * 6.0 - 15.0) + 10.0);
  let dw = 30.0 * u2 * (f - vec2f(1.0)) * (f - vec2f(1.0));

  let g00 = fHash22(i);
  let g10 = fHash22(i + vec2f(1.0, 0.0));
  let g01 = fHash22(i + vec2f(0.0, 1.0));
  let g11 = fHash22(i + vec2f(1.0, 1.0));

  let n00 = dot(g00, f);
  let n10 = dot(g10, f - vec2f(1.0, 0.0));
  let n01 = dot(g01, f - vec2f(0.0, 1.0));
  let n11 = dot(g11, f - vec2f(1.0, 1.0));

  let k0 = n00;
  let k1 = n10 - n00;
  let k2 = n01 - n00;
  let k3 = n00 - n10 - n01 + n11;

  let val = k0 + k1 * w.x + k2 * w.y + k3 * w.x * w.y;
  let gMix = mix(mix(g00, g10, w.x), mix(g01, g11, w.x), w.y);
  let grad = gMix + dw * vec2f(k1 + k3 * w.y, k2 + k3 * w.x);
  return vec3f(val, grad.x, grad.y) * 1.35;
}

fn fRot37(p: vec2f) -> vec2f {
  return vec2f(p.x * 0.7986355 - p.y * 0.6018150, p.x * 0.6018150 + p.y * 0.7986355);
}
fn fInvRot37(g: vec2f) -> vec2f {
  return vec2f(g.x * 0.7986355 + g.y * 0.6018150, -g.x * 0.6018150 + g.y * 0.7986355);
}
fn fRot113(p: vec2f) -> vec2f {
  return vec2f(-p.x * 0.3907311 - p.y * 0.9205049, p.x * 0.9205049 - p.y * 0.3907311);
}
fn fInvRot113(g: vec2f) -> vec2f {
  return vec2f(-g.x * 0.3907311 + g.y * 0.9205049, -g.x * 0.9205049 - g.y * 0.3907311);
}
fn fRot197(p: vec2f) -> vec2f {
  return vec2f(-p.x * 0.9563048 + p.y * 0.2923717, -p.x * 0.2923717 - p.y * 0.9563048);
}
fn fInvRot197(g: vec2f) -> vec2f {
  return vec2f(-g.x * 0.9563048 - g.y * 0.2923717, g.x * 0.2923717 - g.y * 0.9563048);
}

// Returns vec4f(curl.x, curl.y, stackedVal, mesoMicroDetail)
fn evalFluidMultiCurl(p: vec2f, t: f32) -> vec4f {
  let o0 = fGnoiseGrad2D(fRot37(p * 0.45) + vec2f(0.1611, -0.1007) * t);
  let g0 = fInvRot37(o0.yz);

  let o1 = fGnoiseGrad2D(fRot113(p * 1.15 + g0 * 0.58) + vec2f(17.31, 9.17) + vec2f(-0.2894, 0.3704) * t);
  let g1 = fInvRot113(o1.yz);

  let o2 = fGnoiseGrad2D(fRot197(p * 2.95 + g0 * 0.62 + g1 * 0.48) + vec2f(-11.43, 27.61) + vec2f(-0.7321, -0.6364) * t);
  let g2 = fInvRot197(o2.yz);

  let grad = g0 * 0.54 + g1 * 0.42 + g2 * 0.24;
  let val = o0.x * 0.50 + o1.x * 0.33 + o2.x * 0.17;
  let detail = o1.x * 0.55 + o2.x * 0.45;
  return vec4f(grad.y, -grad.x, val, detail);
}

fn fluidDrift(t: f32, seed: f32) -> f32 {
  let n0 = fGnoiseGrad2D(vec2f(t * 0.21 + seed, seed * 1.73)).x;
  let n1 = fGnoiseGrad2D(vec2f(t * 0.57 - seed * 0.61, seed * 3.11 + 7.4)).x;
  let n2 = fGnoiseGrad2D(vec2f(t * 1.31 + seed * 1.19, seed * 5.07 - 4.2)).x;
  return clamp(n0 * 0.58 + n1 * 0.29 + n2 * 0.13, -1.0, 1.0);
}

// ---------------------------------------------------------------------------
// Pass 1: Semi-Lagrangian Advection + FLIP P2G Momentum Gather -> velPrev
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_advect(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }

  let idx = gid.y * u.fluidW + gid.x;
  let dt = clamp(u.dt, 0.0005, 0.033);
  let dt60 = clamp(dt * 60.0, 0.08, 1.35);
  let speedMul = clamp(u.waveSpeed, 0.3, 2.2);
  let fluidT = clamp((u.damping - 0.64) / 0.33, 0.0, 1.0);
  let reformActive = u.reformPulse != 0u;

  if (reformActive) {
    let calmV = pow(0.62, dt60);
    let calmD = pow(0.56, dt60);
    let vCalmed = velIn[idx] * calmV;
    let dCalmed = dyeIn[idx] * calmD;
    let cleanV = select(vCalmed, vec2f(0.0, 0.0), length(vCalmed) < 0.002);
    let cleanD = select(dCalmed, 0.0, dCalmed < 0.001);
    velOut[idx] = cleanV;
    dyeOut[idx] = cleanD;
    velPrevOut[idx] = cleanV;
    return;
  }

  let coord = vec2f(f32(gid.x), f32(gid.y));
  let curVel = velIn[idx];

  // Midpoint RK2 semi-Lagrangian backtrace for sharper, lower-dissipation fluid filaments
  let advDt = dt * (0.72 + 0.52 * speedMul);
  let midCoord = coord - curVel * (advDt * 0.5);
  let midVel = bilerpVel(midCoord);
  let backCoord = coord - midVel * advDt;

  let velDecay60 = mix(0.952, 0.993, fluidT);
  let dyeDecay60 = mix(0.942, 0.988, fluidT);
  var nextVel = bilerpVel(backCoord) * pow(velDecay60, dt60);
  var nextDye = bilerpDye(backCoord) * pow(dyeDecay60, dt60);

  // Hybrid PIC/FLIP P2G gather (mode == 11u): fast-moving Lagrangian glyph particles
  // deposit momentum & local density back onto the Eulerian grid before force/pressure solve!
  if (u.forceMode == 11u && u.cellCols > 0u && u.cellRows > 0u) {
    let uv = (coord + vec2f(0.5, 0.5)) / vec2f(f32(u.fluidW), f32(u.fluidH));
    let cCenterX = i32(floor(uv.x * f32(u.cellCols)));
    let cCenterY = i32(floor(uv.y * f32(u.cellRows)));
    let pxToGrid = vec2f(f32(u.fluidW), f32(u.fluidH)) / max(u.simSize, vec2f(1.0, 1.0));

    var sumVel = vec2f(0.0, 0.0);
    var sumW = 0.0;
    for (var oy = -1; oy <= 1; oy = oy + 1) {
      let ry = clamp(cCenterY + oy, 0, i32(u.cellRows) - 1);
      for (var ox = -1; ox <= 1; ox = ox + 1) {
        let rx = clamp(cCenterX + ox, 0, i32(u.cellCols) - 1);
        let cIdx = u32(ry) * u.cellCols + u32(rx);
        let st = cellStates[cIdx];
        let pVelPx = st.slope * 320.0;
        let speed = length(pVelPx);
        let speedW = smoothstep(2.0, 32.0, speed);
        if (speedW > 0.0001) {
          let w = select(0.55, 1.0, ox == 0 && oy == 0) * speedW;
          sumVel = sumVel + (pVelPx * pxToGrid) * w;
          sumW = sumW + w;
        }
      }
    }
    if (sumW > 0.0001) {
      let p2gVel = clampVel(sumVel / sumW, 32.0);
      let blendP2G = clamp(sumW * 0.045, 0.0, 0.24);
      nextVel = mix(nextVel, p2gVel, blendP2G);
      nextDye = max(nextDye, clamp(length(p2gVel) * 0.014, 0.0, 0.55) * smoothstep(0.0, 0.08, blendP2G));
    }
  }

  // Smooth 1-cell border absorption so fluid circulates cleanly inside frame
  if (gid.x == 0u || gid.x == u.fluidW - 1u || gid.y == 0u || gid.y == u.fluidH - 1u) {
    nextVel = vec2f(0.0, 0.0);
    nextDye = nextDye * 0.5;
  }

  nextVel = clampVel(nextVel, 42.0);
  nextDye = clamp(nextDye, 0.0, 2.5);

  velOut[idx] = nextVel;
  dyeOut[idx] = nextDye;
  // Save v_old (pre-splat, pre-vorticity, pre-pressure) for true Bridson FLIP delta-v!
  velPrevOut[idx] = nextVel;
}

// ---------------------------------------------------------------------------
// Pass 2: Brush-Shaped Splat, Shockwave Impulses, Buoyancy & Ambient Forcing
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_splat(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }

  let idx = gid.y * u.fluidW + gid.x;
  var vel = velIn[idx];
  var dye = dyeIn[idx];

  if (u.reformPulse != 0u) {
    velOut[idx] = vel;
    dyeOut[idx] = dye;
    return;
  }

  let dt = clamp(u.dt, 0.0005, 0.033);
  let t = u.elapsed;
  let simSize = max(u.simSize, vec2f(1.0, 1.0));
  let simMin = min(simSize.x, simSize.y);
  let radius = max(u.forceRadius * simMin, 24.0);
  let hardness = clamp(u.brushHardness, 0.0, 1.0);
  let shape = u.brushShape;
  let turb = clamp(u.turbulence, 0.0, 1.0);
  let speedMul = clamp(u.waveSpeed, 0.3, 2.2);
  let strCurve = clamp(0.50 * pow(max(u.forceStrength, 0.01) * 10.0, 0.36), 0.25, 1.65);

  let uv = (vec2f(f32(gid.x), f32(gid.y)) + vec2f(0.5, 0.5)) / vec2f(f32(u.fluidW), f32(u.fluidH));
  let posPx = uv * simSize;
  let pxToGrid = vec2f(f32(u.fluidW), f32(u.fluidH)) / simSize;

  var hasActiveShock = false;
  for (var si = 0u; si < 4u; si = si + 1u) {
    let swCheck = u.shocks[si];
    if (swCheck.w > 0.01 && swCheck.z >= 0.0 && swCheck.z < 0.24) {
      hasActiveShock = true;
    }
  }

  // Evaluate 3-scale divergence-free curl stack only when fluid has an active driver (zero idle cost & zero idle leak)
  var fnCurl = vec4f(0.0, 0.0, 0.0, 0.0);
  if (u.pointerActive != 0u || u.ambientMotion != 0u || dye > 0.005 || hasActiveShock) {
    fnCurl = evalFluidMultiCurl(uv * vec2f(6.4, 4.8), t * (0.55 + 0.35 * speedMul));
  }

  // 1. Active Pointer Splat shaped by exact Brush SDF + Center-to-Radius Hardness + Multi-Scale Curl
  if (u.pointerActive != 0u) {
    let ptrPx = u.pointerPos * simSize;
    let delta = posPx - ptrPx;
    let dBrush = max(0.0, brushDist(delta, radius, shape, hardness) + fnCurl.z * turb * 0.18);
    let mask = brushMask(dBrush, hardness);

    if (mask > 0.002) {
      let ptrVelGrid = u.pointerVel * pxToGrid;
      let ptrSpeed = length(ptrVelGrid);
      let pressBoost = select(1.0, 1.55, u.pointerDown != 0u);

      // Direct hydrodynamic momentum injection from cursor sweep
      let velGain = select(1.18, 1.48, u.forceMode == 11u) * strCurve * pressBoost;
      vel = vel + ptrVelGrid * mask * min(dt * 12.5 * velGain, 0.85);

      // Mode-tailored live forcing even when holding still / clicking
      let distLen = max(length(delta), 1.0);
      let radDir = delta / distLen;
      let tanDir = vec2f(-radDir.y, radDir.x);

      if (u.forceMode == 7u) {
        // W-08 NAVIER: swirling shear + 3-scale curl eddies + luminous optical dye injection
        let spinSign = select(1.0, -1.0, u.pointerDown != 0u);
        let swirlDrive = (4.8 + ptrSpeed * 0.16) * strCurve * pressBoost;
        vel = vel + (tanDir * (spinSign * swirlDrive * (0.35 + 0.65 * clamp(dBrush, 0.0, 1.0))) +
                     fnCurl.xy * ((2.6 + turb * 7.8) * strCurve * pressBoost)) * mask * dt * 5.2;
        dye = dye + mask * (0.55 + clamp(ptrSpeed * 0.045, 0.0, 1.4)) * strCurve * pressBoost * dt * 4.2;
      } else if (u.forceMode == 11u) {
        // W-12 FLIP: incompressible momentum jet + multi-scale aperiodic swirl & curl injection
        let splashSign = select(0.35, 1.25, u.pointerDown != 0u);
        let swirlSpin = clamp(0.45 + fnCurl.z * 0.65 + fnCurl.w * 0.35, -0.55, 1.25);
        vel = vel + (radDir * (splashSign * 10.5) + tanDir * (swirlSpin * 6.5) +
                     fnCurl.xy * (2.4 + turb * 7.5)) * mask * strCurve * dt * 4.5;
        dye = dye + mask * (0.48 + clamp(ptrSpeed * 0.055, 0.0, 1.5)) * strCurve * pressBoost * dt * 4.0;
      } else if (u.forceMode == 2u) {
        // W-03 SILK WAKE: laminar slipstream + multi-scale silk curl eddies + soft dye trail
        vel = vel + fnCurl.xy * ((1.2 + turb * 5.2) * strCurve * pressBoost * mask * dt * 3.6);
        dye = dye + mask * (0.28 + clamp(ptrSpeed * 0.06, 0.0, 1.6)) * strCurve * pressBoost * dt * 4.4;
      } else if (u.forceMode == 6u) {
        // W-07 INCENSE PLUME: warm buoyant emitter rising (-Y) with multi-scale aperiodic curl meander
        let sway = (fnCurl.x * 0.72 + fnCurl.z * 0.55) * (3.6 + turb * 7.2);
        let liftVar = 1.0 + fnCurl.w * (0.14 + turb * 0.20);
        vel = vel + vec2f(sway, -(15.5 + 8.5 * speedMul) * liftVar * strCurve * pressBoost) * mask * dt * 3.8;
        dye = dye + mask * 1.15 * strCurve * pressBoost * dt * 4.8;
      } else if (u.forceMode == 10u) {
        // W-11 INK BLOOM: radial osmotic capillary bloom + multi-scale curl ink front
        vel = vel + (radDir * (9.5 * (0.85 + 0.35 * fnCurl.z)) + tanDir * (fnCurl.w * 4.8) +
                     fnCurl.xy * (2.5 + turb * 7.0)) * mask * strCurve * pressBoost * dt * 3.8;
        dye = dye + mask * 1.25 * strCurve * pressBoost * dt * 4.6;
      }
    }
  }

  // 2. Click / Chained Shockwave Impulses -> Multi-Scale Vortex Rings & Bursts
  for (var i = 0u; i < 4u; i = i + 1u) {
    let sw = u.shocks[i];
    if (sw.w > 0.01 && sw.z >= 0.0 && sw.z < 0.24) {
      let sPx = sw.xy * simSize;
      let sDelta = posPx - sPx;
      let sR = radius * (0.75 + sw.z * 2.4);
      let sD = max(0.0, brushDist(sDelta, sR, shape, hardness) + fnCurl.z * turb * 0.16);
      let sMask = brushMask(sD, hardness);
      if (sMask > 0.004) {
        let env = (1.0 - sw.z / 0.24) * sw.w * sMask;
        let lenD = max(length(sDelta), 1.0);
        let dir = sDelta / lenD;
        let tanD = vec2f(-dir.y, dir.x);
        let burstVel = (dir * 26.0 + tanD * (9.5 * (0.4 + turb)) + fnCurl.xy * (3.5 + turb * 8.5)) * env * strCurve * dt * 5.5;
        vel = vel + burstVel;
        dye = dye + env * 1.45 * strCurve * dt * 5.5;
      }
    }
  }

  // 3. Incense Thermal Buoyancy (active dye naturally rises upward in -Y with multi-scale curl meander)
  if (u.forceMode == 6u && dye > 0.005) {
    let buoy = (22.0 + 16.0 * turb) * speedMul * (0.55 + 0.45 * strCurve);
    let activeDye = clamp(dye, 0.0, 1.6);
    vel.y = vel.y - activeDye * buoy * dt;
    vel = vel + fnCurl.xy * (activeDye * (2.4 + turb * 8.5) * speedMul * dt);
  }

  // 4. Contemplative Multi-Scale Aperiodic Ambient Fluid Forcing (only when ambientMotion is enabled)
  if (u.ambientMotion != 0u) {
    let ambScale = select(1.0, 0.35, u.pointerActive != 0u) * strCurve;
    if (u.forceMode == 7u || u.forceMode == 11u) {
      // Twin aperiodic multi-scale drifting counter-vortices (zero repeating sin/cos orbits)
      let c1 = vec2f(0.38 + 0.18 * fluidDrift(t * speedMul, 1.3), 0.45 + 0.16 * fluidDrift(t * speedMul, 4.7)) * simSize;
      let c2 = vec2f(0.62 + 0.18 * fluidDrift(t * speedMul, 8.9), 0.55 + 0.16 * fluidDrift(t * speedMul, 12.1)) * simSize;
      let ambR = max(radius * 1.15, simMin * 0.13);

      let d1 = posPx - c1;
      let m1 = brushMask(max(0.0, brushDist(d1, ambR, shape, hardness) + fnCurl.z * turb * 0.16), hardness);
      if (m1 > 0.004) {
        let n1 = d1 / max(length(d1), 1.0);
        let t1 = vec2f(-n1.y, n1.x);
        vel = vel + (t1 * 13.5 + n1 * 2.8 + fnCurl.xy * (4.5 + turb * 8.0)) * m1 * ambScale * dt * 3.2;
        dye = dye + m1 * 0.65 * ambScale * dt * 2.8;
      }

      let d2 = posPx - c2;
      let m2 = brushMask(max(0.0, brushDist(d2, ambR, shape, hardness) + fnCurl.z * turb * 0.16), hardness);
      if (m2 > 0.004) {
        let n2 = d2 / max(length(d2), 1.0);
        let t2 = vec2f(n2.y, -n2.x);
        vel = vel + (t2 * 13.5 + n2 * 2.8 + fnCurl.xy * (4.5 + turb * 8.0)) * m2 * ambScale * dt * 3.2;
        dye = dye + m2 * 0.65 * ambScale * dt * 2.8;
      }
    } else if (u.forceMode == 6u) {
      // Rising sanctuary censer with multi-scale aperiodic meander
      let censer = vec2f(0.5 + 0.08 * fluidDrift(t * speedMul, 2.7), 0.84) * simSize;
      let dc = posPx - censer;
      let mc = brushMask(max(0.0, brushDist(dc, max(radius * 0.72, simMin * 0.08), shape, hardness) + fnCurl.z * turb * 0.15), hardness);
      if (mc > 0.004) {
        let sway = (fnCurl.x * 0.70 + fluidDrift(t * speedMul * 1.4, 6.1) * 0.55) * (4.5 + turb * 7.5);
        vel = vel + vec2f(sway, -18.0 * speedMul * (1.0 + fnCurl.w * 0.16)) * mc * ambScale * dt * 3.8;
        dye = dye + mc * 1.05 * ambScale * dt * 4.4;
      }
    } else if (u.forceMode == 10u) {
      // Multi-scale aperiodic central ink diffusion pulse
      let origin = vec2f(0.5 + 0.09 * fluidDrift(t * speedMul, 3.5), 0.49 + 0.08 * fluidDrift(t * speedMul, 9.2)) * simSize;
      let di = posPx - origin;
      let mi = brushMask(max(0.0, brushDist(di, max(radius * 0.95, simMin * 0.11), shape, hardness) + fnCurl.z * turb * 0.18), hardness);
      if (mi > 0.004) {
        let ni = di / max(length(di), 1.0);
        let ti = vec2f(-ni.y, ni.x);
        let swirlA = fnCurl.w * 4.8 + fluidDrift(t * speedMul, 15.3) * 2.5;
        vel = vel + (ni * 7.5 + ti * swirlA + fnCurl.xy * (3.0 + turb * 6.5)) * mi * ambScale * dt * 3.0;
        dye = dye + mi * 0.85 * ambScale * dt * 3.2;
      }
    } else if (u.forceMode == 2u) {
      // Multi-scale warped diagonal silk current
      let bandCenter = 0.5 + 0.24 * fnCurl.z + 0.10 * fluidDrift(t * speedMul, 5.1);
      let bandD = (uv.y - bandCenter) * 4.5;
      let band = exp(-(bandD * bandD));
      vel = vel + (vec2f(8.5, -3.2) + fnCurl.xy * (3.2 + turb * 6.5)) * band * ambScale * dt * 1.8;
      dye = dye + band * 0.28 * ambScale * dt * 1.8;
    }
  }

  if (gid.x == 0u || gid.x == u.fluidW - 1u || gid.y == 0u || gid.y == u.fluidH - 1u) {
    vel = vec2f(0.0, 0.0);
  }

  velOut[idx] = clampVel(vel, 44.0);
  dyeOut[idx] = clamp(dye, 0.0, 2.5);
}

// ---------------------------------------------------------------------------
// Pass 3: Scalar Curl (Vorticity)
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_curl(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let vL = velIn[gridIdx(x - 1, y)];
  let vR = velIn[gridIdx(x + 1, y)];
  let vB = velIn[gridIdx(x, y - 1)];
  let vT = velIn[gridIdx(x, y + 1)];
  let curl = 0.5 * ((vR.y - vL.y) - (vT.x - vB.x));
  scalarOut[gid.y * u.fluidW + gid.x] = curl;
}

// ---------------------------------------------------------------------------
// Pass 4: Vorticity Confinement (Kelvin-Helmholtz Rotational Filaments)
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_vorticity(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let idx = gid.y * u.fluidW + gid.x;

  let cL = abs(scalarInA[gridIdx(x - 1, y)]);
  let cR = abs(scalarInA[gridIdx(x + 1, y)]);
  let cB = abs(scalarInA[gridIdx(x, y - 1)]);
  let cT = abs(scalarInA[gridIdx(x, y + 1)]);
  let cC = scalarInA[idx];

  let grad = vec2f(cR - cL, cT - cB) * 0.5;
  let gradLen = length(grad) + 0.0001;
  let normG = grad / gradLen;

  let dt = clamp(u.dt, 0.0005, 0.033);
  let turb = clamp(u.turbulence, 0.0, 1.0);
  let strCurve = clamp(0.50 * pow(max(u.forceStrength, 0.01) * 10.0, 0.36), 0.25, 1.65);
  let curlStrength = (2.8 + turb * 24.0) * (0.65 + 0.45 * strCurve);

  // Screen-space (+Y down) vortex-amplifying confinement direction: (N.y, -N.x) * cC
  let force = vec2f(normG.y, -normG.x) * (cC * curlStrength);
  let velCur = velIn[idx];
  let dyeCur = dyeIn[idx];
  // Multi-scale stacked divergence-free curl micro-forcing cascade (Macro 0.45x + Meso 1.15x + Micro 2.95x)
  // Strictly gated by u.turbulence & active velocity/dye/vorticity so idle resting fluid stays 100% zero!
  let flowGate = smoothstep(0.12, 2.2, length(velCur) + dyeCur * 3.0 + abs(cC) * 1.5);
  var microCurlForce = vec2f(0.0, 0.0);
  if (u.reformPulse == 0u && turb > 0.005 && flowGate > 0.001) {
    let uv = (vec2f(f32(gid.x), f32(gid.y)) + vec2f(0.5, 0.5)) / vec2f(f32(u.fluidW), f32(u.fluidH));
    let speedMul = clamp(u.waveSpeed, 0.3, 2.2);
    let fCurl = evalFluidMultiCurl(uv * vec2f(6.4, 4.8), u.elapsed * (0.55 + 0.35 * speedMul));
    microCurlForce = fCurl.xy * (turb * (6.5 + 11.5 * turb) * (0.55 + 0.45 * strCurve) * flowGate);
  }
  var v = velCur + (force + microCurlForce) * dt;

  if (gid.x == 0u || gid.x == u.fluidW - 1u || gid.y == 0u || gid.y == u.fluidH - 1u) {
    v = vec2f(0.0, 0.0);
  }
  velOut[idx] = clampVel(v, 44.0);
}

// ---------------------------------------------------------------------------
// Pass 5: Velocity Divergence + Pressure Warm-Start Decay
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_divergence(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let idx = gid.y * u.fluidW + gid.x;

  let vC = velIn[idx];
  var vL = velIn[gridIdx(x - 1, y)];
  var vR = velIn[gridIdx(x + 1, y)];
  var vB = velIn[gridIdx(x, y - 1)];
  var vT = velIn[gridIdx(x, y + 1)];

  // Solid-wall no-penetration boundary reflection
  if (gid.x == 0u) { vL.x = -vC.x; }
  if (gid.x == u.fluidW - 1u) { vR.x = -vC.x; }
  if (gid.y == 0u) { vB.y = -vC.y; }
  if (gid.y == u.fluidH - 1u) { vT.y = -vC.y; }

  let div = 0.5 * ((vR.x - vL.x) + (vT.y - vB.y));
  scalarOut[idx] = div;
  scalarOutB[idx] = select(scalarInA[idx] * 0.80, 0.0, u.reformPulse != 0u);
}

// ---------------------------------------------------------------------------
// Pass 6: Jacobi Pressure Projection (Run 12x per frame -> div v = 0)
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_pressure(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let idx = gid.y * u.fluidW + gid.x;

  let pL = scalarInA[gridIdx(x - 1, y)];
  let pR = scalarInA[gridIdx(x + 1, y)];
  let pB = scalarInA[gridIdx(x, y - 1)];
  let pT = scalarInA[gridIdx(x, y + 1)];
  let div = scalarInB[idx];

  scalarOut[idx] = (pL + pR + pB + pT - div) * 0.25;
}

// ---------------------------------------------------------------------------
// Pass 7: Pressure Gradient Subtract + Packed Fluid Field Output
// ---------------------------------------------------------------------------
@compute @workgroup_size(16, 16)
fn cs_gradient_subtract(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.fluidW || gid.y >= u.fluidH) {
    return;
  }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let idx = gid.y * u.fluidW + gid.x;

  let pL = scalarInA[gridIdx(x - 1, y)];
  let pR = scalarInA[gridIdx(x + 1, y)];
  let pB = scalarInA[gridIdx(x, y - 1)];
  let pT = scalarInA[gridIdx(x, y + 1)];

  var v = velIn[idx] - 0.5 * vec2f(pR - pL, pT - pB);
  if (gid.x == 0u || gid.x == u.fluidW - 1u || gid.y == 0u || gid.y == u.fluidH - 1u) {
    v = vec2f(0.0, 0.0);
  }
  v = clampVel(v, 44.0);

  let dye = dyeIn[idx];
  let curl = scalarInB[idx];

  velOut[idx] = v;
  scalarOut[idx] = scalarInA[idx]; // preserve converged pressure for next-frame warm-start
  fluidPackedOut[idx] = vec4f(v.x, v.y, dye, curl);
}
