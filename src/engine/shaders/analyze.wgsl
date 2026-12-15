// CHRIST IS ASCii — Analyze Compute Pass (WGSL)
// Samples source texture with contain aspect framing, computes 3x3 Sobel edges,
// and performs spatially-locked dithering across all 5 dither modes.

struct AnalyzeUniforms {
  // Row 0 (bytes 0..15)
  gridCols: u32,
  gridRows: u32,
  cellCount: u32,
  ditherMode: u32, // 0=bayer4, 1=bayer8, 2=blue-noise, 3=halftone, 4=quantized

  // Row 1 (bytes 16..31)
  simSize: vec2f,
  gridOrigin: vec2f,

  // Row 2 (bytes 32..47)
  imgRectMin: vec2f,
  imgRectSize: vec2f,

  // Row 3 (bytes 48..63)
  cellPx: f32,
  contrast: f32,
  brightness: f32,
  invertFlag: u32,

  // Row 4 (bytes 64..79): per-image adaptive auto-levels bounds
  blackFloor: f32,
  whiteCeil: f32,
  _pad0: f32,
  _pad1: f32,
};

struct CellBase {
  homePos: vec2f,      // offset 0, size 8
  baseLuma: f32,       // offset 8, size 4
  ditheredLevel: u32,  // offset 12, size 4 (0u..15u)
  edgeMag: f32,        // offset 16, size 4
  edgeDirIdx: u32,     // offset 20, size 4 (0=|, 1=-, 2=/, 3=\)
  packedRgb: u32,      // offset 24, size 4 (r8 | g8<<8 | b8<<16 | depth8<<24)
  inImage: u32,        // offset 28, size 4 (0u or 1u)
};

@group(0) @binding(0) var<uniform> u: AnalyzeUniforms;
@group(0) @binding(1) var srcTex: texture_2d<f32>;
@group(0) @binding(2) var srcSampler: sampler;
@group(0) @binding(3) var<storage, read_write> cellBases: array<CellBase>;
@group(0) @binding(4) var depthTex: texture_2d<f32>;

var<private> BAYER4: array<f32, 16> = array<f32, 16>(
   0.0,  8.0,  2.0, 10.0,
  12.0,  4.0, 14.0,  6.0,
   3.0, 11.0,  1.0,  9.0,
  15.0,  7.0, 13.0,  5.0
);

var<private> BAYER8: array<f32, 64> = array<f32, 64>(
   0.0, 32.0,  8.0, 40.0,  2.0, 34.0, 10.0, 42.0,
  48.0, 16.0, 56.0, 24.0, 50.0, 18.0, 58.0, 26.0,
  12.0, 44.0,  4.0, 36.0, 14.0, 46.0,  6.0, 38.0,
  60.0, 28.0, 52.0, 20.0, 62.0, 30.0, 54.0, 22.0,
   3.0, 35.0, 11.0, 43.0,  1.0, 33.0,  9.0, 41.0,
  51.0, 19.0, 59.0, 27.0, 49.0, 17.0, 57.0, 25.0,
  15.0, 47.0,  7.0, 39.0, 13.0, 45.0,  5.0, 37.0,
  63.0, 31.0, 55.0, 23.0, 61.0, 29.0, 53.0, 21.0
);

const PI: f32 = 3.14159265359;

fn ditherHash22(p: vec2f) -> vec2f {
  var p3 = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973));
  p3 = p3 + vec3f(dot(p3, vec3f(p3.y, p3.z, p3.x) + vec3f(33.33)));
  return fract((vec2f(p3.x, p3.x) + vec2f(p3.y, p3.z)) * vec2f(p3.z, p3.y)) * 2.0 - vec2f(1.0);
}

fn ditherGnoise2D(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u2 = f * f;
  let w = u2 * f * (f * (f * 6.0 - 15.0) + 10.0);
  let n00 = dot(ditherHash22(i), f);
  let n10 = dot(ditherHash22(i + vec2f(1.0, 0.0)), f - vec2f(1.0, 0.0));
  let n01 = dot(ditherHash22(i + vec2f(0.0, 1.0)), f - vec2f(0.0, 1.0));
  let n11 = dot(ditherHash22(i + vec2f(1.0, 1.0)), f - vec2f(1.0, 1.0));
  return mix(mix(n00, n10, w.x), mix(n01, n11, w.x), w.y) * 1.35;
}

