// CHRIST IS ASCii — Fluid-Turbulence & Kinetic Instanced Render Pass (WGSL)
// Renders every glyph anchored to homePos with expressive curl-noise fluid & kinetic
// displacement (physics-clamped per mode: <= cellPx * (0.50 + displacement * 5.8) across
// fluid modes, full viewport fall in Crumble), organic curl micro-tilt (<= +-0.24 rad in
// fluid modes, <= +-0.55 rad in Vortex/Crumble), harmonic wave-crest shimmer, Sobel edge
// preservation, Graphic Realism luminous crest ramp, and slope-aligned RGB prism sheen.

struct RenderUniforms {
  // Row 0 (bytes 0..15)
  simSize: vec2f,
  cellPx: f32,
  elapsed: f32,

  // Row 1 (bytes 16..31)
  sourceChroma: f32,
  edgeStrength: f32,
  shimmerIntensity: f32,
  chromaSplit: f32,

  // Rows 2..7 (bytes 32..127)
  bgColor: vec4f,      // .rgb = palette bg, .w = isLight (0.0 or 1.0)
  midColor: vec4f,     // .rgb = palette mid, .w = atlasSlots (24.0)
  inkColor: vec4f,     // .rgb = palette ink, .w = smoothFilterFlag (1.0 when !nearestFilter)
  accentColor: vec4f,  // .rgb = palette signal accent, .w = displacement (0..1)
  hotColor: vec4f,     // .rgb = palette luminous crest peak, .w = turbulence (0..1)
  tilt: vec4f,         // .x = tiltX (pitch rad), .y = tiltY (yaw rad), .z = tiltZ (roll rad), .w = zoomScale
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

// 48 bytes (12 floats), 8-byte aligned — matches physics.wgsl identically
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

struct VertexOut {
  @builtin(position) clipPos: vec4f,
  @location(0) localUv: vec2f,
  @location(1) chromaShift: vec2f,
  @location(2) color: vec3f,
  @location(3) alpha: f32,
  @location(4) slot: f32,
};

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> cellBases: array<CellBase>;
@group(0) @binding(2) var<storage, read> cellStates: array<CellState>;
@group(0) @binding(3) var glyphAtlas: texture_2d<f32>;
@group(0) @binding(4) var glyphSampler: sampler;

var<private> QUAD_CORNERS: array<vec2f, 6> = array<vec2f, 6>(
  vec2f(-0.5, -0.5), vec2f( 0.5, -0.5), vec2f(-0.5,  0.5),
  vec2f(-0.5,  0.5), vec2f( 0.5, -0.5), vec2f( 0.5,  0.5)
);

var<private> QUAD_UVS: array<vec2f, 6> = array<vec2f, 6>(
  vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
  vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0)
);

