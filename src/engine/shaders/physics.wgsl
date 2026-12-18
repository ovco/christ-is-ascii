// CHRIST IS ASCii — 2D Fluid-Dynamics, Hybrid PIC/FLIP, 4-Scale Cascading Curl & Kinetic Compute Pass (WGSL)
// Genuine 2D damped shallow-water PDE (ping-pong heightfield, strict CFL <= 0.42), coupled with
// 128x96 hardware-accelerated incompressible Navier-Stokes + Bridson Hybrid PIC/FLIP solver,
// 4-scale recursively cross-warped Golden-Angle (37°, 113°, 197°, 263°) noise & Kolmogorov curl
// cascade spanning >17x spatial bandwidth, deterministic per-cell stochastic inertia, true
// center-to-radius Hardness falloff across all 4 SDF brush shapes, and 16 refined fluid/optical modes.

struct PhysicsUniforms {
  // Row 0 (bytes 0..15)
  gridCols: u32,
  gridRows: u32,
  cellCount: u32,
  forceMode: u32,       // 0=ripple, 1=tide, 2=wake, 3=scan-beam, 4=harmonic, 5=caustic,
                        // 6=incense, 7=navier, 8=aurora, 9=rain, 10=ink-bloom, 11=flip,
                        // 12=magnetic, 13=vortex, 14=shockwave, 15=crumble

  // Row 1 (bytes 16..31)
  simSize: vec2f,
  dt: f32,
  elapsed: f32,

  // Row 2 (bytes 32..47)
  pointerPos: vec2f,    // normalized [0..1]
  pointerVel: vec2f,    // sim pixels / second

  // Row 3 (bytes 48..63)
  pointerActive: u32,
  pointerDown: u32,
  reformPulse: u32,     // 0=normal, 1=calm-trigger, 2=calm-window
  ambientMotion: u32,   // 0u or 1u

  // Row 4 (bytes 64..79)
  cellPx: f32,
  forceRadiusPx: f32,
  forceStrength: f32,
  waveSpeed: f32,

  // Row 5 (bytes 80..95)
  damping: f32,
  turbulence: f32,      // 0..1 Golden-Angle domain-warped fBm & curl turbulence
  brushHardness: f32,   // 0.0 = soft Gaussian center-to-radius falloff, 1.0 = crisp flat-top edge
  brushShape: u32,      // 0=circle, 1=cross, 2=diamond, 3=bar

  // Row 6 (bytes 96..111)
  displacement: f32,    // 0..1 bounded fluid & kinetic flow displacement
  crossProportion: f32, // 0=equilateral Greek '+', 1=elongated Christian/Latin cross
  crossThickness: f32,  // 0.08..0.55 arm half-thickness relative to brush radius
  _pad0: f32,

  // Rows 7..10 (bytes 112..175): 4 active ripple slots vec4f(centerX_px, centerY_px, ageSec, strength)
  shocks: array<vec4f, 4>,
};

struct CellBase {
  homePos: vec2f,
  baseLuma: f32,
  ditheredLevel: u32,
  edgeMag: f32,
  edgeDirIdx: u32,
  packedRgb: u32,
  inImage: u32,
};

// 48 bytes (12 floats), 8-byte aligned
struct CellState {
  height: f32,     // offset 0:  pure 2D damped wave PDE elevation h
  vel: f32,        // offset 4:  pure 2D damped wave vertical velocity dh/dt
  slope: vec2f,    // offset 8:  optical surface gradient (or particleVel / 320 in FLIP, dropVel / 500 in Crumble)
  energy: f32,     // offset 16: smooth luminous optical excitation [0..1.45]
  scale: f32,      // offset 20: coherent crest breath [0.94..1.22]
  visHeight: f32,  // offset 24: visible wave height for crest lighting & harmonic shimmer
  wake: f32,       // offset 28: lingering optical wake memory (or crumble detach timer)
  disp: vec2f,     // offset 32: fluid / FLIP / kinetic displacement in sim pixels
  rot: f32,        // offset 40: organic curl micro-tilt in radians
  vorticity: f32,  // offset 44: smoothed local curl vorticity memory
};

@group(0) @binding(0) var<uniform> u: PhysicsUniforms;
@group(0) @binding(1) var<storage, read> cellBases: array<CellBase>;
@group(0) @binding(2) var<storage, read> prevStates: array<CellState>;
@group(0) @binding(3) var<storage, read_write> nextStates: array<CellState>;
@group(0) @binding(4) var<storage, read> fluidField: array<vec4f>;   // 128x96 (velNew.x, velNew.y, dye, curl)
@group(0) @binding(5) var<storage, read> fluidVelPrev: array<vec2f>; // 128x96 velPrev (FLIP v_old)

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const FLUID_W: i32 = 128;
const FLUID_H: i32 = 96;

// ---------------------------------------------------------------------------
// Deterministic Hash & 4-Scale Recursively Cross-Warped Golden-Angle Cascade
// (37°, 113°, 197°, 263° | scales 0.36x, 1.00x, 2.63x, 6.19x -> >17x bandwidth)
// ---------------------------------------------------------------------------

struct MultiNoise {
  val: f32,      // stacked normalized scalar (0.44 macro + 0.30 meso + 0.17 micro + 0.09 fine)
  scales: vec4f, // (macro, meso, micro, fine) individual recursively cross-warped tiers
  grad: vec2f,   // Kolmogorov-damped stacked inverse-rotated gradient across all 4 scales
  curl: vec2f,   // strictly divergence-free 4-scale curl cascade (grad.y, -grad.x)
  subCurl: vec2f,// sub-grid Kolmogorov curl (micro 2.63x + hyper-fine 6.19x)
  vort: f32,     // multi-scale vorticity across all 4 tiers
};

fn hash11(n: f32) -> f32 {
  var p = fract((n + 19.73) * 0.1031);
  p = p * (p + 33.33);
  p = p * (p + p);
  return fract(p);
}

fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + vec3f(dot(p3, vec3f(p3.y, p3.z, p3.x) + vec3f(33.33)));
  return fract((p3.x + p3.y) * p3.z);
}

fn hash22(p: vec2f) -> vec2f {
  var p3 = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973));
  p3 = p3 + vec3f(dot(p3, vec3f(p3.y, p3.z, p3.x) + vec3f(33.33)));
  return fract((vec2f(p3.x, p3.x) + vec2f(p3.y, p3.z)) * vec2f(p3.z, p3.y)) * 2.0 - vec2f(1.0);
}