// 4-scale Golden-Angle phase-decorrelated IGN blue noise:
// Breaks IGN's macro/meso diagonal lattice via smooth cross-warped circle rotations (37°, 113°, 197°, 263°)
// while preserving exact Uniform[0,1) marginal distribution, crisp pixel-scale blue-noise stipple, and zero wrap seams.
fn evalBlueNoiseMultiScale(col: u32, row: u32) -> f32 {
  let p = vec2f(f32(col), f32(row));
  let ign0 = fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));

  let p0 = p / 31.0;
  let n0 = ditherGnoise2D(vec2f(p0.x * 0.7986355 - p0.y * 0.6018150 + 3.17, p0.x * 0.6018150 + p0.y * 0.7986355 - 5.41));

  let p1 = p / 12.7 + vec2f(n0 * 0.52, -n0 * 0.41);
  let n1 = ditherGnoise2D(vec2f(-p1.x * 0.3907311 - p1.y * 0.9205049 + 17.31, p1.x * 0.9205049 - p1.y * 0.3907311 + 9.17));

  let p2 = p / 5.3 + vec2f(n1 * 0.36, n0 * 0.28);
  let n2 = ditherGnoise2D(vec2f(-p2.x * 0.9563048 + p2.y * 0.2923717 - 11.43, -p2.x * 0.2923717 - p2.y * 0.9563048 + 27.61));

  let p3 = p / 2.9 + vec2f(n2 * 0.24, -n1 * 0.22);
  let n3 = ditherGnoise2D(vec2f(-p3.x * 0.1218693 + p3.y * 0.9925462 + 31.17, -p3.x * 0.9925462 - p3.y * 0.1218693 - 19.83));

  return fract(ign0 + n0 * 1.24 + n1 * 0.64 + n2 * 0.24 + n3 * 0.07);
}

fn applyToneCurve(rawLuma: f32) -> f32 {
  // Adaptive per-image photographic black/white normalization so museum-glare dark backdrops
  // drop cleanly to spotless obsidian while compressed Baroque highlights span the full ramp.
  let span = max(u.whiteCeil - u.blackFloor, 0.22);
  let normLuma = clamp((rawLuma - u.blackFloor) / span, 0.0, 1.0);

  if (u.invertFlag != 0u) {
    // Positive lithograph curve (e.g. SEKIGUCHI // CHALK): rich deep shadows, sculpted facial
    // midtones/highlights without washout, and spotless white chalk paper on pure white margins
    let whiteGate = smoothstep(0.012, 0.042, 1.0 - normLuma);
    let invRaw = pow(max(1.0 - normLuma, 0.0001), 0.78);
    let litho = clamp((invRaw - 0.5) * u.contrast + 0.5 - u.brightness * 0.45, 0.0, 1.0);
    return litho * whiteGate;
  }

  // Photographic shadow-lifting perceptual curve for dark themes:
  // Preserves spotless obsidian voids (smoothstep 0.008..0.032), lifts shadow & midtone
  // chiaroscuro detail smoothly via pow(normLuma, 0.64), and applies a C1-smooth filmic
  // highlight shoulder above 0.72 so faces, gold halos, and marble retain crisp modeling.
  let blackGate = smoothstep(0.008, 0.032, normLuma);
  let lifted = pow(max(normLuma, 0.0001), 0.64);
  let linear = (lifted - 0.5) * u.contrast + 0.5 + u.brightness;
  let softHi = select(linear, 0.72 + 0.28 * tanh((linear - 0.72) / 0.34), linear > 0.72);
  return clamp(softHi, 0.0, 1.0) * blackGate;
}