@vertex
fn vs_main(
  @builtin(vertex_index) vIdx: u32,
  @builtin(instance_index) iIdx: u32
) -> VertexOut {
  let base = cellBases[iIdx];
  let st = cellStates[iIdx];

  var out: VertexOut;

  // Clean selective Sobel contour override: suppresses noisy dark shadow slashes while keeping
  // faces painterly at default edgeStrength (0.12) and razor-sharp wireframe when dialed up
  let isEdge = (base.inImage != 0u) && (base.edgeMag * u.edgeStrength > 0.42) && (base.baseLuma > 0.14);

  // Keep pure obsidian/paper void spotless; only reveal whisper-fine crest glints under strong ripples
  let voidInvisible = (base.inImage == 0u) && (st.energy < 0.08);
  let darkInvisible = (base.inImage != 0u) && (base.ditheredLevel == 0u) && !isEdge && (st.energy < 0.22);
  if (voidInvisible || darkInvisible) {
    out.clipPos = vec4f(2.0, 2.0, 2.0, 1.0);
    out.localUv = vec2f(0.0, 0.0);
    out.chromaShift = vec2f(0.0, 0.0);
    out.color = vec3f(0.0, 0.0, 0.0);
    out.alpha = 0.0;
    out.slot = 0.0;
    return out;
  }

  // Choose base glyph slot
  var slot: u32 = base.ditheredLevel;
  if (base.inImage == 0u) {
    // Whisper-delicate margin ripple echo outside artwork frame
    slot = clamp(1u + u32(st.energy * 2.0), 1u, 3u);
  } else if (slot == 0u && !isEdge) {
    // Spotless void interior shows only a delicate micro-dot glint on strong crests
    slot = 1u;
  }

  // Subtle Harmonic Shimmer: smooth wave-crest tonal breathing (NEVER chaotic glyph scrambling!)
  // Strictly preserves pure void (ditheredLevel == 0) and razor-sharp Sobel outlines
  if (base.inImage != 0u && !isEdge && base.ditheredLevel >= 1u && u.shimmerIntensity > 0.005) {
    let shimmerDelta = i32(round(st.visHeight * 2.4 * u.shimmerIntensity));
    if (shimmerDelta != 0) {
      slot = u32(clamp(i32(slot) + shimmerDelta, 1, 15));
    }
  }

  // Sobel directional edge override (slots 16..19 remain 100% razor-sharp)
  if (isEdge) {
    slot = 16u + (base.edgeDirIdx & 3u);
  }

  // EXPRESSIVE FLUID & KINETIC DISPLACEMENT + ORGANIC CURL MICRO-TILT:
  // Exact per-mode hard safety bounds are enforced in physics.wgsl; render pass enforces
  // viewport & NaN-proof safety bounds so Crumble falls cleanly to the viewport floor and
  // Vortex / Shockwave / Magnetic express full kinetic dynamics cleanly.
  let corner = QUAD_CORNERS[vIdx];
  let safeScale = select(clamp(st.scale, 0.88, 1.26), 1.0, st.scale < 0.5);
  let quadSize = u.cellPx * safeScale;

  let maxDisp = max(u.simSize.x, u.simSize.y) * 1.25;
  let dispLen = length(st.disp);
  let safeDisp = select(st.disp, st.disp * (maxDisp / max(dispLen, 0.0001)), dispLen > maxDisp);

  let safeRot = clamp(st.rot, -0.58, 0.58);
  let c = cos(safeRot);
  let s = sin(safeRot);
  let rotCorner = vec2f(corner.x * c - corner.y * s, corner.x * s + corner.y * c);

  let unpacked = unpack4x8unorm(base.packedRgb);
  let depth = select(0.0, unpacked.a, base.inImage != 0u);

  let safeSim = max(u.simSize, vec2f(1.0, 1.0));
  let center2D = base.homePos + safeDisp;

  // Always-On Architectural Telephoto 3D Depth-Mapped Perspective (baseCamDist = 9.5, focalScale = 9.5)
  let halfSim = safeSim * 0.5;
  let invHalfH = 1.0 / max(halfSim.y, 1.0);
  let p2 = vec2f((center2D.x - halfSim.x) * invHalfH, -(center2D.y - halfSim.y) * invHalfH);
  let z = (depth - 0.50) * 0.42 + clamp(st.visHeight, -0.5, 0.8) * 0.09;

  // Exact R_z(tiltZ) * R_x(tiltX) * R_y(tiltY)
  let cy = cos(u.tilt.y);
  let sy = sin(u.tilt.y);
  let p1 = vec3f(p2.x * cy + z * sy, p2.y, -p2.x * sy + z * cy);

  let cx = cos(u.tilt.x);
  let sx = sin(u.tilt.x);
  let p2r = vec3f(p1.x, p1.y * cx - p1.z * sx, p1.y * sx + p1.z * cx);

  let cz = cos(u.tilt.z);
  let sz = sin(u.tilt.z);
  let rotP = vec3f(p2r.x * cz - p2r.y * sz, p2r.x * sz + p2r.y * cz, p2r.z);

  let zoomScale = max(u.tilt.w, 0.5);
  let effCamDist = 9.5 / zoomScale;
  let persp = 9.5 / max(effCamDist - rotP.z, 1.5);

  let finalCenter = vec2f(
    halfSim.x + rotP.x * persp * halfSim.y,
    halfSim.y - rotP.y * persp * halfSim.y
  );
  let finalQuadSize = quadSize * persp;
  let reliefSheen = clamp((depth - 0.50) * 0.08 + (persp / zoomScale - 1.0) * 0.45, -0.06, 0.09);

  let worldPos = finalCenter + rotCorner * finalQuadSize;
  let ndc = vec2f(
    (worldPos.x / safeSim.x) * 2.0 - 1.0,
    1.0 - (worldPos.y / safeSim.y) * 2.0
  );

  // Refined Non-Cartoonistic Optical Fluid Crest Lighting (preserves sacred chiaroscuro!)
  let isLight = u.bgColor.w > 0.5;
  let slopeLen = length(st.slope);
  let crest = smoothstep(0.22, 0.92, clamp(slopeLen * 1.45 + abs(st.visHeight) * 0.55, 0.0, 1.5));
  var color: vec3f;
  var alpha: f32 = 1.0;

  if (base.inImage == 0u) {
    let eMix = clamp(st.energy * (0.48 + 0.52 * crest), 0.0, 0.88);
    color = mix(u.midColor.rgb, u.accentColor.rgb, eMix);
    let eHot = smoothstep(0.88, 1.48, st.energy * crest) * 0.52;
    color = mix(color, u.hotColor.rgb, eHot);
    alpha = smoothstep(0.10, 0.52, st.energy) * (0.28 + 0.24 * crest);
  } else {
    // Drive resting tonal contrast primarily from quantized ditheredLevel so every Dither Matrix
    // mode produces an unmistakable Graphic Realism visual signature in both glyph & tone
    let ditherT = f32(base.ditheredLevel) / 15.0;
    let effectiveDitherT = select(ditherT, max(ditherT, base.baseLuma), isEdge);
    let t = clamp(mix(base.baseLuma, effectiveDitherT, 0.80), 0.0, 1.0);

    let srcRgb = unpacked.rgb;
    if (isLight) {
      // Crisp positive lithograph polarity across ALL 6 light-mode palettes (zero washout)
      let palCol = mix(u.midColor.rgb * 0.90, u.inkColor.rgb, pow(max(t, 0.0001), 0.48));
      let pigment = clamp(srcRgb * mix(0.76, 0.60, t), vec3f(0.03), vec3f(0.68));
      color = mix(palCol, pigment, u.sourceChroma);
    } else {
      // Eliminate double-darkening while widening figure-ground tonal separation so deep shadows
      // recede cleanly behind luminous Baroque faces, hands, and drapery
      let liftedMid = clamp(u.midColor.rgb * 1.18, vec3f(0.0), vec3f(1.0));
      let palCol = mix(liftedMid, u.inkColor.rgb, pow(max(t, 0.0001), 0.48));

      // Shadow-lifted vivid museum-grade painting pigment fidelity with rich chiaroscuro depth
      let peak = max(max(srcRgb.r, max(srcRgb.g, srcRgb.b)), 0.001);
      let vividRgb = clamp(srcRgb / max(peak, 0.24), vec3f(0.0), vec3f(1.0));
      let chromaColor = vividRgb * mix(0.32, 1.0, pow(max(t, 0.0001), 0.55));
      color = mix(palCol, chromaColor, u.sourceChroma);
    }

    // Crisp Sobel contour highlight
    if (isEdge) {
      color = mix(color, u.inkColor.rgb, 0.34);
    }

    // Gentle always-on sculptural depth-relief sheen (smooth telephoto lighting, zero pop)
    let sheenMul = select(1.0 + reliefSheen, 1.0 - reliefSheen * 0.45, isLight);
    color = clamp(color * sheenMul, vec3f(0.0), vec3f(1.0));

    // Glassy fine-art refractive crest tint preserving sacred chiaroscuro (zero flat neon blobs!)
    let tonalWeight = 0.34 + 0.66 * t;
    let eAcc = smoothstep(0.14, 0.85, st.energy * (0.55 + 0.65 * crest)) * 0.54 * tonalWeight;
    let eHot = smoothstep(0.88, 1.48, st.energy * crest) * 0.68 * tonalWeight;
    color = mix(color, u.accentColor.rgb, eAcc);
    color = mix(color, u.hotColor.rgb, eHot);

    if (base.ditheredLevel == 0u && !isEdge) {
      alpha = smoothstep(0.24, 0.68, st.energy) * (0.24 + 0.18 * crest);
    }
  }

  // Ultra-refined slope-aligned RGB prism dispersion strictly on sharp refractive crests
  let chromaMag = clamp(st.energy, 0.0, 1.25) * u.chromaSplit * 0.055 * smoothstep(0.05, 0.34, slopeLen);
  var chromaShift = vec2f(0.0, 0.0);
  if (chromaMag > 0.0006 && slopeLen > 0.001 && (base.inImage != 0u && (base.ditheredLevel > 0u || isEdge))) {
    chromaShift = (st.slope / max(slopeLen, 0.0001)) * chromaMag;
  }

  out.clipPos = vec4f(ndc, 0.0, 1.0);
  out.localUv = QUAD_UVS[vIdx];
  out.chromaShift = chromaShift;
  out.color = color;
  out.alpha = alpha;
  out.slot = f32(slot);
  return out;
}