fn gnoiseGrad2D(p: vec2f) -> vec3f {
  let i = floor(p);
  let f = fract(p);
  let u2 = f * f;
  let u3 = u2 * f;
  let w = u3 * (f * (f * 6.0 - 15.0) + 10.0);
  let dw = 30.0 * u2 * (f - vec2f(1.0)) * (f - vec2f(1.0));

  let g00 = hash22(i);
  let g10 = hash22(i + vec2f(1.0, 0.0));
  let g01 = hash22(i + vec2f(0.0, 1.0));
  let g11 = hash22(i + vec2f(1.0, 1.0));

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

// 4 irrational Golden-Angle rotations (37°, 113°, 197°, 263°) & exact transposes
fn rot37(p: vec2f) -> vec2f {
  return vec2f(p.x * 0.7986355 - p.y * 0.6018150, p.x * 0.6018150 + p.y * 0.7986355);
}

fn invRot37(g: vec2f) -> vec2f {
  return vec2f(g.x * 0.7986355 + g.y * 0.6018150, -g.x * 0.6018150 + g.y * 0.7986355);
}

fn rot113(p: vec2f) -> vec2f {
  return vec2f(-p.x * 0.3907311 - p.y * 0.9205049, p.x * 0.9205049 - p.y * 0.3907311);
}

fn invRot113(g: vec2f) -> vec2f {
  return vec2f(-g.x * 0.3907311 + g.y * 0.9205049, -g.x * 0.9205049 - g.y * 0.3907311);
}

fn rot197(p: vec2f) -> vec2f {
  return vec2f(-p.x * 0.9563048 + p.y * 0.2923717, -p.x * 0.2923717 - p.y * 0.9563048);
}

fn invRot197(g: vec2f) -> vec2f {
  return vec2f(-g.x * 0.9563048 - g.y * 0.2923717, g.x * 0.2923717 - g.y * 0.9563048);
}

fn rot263(p: vec2f) -> vec2f {
  return vec2f(-p.x * 0.1218693 + p.y * 0.9925462, -p.x * 0.9925462 - p.y * 0.1218693);
}

fn invRot263(g: vec2f) -> vec2f {
  return vec2f(-g.x * 0.1218693 - g.y * 0.9925462, g.x * 0.9925462 - g.y * 0.1218693);
}

// Unified 4-scale recursively cross-warped Golden-Angle noise & divergence-free curl cascade
// (4 analytic gnoiseGrad2D evaluations -> >17x spatial bandwidth with zero traceable repetition)
fn evalMultiNoise(p: vec2f, t: f32) -> MultiNoise {
  // Tier 0 — Macro (0.36x base scale, 37°, slow tectonic drift 0.17x)
  let q0 = rot37(p * 0.36) + vec2f(0.14416, -0.09008) * t;
  let o0 = gnoiseGrad2D(q0);
  let g0 = invRot37(o0.yz);

  // Tier 1 — Meso (1.00x base scale, 113°, medium drift 0.43x), domain-warped by Macro gradient
  let q1 = rot113(p + g0 * 0.62) + vec2f(17.31, 9.17) + vec2f(-0.26475, 0.33884) * t;
  let o1 = gnoiseGrad2D(q1);
  let g1 = invRot113(o1.yz);

  // Tier 2 — Micro (2.63x base scale, 197°, brisk counter-drift 0.89x), domain-warped by Macro + Meso
  let q2 = rot197(p * 2.63 + g0 * 0.72 + g1 * 0.54) + vec2f(-11.43, 27.61) + vec2f(-0.67168, -0.58393) * t;
  let o2 = gnoiseGrad2D(q2);
  let g2 = invRot197(o2.yz);

  // Tier 3 — Hyper-Fine (6.19x base scale, 263°, fast shimmer drift 1.57x), domain-warped by Meso + Micro
  let q3 = rot263(p * 6.19 + g1 * 0.68 + g2 * 0.48) + vec2f(31.17, -19.83) + vec2f(0.73712, 1.38615) * t;
  let o3 = gnoiseGrad2D(q3);
  let g3 = invRot263(o3.yz);

  let val = o0.x * 0.44 + o1.x * 0.30 + o2.x * 0.17 + o3.x * 0.09;
  let grad = g0 * 0.56 + g1 * 0.46 + g2 * 0.26 + g3 * 0.12;
  let curl = vec2f(grad.y, -grad.x);
  let subGrad = g2 * 0.68 + g3 * 0.42;
  let subCurl = vec2f(subGrad.y, -subGrad.x);
  let vort = o0.x * 0.26 + o1.x * 0.42 + o2.x * 0.52 + o3.x * 0.34;

  return MultiNoise(val, vec4f(o0.x, o1.x, o2.x, o3.x), grad, curl, subCurl, vort);
}

// 3-scale aperiodic 1D drift driver (replaces repeating sin/cos ambient trajectories)
fn driftNoise(t: f32, seed: f32) -> f32 {
  let n0 = gnoiseGrad2D(vec2f(t * 0.21 + seed, seed * 1.73)).x;
  let n1 = gnoiseGrad2D(vec2f(t * 0.57 - seed * 0.61, seed * 3.11 + 7.4)).x;
  let n2 = gnoiseGrad2D(vec2f(t * 1.31 + seed * 1.19, seed * 5.07 - 4.2)).x;
  return clamp(n0 * 0.58 + n1 * 0.29 + n2 * 0.13, -1.0, 1.0);
}

// 4-scale differentially sheared marbling cascade for W-14 Vortex
// (higher-frequency scales shear faster in the orbital differential flow: 1.00x, 1.18x, 1.38x, 1.62x)
fn evalShearedMarbling(relScaled: vec2f, baseShear: f32, vT: f32, hardness: f32) -> vec2f {
  let c0 = cos(baseShear);
  let s0 = sin(baseShear);
  let p0 = vec2f(relScaled.x * c0 - relScaled.y * s0, relScaled.x * s0 + relScaled.y * c0);
  let o0 = gnoiseGrad2D(rot37(p0 * 0.42) + vec2f(0.14416, -0.09008) * vT);
  let g0 = invRot37(o0.yz);

  let a1 = baseShear * 1.18;
  let c1 = cos(a1);
  let s1 = sin(a1);
  let p1 = vec2f(relScaled.x * c1 - relScaled.y * s1, relScaled.x * s1 + relScaled.y * c1);
  let o1 = gnoiseGrad2D(rot113(p1 * 1.12 + g0 * 0.56) + vec2f(17.31, 9.17) + vec2f(-0.26475, 0.33884) * vT);
  let g1 = invRot113(o1.yz);

  let a2 = baseShear * 1.38;
  let c2 = cos(a2);
  let s2 = sin(a2);
  let p2 = vec2f(relScaled.x * c2 - relScaled.y * s2, relScaled.x * s2 + relScaled.y * c2);
  let o2 = gnoiseGrad2D(rot197(p2 * 2.78 + g0 * 0.64 + g1 * 0.50) + vec2f(-11.43, 27.61) + vec2f(-0.67168, -0.58393) * vT);
  let g2 = invRot197(o2.yz);

  let a3 = baseShear * 1.62;
  let c3 = cos(a3);
  let s3 = sin(a3);
  let p3 = vec2f(relScaled.x * c3 - relScaled.y * s3, relScaled.x * s3 + relScaled.y * c3);
  let o3 = gnoiseGrad2D(rot263(p3 * 6.35 + g1 * 0.60 + g2 * 0.44) + vec2f(31.17, -19.83) + vec2f(0.73712, 1.38615) * vT);

  let filVal = o0.x * 0.42 + o1.x * 0.31 + o2.x * 0.18 + o3.x * 0.09;
  let stExp = mix(1.8, 3.8, hardness);
  let stMacro = pow(max(1.0 - clamp(abs(o0.x) * 1.42, 0.0, 1.0), 0.0001), stExp * 0.80);
  let stMeso  = pow(max(1.0 - clamp(abs(o1.x) * 1.56, 0.0, 1.0), 0.0001), stExp);
  let stMicro = pow(max(1.0 - clamp(abs(o2.x) * 1.68, 0.0, 1.0), 0.0001), stExp * 1.12);
  let stFine  = pow(max(1.0 - clamp(abs(o3.x) * 1.78, 0.0, 1.0), 0.0001), stExp * 1.22);
  let strata = clamp(stMacro * 0.36 + stMeso * 0.44 + stMicro * 0.30 + stFine * 0.16 + (stMeso * stMicro) * 0.28, 0.0, 1.35);
  return vec2f(filVal, strata);
}

// ---------------------------------------------------------------------------
// Bilinear Eulerian Navier-Stokes + FLIP Fluid Grid Samplers (128 x 96)
// ---------------------------------------------------------------------------

fn fluidIdx(x: i32, y: i32) -> u32 {
  let cx = clamp(x, 0, FLUID_W - 1);
  let cy = clamp(y, 0, FLUID_H - 1);
  return u32(cy * FLUID_W + cx);
}

fn sampleFluidField(uv: vec2f) -> vec4f {
  let gx = clamp(uv.x, 0.0, 1.0) * f32(FLUID_W - 1);
  let gy = clamp(uv.y, 0.0, 1.0) * f32(FLUID_H - 1);
  let x0 = i32(floor(gx));
  let y0 = i32(floor(gy));
  let fx = gx - f32(x0);
  let fy = gy - f32(y0);
  let a = fluidField[fluidIdx(x0, y0)];
  let b = fluidField[fluidIdx(x0 + 1, y0)];
  let c = fluidField[fluidIdx(x0, y0 + 1)];
  let d = fluidField[fluidIdx(x0 + 1, y0 + 1)];
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}

fn sampleFluidVelPrev(uv: vec2f) -> vec2f {
  let gx = clamp(uv.x, 0.0, 1.0) * f32(FLUID_W - 1);
  let gy = clamp(uv.y, 0.0, 1.0) * f32(FLUID_H - 1);
  let x0 = i32(floor(gx));
  let y0 = i32(floor(gy));
  let fx = gx - f32(x0);
  let fy = gy - f32(y0);
  let a = fluidVelPrev[fluidIdx(x0, y0)];
  let b = fluidVelPrev[fluidIdx(x0 + 1, y0)];
  let c = fluidVelPrev[fluidIdx(x0, y0 + 1)];
  let d = fluidVelPrev[fluidIdx(x0 + 1, y0 + 1)];
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}

// ---------------------------------------------------------------------------
// SDF Brush Shapes, True Center-to-Radius Hardness Mask & Uniform Ring SDF
// ---------------------------------------------------------------------------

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
    // True center-to-radius Cross SDF: interior normalizes [0..1], exterior feathers by Hardness!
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

// Universal Center-to-Radius Hardness Falloff:
//   h = 0.0 -> soft Gaussian falloff peaking at center (d=0), velvety feathering across radius
//   h = 1.0 -> 100% uniform flat top out to 90% of radius, razor-crisp cliff at d=1.0
fn brushMask(d: f32, hardness: f32) -> f32 {
  let h = clamp(hardness, 0.0, 1.0);
  let softMask = exp(-d * d * 2.6) * (1.0 - smoothstep(0.95, 1.45, d));
  let inner = h * h * 0.90;
  let hardMask = 1.0 - smoothstep(inner, 1.0, d);
  let blend = select(0.0, pow(max(h, 0.0001), 0.72), h > 0.0001);
  return mix(softMask, hardMask, blend);
}

// Uniform Euclidean-scaled signed distance (in pixels) to a shaped wavefront boundary of scale waveR
// Ensures Shockwave / Radial Tide / Rain rings stay optically crisp & uniform at every Hardness (0..1)
fn ringSignedDistPx(delta: vec2f, waveR: f32, shape: u32) -> f32 {
  let r = max(waveR, 1.0);
  if (shape == 1u) {
    return crossSdf(delta, r) * r;
  }
  if (shape == 2u) {
    return (abs(delta.x) + abs(delta.y)) / 1.25 - r;
  }
  if (shape == 3u) {
    return (max(abs(delta.x) / (r * 1.45), abs(delta.y) / (r * 0.22)) - 1.0) * r;
  }
  return length(delta) - r;
}

fn brushNormal(delta: vec2f, radius: f32, shape: u32) -> vec2f {
  if (shape == 0u) {
    let d = length(delta);
    return select(vec2f(1.0, 0.0), delta / max(d, 0.0001), d > 0.001);
  }
  let eps = max(radius * 0.02, 1.5);
  let gx = ringSignedDistPx(delta + vec2f(eps, 0.0), radius, shape) -
           ringSignedDistPx(delta - vec2f(eps, 0.0), radius, shape);
  let gy = ringSignedDistPx(delta + vec2f(0.0, eps), radius, shape) -
           ringSignedDistPx(delta - vec2f(0.0, eps), radius, shape);
  let g = vec2f(gx, gy);
  let gl = length(g);
  return select(vec2f(0.0, 0.0), g / max(gl, 0.0001), gl > 0.0001);
}

// Aperiodic rotated stochastic raindrop layer with 4-scale wind shear & capillary surface perturbation
fn evalRainLayer(
  homePos: vec2f,
  tilePx: f32,
  cosA: f32,
  sinA: f32,
  seedOff: vec2f,
  timeScaled: f32,
  scales: vec4f,
  turb: f32,
  hardness: f32,
  shape: u32
) -> vec4f {
  let rotPos = vec2f(homePos.x * cosA - homePos.y * sinA, homePos.x * sinA + homePos.y * cosA);
  let tp = rotPos / tilePx + seedOff;
  let tid = floor(tp);
  let local = fract(tp);

  let h1 = hash21(tid + seedOff * 17.3);
  let h2 = hash21(tid * 1.43 + vec2f(23.7, 11.9) + seedOff * 7.1);
  let h3 = hash21(tid * 0.79 + vec2f(41.3, 31.7) + seedOff * 13.3);
  let h4 = hash21(tid * 1.19 + vec2f(7.9, 53.1) + seedOff * 5.7);

  // Sparse stochastic cadence: some cells rest so drops never look grid-stamped
  if (h4 < 0.24) {
    return vec4f(0.0, 0.0, 0.0, 0.0);
  }

  let dropCenter = vec2f(0.24, 0.24) + vec2f(h1, h2) * 0.52;
  let rate = 0.34 + h3 * 0.44;
  let life = fract(timeScaled * rate + h1 * 2.3 + h2 * 1.7 + h4 * 3.1);
  let sizeScale = 0.45 + 0.85 * fract(h4 * 3.7 + h3 * 1.3);
  let ringR = (0.02 + life * 0.22) * sizeScale;

  let dRot = (local - dropCenter) * tilePx;
  // Rotate displacement back to screen orientation so Cross/Diamond/Bar keep upright geometry
  let dVec = vec2f(dRot.x * cosA + dRot.y * sinA, -dRot.x * sinA + dRot.y * cosA);
  let ringRPx = max(ringR * tilePx, 4.0);
  let ringWidth = mix(0.24, 0.055, hardness);
  let band = max(tilePx * ringWidth * 0.28, 3.2);
  // Macro wind shear bends expanding ring downwind + meso/micro/fine capillary surface distortion
  let dSheared = dVec + vec2f(scales.x, scales.y * 0.5) * (life * turb * band * 0.65);
  let surfWarp = scales.x * 0.28 + scales.y * 0.36 + scales.z * 0.25 + scales.w * 0.11;
  let sdPx = ringSignedDistPx(dSheared, ringRPx, shape) + surfWarp * turb * band * 0.95;
  let off = sdPx / band;

  if (abs(off) > 2.8) {
    return vec4f(0.0, 0.0, 0.0, 0.0);
  }

  let fade = sin(life * PI) * exp(-life * 2.25) * (0.65 + 0.35 * sizeScale);
  let env = exp(-off * off) * fade;
  let wave = cos(clamp(off, -2.4, 2.4) * 1.7) * env;
  let n = brushNormal(dSheared, ringRPx, shape);
  return vec4f(wave, env, n.x * wave, n.y * wave);
}

@compute @workgroup_size(256)
fn cs_physics(@builtin(global_invocation_id) gid: vec3u) {
  let idx = gid.x;
  if (idx >= u.cellCount) {
    return;
  }

  let cols = max(u.gridCols, 1u);
  let rows = max(u.gridRows, 1u);
  let col = idx % cols;
  let row = min(idx / cols, rows - 1u);

  let base = cellBases[idx];
  let prev = prevStates[idx];

  // Deterministic per-cell stochastic inertia [0.72 .. 1.28] for organic glyph individuality
  let cellMass = 0.72 + 0.56 * hash11(f32(idx));
  let invMass = 1.0 / cellMass;

  // -------------------------------------------------------------------------
  // 1. 8-Neighbor Isotropic Discrete Laplacian & Smooth Surface Gradient
  // -------------------------------------------------------------------------
  let colL = max(col, 1u) - 1u;
  let colR = min(col + 1u, cols - 1u);
  let rowU = max(row, 1u) - 1u;
  let rowD = min(row + 1u, rows - 1u);

  let hC  = prev.height;
  let hL  = prevStates[row  * cols + colL].height;
  let hR  = prevStates[row  * cols + colR].height;
  let hU  = prevStates[rowU * cols + col ].height;
  let hD  = prevStates[rowD * cols + col ].height;
  let hUL = prevStates[rowU * cols + colL].height;
  let hUR = prevStates[rowU * cols + colR].height;
  let hDL = prevStates[rowD * cols + colL].height;
  let hDR = prevStates[rowD * cols + colR].height;

  let avg8 = (hL + hR + hU + hD) * 0.20 + (hUL + hUR + hDL + hDR) * 0.05;
  let lap = avg8 - hC;

  let pdeSlope = vec2f(
    ((hR - hL) * 2.0 + (hUR - hUL) + (hDR - hDL)) * 0.125,
    ((hD - hU) * 2.0 + (hDL - hUL) + (hDR - hUR)) * 0.125
  );

  let distEdgeX = min(f32(col), f32(cols - 1u - col));
  let distEdgeY = min(f32(row), f32(rows - 1u - row));
  let edgeInner = smoothstep(0.0, 4.0, min(distEdgeX, distEdgeY));
  let spongeDamp = mix(0.92, 1.0, edgeInner);

  // -------------------------------------------------------------------------
  // 2. Parameters, Perceptual Strength Curve, Golden-Angle Warp & Curl
  // -------------------------------------------------------------------------
  let dt = clamp(u.dt, 0.0005, 0.033);
  let dt60 = clamp(dt * 60.0, 0.08, 1.25);
  let t = u.elapsed;
  let simSize = max(u.simSize, vec2f(1.0, 1.0));
  let simMax = max(simSize.x, simSize.y);
  let simMin = min(simSize.x, simSize.y);
  let radius = max(u.forceRadiusPx, 24.0);
  let strength = clamp(u.forceStrength, 0.05, 3.0);
  // Musical perceptual strength curve: refined & clear at default 0.10x, full-bodied at 0.76x, dramatic at 2.60x
  let strCurve = clamp(0.48 * pow(max(strength, 0.01) * 10.0, 0.36), 0.22, 1.55);
  let waveSpeedParam = clamp(u.waveSpeed, 0.3, 2.2);
  let hardness = clamp(u.brushHardness, 0.0, 1.0);
  let shape = u.brushShape;
  let turbParam = clamp(u.turbulence, 0.0, 1.0);
  let dispParam = clamp(u.displacement, 0.0, 1.0);
  let dispEase = dispParam * (0.55 + 0.45 * dispParam);

  // Unified 4-scale recursively cross-warped Golden-Angle noise & Kolmogorov curl cascade (4 gnoiseGrad2D calls)
  let noiseTime = t * (0.48 + 0.28 * waveSpeedParam);
  let noiseCoord = base.homePos * (9.5 / simMin) + prev.disp * (0.032 / max(u.cellPx, 1.0));
  let mn = evalMultiNoise(noiseCoord, noiseTime);
  let nMacro = mn.scales.x;
  let nMeso = mn.scales.y;
  let nMicro = mn.scales.z;
  let nFine = mn.scales.w;
  let curlVec = mn.curl;
  let subCurl = mn.subCurl;
  let baseVort = mn.vort;

  // Strict CFL stability clamp: (safeC * dt60)^2 <= 0.42
  let waveC = 0.46 * waveSpeedParam;
  let maxC = sqrt(0.42) / dt60;
  let safeC = min(waveC, maxC);
  let c2 = safeC * safeC;

  let fluidT = clamp((u.damping - 0.64) / 0.33, 0.0, 1.0);
  let velDamp60 = mix(0.915, 0.990, select(0.0, pow(max(fluidT, 0.0001), 0.82), fluidT > 0.0001));
  let hDamp60 = mix(0.972, 0.996, fluidT);
  let velDamp = pow(velDamp60 * spongeDamp, dt60);
  let hDamp = pow(hDamp60, dt60);
  let wakeDecay = pow(mix(0.910, 0.982, fluidT), dt60);

  let reformActive = u.reformPulse != 0u;

  var pdeForce = 0.0;
  var overlayH = 0.0;
  var overlaySlope = vec2f(0.0, 0.0);
  var overlayEnergy = 0.0;
  var modeFlow = vec2f(0.0, 0.0);
  var modeVort = 0.0;
  var nextWake = prev.wake * wakeDecay;
  var blastScaleBoost = 0.0;

  let ptrPx = u.pointerPos * simSize;
  let delta = base.homePos - ptrPx;
  let rawBrushD = brushDist(delta, radius, shape, hardness);
  // Multi-scale contour warp: macro bends overall silhouette, meso scallops edge, micro + fine fray boundary
  let brushWarp = nMacro * 0.42 + nMeso * 0.32 + nMicro * 0.18 + nFine * 0.08;
  let dBrush = max(0.0, rawBrushD + brushWarp * turbParam * 0.26);
  let bMask = brushMask(dBrush, hardness);
  let bNorm = brushNormal(delta, radius, shape);
  let ptrSpeed = length(u.pointerVel);
  let strokeDir = select(vec2f(0.0, 0.0), u.pointerVel / max(ptrSpeed, 0.0001), ptrSpeed > 6.0);
  let pressBoost = select(1.0, 1.42, u.pointerDown != 0u);
  let gridToPx = simSize / vec2f(f32(FLUID_W), f32(FLUID_H));

  // -------------------------------------------------------------------------
  // 2A. Dedicated W-12 FLIP Mode (Genuine Bridson Hybrid PIC/FLIP Particle-Grid)
  // Stores Lagrangian particle velocity in CellState.slope * 320 (also drives motion-aligned sheen!)
  // -------------------------------------------------------------------------
  if (u.forceMode == 11u) {
    if (reformActive) {
      let calmR = pow(0.64, dt60);
      let cDisp = prev.disp * calmR;
      let cSlope = prev.slope * calmR;
      let cRot = prev.rot * calmR;
      let cEn = prev.energy * pow(0.68, dt60);
      let cH = hC * calmR;
      let cV = prev.vel * calmR;
      if (length(cDisp) < 0.015 && length(cSlope) < 0.001 && cEn < 0.002 && abs(cRot) < 0.001) {
        nextStates[idx] = CellState(0.0, 0.0, vec2f(0.0, 0.0), 0.0, 1.0, 0.0, 0.0, vec2f(0.0, 0.0), 0.0, 0.0);
        return;
      }
      nextStates[idx] = CellState(cH, cV, cSlope, cEn, 1.0, 0.0, 0.0, cDisp, cRot, prev.vorticity * calmR);
      return;
    }

    // Sample Eulerian fluid grid at glyph's current displaced particle position (Lagrangian G2P)
    let samplePos = clamp(base.homePos + prev.disp, vec2f(0.0, 0.0), simSize);
    let sampleUv = samplePos / simSize;
    let fSample = sampleFluidField(sampleUv);
    let vGridNewPx = fSample.xy * gridToPx;
    let vGridOldPx = sampleFluidVelPrev(sampleUv) * gridToPx;
    let fluidDye = fSample.z;
    let fluidCurl = fSample.w;

    let maxFlipDisp = u.cellPx * (0.85 + dispParam * 8.4);
    let prevDispLen = length(prev.disp);
    let rFrac = clamp(prevDispLen / max(maxFlipDisp, 0.001), 0.0, 1.25);
    let rDir = select(vec2f(0.0, 0.0), prev.disp / max(prevDispLen, 0.0001), prevDispLen > 0.0001);
    let advScale = (0.34 + dispEase * 1.45) * (0.80 + 0.20 * invMass);

    // Classic Bridson Hybrid PIC/FLIP update (flipRatio = 0.86)
    let vPartPrev = prev.slope * 320.0;
    let vPic = vGridNewPx;
    let vFlip = vPartPrev + (vGridNewPx - vGridOldPx);
    var vParticle = mix(vPic, vFlip, 0.86);

    // Subtle stochastic per-cell mass individuality, smooth viscous damping, and progressive outer cushion tether
    let viscous = pow(mix(0.925, 0.986, fluidT), dt60);
    let tetherK = mix(5.8, 1.95, fluidT) * (0.72 + 0.50 * (1.0 - dispParam));
    let cushionK = tetherK * (1.0 + 1.8 * rFrac * rFrac);
    let tetherStep = min(cushionK * dt * 6.0, 0.32 / max(dt * advScale, 0.001));
    vParticle = (vParticle * (0.94 + 0.06 * invMass) - prev.disp * tetherStep) * viscous;

    // Sub-grid multi-scale Kolmogorov curl turbulence (micro 2.63x + hyper-fine 6.19x below 128x96 Eulerian grid)
    // Strictly gated by active particle motion, turbParam, and outer boundary cushion fade so resting artwork stays glass-still
    let gridSpd = length(vGridNewPx);
    let preSpeedPx = length(vParticle);
    let flipActiveGate = smoothstep(3.0, 52.0, preSpeedPx + gridSpd * 0.8 + fluidDye * 28.0);
    let curlBoundaryFade = 1.0 - smoothstep(0.65, 0.98, rFrac);
    if (turbParam > 0.005 && flipActiveGate > 0.001 && curlBoundaryFade > 0.001) {
      let subGridGain = (38.0 + 135.0 * turbParam) * (0.45 + 0.55 * strCurve) * flipActiveGate * curlBoundaryFade * invMass;
      vParticle = vParticle + subCurl * (subGridGain * dt * 5.5);
    }

    // C1-smooth Lagrangian radial soft cushion: smoothly brake only outward radial velocity near maxFlipDisp
    // so tangential swirling glides along the perimeter and inward return flows freely
    if (prevDispLen > 0.0001) {
      let vRad = dot(vParticle, rDir);
      if (vRad > 0.0) {
        let vTan = vParticle - rDir * vRad;
        let outBrake = 1.0 - smoothstep(0.58, 0.98, rFrac);
        vParticle = vTan + rDir * (vRad * outBrake);
      }
    }

    // Smooth isotropic radial speed ceiling (860 px/s, well within +/-896 px/s slope storage for zero frame truncation)
    let softSpeedStart = 720.0;
    let maxSpeedPx = 860.0;
    let rawSpd = length(vParticle);
    if (rawSpd > softSpeedStart) {
      let speedSpan = maxSpeedPx - softSpeedStart;
      let cappedSpd = softSpeedStart + speedSpan * tanh((rawSpd - softSpeedStart) / speedSpan);
      vParticle = vParticle * (cappedSpd / max(rawSpd, 0.0001));
    }

    var nextDisp = prev.disp + vParticle * (dt * advScale);

    // Monotonic continuous safety wall (zero backward jump) with outward radial velocity projection
    let dLen = length(nextDisp);
    if (dLen > maxFlipDisp) {
      let nDir = nextDisp / max(dLen, 0.0001);
      nextDisp = nDir * maxFlipDisp;
      let outV = dot(vParticle, nDir);
      if (outV > 0.0) {
        vParticle = vParticle - nDir * outV;
      }
    }

    // C1-smooth idle return blend so resting particles glide gracefully home with zero sudden cliff
    let speedPx = length(vParticle);
    let restBlend = (1.0 - smoothstep(0.8, 10.0, gridSpd)) * (1.0 - smoothstep(1.2, 14.0, speedPx));
    nextDisp = nextDisp * mix(1.0, pow(0.88, dt60), restBlend);

    let slipSlope = clamp(vParticle / 320.0, vec2f(-2.8), vec2f(2.8));
    let vortTarget = clamp(fluidCurl * 0.16 + baseVort * turbParam * 0.42 * flipActiveGate, -2.5, 2.5);
    let nextVort = mix(prev.vorticity, vortTarget, min(1.0, dt60 * 0.26));
    let targetRot = clamp(nextVort * (0.14 + dispParam * 0.24) * clamp(speedPx / 120.0, 0.0, 1.0), -0.38, 0.38);
    let nextRot = mix(prev.rot, targetRot, min(1.0, dt60 * 0.26));

    let targetVisH = clamp(fluidDye * 0.36 + fluidCurl * 0.04, -0.95, 1.15);
    let targetEn = clamp((speedPx / 260.0) * 0.72 + fluidDye * 0.56 + abs(fluidCurl) * 0.055, 0.0, 1.42);
    let eBlend = select(1.0 - pow(0.86, dt60), 1.0 - pow(0.60, dt60), targetEn > prev.energy);
    let nextEn = mix(prev.energy, targetEn, eBlend);

    let prevSc = select(prev.scale, 1.0, prev.scale < 0.5);
    let nextSc = clamp(mix(prevSc, 1.0 + clamp(targetVisH, -0.25, 0.45) * 0.12, min(1.0, dt60 * 0.25)), 0.94, 1.08);

    if (
      length(nextDisp) < 0.015 &&
      length(slipSlope) < 0.002 &&
      nextEn < 0.002 &&
      abs(nextRot) < 0.001
    ) {
      nextStates[idx] = CellState(0.0, 0.0, vec2f(0.0, 0.0), 0.0, 1.0, 0.0, 0.0, vec2f(0.0, 0.0), 0.0, 0.0);
      return;
    }

    nextStates[idx] = CellState(
      hC * pow(0.82, dt60),
      prev.vel * pow(0.78, dt60),
      slipSlope,
      nextEn,
      nextSc,
      targetVisH,
      clamp(fluidDye * 0.5, 0.0, 1.0),
      nextDisp,
      nextRot,
      nextVort
    );
    return;
  }

  // -------------------------------------------------------------------------
  // 2B. Dedicated W-16 CRUMBLE Mode (Gravity Release + Per-Cell Inertia + Bounce + Heal)
  // -------------------------------------------------------------------------
  if (u.forceMode == 15u) {
    if (reformActive) {
      let calmH = pow(0.76, dt60);
      let calmV = pow(0.68, dt60);
      let calmCrumble = pow(0.62, dt60);
      let calmDropV = pow(0.60, dt60);
      let cDisp = prev.disp * calmCrumble;
      let cSlope = prev.slope * calmDropV;
      let cRot = prev.rot * pow(0.66, dt60);
      let cEn = prev.energy * pow(0.72, dt60);
      let cH = hC * calmH;
      let cVel = prev.vel * calmV;
      let cVort = prev.vorticity * calmH;
      let prevScale = select(prev.scale, 1.0, prev.scale < 0.5);
      let cScale = mix(prevScale, 1.0, min(1.0, dt60 * 0.35));

      if (
        length(cDisp) < 0.015 &&
        length(cSlope) < 0.001 &&
        abs(cRot) < 0.001 &&
        cEn < 0.002 &&
        abs(cH) < 0.0005
      ) {
        nextStates[idx] = CellState(
          0.0, 0.0, vec2f(0.0, 0.0), 0.0, 1.0, 0.0, 0.0, vec2f(0.0, 0.0), 0.0, 0.0
        );
        return;
      }
      nextStates[idx] = CellState(
        cH, cVel, cSlope, cEn, cScale, 0.0, 0.0, cDisp, cRot, cVort
      );
      return;
    }

    // Hardness controls crisp architectural cut vs multi-scale geological fracture edge
    // (macro fault lines + meso crack clusters + micro grit + per-cell mass)
    let fractureField = nMacro * 0.34 + nMeso * 0.28 + nMicro * 0.18 + nFine * 0.08;
    let softEdgeNoise = ((cellMass - 1.0) * 0.62 + fractureField * (0.28 + 0.42 * turbParam)) * (1.0 - hardness) * 0.46;
    var fractureHit = (u.pointerActive != 0u && (bMask + softEdgeNoise) > 0.16 && bMask > 0.04 && base.inImage != 0u);
    var shockKickVec = vec2f(0.0, 0.0);
    if (base.inImage != 0u) {
      for (var si = 0u; si < 4u; si = si + 1u) {
        let sw = u.shocks[si];
        if (sw.w > 0.35 && sw.z >= 0.0 && sw.z < 0.22) {
          let sDelta = base.homePos - sw.xy;
          let dropD = max(0.0, brushDist(sDelta, radius * (0.95 + sw.z * 2.2), shape, hardness) + brushWarp * turbParam * 0.24);
          let dropM = brushMask(dropD, hardness);
          if ((dropM + softEdgeNoise) > 0.18 && dropM > 0.05) {
            fractureHit = true;
            let sNorm = brushNormal(sDelta, radius, shape);
            shockKickVec = shockKickVec + sNorm * dropM * sw.w;
          }
        }
      }
    }

    var cWake = prev.wake;
    var cDisp = prev.disp;
    var cRot = prev.rot;
    var dropVel = prev.slope * 500.0;
    var cEnergy = prev.energy;

    if (cWake > 0.001 || fractureHit) {
      if (fractureHit) {
        if (cWake <= 0.28) {
          cWake = 1.0;
          let hRand = hash22(base.homePos * 0.31 + vec2f(floor(t * 5.0), 3.7));
          let ptrKick = select(
            vec2f(0.0, 0.0),
            bNorm * (75.0 + 130.0 * dispParam) * pressBoost * strCurve + u.pointerVel * 0.24,
            u.pointerActive != 0u && bMask > 0.04
          );
          let swKick = shockKickVec * (105.0 + 145.0 * dispParam) * strCurve;
          dropVel = (ptrKick + swKick) * invMass +
                    curlVec * (70.0 + turbParam * 140.0) * invMass +
                    hRand * (48.0 + turbParam * 90.0) +
                    vec2f(0.0, -52.0 * pressBoost * invMass);
          dropVel = clamp(dropVel, vec2f(-760.0), vec2f(760.0));
        } else if (u.pointerActive != 0u && bMask > 0.06) {
          dropVel = dropVel + (u.pointerVel * 0.32 + curlVec * (115.0 + turbParam * 175.0)) * bMask * invMass * dt;
          if (u.pointerDown != 0u) {
            cWake = max(cWake, 0.82);
          }
        }
      }

      cWake = max(0.0, cWake - dt / (2.9 + 0.55 * cellMass));

      if (cWake > 0.28) {
        let grav = 840.0 * (0.65 + 0.35 * waveSpeedParam) * (0.78 + 0.22 * cellMass);
        let airTurb = (curlVec * (140.0 + turbParam * 390.0) + subCurl * (55.0 + turbParam * 145.0)) * (0.42 + dispParam * 0.72) * invMass;
        dropVel = (dropVel + vec2f(airTurb.x, grav + airTurb.y) * dt) * pow(0.986, dt60);
        dropVel = clamp(dropVel, vec2f(-1400.0), vec2f(1400.0));
        cDisp = cDisp + dropVel * dt;

        let floorY = simSize.y - u.cellPx * 0.55;
        let ceilY = u.cellPx * 0.55;
        let minX = u.cellPx * 0.55;
        let maxX = simSize.x - u.cellPx * 0.55;
        var bounceFlash = 0.0;

        if (base.homePos.y + cDisp.y > floorY) {
          cDisp.y = floorY - base.homePos.y;
          if (dropVel.y > 0.0) {
            bounceFlash = clamp(dropVel.y / 480.0, 0.0, 0.44);
            dropVel.y = -dropVel.y * (0.38 + 0.14 * invMass);
            dropVel.x = dropVel.x * 0.76;
            if (abs(dropVel.y) < 28.0) {
              dropVel.y = 0.0;
            }
          }
        } else if (base.homePos.y + cDisp.y < ceilY) {
          cDisp.y = ceilY - base.homePos.y;
          if (dropVel.y < 0.0) {
            dropVel.y = -dropVel.y * 0.45;
          }
        }

        if (base.homePos.x + cDisp.x < minX) {
          cDisp.x = minX - base.homePos.x;
          if (dropVel.x < 0.0) {
            dropVel.x = -dropVel.x * 0.45;
          }
        } else if (base.homePos.x + cDisp.x > maxX) {
          cDisp.x = maxX - base.homePos.x;
          if (dropVel.x > 0.0) {
            dropVel.x = -dropVel.x * 0.45;
          }
        }

        let spinSign = select(-1.0, 1.0, hash21(base.homePos * 0.13) > 0.5);
        let speedFactor = clamp(length(dropVel) / 220.0, 0.06, 1.4);
        let spinDelta = (spinSign * (0.50 + turbParam * 0.90) * speedFactor * invMass + baseVort * 1.1 + nFine * turbParam * 0.35) * dt;
        cRot = clamp(cRot + spinDelta, -0.55, 0.55);

        let speedGlow = clamp(length(dropVel) / 680.0, 0.0, 0.65);
        let breakFlash = smoothstep(0.84, 1.0, cWake) * 0.50;
        let cTargetEn = clamp(0.14 + speedGlow + breakFlash + bounceFlash, 0.0, 1.15);
        cEnergy = clamp(mix(prev.energy, cTargetEn, min(1.0, dt60 * 0.28)), 0.0, 1.35);
      } else {
        let healT = clamp(1.0 - cWake / 0.28, 0.0, 1.0);
        let healRate = 1.0 - pow(mix(0.86, 0.62, healT), dt60);
        cDisp = mix(cDisp, vec2f(0.0, 0.0), healRate);
        dropVel = dropVel * pow(0.74, dt60);
        cRot = mix(cRot, 0.0, healRate);
        let healGlow = sin(healT * PI) * 0.44;
        cEnergy = clamp(mix(prev.energy, healGlow, min(1.0, dt60 * 0.24)), 0.0, 1.2);
        if (cWake <= 0.001) {
          cWake = 0.0;
          dropVel = vec2f(0.0, 0.0);
        }
      }

      let cSlopeOut = clamp(dropVel / 500.0, vec2f(-3.6), vec2f(3.6));
      let prevScale = select(prev.scale, 1.0, prev.scale < 0.5);
      let cScale = mix(prevScale, 1.0 + smoothstep(0.82, 1.0, cWake) * 0.05, min(1.0, dt60 * 0.25));
      nextStates[idx] = CellState(
        hC * pow(0.84, dt60),
        prev.vel * pow(0.80, dt60),
        cSlopeOut,
        cEnergy,
        clamp(cScale, 0.94, 1.08),
        0.0,
        cWake,
        cDisp,
        cRot,
        baseVort * 0.5
      );
      return;
    } else {
      let restDecay = pow(0.76, dt60);
      cDisp = cDisp * restDecay;
      dropVel = dropVel * restDecay;
      cRot = cRot * restDecay;
      cEnergy = cEnergy * restDecay;
      let cH = hC * restDecay;
      let cV = prev.vel * restDecay;
      let cSlopeOut = clamp(dropVel / 500.0, vec2f(-1.2), vec2f(1.2));
      if (
        length(cDisp) < 0.015 &&
        length(cSlopeOut) < 0.001 &&
        abs(cRot) < 0.001 &&
        cEnergy < 0.002 &&
        abs(cH) < 0.0005
      ) {
        nextStates[idx] = CellState(
          0.0, 0.0, vec2f(0.0, 0.0), 0.0, 1.0, 0.0, 0.0, vec2f(0.0, 0.0), 0.0, 0.0
        );
        return;
      }
      nextStates[idx] = CellState(
        cH, cV, cSlopeOut, cEnergy, 1.0, 0.0, 0.0, cDisp, cRot, 0.0
      );
      return;
    }
  }

  // -------------------------------------------------------------------------
  // 3. Global 4-Slot Optical Dispersion Ring Buffer (Hardness-coupled width & radius decay)
  // -------------------------------------------------------------------------
  let isFluidBacked = (u.forceMode == 2u || u.forceMode == 6u || u.forceMode == 7u || u.forceMode == 10u);
  if (!reformActive && !isFluidBacked) {
    let isShockMode = (u.forceMode == 14u);
    let ringSpeed = simMax * select(0.26, 0.40, isShockMode) * (0.45 + 0.55 * waveSpeedParam);
    // Direct Hardness -> optical ringWidth (0% misty broad swell 0.28 -> 100% razor-crisp ring 0.045)
    let ringWidth = mix(0.28, 0.045, hardness);
    let bandPx = max(radius * ringWidth, u.cellPx * 1.45);
    let minRingR = max(radius * 0.20, u.cellPx * 2.0);
    // Radial travel decay envelope tied directly to Size (radius)
    let maxTravel = max(radius * select(4.2, 4.8, isShockMode), simMin * 0.28);

    for (var i = 0u; i < 4u; i = i + 1u) {
      let sw = u.shocks[i];
      if (sw.w > 0.001 && sw.z >= 0.0 && sw.z < 3.8) {
        let sDelta = base.homePos - sw.xy;

        if (sw.z < 0.14) {
          let dropD = max(0.0, brushDist(sDelta, radius * 0.55, shape, hardness) + brushWarp * turbParam * 0.22);
          let dropMask = brushMask(dropD, hardness);
          let dropEnv = (1.0 - sw.z / 0.14) * sw.w;
          pdeForce = pdeForce + dropMask * dropEnv * select(0.24, 0.30, isShockMode) * strCurve;
        }

        let waveR = minRingR + sw.z * ringSpeed;
        let radialDecay = exp(-pow(max(waveR / maxTravel, 0.0001), 1.55) * 1.32);
        let timeDecay = exp(-sw.z * select(0.76, 0.62, isShockMode));
        let fade = radialDecay * timeDecay * sw.w;

        if (fade > 0.005) {
          // Stacked multi-scale wavefront deformation: macro arc bend + meso crest scalloping + micro/fine fray
          let radialWarp = nMacro * 0.40 + nMeso * 0.32 + nMicro * 0.19 + nFine * 0.09;
          let ringWarpPx = (radialWarp * turbParam * select(0.58, 0.76, isShockMode) +
                            select(nFine * turbParam * 0.10, (curlVec.x * 0.24 + nFine * 0.16) * turbParam, isShockMode)) * bandPx;
          let sdPx = ringSignedDistPx(sDelta, waveR, shape) + ringWarpPx;
          let ringOff = sdPx / bandPx;

          if (abs(ringOff) < 3.4) {
            let ringGauss = exp(-ringOff * ringOff);
            let ringCrisp = 1.0 - smoothstep(0.32, 1.02, abs(ringOff));
            let ringEnv = mix(ringGauss, ringCrisp, hardness * 0.78);
            let amp = ringEnv * fade;
            let clampedOff = clamp(ringOff, -2.6, 2.6);
            let ringWave = cos(clampedOff * 1.55) * amp;

            let sNorm = brushNormal(sDelta, waveR, shape);
            let dWave = (-1.55 * sin(clampedOff * 1.55) - 2.0 * clampedOff * cos(clampedOff * 1.55)) * amp;
            let massMul = 0.78 + 0.22 * invMass;

            if (isShockMode) {
              // W-15 SHOCKWAVE: crisp optical dispersion wave with multi-scale scalloped secondary harmonic
              var secWave = 0.0;
              var secEnv = 0.0;
              if (waveR > bandPx * 2.1) {
                let secBand = max(bandPx * 0.76, u.cellPx * 1.25);
                let secOff = (sdPx + bandPx * (1.75 + (nMeso * 0.14 + nMicro * 0.10) * turbParam)) / secBand;
                if (abs(secOff) < 2.6) {
                  secEnv = exp(-secOff * secOff) * fade * 0.42;
                  secWave = -cos(clamp(secOff, -2.4, 2.4) * 1.85) * secEnv;
                }
              }

              let totalWave = ringWave + secWave;
              let totalAmp = amp + secEnv * 0.65;
              pdeForce = pdeForce + totalWave * 0.088 * strCurve;
              overlayH = overlayH + (amp * 0.42 + totalWave * 0.34) * strCurve;
              overlaySlope = overlaySlope + sNorm * clamp((dWave * 0.50 + amp * 0.38 - secWave * 0.28) * strCurve, -1.25, 1.25);
              overlayEnergy = overlayEnergy + (amp * 0.88 + secEnv * 0.44) * (0.58 + 0.42 * strCurve);
              nextWake = clamp(nextWake + amp * dt60 * 0.22 * strCurve, 0.0, 1.0);
              let blastPush = clamp((amp * 1.32 + totalWave * 0.82) * strCurve * massMul, -2.1, 2.3);
              let shockCurl = curlVec * (0.48 + turbParam * 0.85) + subCurl * (turbParam * 0.30);
              modeFlow = modeFlow + sNorm * blastPush + shockCurl * (totalAmp * strCurve * massMul);
              modeVort = modeVort + (baseVort * 0.88 + totalWave * 0.42 + (nMicro * 0.18 + nFine * 0.12) * turbParam) * totalAmp;
              blastScaleBoost = max(blastScaleBoost, amp * 0.16 * min(strCurve, 1.25));
            } else {
              pdeForce = pdeForce + ringWave * 0.062 * strCurve;
              overlayH = overlayH + ringWave * 0.38 * strCurve;
              overlaySlope = overlaySlope + sNorm * clamp(dWave * 0.38 * strCurve, -0.95, 0.95);
              overlayEnergy = overlayEnergy + amp * 0.68 * (0.52 + 0.48 * strCurve);
              let ringFlow = clamp(ringWave * 0.88 * strCurve * massMul, -1.25, 1.25);
              let ringCurl = curlVec * (0.34 + turbParam * 0.56) + subCurl * (turbParam * 0.20);
              modeFlow = modeFlow + sNorm * ringFlow + ringCurl * (amp * strCurve * massMul);
              modeVort = modeVort + (baseVort * 0.58 + nMicro * turbParam * 0.16) * amp;
            }
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Mode-Specific Refined Optical, Navier-Stokes & Kinetic Fields (W-01 .. W-15)
  // -------------------------------------------------------------------------
  if (!reformActive) {
    if (u.forceMode == 0u) {
      // W-01 WATER RIPPLE: true 2D shallow-water ripples + 4-scale cascading curl flow + cellMass grain
      if (u.pointerActive != 0u && bMask > 0.001) {
        let moveDrive = clamp(ptrSpeed / 280.0, 0.0, 1.85);
        let hoverBreath = (
          sin(t * 3.1 * waveSpeedParam + nMacro * 2.2 + nMeso * 1.4) * 0.65 +
          sin(t * 5.7 * waveSpeedParam + nMicro * 3.1 + nFine * 1.8) * 0.35
        ) * select(0.09, 0.20, u.pointerDown != 0u);
        let dropDrive = (-moveDrive * 0.32 * pressBoost + hoverBreath) * bMask * strCurve;
        pdeForce = pdeForce + dropDrive;
        overlayEnergy = overlayEnergy + bMask * (0.14 + 0.28 * moveDrive) * pressBoost * strCurve;

        let massMul = 0.78 + 0.22 * invMass;
        let phaseWarp = (nMacro * 0.46 + nMeso * 0.32 + nMicro * 0.16 + nFine * 0.06) * turbParam * 2.5;
        let waveArg = dBrush * 4.6 - t * 4.0 * waveSpeedParam + phaseWarp;
        let radialRipple = bNorm * (sin(waveArg) * (0.38 + 0.34 * moveDrive));
        let strokeCarry = strokeDir * (0.54 * moveDrive);
        let curlEddy = (curlVec * (0.44 + 0.64 * turbParam) + subCurl * (0.18 * turbParam)) * (0.55 + 0.45 * moveDrive);
        modeFlow = modeFlow + (radialRipple + strokeCarry + curlEddy) * bMask * pressBoost * strCurve * 0.80 * massMul;
        overlaySlope = overlaySlope + (bNorm * (cos(waveArg) * 0.24) + strokeDir * (0.18 * moveDrive)) * bMask * pressBoost * strCurve;
        modeVort = modeVort + baseVort * bMask * (0.52 + 0.50 * moveDrive) * pressBoost;
      }
    } else if (u.forceMode == 1u) {
      // W-02 RADIAL TIDE: Hardness-sculpted concentric optical rings + 4-scale macro/meso/micro wave bend
      if (u.pointerActive != 0u) {
        let wideR = radius * 1.95;
        let ringWidth = mix(0.28, 0.045, hardness);
        let sdNorm = ringSignedDistPx(delta, radius, shape) / max(radius, 1.0);
        let tideWarp = (nMacro * 0.44 + nMeso * 0.34 + nMicro * 0.16 + nFine * 0.06) * turbParam * 0.18;
        let dWide = max(0.0, (1.0 + sdNorm) * (radius / wideR) + tideWarp);
        let env = exp(-dWide * dWide * mix(1.42, 1.05, hardness)) * (1.0 - smoothstep(1.35, 2.05, dWide));
        if (env > 0.004) {
          let phase = dWide * 11.5 - t * 3.6 * waveSpeedParam + (nMeso * 0.42 + nMicro * 0.28 + nFine * 0.12) * turbParam * 1.1;
          let halfSin = abs(sin(phase * 0.5));
          let crestArg = halfSin / max(ringWidth * 1.65, 0.075);
          let crestSharp = exp(-(crestArg * crestArg)) * env;
          let tideWave = sin(phase) * env;
          let tideDeriv = cos(phase) * env * mix(0.7, 1.35, hardness);

          pdeForce = pdeForce + tideWave * 0.08 * strCurve * pressBoost;
          overlayH = overlayH + (tideWave * 0.24 + crestSharp * 0.28) * strCurve * pressBoost;
          overlaySlope = overlaySlope + bNorm * (tideDeriv * 0.36 * strCurve * pressBoost);
          overlayEnergy = overlayEnergy + (crestSharp * 0.78 + bMask * 0.18) * strCurve * pressBoost;
          let massMul = 0.84 + 0.16 * invMass;
          let tideCurl = curlVec * (0.28 + turbParam * 0.50) + subCurl * (turbParam * 0.20);
          modeFlow = modeFlow + (bNorm * (tideDeriv * 0.74) + tideCurl * env) * strCurve * pressBoost * massMul;
          modeVort = modeVort + (tideWave * 0.45 + baseVort * 0.50) * env * pressBoost;
        }
      }
    } else if (u.forceMode == 2u) {
      // W-03 SILK WAKE: live Navier-Stokes slipstream & shedding vortices + sub-grid 4-scale curl silk sheen
      let sampleUv = clamp((base.homePos + prev.disp * 0.5) / simSize, vec2f(0.0), vec2f(1.0));
      let fSample = sampleFluidField(sampleUv);
      let fluidVelPx = fSample.xy * gridToPx;
      let fluidSpeed = length(fluidVelPx);
      let fluidDye = fSample.z;
      let fluidCurl = fSample.w;

      if (fluidSpeed > 0.8 || fluidDye > 0.006) {
        let velNorm = fluidVelPx / max(fluidSpeed, 1.0);
        let speedGain = clamp(fluidSpeed / 145.0, 0.0, 1.8);
        overlayH = overlayH + (fluidDye * 0.28 + fluidCurl * 0.03) * strCurve;
        overlaySlope = overlaySlope + (velNorm * speedGain * 0.38 + curlVec * fluidDye * 0.14) * strCurve;
        overlayEnergy = overlayEnergy + clamp(fluidDye * 0.62 + speedGain * 0.38, 0.0, 1.25);
        modeFlow = modeFlow + (fluidVelPx / max(u.cellPx * 18.0, 32.0)) * (0.95 + 0.35 * strCurve) + subCurl * (fluidDye * turbParam * 0.26 * strCurve);
        modeVort = modeVort + fluidCurl * 0.18 + baseVort * fluidDye * turbParam * 0.24;
      }

      if (u.pointerActive != 0u && bMask > 0.002) {
        let speedNorm = clamp(ptrSpeed / 320.0, 0.0, 2.0);
        let velDir = select(vec2f(1.0, 0.0), u.pointerVel / max(ptrSpeed, 0.0001), ptrSpeed > 8.0);
        let bowWave = -sin(clamp(dot(delta, velDir) / max(radius * 0.45, 12.0), -PI, PI)) * bMask;
        pdeForce = pdeForce + bowWave * (0.12 + 0.18 * speedNorm) * strCurve * pressBoost;
        nextWake = clamp(nextWake + bMask * (0.14 + 0.34 * speedNorm) * pressBoost * dt60 * 0.26 * strCurve, 0.0, 1.0);
      }
    } else if (u.forceMode == 3u) {
      // W-04 LIGHT SWEEP: cathedral diffraction slit + macro/meso atmospheric haze + micro/fine dust-mote shimmer
      let beamAxis = select(normalize(vec2f(0.95, 0.31)), vec2f(0.0, 1.0), shape == 3u);
      let crossAxis = vec2f(-beamAxis.y, beamAxis.x);
      let span = abs(simSize.x * beamAxis.x) + abs(simSize.y * beamAxis.y);
      let autoFrac = fract(t * 0.11 * (0.45 + 0.55 * waveSpeedParam)) * 1.28 - 0.14;
      let beamCenter = select(autoFrac * span, dot(ptrPx, beamAxis), u.pointerActive != 0u);

      // Razor-focused diffraction slit width controlled directly by Hardness
      let slitW = max(mix(radius * 0.22, radius * 0.045, hardness), u.cellPx * 1.35);
      let slitWarp = (nMacro * 0.45 + nMeso * 0.33 + nMicro * 0.16 + nFine * 0.06) * turbParam * slitW * 0.38;
      let dBeam = dot(base.homePos, beamAxis) - beamCenter + slitWarp;
      let bDistNorm = abs(dBeam) / slitW;

      let slitCore = exp(-bDistNorm * bDistNorm * mix(1.35, 2.8, hardness));
      // Subtle asymmetric optical wake trailing behind the cathedral light shaft
      let wakeFall = exp(-max(-dBeam, 0.0) / max(slitW * 3.8, 16.0)) * smoothstep(slitW * 0.5, -slitW * 0.3, dBeam);
      let diffraction = cos(clamp(dBeam / max(slitW * 0.65, 2.0), -3.2, 3.2) * 2.2) * exp(-bDistNorm * bDistNorm * 0.45);
      let atmHaze = clamp(0.58 + 0.26 * nMacro + 0.16 * nMeso, 0.25, 1.15);
      let dustMote = pow(clamp(0.5 + 0.5 * (nMicro * 0.45 + nFine * 0.55), 0.0001, 1.0), 3.6) * (0.20 + 0.45 * turbParam);
      let beamEnv = clamp(slitCore * (0.94 + dustMote * 0.45) + wakeFall * 0.30 * atmHaze + (slitCore + wakeFall) * dustMote * 0.26, 0.0, 1.22);

      var crossEnv = 0.0;
      var dCross = 0.0;
      if ((u.pointerActive != 0u && u.pointerDown != 0u) || shape == 1u) {
        let crossSpan = abs(simSize.x * crossAxis.x) + abs(simSize.y * crossAxis.y);
        let crossCenter = select(
          dot(simSize * 0.5, crossAxis) + driftNoise(t * waveSpeedParam, 11.3) * crossSpan * 0.07,
          dot(ptrPx, crossAxis),
          u.pointerActive != 0u
        );
        let crossWarp = (nMacro * 0.38 - nMeso * 0.34 + nMicro * 0.20 - nFine * 0.08) * turbParam * slitW * 0.38;
        dCross = dot(base.homePos, crossAxis) - crossCenter + crossWarp;
        let cDistNorm = abs(dCross) / slitW;
        crossEnv = exp(-cDistNorm * cDistNorm * mix(1.35, 2.8, hardness)) * select(0.58, 0.88, u.pointerDown != 0u);
      }

      let totalBeam = max(beamEnv, crossEnv);
      if (totalBeam > 0.003) {
        pdeForce = pdeForce + diffraction * slitCore * 0.09 * strCurve;
        let contourBoost = 1.0 + clamp(base.edgeMag, 0.0, 1.2) * 0.85;
        overlayH = overlayH + (totalBeam * 0.36 + diffraction * 0.14) * strCurve;
        let beamGrad = -clamp(dBeam / slitW, -2.2, 2.2) * slitCore * 0.38 * strCurve;
        overlaySlope = overlaySlope + beamAxis * beamGrad;
        modeFlow = modeFlow + beamAxis * (beamGrad * 2.4) + curlVec * (totalBeam * (0.22 + turbParam * 0.44) * strCurve);
        if (crossEnv > 0.005) {
          let crossGrad = -clamp(dCross / slitW, -2.2, 2.2) * crossEnv * 0.32 * strCurve;
          overlaySlope = overlaySlope + crossAxis * crossGrad;
          modeFlow = modeFlow + crossAxis * (crossGrad * 2.1);
        }
        overlayEnergy = overlayEnergy + (slitCore * 0.72 + wakeFall * 0.24 + crossEnv * 0.62 + dustMote * (slitCore + wakeFall * 0.6) * 0.25) * contourBoost * strCurve;
        nextWake = max(nextWake, slitCore * 0.28 * strCurve);
        modeVort = modeVort + (diffraction * 0.42 + baseVort * 0.38) * totalBeam;
      }
    } else if (u.forceMode == 4u) {
      // W-05 HARMONIC: golden-ratio (1 : 1.618) cymatic nodal filaments with distinct multi-scale channel warps
      let srcA = simSize * vec2f(0.49 + 0.05 * driftNoise(t * waveSpeedParam, 1.7), 0.48 + 0.04 * driftNoise(t * waveSpeedParam, 5.3));
      let autoB = simSize * vec2f(0.51 + 0.20 * driftNoise(t * waveSpeedParam, 9.1), 0.48 + 0.16 * driftNoise(t * waveSpeedParam, 13.7));
      let srcB = select(autoB, ptrPx, u.pointerActive != 0u);

      let waveLen = max(radius * 0.85, u.cellPx * 5.5);
      let dVecA = base.homePos - srcA;
      let dVecB = base.homePos - srcB;
      let warpA = nMacro * 0.44 + nMeso * 0.30 - nMicro * 0.18 + nFine * 0.08;
      let warpB = -nMacro * 0.28 + nMeso * 0.40 + nMicro * 0.22 - nFine * 0.10;
      let dA = (ringSignedDistPx(dVecA, waveLen, shape) / waveLen + 1.0) + warpA * (0.24 + turbParam * 0.44);
      let dB = (ringSignedDistPx(dVecB, waveLen * 1.618, shape) / (waveLen * 1.618) + 1.0) + warpB * (0.24 + turbParam * 0.44);
      let nA = brushNormal(dVecA, waveLen, shape);
      let nB = brushNormal(dVecB, waveLen, shape);

      let focalEnv = max(
        exp(-length(dVecA) / max(radius * 3.8, simMin * 0.42)),
        exp(-length(dVecB) / max(radius * 3.2, simMin * 0.36))
      );
      let phA = dA * TAU - t * 2.2 * waveSpeedParam;
      let phB = dB * TAU - t * 1.618 * 1.36 * waveSpeedParam + 1.13;
      let wA = sin(phA);
      let wB = sin(phB);
      let interference = (wA * 0.56 + wB * 0.44) * focalEnv;
      // Sharp Chladni nodal filaments sharpened by Hardness + fine shimmer
      let nodal = pow(max(1.0 - clamp(abs(interference) * 1.4, 0.0, 1.0), 0.0001), mix(2.2, 4.8, hardness)) * focalEnv * (0.92 + 0.16 * nFine * turbParam);
      let crest = smoothstep(0.18, 0.88, abs(interference)) * 0.45 + nodal * 0.65;

      let gradInt = (nA * cos(phA) * 0.56 + nB * cos(phB) * 0.44) * focalEnv * 0.28;
      let ptrBoost = select(0.0, bMask * 0.26 * pressBoost, u.pointerActive != 0u);

      if (u.pointerActive != 0u && bMask > 0.001) {
        pdeForce = pdeForce + interference * bMask * 0.10 * strCurve * pressBoost;
      }
      overlayH = overlayH + interference * 0.34 * strCurve;
      overlaySlope = overlaySlope + gradInt * strCurve;
      overlayEnergy = overlayEnergy + (crest * 0.58 + ptrBoost) * strCurve;
      modeFlow = modeFlow + (gradInt * 2.4 + curlVec * (crest * (0.24 + turbParam * 0.44))) * strCurve;
      modeVort = modeVort + (interference * 0.55 + baseVort * 0.40) * crest;
    } else if (u.forceMode == 5u) {
      // W-06 CAUSTIC DRIFT: 4 recursively cross-warped refractive ridge scales (macro cathedral beams + meso web + micro intersections + fine sparkle glints)
      let cSpeed = t * 0.38 * waveSpeedParam;
      let scaleK = 6.2 / max(radius * 1.4, simMin * 0.14);
      let cCoord = base.homePos * scaleK + curlVec * (0.34 + turbParam * 0.58) + mn.grad * (0.14 * turbParam);
      let cm = evalMultiNoise(cCoord, cSpeed);

      let rMacro = 1.0 - clamp(abs(cm.scales.x + nMacro * 0.16) * 1.45, 0.0, 1.0);
      let rMeso  = 1.0 - clamp(abs(cm.scales.y + cm.scales.x * 0.24) * 1.65, 0.0, 1.0);
      let rMicro = 1.0 - clamp(abs(cm.scales.z - cm.scales.y * 0.22 + nMicro * 0.14) * 1.78, 0.0, 1.0);
      let rFine  = 1.0 - clamp(abs(cm.scales.w + cm.scales.z * 0.20) * 1.90, 0.0, 1.0);

      let sharpExp = mix(2.5, 5.2, hardness);
      let filMacro = pow(max(rMacro, 0.0001), sharpExp * 0.78);
      let filMeso  = pow(max(rMeso,  0.0001), sharpExp);
      let filMicro = pow(max(rMicro, 0.0001), sharpExp * 1.12);
      let filFine  = pow(max(rFine,  0.0001), sharpExp * 1.24);

      let lensWeb = filMacro * 0.42 + filMeso * 0.54 + filMicro * 0.34 + filFine * 0.18;
      let caustNodes = (filMacro * filMeso) * 0.55 + (filMeso * filMicro) * 0.65 + (filMicro * filFine) * 0.58;
      let filaments = clamp(lensWeb + caustNodes, 0.0, 1.42);

      let ptrFocus = select(0.0, bMask * select(0.55, 0.92, u.pointerDown != 0u), u.pointerActive != 0u);
      let cGrad = (cm.grad * 0.32 + cm.curl * 0.20 + curlVec * 0.16) * (0.42 + filaments * 0.95);

      overlayH = overlayH + (cm.val * 0.22 + filaments * 0.38) * (0.65 + ptrFocus * 0.55) * strCurve;
      overlaySlope = overlaySlope + cGrad * (0.72 + ptrFocus * 0.78) * strCurve;
      overlayEnergy = overlayEnergy + (filaments * 0.68 + ptrFocus * (0.24 + filaments * 0.48)) * strCurve;
      modeFlow = modeFlow + (cGrad * (2.6 + ptrFocus * 1.6) + (curlVec * 0.55 + cm.curl * 0.45) * ((0.22 + turbParam * 0.45) * (0.35 + filaments * 0.85 + ptrFocus * 0.4))) * strCurve;
      modeVort = modeVort + (cm.vort * 0.58 + baseVort * 0.42) * (0.4 + filaments * 0.6);

      if (u.pointerActive != 0u && bMask > 0.001) {
        let moveDrive = clamp(ptrSpeed / 360.0, 0.0, 1.45);
        pdeForce = pdeForce + (-moveDrive * 0.20 + filaments * 0.10) * bMask * strCurve;
      }
    } else if (u.forceMode == 6u) {
      // W-07 INCENSE PLUME: buoyant Navier-Stokes smoke + 4-scale rising smoke cascade (billow + whorl + wisps + fine grain)
      let sampleUv = clamp((base.homePos + prev.disp * 0.6) / simSize, vec2f(0.0), vec2f(1.0));
      let fSample = sampleFluidField(sampleUv);
      let fluidVelPx = fSample.xy * gridToPx;
      let fluidDye = fSample.z;
      let fluidCurl = fSample.w;

      if (fluidDye > 0.004 || length(fluidVelPx) > 1.2) {
        let smokeCoord = base.homePos * (8.2 / simMin) + vec2f(prev.disp.x * 0.02, prev.disp.y * 0.02 + t * 0.62 * waveSpeedParam);
        let sm = evalMultiNoise(smokeCoord, t * 0.36 * waveSpeedParam);

        let billow = clamp(0.58 + 0.42 * sm.scales.x, 0.0, 1.0);
        let whorl  = clamp(0.55 + 0.50 * sm.scales.y, 0.0, 1.0);
        let wispT  = pow(clamp(1.0 - abs(sm.scales.z) * 1.35, 0.0001, 1.0), 1.65);
        let grain  = clamp(0.52 + 0.48 * sm.scales.w, 0.0, 1.0);

        let smokeMod = 0.48 + 0.52 * clamp(billow * 0.42 + whorl * 0.32 + wispT * 0.24 + grain * 0.14, 0.0, 1.25);
        let smokeInt = clamp(fluidDye * smokeMod, 0.0, 1.48);
        let velMag = length(fluidVelPx);
        let velDir = fluidVelPx / max(velMag, 1.0);
        let velScale = clamp(velMag / 130.0, 0.0, 1.6);

        pdeForce = pdeForce + sm.val * smokeInt * 0.065 * strCurve;
        overlayH = overlayH + (smokeInt * 0.36 + (sm.scales.y * 0.12 + wispT * 0.14) * smokeInt) * strCurve;
        overlaySlope = overlaySlope + (velDir * velScale * 0.34 + (curlVec * 0.45 + sm.curl * 0.55) * smokeInt * 0.19) * strCurve;
        overlayEnergy = overlayEnergy + (smokeInt * 0.72 + abs(fluidCurl) * 0.04 * smokeInt + wispT * fluidDye * 0.14) * (0.65 + 0.35 * strCurve);
        modeFlow = modeFlow + (fluidVelPx / max(u.cellPx * 15.0, 28.0)) * (0.85 + 0.40 * strCurve) + (curlVec * 0.45 + sm.curl * 0.55) * (smokeInt * (0.28 + turbParam * 0.52));
        modeVort = modeVort + fluidCurl * 0.22 + (sm.vort * 0.62 + baseVort * 0.38) * smokeInt * 0.48;
      }
    } else if (u.forceMode == 7u) {
      // W-08 NAVIER: real 2D Incompressible Navier-Stokes velocity, vorticity confinement & sub-grid multi-scale curl
      let sampleUv = clamp((base.homePos + prev.disp * 0.65) / simSize, vec2f(0.0), vec2f(1.0));
      let fSample = sampleFluidField(sampleUv);
      let fluidVelPx = fSample.xy * gridToPx;
      let fluidSpeed = length(fluidVelPx);
      let fluidDye = fSample.z;
      let fluidCurl = fSample.w;

      if (fluidSpeed > 0.8 || fluidDye > 0.004 || abs(fluidCurl) > 0.05) {
        let velDir = fluidVelPx / max(fluidSpeed, 1.0);
        let speedNorm = clamp(fluidSpeed / 140.0, 0.0, 1.85);
        let curlSheen = clamp(abs(fluidCurl) * 0.12, 0.0, 1.0);
        let massMul = 0.82 + 0.18 * invMass;
        let navActive = smoothstep(0.05, 0.75, speedNorm + fluidDye);

        pdeForce = pdeForce + clamp(fluidCurl * 0.025, -0.18, 0.18) * strCurve;
        overlayH = overlayH + (fluidDye * 0.36 + fluidCurl * 0.045) * (0.65 + 0.35 * strCurve);
        overlaySlope = overlaySlope + (velDir * speedNorm * 0.46 + vec2f(-velDir.y, velDir.x) * clamp(fluidCurl * 0.06, -0.45, 0.45));
        overlayEnergy = overlayEnergy + clamp(fluidDye * 0.64 + speedNorm * 0.42 + curlSheen * 0.34, 0.0, 1.38);
        modeFlow = modeFlow + ((fluidVelPx / max(u.cellPx * 13.5, 24.0)) * (0.90 + 0.45 * strCurve) + subCurl * (navActive * turbParam * 0.42 * strCurve)) * massMul;
        modeVort = modeVort + fluidCurl * 0.26 + baseVort * navActive * turbParam * 0.34;
      }
    } else if (u.forceMode == 8u) {
      // W-09 AURORA VEIL: 4 anisotropic cross-warped curtain scales (macro sheet + meso ribbons + micro ion striations + fine shimmer)
      let cosA = 0.96;
      let sinA = 0.28;
      let rx = base.homePos.x * cosA + base.homePos.y * sinA;
      let ry = -base.homePos.x * sinA + base.homePos.y * cosA;
      let curtainDir = vec2f(sinA, -cosA);
      let crossDir = vec2f(cosA, sinA);

      let aTime = t * 0.38 * waveSpeedParam;
      let aurCoord = vec2f(
        rx * (5.6 / max(radius * 2.2, simMin * 0.24)),
        ry * (2.1 / simMin)
      ) + vec2f(nMacro * 0.38 + nMeso * 0.18, nMacro * 0.14) * (0.65 + turbParam * 0.75);
      let am = evalMultiNoise(aurCoord + vec2f(-aTime * 0.32, aTime * 0.21), aTime);

      let rSheet   = 1.0 - clamp(abs(am.scales.x) * 1.38, 0.0, 1.0);
      let rRibbon  = 1.0 - clamp(abs(am.scales.y + am.scales.x * 0.28) * 1.58, 0.0, 1.0);
      let rStria   = 1.0 - clamp(abs(am.scales.z + nMicro * 0.24) * 1.72, 0.0, 1.0);
      let rShimmer = 1.0 - clamp(abs(am.scales.w - nFine * 0.26) * 1.85, 0.0, 1.0);

      let ribbonExp = mix(2.1, 4.6, hardness);
      let foldSheet   = pow(max(rSheet,   0.0001), ribbonExp * 0.72);
      let foldRibbon  = pow(max(rRibbon,  0.0001), ribbonExp);
      let foldStria   = pow(max(rStria,   0.0001), ribbonExp * 1.08 + 0.3);
      let foldShimmer = pow(max(rShimmer, 0.0001), ribbonExp * 1.18 + 0.5);

      let normY = clamp(base.homePos.y / simSize.y, 0.0, 1.0);
      let veilPhase = clamp(normY * PI + am.scales.x * 0.32 + am.scales.y * 0.16, 0.01, PI - 0.01);
      let veilEnv = 0.26 + 0.74 * pow(max(sin(veilPhase), 0.0001), 0.9);
      let ptrPart = select(0.0, bMask * pressBoost, u.pointerActive != 0u);
      let curtainStack = foldSheet * 0.38 + foldRibbon * 0.52 +
                         foldStria * (0.28 + 0.38 * foldRibbon) +
                         foldShimmer * (0.14 + 0.32 * foldStria);
      let ribbon = clamp(curtainStack * veilEnv + ptrPart * 0.32, 0.0, 1.45);

      if (u.pointerActive != 0u && bMask > 0.001) {
        pdeForce = pdeForce + am.val * bMask * 0.11 * strCurve * pressBoost;
      }
      overlayH = overlayH + (am.val * 0.28 + ribbon * 0.24) * strCurve;
      overlaySlope = overlaySlope + (crossDir * (am.grad.x * 0.24) + curtainDir * (ribbon * 0.26 + am.grad.y * 0.08)) * strCurve;
      overlayEnergy = overlayEnergy + ribbon * 0.68 * strCurve;
      modeFlow = modeFlow + (curtainDir * (ribbon * 0.95) + crossDir * (am.grad.x * 0.48) + (curlVec * 0.6 + am.curl * 0.4) * ((0.32 + turbParam * 0.56) * ribbon)) * strCurve;
      modeVort = modeVort + (am.vort * 0.68 + baseVort * 0.32) * veilEnv;
    } else if (u.forceMode == 9u) {
      // W-10 RAIN DROPS: 4 Golden-Angle rotated irrational-scale droplet layers (1.39x, 1.00x, 0.69x, 0.43x) + stacked multi-scale patter
      let rainTime = t * waveSpeedParam;
      let tilePx = max(radius * 1.25, u.cellPx * 11.0);

      // Rotated at 23°, 109°, 167°, 241° with irrational scales 1.0x, 0.69x, 1.39x, 0.43x -> zero repeating lattice!
      let r1 = evalRainLayer(base.homePos, tilePx, 0.9205049, 0.3907311, vec2f(0.13, 0.29), rainTime, mn.scales, turbParam, hardness, shape);
      let r2 = evalRainLayer(base.homePos, tilePx * 0.69, -0.3255682, 0.9455186, vec2f(4.71, 2.37), rainTime * 1.23 + 3.1, mn.scales, turbParam, hardness, shape);
      let r3 = evalRainLayer(base.homePos, tilePx * 1.39, -0.9743701, 0.2249511, vec2f(-3.19, 6.41), rainTime * 0.81 + 7.9, mn.scales, turbParam, hardness, shape);
      let r4 = evalRainLayer(base.homePos, max(tilePx * 0.43, u.cellPx * 5.2), -0.4848096, -0.8746197, vec2f(8.53, -4.91), rainTime * 1.61 + 11.7, mn.scales, turbParam, hardness, shape);

      let ptrFocus = select(0.0, bMask * pressBoost, u.pointerActive != 0u);
      let rainGain = (0.56 + ptrFocus * 0.84) * strCurve;

      let rainWave = (r1.x + r2.x * 0.74 + r3.x * 0.86 + r4.x * 0.54) * rainGain;
      let rainEnv = (r1.y + r2.y * 0.74 + r3.y * 0.86 + r4.y * 0.54) * rainGain;
      let rainNorm = (r1.zw + r2.zw * 0.74 + r3.zw * 0.86 + r4.zw * 0.54) * rainGain;

      if (rainEnv > 0.002) {
        pdeForce = pdeForce + rainWave * 0.11 * strCurve;
        overlayH = overlayH + rainWave * 0.38;
        overlaySlope = overlaySlope + rainNorm * 0.42;
        overlayEnergy = overlayEnergy + rainEnv * 0.68;
        modeFlow = modeFlow + (rainNorm * 1.18 + vec2f(0.0, 0.22 * rainEnv) + curlVec * (rainEnv * (0.24 + turbParam * 0.46)));
        modeVort = modeVort + (rainWave * 0.50 + baseVort * 0.42) * rainEnv;
      }

      if (u.pointerActive != 0u && bMask > 0.001) {
        let pMeso  = sin(t * 4.3 * waveSpeedParam + nMeso * 4.2 + nMacro * 1.9) * 0.44;
        let pMicro = sin(t * 7.9 * waveSpeedParam + nMicro * 5.1 - nMeso * 2.3) * 0.36;
        let pFine  = sin(t * 13.7 * waveSpeedParam + nFine * 6.4 + nMicro * 2.7) * 0.20;
        let patter = (pMeso + pMicro + pFine) * bMask;
        pdeForce = pdeForce + patter * 0.12 * strCurve * pressBoost;
        overlayEnergy = overlayEnergy + bMask * 0.18 * pressBoost * strCurve;
      }
    } else if (u.forceMode == 10u) {
      // W-11 INK BLOOM: live Navier-Stokes diffusion + 4-scale capillary cascade (blotch + tendrils + micro fingers + paper-tooth grain)
      let sampleUv = clamp((base.homePos + prev.disp * 0.6) / simSize, vec2f(0.0), vec2f(1.0));
      let fSample = sampleFluidField(sampleUv);
      let fluidVelPx = fSample.xy * gridToPx;
      let fluidDye = fSample.z;
      let fluidCurl = fSample.w;

      if (fluidDye > 0.004 || length(fluidVelPx) > 1.0) {
        let inkP = base.homePos * (8.5 / simMin) + prev.disp * (0.025 / max(u.cellPx, 1.0));
        let im = evalMultiNoise(inkP, t * 0.30 * waveSpeedParam);

        let blotchEnv   = clamp(0.56 + 0.44 * im.scales.x, 0.0, 1.0);
        let mesoTendril = pow(clamp(0.54 + 0.54 * im.scales.y, 0.0001, 1.0), mix(1.25, 2.2, hardness));
        let microFinger = pow(clamp(0.52 + 0.56 * im.scales.z, 0.0001, 1.0), mix(1.45, 2.6, hardness));
        let paperGrain  = clamp(0.50 + 0.50 * (im.scales.w * 0.7 + nFine * 0.3), 0.0, 1.0);

        let capillary = blotchEnv * (0.42 + 0.42 * mesoTendril + 0.24 * microFinger) * (0.82 + 0.36 * paperGrain);
        let massMul = 0.78 + 0.22 * invMass;
        let bloomInt = clamp(fluidDye * (0.48 + 0.74 * capillary), 0.0, 1.45);
        let velMag = length(fluidVelPx);
        let velDir = fluidVelPx / max(velMag, 1.0);
        let fr = (fluidDye - (0.34 + im.scales.y * 0.07 + im.scales.z * 0.04)) * 4.4;
        let frontRidge = exp(-(fr * fr)) * smoothstep(0.02, 0.25, fluidDye) * (0.72 + 0.52 * microFinger);

        pdeForce = pdeForce + (frontRidge * 0.12 + im.val * bloomInt * 0.06) * strCurve;
        overlayH = overlayH + (im.val * bloomInt * 0.30 + frontRidge * 0.26) * strCurve;
        overlaySlope = overlaySlope + (velDir * clamp(velMag / 135.0, 0.0, 1.4) * 0.36 + im.grad * bloomInt * 0.18);
        overlayEnergy = overlayEnergy + (bloomInt * 0.62 + frontRidge * 0.38) * (0.65 + 0.35 * strCurve);
        modeFlow = modeFlow + ((fluidVelPx / max(u.cellPx * 15.0, 28.0)) * (0.85 + 0.40 * strCurve) + (curlVec * 0.55 + im.curl * 0.45) * ((0.38 + turbParam * 0.65) * bloomInt)) * massMul;
        modeVort = modeVort + (fluidCurl * 0.20 + im.vort * bloomInt * 0.78);
      }
    } else if (u.forceMode == 12u) {
      // W-13 MAGNETIC: soft-core dipole repel / gravity-well attract + 4-scale ferrofluid ridges & micro-spikes + multi-scale curl
      if (u.pointerActive != 0u || u.ambientMotion != 0u) {
        let ridgeMacro = 1.0 - clamp(abs(nMacro) * 1.35, 0.0, 1.0);
        let ridgeMeso  = 1.0 - clamp(abs(nMeso + nMacro * 0.25) * 1.55, 0.0, 1.0);
        let spikeMicro = pow(max(1.0 - clamp(abs(nMicro - nMeso * 0.22) * 1.72, 0.0, 1.0), 0.0001), mix(1.6, 3.0, hardness));
        let spikeFine  = pow(max(1.0 - clamp(abs(nFine + nMicro * 0.20) * 1.85, 0.0, 1.0), 0.0001), mix(1.8, 3.4, hardness));
        let ferroRidge = ridgeMacro * 0.34 + ridgeMeso * 0.34 + spikeMicro * 0.22 + spikeFine * 0.16;
        let ferroStriation = 0.68 + 0.56 * ferroRidge + (nMacro * 0.10 + nFine * 0.08);

        if (u.pointerActive != 0u) {
          let magR = radius * 1.55;
          let dMag = max(0.0, brushDist(delta, magR, shape, hardness) + brushWarp * turbParam * 0.22);
          let magMask = brushMask(dMag, hardness);
          let magEnv = mix(exp(-dMag * dMag * 1.55), magMask, 0.55);
          if (magMask > 0.002 || magEnv > 0.004) {
            let moveDrive = clamp(ptrSpeed / 320.0, 0.0, 1.8);
            let massMul = 0.74 + 0.26 * invMass;
            let curlField = (curlVec * (0.44 + turbParam * 0.82) + subCurl * (turbParam * 0.28)) * magEnv;
            if (u.pointerDown != 0u) {
              let well = (dMag / (0.28 + dMag * dMag)) * exp(-dMag * dMag * 0.78) * (0.45 + 0.55 * magMask);
              let fieldForce = (-bNorm * (well * 2.15 * ferroStriation) + curlField * 1.1) * massMul;
              pdeForce = pdeForce - well * 0.14 * strCurve * pressBoost;
              overlayH = overlayH - well * 0.34 * strCurve;
              overlaySlope = overlaySlope + (-bNorm * (well * 0.42) + mn.grad * (ferroRidge * well * 0.14)) * strCurve;
              overlayEnergy = overlayEnergy + (well * (0.62 + 0.20 * ferroRidge) + magMask * 0.22) * strCurve * pressBoost;
              modeFlow = modeFlow + fieldForce * strCurve * pressBoost;
              modeVort = modeVort + baseVort * (well + magEnv * 0.45) * 1.05;
            } else {
              let coreSoft = smoothstep(0.0, 0.26, dMag);
              let repelMag = (0.35 + 0.65 * coreSoft) * magEnv * ferroStriation;
              let fieldForce = (bNorm * (repelMag * 1.82) + strokeDir * (0.40 * moveDrive * magMask) + curlField) * massMul;
              pdeForce = pdeForce + repelMag * 0.13 * strCurve;
              overlayH = overlayH + repelMag * 0.32 * strCurve;
              overlaySlope = overlaySlope + (bNorm * (repelMag * 0.38) + mn.grad * (ferroRidge * magEnv * 0.12)) * strCurve;
              overlayEnergy = overlayEnergy + (repelMag * 0.56 + ferroRidge * magEnv * 0.16 + magMask * 0.20 * moveDrive) * strCurve;
              modeFlow = modeFlow + fieldForce * strCurve;
              modeVort = modeVort + baseVort * repelMag * 0.90;
            }
            nextWake = clamp(nextWake + magEnv * dt60 * 0.10 * strCurve, 0.0, 1.0);
          }
        } else {
          let polePos = simSize * vec2f(0.5 + 0.16 * driftNoise(t * waveSpeedParam, 2.3), 0.48 + 0.12 * driftNoise(t * waveSpeedParam, 6.7));
          let pDelta = base.homePos - polePos;
          let pR = max(radius * 1.45, simMin * 0.16);
          let dP = max(0.0, brushDist(pDelta, pR, shape, hardness) + brushWarp * turbParam * 0.22);
          let pEnv = brushMask(dP, hardness);
          if (pEnv > 0.005) {
            let pNorm = brushNormal(pDelta, pR, shape);
            let polarity = driftNoise(t * waveSpeedParam * 1.35, 14.9);
            let pMag = smoothstep(0.0, 0.30, dP) * pEnv * 0.72 * ferroStriation;
            overlayH = overlayH + polarity * pMag * 0.20 * strCurve;
            overlaySlope = overlaySlope + (pNorm * (polarity * pMag * 0.24) + mn.grad * (ferroRidge * pEnv * 0.10)) * strCurve;
            overlayEnergy = overlayEnergy + pEnv * (0.30 + 0.14 * ferroRidge) * strCurve;
            let ambCurl = curlVec * (0.32 + turbParam * 0.52) + subCurl * (turbParam * 0.20);
            modeFlow = modeFlow + (pNorm * (polarity * pMag * 1.15) + ambCurl * pEnv) * strCurve * (0.80 + 0.20 * invMass);
            modeVort = modeVort + baseVort * pEnv * 0.72;
          }
        }
      }
    } else if (u.forceMode == 13u) {
      // W-14 VORTEX: 4 differentially sheared marbling scales (macro fold + meso ribbons + micro filaments + fine grain)
      let spinSign = select(1.0, -1.0, u.pointerDown != 0u);
      let vBoost = select(1.0, 1.48, u.pointerDown != 0u);

      if (u.pointerActive != 0u) {
        let vortexR = radius * 1.85;
        let dV = max(0.0, brushDist(delta, vortexR, shape, hardness) + brushWarp * turbParam * 0.20);
        let vMask = brushMask(dV, hardness);
        let orbital = (dV / (0.26 + dV * dV)) * exp(-dV * dV * mix(0.95, 0.65, hardness)) * (0.45 + 0.55 * vMask);
        let vEnv = mix(exp(-dV * dV * 1.05), vMask, 0.50);
        if (vEnv > 0.004) {
          let tDir = vec2f(-bNorm.y, bNorm.x) * spinSign;
          let centripetal = -bNorm * (smoothstep(0.16, 0.95, dV) * vEnv * 0.45);

          let baseShear = spinSign * orbital * (3.0 + 2.2 * turbParam) - t * 0.48 * waveSpeedParam;
          let relScaled = delta / max(vortexR * 0.42, 18.0);
          let marb = evalShearedMarbling(relScaled, baseShear, t * 0.28 * waveSpeedParam, hardness);
          let filVal = marb.x;
          let strata = marb.y * vEnv;
          let massMul = 0.76 + 0.24 * invMass;

          pdeForce = pdeForce + filVal * orbital * 0.12 * strCurve * vBoost;
          overlayH = overlayH + (filVal * 0.28 + strata * 0.28) * vEnv * strCurve * vBoost;
          overlaySlope = overlaySlope + (tDir * (orbital * 0.46 + strata * 0.22) - bNorm * (vEnv * 0.15)) * strCurve * vBoost;
          overlayEnergy = overlayEnergy + (orbital * 0.44 + strata * 0.58) * strCurve * vBoost;
          nextWake = clamp(nextWake + orbital * dt60 * 0.14 * strCurve * vBoost, 0.0, 1.0);

          let vCurl = curlVec * (0.50 + turbParam * 0.88) + subCurl * (turbParam * 0.26);
          modeFlow = modeFlow + (tDir * (orbital * 2.25 * (0.75 + 0.45 * strata)) + centripetal + vCurl * vEnv) * strCurve * vBoost * massMul;
          modeVort = modeVort + spinSign * (orbital * 2.20 + filVal * vEnv * 0.72) * vBoost;
        }
      } else if (u.ambientMotion != 0u) {
        let cPos = simSize * vec2f(0.5 + 0.10 * driftNoise(t * waveSpeedParam, 4.1), 0.48 + 0.08 * driftNoise(t * waveSpeedParam, 8.3));
        let dv = base.homePos - cPos;
        let vR = max(radius * 1.70, simMin * 0.20);
        let dV = max(0.0, brushDist(dv, vR, shape, hardness) + brushWarp * turbParam * 0.20);
        let orbital = (dV / (0.28 + dV * dV)) * exp(-dV * dV * 0.85);
        let vEnv = exp(-dV * dV * 1.02);
        if (vEnv > 0.004) {
          let nV = brushNormal(dv, vR, shape);
          let tDir = vec2f(-nV.y, nV.x);
          let baseShear = orbital * (2.6 + 1.6 * turbParam) - t * 0.40 * waveSpeedParam;
          let relScaled = dv / max(vR * 0.44, 18.0);
          let marb = evalShearedMarbling(relScaled, baseShear, t * 0.22 * waveSpeedParam, hardness);
          let filVal = marb.x;
          let strata = marb.y * vEnv;

          overlayH = overlayH + (filVal * 0.22 + strata * 0.20) * strCurve;
          overlaySlope = overlaySlope + tDir * (orbital * 0.34 * strCurve);
          overlayEnergy = overlayEnergy + (orbital * 0.38 + strata * 0.42) * strCurve;
          let vCurl = curlVec * (0.38 + turbParam * 0.64) + subCurl * (turbParam * 0.20);
          modeFlow = modeFlow + (tDir * (orbital * 1.65) - nV * (vEnv * 0.24) + vCurl * vEnv) * strCurve * (0.80 + 0.20 * invMass);
          modeVort = modeVort + (orbital * 1.75 + filVal * vEnv * 0.48);
        }
      }
    } else if (u.forceMode == 14u) {
      // W-15 SHOCKWAVE: refined optical pressure dimple + multi-scale turbulent wake augmenting dispersion ring buffer
      if (u.pointerActive != 0u && bMask > 0.002) {
        let moveDrive = clamp(ptrSpeed / 260.0, 0.0, 1.85);
        let massMul = 0.78 + 0.22 * invMass;
        let dimple = bMask * (0.28 + 0.62 * moveDrive) * pressBoost;
        let shockWarp = (nMacro * 0.40 + nMeso * 0.32 + nMicro * 0.20 + nFine * 0.08) * turbParam * 2.2;
        let microRing = sin(dBrush * 3.8 - t * 4.5 * waveSpeedParam + shockWarp) * bMask * (0.25 + 0.75 * moveDrive);
        pdeForce = pdeForce + microRing * 0.18 * strCurve * pressBoost;
        overlayH = overlayH + microRing * 0.26 * strCurve * pressBoost;
        overlaySlope = overlaySlope + (bNorm * dimple * 0.36 + strokeDir * (moveDrive * bMask * 0.20)) * strCurve;
        overlayEnergy = overlayEnergy + dimple * 0.56 * strCurve;
        let shockPtrCurl = curlVec * (0.34 + turbParam * 0.58) + subCurl * (turbParam * 0.24);
        modeFlow = modeFlow + (bNorm * (microRing * 0.65 + dimple * 0.52) + shockPtrCurl * bMask) * strCurve * pressBoost * massMul;
        modeVort = modeVort + baseVort * dimple * 0.72;
        blastScaleBoost = max(blastScaleBoost, dimple * 0.10);
      }
    }

    // Gentle 4-scale stacked ocean swell when ambientMotion is enabled in Water Ripple & Radial Tide
    if (u.ambientMotion != 0u && base.inImage != 0u && (u.forceMode == 0u || u.forceMode == 1u)) {
      let ambH = (nMacro * 0.52 + nMeso * 0.30 + nMicro * 0.13 + nFine * 0.05) * 0.060;
      overlayH = overlayH + ambH;
      overlaySlope = overlaySlope + mn.grad * 0.024;
    }
  }

  // -------------------------------------------------------------------------
  // 5. Symplectic 2D Wave Equation Integration
  // -------------------------------------------------------------------------
  let safeForce = clamp(pdeForce, -0.55, 0.55);
  let restore = 0.008;
  var nextVel = (prev.vel + (c2 * lap - restore * hC + safeForce) * dt60) * velDamp;
  var nextH = (hC + nextVel * dt60) * hDamp;

  nextVel = clamp(nextVel, -1.8, 1.8);
  nextH = clamp(nextH, -1.25, 1.25);

  var combinedSlope = pdeSlope * 1.45 + overlaySlope;
  var visH = clamp(nextH + overlayH, -1.25, 1.25);

  let pdeSlopeMag = length(pdeSlope);
  let pdeEnergy = max(0.0, nextH) * 0.78 + pdeSlopeMag * 1.32 + abs(nextVel) * 0.58;
  let targetEnergy = clamp(pdeEnergy + overlayEnergy + nextWake * 0.68, 0.0, 1.45);

  let riseRate = 1.0 - pow(0.62, dt60);
  let fallRate = 1.0 - pow(0.87, dt60);
  let eBlend = select(fallRate, riseRate, targetEnergy > prev.energy);
  var nextEnergy = clamp(mix(prev.energy, targetEnergy, eBlend), 0.0, 1.45);

  let safeSlope = clamp(combinedSlope, vec2f(-1.35), vec2f(1.35));

  // -------------------------------------------------------------------------
  // 6. Bounded Fluid & Kinetic Displacement + Organic Curl Micro-Tilt
  // -------------------------------------------------------------------------
  let baseMaxDispPx = u.cellPx * (0.45 + dispParam * 5.8);
  let kineticScale = select(
    select(1.0, 1.35, u.forceMode == 7u),
    select(
      1.45,
      select(1.55, 1.65, u.forceMode == 14u),
      u.forceMode >= 13u
    ),
    u.forceMode >= 12u
  );
  let maxDispPx = baseMaxDispPx * kineticScale;

  let flowAct = smoothstep(0.016, 0.28, nextEnergy + nextWake * 0.45 + abs(visH) * 0.30);
  let massDisp = 0.86 + 0.14 * invMass;

  let slopePush = safeSlope * u.cellPx * (0.12 + dispEase * 4.15) * massDisp;
  let curlPush = curlVec * u.cellPx * (0.05 + dispEase * 3.45) * (0.14 + turbParam * 0.92) * flowAct * massDisp;
  let modePush = modeFlow * u.cellPx * (0.12 + dispEase * 4.15) * select(1.0, 1.28, u.forceMode >= 12u || u.forceMode == 7u);

  let rawTargetDisp = select(slopePush + curlPush + modePush, vec2f(0.0, 0.0), reformActive);
  let rawDispLen = length(rawTargetDisp);
  let softTargetDisp = select(
    vec2f(0.0, 0.0),
    rawTargetDisp * (maxDispPx * tanh(rawDispLen / max(maxDispPx, 0.001)) / max(rawDispLen, 0.0001)),
    rawDispLen > 0.0001
  );

  let massRate = clamp(invMass, 0.78, 1.28);
  let chaseRate = clamp((1.0 - pow(mix(0.68, 0.82, fluidT), dt60)) * (0.84 + 0.16 * massRate), 0.0, 1.0);
  let returnRate = clamp((1.0 - pow(mix(0.84, 0.945, fluidT), dt60)) * (0.84 + 0.16 * massRate), 0.0, 1.0);
  let dispBlend = select(returnRate, chaseRate, rawDispLen > length(prev.disp));
  var nextDisp = mix(prev.disp, softTargetDisp, dispBlend);

  let rotLimit = select(
    select(0.24, 0.34, u.forceMode == 7u),
    select(0.28, 0.55, u.forceMode == 13u),
    u.forceMode == 12u || u.forceMode == 13u
  );
  let combinedVort = baseVort * (0.28 + 0.72 * turbParam) + modeVort * (0.55 + 0.45 * turbParam) + nFine * turbParam * 0.14;
  let targetVort = select(combinedVort * flowAct, 0.0, reformActive);
  var nextVort = mix(prev.vorticity, targetVort, min(1.0, dt60 * 0.22));
  let rotSens = select(0.32, 0.52, u.forceMode == 13u);
  let rawRot = nextVort * (0.18 + dispParam * 0.82) * min(nextEnergy, 1.2) * rotSens * massDisp;
  let targetRot = rotLimit * tanh(rawRot / max(rotLimit, 0.001));
  var nextRot = clamp(mix(prev.rot, targetRot, min(1.0, dt60 * 0.24)), -rotLimit, rotLimit);

  if (reformActive) {
    let calmH = pow(0.74, dt60);
    let calmV = pow(0.66, dt60);
    let calmDisp = pow(0.66, dt60);
    nextH = nextH * calmH;
    nextVel = nextVel * calmV;
    visH = visH * calmH;
    combinedSlope = combinedSlope * calmH;
    nextEnergy = prev.energy * calmH;
    nextWake = nextWake * calmH;
    nextDisp = nextDisp * calmDisp;
    nextRot = nextRot * calmH;
    nextVort = nextVort * calmH;
  }

  let finalSlope = clamp(combinedSlope, vec2f(-1.35), vec2f(1.35));
  let finalDispLen = length(nextDisp);
  if (finalDispLen > maxDispPx) {
    nextDisp = nextDisp * (maxDispPx / finalDispLen);
  }

  let maxScaleCap = select(1.08, 1.22, u.forceMode == 14u);
  let targetScale = 1.0 + clamp(visH, -0.35, 0.5) * 0.13 + select(0.0, blastScaleBoost, !reformActive);
  let prevScale = select(prev.scale, 1.0, prev.scale < 0.5);
  var nextScale = clamp(mix(prevScale, targetScale, min(1.0, dt60 * 0.25)), 0.94, maxScaleCap);

  if (
    abs(nextH) < 0.0005 &&
    abs(nextVel) < 0.0005 &&
    abs(visH) < 0.0005 &&
    nextEnergy < 0.002 &&
    nextWake < 0.002 &&
    length(finalSlope) < 0.001 &&
    length(nextDisp) < 0.015 &&
    abs(nextRot) < 0.001
  ) {
    nextStates[idx] = CellState(
      0.0,
      0.0,
      vec2f(0.0, 0.0),
      0.0,
      1.0,
      0.0,
      0.0,
      vec2f(0.0, 0.0),
      0.0,
      0.0
    );
    return;
  }

  nextStates[idx] = CellState(
    nextH,
    nextVel,
    finalSlope,
    nextEnergy,
    nextScale,
    visH,
    nextWake,
    nextDisp,
    nextRot,
    nextVort
  );
}