fn sampleLumaAdjusted(uv: vec2f) -> f32 {
  let clampedUv = clamp(uv, vec2f(0.001, 0.001), vec2f(0.999, 0.999));
  let s = textureSampleLevel(srcTex, srcSampler, clampedUv, 0.0);
  // Premultiply by alpha so transparent source margins read as void
  let rgb = s.rgb * s.a;
  let raw = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  return applyToneCurve(raw);
}

fn quantizeDitherLevel(luma: f32, col: u32, row: u32, mode: u32) -> u32 {
  if (luma < 0.018) {
    return 0u;
  }

  if (mode == 0u) {
    // BAYER 4x4: Bold retro 2-bit matrix across 2 intervals (3 levels: 0, 7, 15)
    let idx = ((row & 3u) << 2u) | (col & 3u);
    let bayer4 = (BAYER4[idx] + 0.5) / 16.0;
    let q = clamp(floor(luma * 2.0 + bayer4), 0.0, 2.0);
    return select(select(0u, 7u, q >= 1.0), 15u, q >= 2.0);
  }

  if (mode == 1u) {
    // BAYER 8x8: Woven architectural crosshatch across 4 intervals (5 crisp levels: 0, 4, 8, 11, 15)
    let idx = ((row & 7u) << 3u) | (col & 7u);
    let bayer8 = (BAYER8[idx] + 0.5) / 64.0;
    let q = clamp(floor(luma * 4.0 + bayer8), 0.0, 4.0);
    return u32(floor(q * (15.0 / 4.0) + 0.5));
  }

  if (mode == 2u) {
    // BLUE NOISE: 4-scale Golden-Angle phase-decorrelated aquatint / mezzotint stipple (0, 5, 10, 15)
    let bn = evalBlueNoiseMultiScale(col, row);
    let q = clamp(floor(luma * 3.0 + bn), 0.0, 3.0);
    return u32(q) * 5u;
  }

  if (mode == 3u) {
    // HALFTONE 45°: True multi-cell 45°-rotated circular lithograph rosette screen (period 4.4 cells)
    // Thresholded across 2 intervals (0, 8, 15) so bold circular dot rosettes grow from super-cell centers
    let p = vec2f(f32(col), f32(row));
    let rot = vec2f(p.x + p.y, p.x - p.y) * 0.70710678;
    let cell = fract(rot / 4.4) - vec2f(0.5, 0.5);
    let dotDist = clamp(length(cell) * 1.48, 0.001, 0.999);
    let dotThresh = 1.0 - dotDist;
    let q = clamp(floor(luma * 2.0 + dotThresh), 0.0, 2.0);
    return select(select(0u, 8u, q >= 1.0), 15u, q >= 2.0);
  }

  // QUANTIZED: Hard Swiss 5-band topographic posterization (zero spatial dither noise)
  let q = floor(clamp(luma, 0.0, 0.999) * 5.0);
  return u32(floor(q * (15.0 / 4.0) + 0.5));
}