fn sampleGlyphTap(snappedSlot: f32, uv: vec2f) -> f32 {
  let cUv = clamp(uv, vec2f(0.008, 0.008), vec2f(0.992, 0.992));
  let atlasUv = vec2f((snappedSlot + cUv.x) / u.midColor.w, cUv.y);
  return textureSampleLevel(glyphAtlas, glyphSampler, atlasUv, 0.0).a;
}

fn sampleGlyph(slot: f32, uv: vec2f, pxFootprint: f32) -> f32 {
  if (uv.x <= 0.004 || uv.x >= 0.996 || uv.y <= 0.004 || uv.y >= 0.996) {
    return 0.0;
  }
  let snappedSlot = floor(slot + 0.5);
  // Slot-isolated 2x2 sub-pixel box filter keeps micrographic 4px-12px glyphs crisp with zero dropouts
  if (u.inkColor.w > 0.5 && pxFootprint > 0.05) {
    let d = clamp(pxFootprint * 0.25, 0.012, 0.06);
    let a0 = sampleGlyphTap(snappedSlot, uv + vec2f(-d, -d));
    let a1 = sampleGlyphTap(snappedSlot, uv + vec2f( d, -d));
    let a2 = sampleGlyphTap(snappedSlot, uv + vec2f(-d,  d));
    let a3 = sampleGlyphTap(snappedSlot, uv + vec2f( d,  d));
    return clamp((a0 + a1 + a2 + a3) * 0.275, 0.0, 1.0);
  }
  return sampleGlyphTap(snappedSlot, uv);
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  // Compute physical pixel footprint in uniform control flow (100% WGSL-valid across live & 4K snapshots)
  let pxFootprint = max(fwidth(in.localUv.x), fwidth(in.localUv.y));
  let shiftSq = dot(in.chromaShift, in.chromaShift);

  // Fast crisp single-sample path for resting cells (zero blur, zero distortion!)
  if (shiftSq < 0.000004) {
    let cov = sampleGlyph(in.slot, in.localUv, pxFootprint);
    if (cov < 0.02) {
      discard;
    }
    return vec4f(in.color, cov * in.alpha);
  }

  // 3-channel slope-aligned delicate RGB prism sheen on illuminated ripple crests
  let covR = sampleGlyph(in.slot, in.localUv + in.chromaShift, pxFootprint);
  let covG = sampleGlyph(in.slot, in.localUv, pxFootprint);
  let covB = sampleGlyph(in.slot, in.localUv - in.chromaShift, pxFootprint);
  let maxCov = max(covR, max(covG, covB));
  if (maxCov < 0.02) {
    discard;
  }

  let core = min(covR, min(covG, covB));
  let fringeR = max(0.0, covR - core);
  let fringeG = max(0.0, covG - core);
  let fringeB = max(0.0, covB - core);

  let isLight = u.bgColor.w > 0.5;
  let rCol = select(vec3f(1.0, 0.24, 0.16), vec3f(0.92, 0.18, 0.14), isLight);
  let bCol = select(vec3f(0.06, 0.88, 1.0), vec3f(0.12, 0.34, 0.94), isLight);

  let wSum = core + fringeG + fringeR + fringeB;
  let finalRgb = (in.color * (core + fringeG) + rCol * fringeR + bCol * fringeB) / max(wSum, 0.001);

  return vec4f(finalRgb, maxCov * in.alpha);
}