@compute @workgroup_size(256)
fn cs_analyze(@builtin(global_invocation_id) gid: vec3u) {
  let idx = gid.x;
  if (idx >= u.cellCount) {
    return;
  }

  let col = idx % u.gridCols;
  let row = idx / u.gridCols;

  let homePos = vec2f(
    u.gridOrigin.x + (f32(col) + 0.5) * u.cellPx,
    u.gridOrigin.y + (f32(row) + 0.5) * u.cellPx
  );

  let normPos = homePos / max(u.simSize, vec2f(1.0, 1.0));
  let safeRectSize = max(u.imgRectSize, vec2f(0.0001, 0.0001));
  let uv = (normPos - u.imgRectMin) / safeRectSize;

  let inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;

  if (!inside) {
    cellBases[idx] = CellBase(
      homePos,
      0.0,
      0u,
      0.0,
      0u,
      0u,
      0u
    );
    return;
  }

  // UV step corresponding to one glyph cell in source image space
  let stepUv = vec2f(
    u.cellPx / max(u.simSize.x * safeRectSize.x, 1.0),
    u.cellPx / max(u.simSize.y * safeRectSize.y, 1.0)
  );
  let qStep = stepUv * 0.25;

  // 4-tap box supersample for smooth anti-aliased micrographic cell color & luminance
  let s0 = textureSampleLevel(srcTex, srcSampler, clamp(uv + vec2f(-qStep.x, -qStep.y), vec2f(0.001), vec2f(0.999)), 0.0);
  let s1 = textureSampleLevel(srcTex, srcSampler, clamp(uv + vec2f( qStep.x, -qStep.y), vec2f(0.001), vec2f(0.999)), 0.0);
  let s2 = textureSampleLevel(srcTex, srcSampler, clamp(uv + vec2f(-qStep.x,  qStep.y), vec2f(0.001), vec2f(0.999)), 0.0);
  let s3 = textureSampleLevel(srcTex, srcSampler, clamp(uv + vec2f( qStep.x,  qStep.y), vec2f(0.001), vec2f(0.999)), 0.0);

  let avgRgba = (s0 + s1 + s2 + s3) * 0.25;
  let rgb = clamp(avgRgba.rgb * avgRgba.a, vec3f(0.0), vec3f(1.0));
  let rawLuma = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  let luma = applyToneCurve(rawLuma);

  // 3x3 Sobel neighborhood on shadow-lifted perceptual luminance
  let tl = sampleLumaAdjusted(uv + vec2f(-stepUv.x, -stepUv.y));
  let tc = sampleLumaAdjusted(uv + vec2f( 0.0,      -stepUv.y));
  let tr = sampleLumaAdjusted(uv + vec2f( stepUv.x, -stepUv.y));
  let ml = sampleLumaAdjusted(uv + vec2f(-stepUv.x,  0.0));
  let mr = sampleLumaAdjusted(uv + vec2f( stepUv.x,  0.0));
  let bl = sampleLumaAdjusted(uv + vec2f(-stepUv.x,  stepUv.y));
  let bc = sampleLumaAdjusted(uv + vec2f( 0.0,       stepUv.y));
  let br = sampleLumaAdjusted(uv + vec2f( stepUv.x,  stepUv.y));

  let gx = (-tl + tr) + 2.0 * (-ml + mr) + (-bl + br);
  let gy = (-tl - 2.0 * tc - tr) + (bl + 2.0 * bc + br);
  // Scale Sobel magnitude cleanly for selective threshold (edgeMag * edgeStrength > 0.42)
  let edgeMag = length(vec2f(gx, gy)) * 0.65;

  // Quantize gradient orientation into 4 edge stroke directions:
  // 0 = '|' vertical edge (horizontal gradient)
  // 1 = '-' horizontal edge (vertical gradient)
  // 2 = '/' slash edge (gx & gy same sign)
  // 3 = '\' backslash edge (gx & gy opposite sign)
  var angle = atan2(gy, gx);
  if (angle < 0.0) {
    angle = angle + PI;
  }
  var edgeDirIdx: u32 = 0u;
  if (angle >= PI * 0.125 && angle < PI * 0.375) {
    edgeDirIdx = 2u;
  } else if (angle >= PI * 0.375 && angle < PI * 0.625) {
    edgeDirIdx = 1u;
  } else if (angle >= PI * 0.625 && angle < PI * 0.875) {
    edgeDirIdx = 3u;
  } else {
    edgeDirIdx = 0u;
  }

  // Distinct full-span spatial dithering across all 5 Graphic Realism matrix modes (0..15)
  let level = quantizeDitherLevel(luma, col, row, u.ditherMode);

  // Sample smooth 128x128 estimated monocular depth relief and pack into top byte of packedRgb
  let depthVal = clamp(
    textureSampleLevel(depthTex, srcSampler, clamp(uv, vec2f(0.004), vec2f(0.996)), 0.0).r,
    0.0,
    1.0
  );
  let packed = pack4x8unorm(vec4f(rgb, depthVal));

  cellBases[idx] = CellBase(
    homePos,
    luma,
    level,
    edgeMag,
    edgeDirIdx,
    packed,
    1u
  );
}
