import { FLUID_GRID_CELLS, FLUID_GRID_H, FLUID_GRID_W, type ShockwaveSlot } from './engineMath';

const PRESSURE_ITERS = 12;

export interface FluidStepParams {
  dt: number;
  elapsed: number;
  simWidth: number;
  simHeight: number;
  modeIdx: number;
  brushShapeIdx: number;
  pointerX: number;
  pointerY: number;
  pointerVelPxX: number;
  pointerVelPxY: number;
  pointerActive: boolean;
  pointerDown: boolean;
  reformActive: boolean;
  ambientMotion: boolean;
  forceRadius: number;
  forceStrength: number;
  waveSpeed: number;
  damping: number;
  turbulence: number;
  brushHardness: number;
  crossProportion: number;
  crossThickness: number;
  shocks: readonly ShockwaveSlot[];
}

const FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  // Fullscreen triangle covering [-1..3] x [-1..3] with zero VBO overhead
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// Stage 1: RK2 Semi-Lagrangian Advection + Optional FLIP P2G Momentum Blend (MRT -> velDyeOut, velPrevOut)
const ADVECT_FS = `#version 300 es
precision highp float;

uniform sampler2D uVelDye;
uniform sampler2D uP2G;
uniform vec2 uGridSize;
uniform float uDt;
uniform float uWaveSpeed;
uniform float uDamping;
uniform int uReform;
uniform int uUseP2G;

in vec2 vUv;
layout(location = 0) out vec4 outVelDye;
layout(location = 1) out vec4 outVelPrev;

vec4 sampleVelDye(vec2 coord) {
  vec2 uv = (clamp(coord, vec2(0.0), uGridSize - vec2(1.0)) + vec2(0.5)) / uGridSize;
  return texture(uVelDye, uv);
}

vec2 clampVel(vec2 v, float maxMag) {
  float l = length(v);
  return (l > maxMag) ? v * (maxMag / max(l, 0.0001)) : v;
}

void main() {
  vec2 coord = floor(gl_FragCoord.xy);
  float dt = clamp(uDt, 0.0005, 0.033);
  float dt60 = clamp(dt * 60.0, 0.08, 1.35);

  if (uReform != 0) {
    vec4 cur = texture(uVelDye, vUv);
    vec2 vC = cur.xy * pow(0.62, dt60);
    float dC = cur.z * pow(0.56, dt60);
    if (length(vC) < 0.002) vC = vec2(0.0);
    if (dC < 0.001) dC = 0.0;
    outVelDye = vec4(vC, dC, 0.0);
    outVelPrev = vec4(vC, 0.0, 0.0);
    return;
  }

  vec4 cur = sampleVelDye(coord);
  float advDt = dt * (0.72 + 0.52 * clamp(uWaveSpeed, 0.3, 2.2));
  vec2 midCoord = coord - cur.xy * (advDt * 0.5);
  vec2 midVel = sampleVelDye(midCoord).xy;
  vec2 backCoord = coord - midVel * advDt;
  vec4 adv = sampleVelDye(backCoord);

  float fluidT = clamp((uDamping - 0.64) / 0.33, 0.0, 1.0);
  float velDecay = pow(mix(0.952, 0.993, fluidT), dt60);
  float dyeDecay = pow(mix(0.942, 0.988, fluidT), dt60);

  vec2 nextVel = adv.xy * velDecay;
  float nextDye = adv.z * dyeDecay;

  if (uUseP2G != 0) {
    vec4 p2g = texture(uP2G, vUv);
    if (p2g.z > 0.0001) {
      vec2 p2gVel = clampVel(p2g.xy, 32.0);
      float blendW = clamp(p2g.z, 0.0, 0.24);
      nextVel = mix(nextVel, p2gVel, blendW);
      nextDye = max(nextDye, clamp(length(p2gVel) * 0.014, 0.0, 0.55) * smoothstep(0.0, 0.08, blendW));
    }
  }

  if (
    coord.x <= 0.5 || coord.x >= uGridSize.x - 1.5 ||
    coord.y <= 0.5 || coord.y >= uGridSize.y - 1.5
  ) {
    nextVel = vec2(0.0);
    nextDye *= 0.5;
  }

  nextVel = clampVel(nextVel, 42.0);
  nextDye = clamp(nextDye, 0.0, 2.5);

  outVelDye = vec4(nextVel, nextDye, 0.0);
  outVelPrev = vec4(nextVel, 0.0, 0.0);
}
`;

// Shared 3-Scale Golden-Angle Cross-Warped Divergence-Free Curl Cascade (1:1 parity with fluid.wgsl)
// (Macro 0.45x @ 37° + Meso 1.15x @ 113° + Micro 2.95x @ 197°)
const FLUID_MULTI_CURL_GLSL = `
vec2 fHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.x, p.y, p.x) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + vec3(33.33));
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - vec2(1.0);
}

vec3 fGnoiseGrad2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u2 = f * f;
  vec2 u3 = u2 * f;
  vec2 w = u3 * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 dw = 30.0 * u2 * (f - vec2(1.0)) * (f - vec2(1.0));

  vec2 g00 = fHash22(i);
  vec2 g10 = fHash22(i + vec2(1.0, 0.0));
  vec2 g01 = fHash22(i + vec2(0.0, 1.0));
  vec2 g11 = fHash22(i + vec2(1.0, 1.0));

  float n00 = dot(g00, f);
  float n10 = dot(g10, f - vec2(1.0, 0.0));
  float n01 = dot(g01, f - vec2(0.0, 1.0));
  float n11 = dot(g11, f - vec2(1.0, 1.0));

  float k0 = n00;
  float k1 = n10 - n00;
  float k2 = n01 - n00;
  float k3 = n00 - n10 - n01 + n11;

  float val = k0 + k1 * w.x + k2 * w.y + k3 * w.x * w.y;
  vec2 gMix = mix(mix(g00, g10, w.x), mix(g01, g11, w.x), w.y);
  vec2 grad = gMix + dw * vec2(k1 + k3 * w.y, k2 + k3 * w.x);
  return vec3(val, grad.x, grad.y) * 1.35;
}

vec2 fRot37(vec2 p) { return vec2(p.x * 0.7986355 - p.y * 0.6018150, p.x * 0.6018150 + p.y * 0.7986355); }
vec2 fInvRot37(vec2 g) { return vec2(g.x * 0.7986355 + g.y * 0.6018150, -g.x * 0.6018150 + g.y * 0.7986355); }
vec2 fRot113(vec2 p) { return vec2(-p.x * 0.3907311 - p.y * 0.9205049, p.x * 0.9205049 - p.y * 0.3907311); }
vec2 fInvRot113(vec2 g) { return vec2(-g.x * 0.3907311 + g.y * 0.9205049, -g.x * 0.9205049 - g.y * 0.3907311); }
vec2 fRot197(vec2 p) { return vec2(-p.x * 0.9563048 + p.y * 0.2923717, -p.x * 0.2923717 - p.y * 0.9563048); }
vec2 fInvRot197(vec2 g) { return vec2(-g.x * 0.9563048 - g.y * 0.2923717, g.x * 0.2923717 - g.y * 0.9563048); }

vec4 evalFluidMultiCurl(vec2 p, float t) {
  vec3 o0 = fGnoiseGrad2D(fRot37(p * 0.45) + vec2(0.1611, -0.1007) * t);
  vec2 g0 = fInvRot37(o0.yz);

  vec3 o1 = fGnoiseGrad2D(fRot113(p * 1.15 + g0 * 0.58) + vec2(17.31, 9.17) + vec2(-0.2894, 0.3704) * t);
  vec2 g1 = fInvRot113(o1.yz);

  vec3 o2 = fGnoiseGrad2D(fRot197(p * 2.95 + g0 * 0.62 + g1 * 0.48) + vec2(-11.43, 27.61) + vec2(-0.7321, -0.6364) * t);
  vec2 g2 = fInvRot197(o2.yz);

  vec2 grad = g0 * 0.54 + g1 * 0.42 + g2 * 0.24;
  float val = o0.x * 0.50 + o1.x * 0.33 + o2.x * 0.17;
  float detail = o1.x * 0.55 + o2.x * 0.45;
  return vec4(grad.y, -grad.x, val, detail);
}

float fluidDrift(float t, float seed) {
  float n0 = fGnoiseGrad2D(vec2(t * 0.21 + seed, seed * 1.73)).x;
  float n1 = fGnoiseGrad2D(vec2(t * 0.57 - seed * 0.61, seed * 3.11 + 7.4)).x;
  float n2 = fGnoiseGrad2D(vec2(t * 1.31 + seed * 1.19, seed * 5.07 - 4.2)).x;
  return clamp(n0 * 0.58 + n1 * 0.29 + n2 * 0.13, -1.0, 1.0);
}
`;

// Stage 2: Brush-Shaped Splat (Circle/Cross/Diamond/Bar + True Hardness), Shockwaves, Buoyancy & Multi-Scale Ambient
const SPLAT_FS = `#version 300 es
precision highp float;

uniform sampler2D uVelDye;
uniform vec2 uGridSize;
uniform vec2 uSimSize;
uniform float uDt;
uniform float uElapsed;
uniform int uMode;
uniform int uBrushShape;
uniform int uPointerActive;
uniform int uPointerDown;
uniform int uReform;
uniform int uAmbient;
uniform vec2 uPointerPos;
uniform vec2 uPointerVel;
uniform float uForceRadius;
uniform float uForceStrength;
uniform float uWaveSpeed;
uniform float uTurbulence;
uniform float uBrushHardness;
uniform float uCrossProportion;
uniform float uCrossThickness;
uniform vec4 uShocks[4];

in vec2 vUv;
out vec4 outVelDye;
` + FLUID_MULTI_CURL_GLSL + `
float sdBox2D(vec2 q, vec2 b) {
  vec2 d = abs(q) - b;
  return length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0);
}

float crossSdf(vec2 delta, float r) {
  vec2 p = delta / max(r, 1.0);
  float k = clamp(uCrossProportion, 0.0, 1.0);
  float t = clamp(uCrossThickness, 0.08, 0.55);
  float yTop = mix(-1.0, -0.82, k);
  float yBot = mix(1.0, 1.38, k);
  float yMidV = 0.5 * (yTop + yBot);
  float hV = 0.5 * (yBot - yTop);
  float sdV = sdBox2D(vec2(p.x, p.y - yMidV), vec2(t, hV));

  float yBar = mix(0.0, -0.34, k);
  float wH = mix(1.0, 0.88, k);
  float sdH = sdBox2D(vec2(p.x, p.y - yBar), vec2(wH, t));
  return min(sdV, sdH);
}

float brushDist(vec2 delta, float radius, int shape, float hardness) {
  float r = max(radius, 1.0);
  float ax = abs(delta.x);
  float ay = abs(delta.y);
  if (shape == 1) {
    float sd = crossSdf(delta, r);
    float t = clamp(uCrossThickness, 0.08, 0.55);
    if (sd <= 0.0) {
      return clamp(1.0 + sd / max(t, 0.08), 0.0, 1.0);
    }
    return 1.0 + sd / mix(0.68, 0.04, clamp(hardness, 0.0, 1.0));
  }
  if (shape == 2) return (ax + ay) / (r * 1.25);
  if (shape == 3) return max(ax / (r * 1.45), ay / (r * 0.22));
  return length(delta) / r;
}

float brushMask(float d, float hardness) {
  float h = clamp(hardness, 0.0, 1.0);
  float softMask = exp(-d * d * 2.6) * (1.0 - smoothstep(0.95, 1.45, d));
  float inner = h * h * 0.90;
  float hardMask = 1.0 - smoothstep(inner, 1.0, d);
  float blend = (h > 0.0001) ? pow(max(h, 0.0001), 0.72) : 0.0;
  return mix(softMask, hardMask, blend);
}

vec2 clampVel(vec2 v, float maxMag) {
  float l = length(v);
  return (l > maxMag) ? v * (maxMag / max(l, 0.0001)) : v;
}

void main() {
  vec4 cur = texture(uVelDye, vUv);
  vec2 vel = cur.xy;
  float dye = cur.z;

  if (uReform != 0) {
    outVelDye = vec4(vel, dye, 0.0);
    return;
  }

  float dt = clamp(uDt, 0.0005, 0.033);
  float t = uElapsed;
  vec2 simSize = max(uSimSize, vec2(1.0));
  float simMin = min(simSize.x, simSize.y);
  float radius = max(uForceRadius * simMin, 24.0);
  float hardness = clamp(uBrushHardness, 0.0, 1.0);
  float turb = clamp(uTurbulence, 0.0, 1.0);
  float speedMul = clamp(uWaveSpeed, 0.3, 2.2);
  float strCurve = clamp(0.50 * pow(max(uForceStrength, 0.01) * 10.0, 0.36), 0.25, 1.65);

  vec2 posPx = vUv * simSize;
  vec2 pxToGrid = uGridSize / simSize;

  bool hasActiveShock = false;
  for (int si = 0; si < 4; si++) {
    vec4 swCheck = uShocks[si];
    if (swCheck.w > 0.01 && swCheck.z >= 0.0 && swCheck.z < 0.24) {
      hasActiveShock = true;
    }
  }

  vec4 fnCurl = vec4(0.0);
  if (uPointerActive != 0 || uAmbient != 0 || dye > 0.005 || hasActiveShock) {
    fnCurl = evalFluidMultiCurl(vUv * vec2(6.4, 4.8), t * (0.55 + 0.35 * speedMul));
  }

  if (uPointerActive != 0) {
    vec2 ptrPx = uPointerPos * simSize;
    vec2 delta = posPx - ptrPx;
    float dBrush = max(0.0, brushDist(delta, radius, uBrushShape, hardness) + fnCurl.z * turb * 0.18);
    float mask = brushMask(dBrush, hardness);

    if (mask > 0.002) {
      vec2 ptrVelGrid = uPointerVel * pxToGrid;
      float ptrSpeed = length(ptrVelGrid);
      float pressBoost = (uPointerDown != 0) ? 1.55 : 1.0;

      float velGain = ((uMode == 11) ? 1.48 : 1.18) * strCurve * pressBoost;
      vel += ptrVelGrid * mask * min(dt * 12.5 * velGain, 0.85);

      float distLen = max(length(delta), 1.0);
      vec2 radDir = delta / distLen;
      vec2 tanDir = vec2(-radDir.y, radDir.x);

      if (uMode == 7) {
        float spinSign = (uPointerDown != 0) ? -1.0 : 1.0;
        float swirlDrive = (4.8 + ptrSpeed * 0.16) * strCurve * pressBoost;
        vel += (tanDir * (spinSign * swirlDrive * (0.35 + 0.65 * clamp(dBrush, 0.0, 1.0))) +
                fnCurl.xy * ((2.6 + turb * 7.8) * strCurve * pressBoost)) * mask * dt * 5.2;
        dye += mask * (0.55 + clamp(ptrSpeed * 0.045, 0.0, 1.4)) * strCurve * pressBoost * dt * 4.2;
      } else if (uMode == 11) {
        float splashSign = (uPointerDown != 0) ? 1.25 : 0.35;
        float swirlSpin = clamp(0.45 + fnCurl.z * 0.65 + fnCurl.w * 0.35, -0.55, 1.25);
        vel += (radDir * (splashSign * 10.5) + tanDir * (swirlSpin * 6.5) +
                fnCurl.xy * (2.4 + turb * 7.5)) * mask * strCurve * dt * 4.5;
        dye += mask * (0.48 + clamp(ptrSpeed * 0.055, 0.0, 1.5)) * strCurve * pressBoost * dt * 4.0;
      } else if (uMode == 2) {
        vel += fnCurl.xy * ((1.2 + turb * 5.2) * strCurve * pressBoost * mask * dt * 3.6);
        dye += mask * (0.28 + clamp(ptrSpeed * 0.06, 0.0, 1.6)) * strCurve * pressBoost * dt * 4.4;
      } else if (uMode == 6) {
        float sway = (fnCurl.x * 0.72 + fnCurl.z * 0.55) * (3.6 + turb * 7.2);
        float liftVar = 1.0 + fnCurl.w * (0.14 + turb * 0.20);
        vel += vec2(sway, -(15.5 + 8.5 * speedMul) * liftVar * strCurve * pressBoost) * mask * dt * 3.8;
        dye += mask * 1.15 * strCurve * pressBoost * dt * 4.8;
      } else if (uMode == 10) {
        vel += (radDir * (9.5 * (0.85 + 0.35 * fnCurl.z)) + tanDir * (fnCurl.w * 4.8) +
                fnCurl.xy * (2.5 + turb * 7.0)) * mask * strCurve * pressBoost * dt * 3.8;
        dye += mask * 1.25 * strCurve * pressBoost * dt * 4.6;
      }
    }
  }

  for (int i = 0; i < 4; i++) {
    vec4 sw = uShocks[i];
    if (sw.w > 0.01 && sw.z >= 0.0 && sw.z < 0.24) {
      vec2 sDelta = posPx - sw.xy * simSize;
      float sR = radius * (0.75 + sw.z * 2.4);
      float sD = max(0.0, brushDist(sDelta, sR, uBrushShape, hardness) + fnCurl.z * turb * 0.16);
      float sMask = brushMask(sD, hardness);
      if (sMask > 0.004) {
        float env = (1.0 - sw.z / 0.24) * sw.w * sMask;
        vec2 dir = sDelta / max(length(sDelta), 1.0);
        vec2 tanD = vec2(-dir.y, dir.x);
        vel += (dir * 26.0 + tanD * (9.5 * (0.4 + turb)) + fnCurl.xy * (3.5 + turb * 8.5)) * env * strCurve * dt * 5.5;
        dye += env * 1.45 * strCurve * dt * 5.5;
      }
    }
  }

  if (uMode == 6 && dye > 0.005) {
    float buoy = (22.0 + 16.0 * turb) * speedMul * (0.55 + 0.45 * strCurve);
    float activeDye = clamp(dye, 0.0, 1.6);
    vel.y -= activeDye * buoy * dt;
    vel += fnCurl.xy * (activeDye * (2.4 + turb * 8.5) * speedMul * dt);
  }

  if (uAmbient != 0) {
    float ambScale = ((uPointerActive != 0) ? 0.35 : 1.0) * strCurve;
    if (uMode == 7 || uMode == 11) {
      vec2 c1 = vec2(0.38 + 0.18 * fluidDrift(t * speedMul, 1.3), 0.45 + 0.16 * fluidDrift(t * speedMul, 4.7)) * simSize;
      vec2 c2 = vec2(0.62 + 0.18 * fluidDrift(t * speedMul, 8.9), 0.55 + 0.16 * fluidDrift(t * speedMul, 12.1)) * simSize;
      float ambR = max(radius * 1.15, simMin * 0.13);

      vec2 d1 = posPx - c1;
      float m1 = brushMask(max(0.0, brushDist(d1, ambR, uBrushShape, hardness) + fnCurl.z * turb * 0.16), hardness);
      if (m1 > 0.004) {
        vec2 n1 = d1 / max(length(d1), 1.0);
        vel += (vec2(-n1.y, n1.x) * 13.5 + n1 * 2.8 + fnCurl.xy * (4.5 + turb * 8.0)) * m1 * ambScale * dt * 3.2;
        dye += m1 * 0.65 * ambScale * dt * 2.8;
      }

      vec2 d2 = posPx - c2;
      float m2 = brushMask(max(0.0, brushDist(d2, ambR, uBrushShape, hardness) + fnCurl.z * turb * 0.16), hardness);
      if (m2 > 0.004) {
        vec2 n2 = d2 / max(length(d2), 1.0);
        vel += (vec2(n2.y, -n2.x) * 13.5 + n2 * 2.8 + fnCurl.xy * (4.5 + turb * 8.0)) * m2 * ambScale * dt * 3.2;
        dye += m2 * 0.65 * ambScale * dt * 2.8;
      }
    } else if (uMode == 6) {
      vec2 censer = vec2(0.5 + 0.08 * fluidDrift(t * speedMul, 2.7), 0.84) * simSize;
      vec2 dc = posPx - censer;
      float mc = brushMask(max(0.0, brushDist(dc, max(radius * 0.72, simMin * 0.08), uBrushShape, hardness) + fnCurl.z * turb * 0.15), hardness);
      if (mc > 0.004) {
        float sway = (fnCurl.x * 0.70 + fluidDrift(t * speedMul * 1.4, 6.1) * 0.55) * (4.5 + turb * 7.5);
        vel += vec2(sway, -18.0 * speedMul * (1.0 + fnCurl.w * 0.16)) * mc * ambScale * dt * 3.8;
        dye += mc * 1.05 * ambScale * dt * 4.4;
      }
    } else if (uMode == 10) {
      vec2 origin = vec2(0.5 + 0.09 * fluidDrift(t * speedMul, 3.5), 0.49 + 0.08 * fluidDrift(t * speedMul, 9.2)) * simSize;
      vec2 di = posPx - origin;
      float mi = brushMask(max(0.0, brushDist(di, max(radius * 0.95, simMin * 0.11), uBrushShape, hardness) + fnCurl.z * turb * 0.18), hardness);
      if (mi > 0.004) {
        vec2 ni = di / max(length(di), 1.0);
        float swirlA = fnCurl.w * 4.8 + fluidDrift(t * speedMul, 15.3) * 2.5;
        vel += (ni * 7.5 + vec2(-ni.y, ni.x) * swirlA + fnCurl.xy * (3.0 + turb * 6.5)) * mi * ambScale * dt * 3.0;
        dye += mi * 0.85 * ambScale * dt * 3.2;
      }
    } else if (uMode == 2) {
      float bandCenter = 0.5 + 0.24 * fnCurl.z + 0.10 * fluidDrift(t * speedMul, 5.1);
      float bandD = (vUv.y - bandCenter) * 4.5;
      float band = exp(-(bandD * bandD));
      vel += (vec2(8.5, -3.2) + fnCurl.xy * (3.2 + turb * 6.5)) * band * ambScale * dt * 1.8;
      dye += band * 0.28 * ambScale * dt * 1.8;
    }
  }

  vec2 coord = floor(gl_FragCoord.xy);
  if (
    coord.x <= 0.5 || coord.x >= uGridSize.x - 1.5 ||
    coord.y <= 0.5 || coord.y >= uGridSize.y - 1.5
  ) {
    vel = vec2(0.0);
  }

  outVelDye = vec4(clampVel(vel, 44.0), clamp(dye, 0.0, 2.5), 0.0);
}
`;

// Stage 3: Scalar Curl (Vorticity)
const CURL_FS = `#version 300 es
precision highp float;
uniform sampler2D uVelDye;
uniform vec2 uTexelSize;
in vec2 vUv;
out vec4 outCurl;
void main() {
  vec2 vL = texture(uVelDye, vUv - vec2(uTexelSize.x, 0.0)).xy;
  vec2 vR = texture(uVelDye, vUv + vec2(uTexelSize.x, 0.0)).xy;
  vec2 vB = texture(uVelDye, vUv - vec2(0.0, uTexelSize.y)).xy;
  vec2 vT = texture(uVelDye, vUv + vec2(0.0, uTexelSize.y)).xy;
  float curl = 0.5 * ((vR.y - vL.y) - (vT.x - vB.x));
  outCurl = vec4(curl, 0.0, 0.0, 1.0);
}
`;

// Stage 4: Vorticity Confinement + Strictly Gated 3-Scale Kolmogorov Curl Micro-Forcing
const VORTICITY_FS = `#version 300 es
precision highp float;
uniform sampler2D uVelDye;
uniform sampler2D uCurl;
uniform vec2 uTexelSize;
uniform vec2 uGridSize;
uniform float uDt;
uniform float uElapsed;
uniform float uWaveSpeed;
uniform float uTurbulence;
uniform float uForceStrength;
uniform int uReform;
in vec2 vUv;
out vec4 outVelDye;
` + FLUID_MULTI_CURL_GLSL + `
vec2 clampVel(vec2 v, float maxMag) {
  float l = length(v);
  return (l > maxMag) ? v * (maxMag / max(l, 0.0001)) : v;
}

void main() {
  vec4 cur = texture(uVelDye, vUv);
  float cL = abs(texture(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x);
  float cR = abs(texture(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x);
  float cB = abs(texture(uCurl, vUv - vec2(0.0, uTexelSize.y)).x);
  float cT = abs(texture(uCurl, vUv + vec2(0.0, uTexelSize.y)).x);
  float cC = texture(uCurl, vUv).x;

  vec2 grad = vec2(cR - cL, cT - cB) * 0.5;
  vec2 normG = grad / (length(grad) + 0.0001);

  float dt = clamp(uDt, 0.0005, 0.033);
  float turb = clamp(uTurbulence, 0.0, 1.0);
  float strCurve = clamp(0.50 * pow(max(uForceStrength, 0.01) * 10.0, 0.36), 0.25, 1.65);
  float curlStrength = (2.8 + turb * 24.0) * (0.65 + 0.45 * strCurve);
  vec2 force = vec2(normG.y, -normG.x) * (cC * curlStrength);

  // Multi-scale divergence-free curl micro-forcing cascade (Macro 0.45x + Meso 1.15x + Micro 2.95x)
  // Strictly gated by uTurbulence & active velocity/dye/vorticity so idle resting fluid stays 100% zero!
  float flowGate = smoothstep(0.12, 2.2, length(cur.xy) + cur.z * 3.0 + abs(cC) * 1.5);
  vec2 microCurlForce = vec2(0.0);
  if (uReform == 0 && turb > 0.005 && flowGate > 0.001) {
    float speedMul = clamp(uWaveSpeed, 0.3, 2.2);
    vec4 fCurl = evalFluidMultiCurl(vUv * vec2(6.4, 4.8), uElapsed * (0.55 + 0.35 * speedMul));
    microCurlForce = fCurl.xy * (turb * (6.5 + 11.5 * turb) * (0.55 + 0.45 * strCurve) * flowGate);
  }

  vec2 v = cur.xy + (force + microCurlForce) * dt;
  vec2 coord = floor(gl_FragCoord.xy);
  if (
    coord.x <= 0.5 || coord.x >= uGridSize.x - 1.5 ||
    coord.y <= 0.5 || coord.y >= uGridSize.y - 1.5
  ) {
    v = vec2(0.0);
  }
  outVelDye = vec4(clampVel(v, 44.0), cur.z, cC);
}
`;

// Stage 5: Divergence + Pressure Warm-Start Decay (MRT -> div, presDecayed)
const DIVERGENCE_FS = `#version 300 es
precision highp float;
uniform sampler2D uVelDye;
uniform sampler2D uPressure;
uniform vec2 uTexelSize;
uniform vec2 uGridSize;
uniform int uReform;
in vec2 vUv;
layout(location = 0) out vec4 outDiv;
layout(location = 1) out vec4 outPres;
void main() {
  vec2 vC = texture(uVelDye, vUv).xy;
  vec2 vL = texture(uVelDye, vUv - vec2(uTexelSize.x, 0.0)).xy;
  vec2 vR = texture(uVelDye, vUv + vec2(uTexelSize.x, 0.0)).xy;
  vec2 vB = texture(uVelDye, vUv - vec2(0.0, uTexelSize.y)).xy;
  vec2 vT = texture(uVelDye, vUv + vec2(0.0, uTexelSize.y)).xy;

  vec2 coord = floor(gl_FragCoord.xy);
  if (coord.x <= 0.5) vL.x = -vC.x;
  if (coord.x >= uGridSize.x - 1.5) vR.x = -vC.x;
  if (coord.y <= 0.5) vB.y = -vC.y;
  if (coord.y >= uGridSize.y - 1.5) vT.y = -vC.y;

  float div = 0.5 * ((vR.x - vL.x) + (vT.y - vB.y));
  float p = (uReform != 0) ? 0.0 : texture(uPressure, vUv).x * 0.80;
  outDiv = vec4(div, 0.0, 0.0, 1.0);
  outPres = vec4(p, 0.0, 0.0, 1.0);
}
`;

// Stage 6: Jacobi Pressure Projection Iteration
const PRESSURE_FS = `#version 300 es
precision highp float;
uniform sampler2D uPressure;
uniform sampler2D uDiv;
uniform vec2 uTexelSize;
in vec2 vUv;
out vec4 outPres;
void main() {
  float pL = texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float pR = texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float pB = texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float pT = texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float div = texture(uDiv, vUv).x;
  outPres = vec4((pL + pR + pB + pT - div) * 0.25, 0.0, 0.0, 1.0);
}
`;

// Stage 7: Pressure Gradient Subtraction -> Packed (vx, vy, dye, curl) + Warm-Start Pressure Copy
const GRAD_SUB_FS = `#version 300 es
precision highp float;
uniform sampler2D uVelDye;
uniform sampler2D uPressure;
uniform sampler2D uCurl;
uniform vec2 uTexelSize;
uniform vec2 uGridSize;
in vec2 vUv;
layout(location = 0) out vec4 outVelDye;
layout(location = 1) out vec4 outPresCopy;

vec2 clampVel(vec2 v, float maxMag) {
  float l = length(v);
  return (l > maxMag) ? v * (maxMag / max(l, 0.0001)) : v;
}

void main() {
  vec4 cur = texture(uVelDye, vUv);
  float pL = texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float pR = texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float pB = texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float pT = texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float pC = texture(uPressure, vUv).x;
  float curl = texture(uCurl, vUv).x;

  vec2 v = cur.xy - 0.5 * vec2(pR - pL, pT - pB);
  vec2 coord = floor(gl_FragCoord.xy);
  if (
    coord.x <= 0.5 || coord.x >= uGridSize.x - 1.5 ||
    coord.y <= 0.5 || coord.y >= uGridSize.y - 1.5
  ) {
    v = vec2(0.0);
  }
  outVelDye = vec4(clampVel(v, 44.0), cur.z, curl);
  outPresCopy = vec4(pC, 0.0, 0.0, 1.0);
}
`;

// Optional fallback RGBA8 pack shader for drivers that reject FLOAT readPixels
const PACK_RGBA8_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec4 uScale;
uniform vec4 uBias;
in vec2 vUv;
out vec4 outPacked;
void main() {
  vec4 val = texture(uSrc, vUv);
  outPacked = clamp(val * uScale + uBias, vec4(0.0), vec4(1.0));
}
`;

interface ProgramBundle {
  prog: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

/**
 * Hardware-accelerated WebGL2 GLSL ES 300 FBO 2D Incompressible Navier-Stokes
 * + Hybrid PIC/FLIP Eulerian fluid solver (128x96, 12 Jacobi pressure iterations).
 */
export class WebGlFluidSolver {
  readonly width = FLUID_GRID_W;
  readonly height = FLUID_GRID_H;

  private gl: WebGL2RenderingContext | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private gpuActive = false;
  private canReadFloat = false;
  private texInternalFormat = 0;
  private texType = 0;

  private advectProg: ProgramBundle | null = null;
  private splatProg: ProgramBundle | null = null;
  private curlProg: ProgramBundle | null = null;
  private vorticityProg: ProgramBundle | null = null;
  private divergenceProg: ProgramBundle | null = null;
  private pressureProg: ProgramBundle | null = null;
  private gradSubProg: ProgramBundle | null = null;
  private packProg: ProgramBundle | null = null;

  private velDyeTexA: WebGLTexture | null = null;
  private velDyeTexB: WebGLTexture | null = null;
  private velPrevTex: WebGLTexture | null = null;
  private curlTex: WebGLTexture | null = null;
  private divTex: WebGLTexture | null = null;
  private presTexA: WebGLTexture | null = null;
  private presTexB: WebGLTexture | null = null;
  private p2gTex: WebGLTexture | null = null;
  private packTex: WebGLTexture | null = null;

  private advectMrtFbo: WebGLFramebuffer | null = null;
  private velDyeAFbo: WebGLFramebuffer | null = null;
  private velDyeBFbo: WebGLFramebuffer | null = null;
  private velPrevFbo: WebGLFramebuffer | null = null;
  private curlFbo: WebGLFramebuffer | null = null;
  private divPresMrtFbo: WebGLFramebuffer | null = null;
  private presAFbo: WebGLFramebuffer | null = null;
  private presBFbo: WebGLFramebuffer | null = null;
  private gradSubMrtFbo: WebGLFramebuffer | null = null;
  private packFbo: WebGLFramebuffer | null = null;

  // Exposed packed Eulerian fields for WebGl2AsciiEngine (1:1 layout with fluid.wgsl!)
  readonly fieldData = new Float32Array(FLUID_GRID_CELLS * 4); // (vx, vy, dye, curl)
  readonly velPrevData = new Float32Array(FLUID_GRID_CELLS * 4); // (vxPrev, vyPrev, 0, 0)
  private readonly p2gUpload = new Float32Array(FLUID_GRID_CELLS * 4);
  private readonly readbackU8 = new Uint8Array(FLUID_GRID_CELLS * 4);
  private readonly shockUniformFlat = new Float32Array(16);

  // CPU mirror arrays (only used if hardware float FBOs are completely unavailable)
  private cpuVelX = new Float32Array(FLUID_GRID_CELLS);
  private cpuVelY = new Float32Array(FLUID_GRID_CELLS);
  private cpuDye = new Float32Array(FLUID_GRID_CELLS);
  private cpuPres = new Float32Array(FLUID_GRID_CELLS);

  private hasEnergy = false;

  init(gl: WebGL2RenderingContext): boolean {
    this.gl = gl;
    this.quadVao = gl.createVertexArray();

    const extColorFloat = gl.getExtension('EXT_color_buffer_float');
    const extColorHalf = gl.getExtension('EXT_color_buffer_half_float');
    const extFloatLinear = gl.getExtension('OES_texture_float_linear');

    let filter: number = gl.LINEAR;
    if (extColorFloat || extColorHalf) {
      this.texInternalFormat = gl.RGBA16F;
      this.texType = gl.HALF_FLOAT;
      filter = gl.LINEAR; // RGBA16F is core-filterable in WebGL2
    } else {
      this.gpuActive = false;
      return false;
    }

    // Probe FBO completeness cleanly (fall back to RGBA32F if RGBA16F is rejected)
    const testTex = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    const testFbo = this.createSingleFbo(gl, testTex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, testFbo);
    let complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!complete && extColorFloat) {
      gl.deleteFramebuffer(testFbo);
      gl.deleteTexture(testTex);
      this.texInternalFormat = gl.RGBA32F;
      this.texType = gl.FLOAT;
      filter = extFloatLinear ? gl.LINEAR : gl.NEAREST;
      const t2 = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
      const f2 = this.createSingleFbo(gl, t2);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f2);
      complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (complete) {
        this.canReadFloat = this.probeFloatReadPixels(gl);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(f2);
      gl.deleteTexture(t2);
    } else {
      if (complete) {
        this.canReadFloat = this.probeFloatReadPixels(gl);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(testFbo);
      gl.deleteTexture(testTex);
    }

    if (!complete) {
      this.gpuActive = false;
      return false;
    }

    try {
      this.advectProg = this.buildProgram(gl, ADVECT_FS, [
        'uVelDye', 'uP2G', 'uGridSize', 'uDt', 'uWaveSpeed', 'uDamping', 'uReform', 'uUseP2G',
      ]);
      this.splatProg = this.buildProgram(gl, SPLAT_FS, [
        'uVelDye', 'uGridSize', 'uSimSize', 'uDt', 'uElapsed', 'uMode', 'uBrushShape',
        'uPointerActive', 'uPointerDown', 'uReform', 'uAmbient', 'uPointerPos', 'uPointerVel',
        'uForceRadius', 'uForceStrength', 'uWaveSpeed', 'uTurbulence', 'uBrushHardness',
        'uCrossProportion', 'uCrossThickness', 'uShocks',
      ]);
      this.curlProg = this.buildProgram(gl, CURL_FS, ['uVelDye', 'uTexelSize']);
      this.vorticityProg = this.buildProgram(gl, VORTICITY_FS, [
        'uVelDye', 'uCurl', 'uTexelSize', 'uGridSize', 'uDt', 'uElapsed', 'uWaveSpeed',
        'uTurbulence', 'uForceStrength', 'uReform',
      ]);
      this.divergenceProg = this.buildProgram(gl, DIVERGENCE_FS, [
        'uVelDye', 'uPressure', 'uTexelSize', 'uGridSize', 'uReform',
      ]);
      this.pressureProg = this.buildProgram(gl, PRESSURE_FS, ['uPressure', 'uDiv', 'uTexelSize']);
      this.gradSubProg = this.buildProgram(gl, GRAD_SUB_FS, [
        'uVelDye', 'uPressure', 'uCurl', 'uTexelSize', 'uGridSize',
      ]);
      this.packProg = this.buildProgram(gl, PACK_RGBA8_FS, ['uSrc', 'uScale', 'uBias']);
    } catch {
      this.gpuActive = false;
      return false;
    }

    this.velDyeTexA = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    this.velDyeTexB = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    this.velPrevTex = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    this.curlTex = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    this.divTex = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    this.presTexA = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    this.presTexB = this.createFluidTex(gl, this.texInternalFormat, this.texType, filter);
    // P2G upload texture uses RGBA32F (NEAREST is always valid in core WebGL2 for float textures!)
    this.p2gTex = this.createFluidTex(gl, gl.RGBA32F, gl.FLOAT, gl.NEAREST);
    this.packTex = this.createFluidTex(gl, gl.RGBA8, gl.UNSIGNED_BYTE, gl.NEAREST);

    this.velDyeAFbo = this.createSingleFbo(gl, this.velDyeTexA);
    this.velDyeBFbo = this.createSingleFbo(gl, this.velDyeTexB);
    this.velPrevFbo = this.createSingleFbo(gl, this.velPrevTex);
    this.curlFbo = this.createSingleFbo(gl, this.curlTex);
    this.presAFbo = this.createSingleFbo(gl, this.presTexA);
    this.presBFbo = this.createSingleFbo(gl, this.presTexB);
    this.packFbo = this.createSingleFbo(gl, this.packTex);

    this.advectMrtFbo = this.createDualFbo(gl, this.velDyeTexB, this.velPrevTex);
    this.divPresMrtFbo = this.createDualFbo(gl, this.divTex, this.presTexB);
    this.gradSubMrtFbo = this.createDualFbo(gl, this.velDyeTexA, this.presTexA);

    this.gpuActive = true;
    this.clear();
    return true;
  }

  isGpuFboActive(): boolean {
    return this.gpuActive;
  }

  hasActiveEnergy(): boolean {
    return this.hasEnergy;
  }

  private probeFloatReadPixels(gl: WebGL2RenderingContext): boolean {
    while (gl.getError() !== gl.NO_ERROR) {
      // drain
    }
    const probe = new Float32Array(4);
    try {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, probe);
      return gl.getError() === gl.NO_ERROR;
    } catch {
      return false;
    }
  }

  private createFluidTex(
    gl: WebGL2RenderingContext,
    internalFormat: number,
    type: number,
    filter: number
  ): WebGLTexture {
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create WebGL2 fluid texture.');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, this.width, this.height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private createSingleFbo(gl: WebGL2RenderingContext, tex: WebGLTexture): WebGLFramebuffer {
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error('Failed to create WebGL2 fluid FBO.');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  private createDualFbo(
    gl: WebGL2RenderingContext,
    tex0: WebGLTexture,
    tex1: WebGLTexture
  ): WebGLFramebuffer {
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error('Failed to create WebGL2 dual fluid FBO.');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, tex1, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  private buildProgram(
    gl: WebGL2RenderingContext,
    fsSource: string,
    uniformNames: readonly string[]
  ): ProgramBundle {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vs || !fs) throw new Error('Failed to allocate fluid shader.');

    gl.shaderSource(vs, FULLSCREEN_VS);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(vs) ?? 'vs error';
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      throw new Error(`Fluid VS compile failed: ${log}`);
    }

    gl.shaderSource(fs, fsSource);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(fs) ?? 'fs error';
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      throw new Error(`Fluid FS compile failed: ${log}`);
    }

    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create fluid WebGLProgram.');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) ?? 'link error';
      gl.deleteProgram(prog);
      throw new Error(`Fluid program link failed: ${log}`);
    }

    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(prog, name);
    }
    return { prog, uniforms };
  }

  /**
   * Scatters fast-moving FLIP glyph particle velocities into the 128x96 P2G grid texture
   * before stepping the WebGL2 Navier-Stokes FBO solver.
   */
  uploadFlipP2G(
    homeX: Float32Array,
    homeY: Float32Array,
    dispX: Float32Array,
    dispY: Float32Array,
    slopeX: Float32Array,
    slopeY: Float32Array,
    cellCount: number,
    simWidth: number,
    simHeight: number
  ): void {
    const p2g = this.p2gUpload;
    p2g.fill(0);
    const w = this.width;
    const h = this.height;
    const invSimW = 1 / Math.max(simWidth, 1);
    const invSimH = 1 / Math.max(simHeight, 1);
    const pxToGridX = w * invSimW;
    const pxToGridY = h * invSimH;

    for (let i = 0; i < cellCount; i++) {
      const vxPx = slopeX[i] * 320;
      const vyPx = slopeY[i] * 320;
      const speedSq = vxPx * vxPx + vyPx * vyPx;
      if (speedSq <= 4) continue;

      const speed = Math.sqrt(speedSq);
      const st = speed >= 32 ? 1 : (speed - 2) / 30;
      const weight = st * st * (3 - 2 * st);
      if (weight <= 0.0001) continue;

      const fxGrid = (homeX[i] + dispX[i]) * pxToGridX - 0.5;
      const fyGrid = (homeY[i] + dispY[i]) * pxToGridY - 0.5;
      const x0 = Math.floor(fxGrid);
      const y0 = Math.floor(fyGrid);
      const x1 = x0 + 1;
      const y1 = y0 + 1;
      const tx = fxGrid - x0;
      const ty = fyGrid - y0;
      const vxGrid = vxPx * pxToGridX;
      const vyGrid = vyPx * pxToGridY;

      if (y0 >= 1 && y0 < h - 1) {
        const row0 = y0 * w;
        if (x0 >= 1 && x0 < w - 1) {
          const w00 = weight * (1 - tx) * (1 - ty);
          const idx00 = (row0 + x0) * 4;
          p2g[idx00] += vxGrid * w00;
          p2g[idx00 + 1] += vyGrid * w00;
          p2g[idx00 + 2] += w00;
        }
        if (x1 >= 1 && x1 < w - 1) {
          const w10 = weight * tx * (1 - ty);
          const idx10 = (row0 + x1) * 4;
          p2g[idx10] += vxGrid * w10;
          p2g[idx10 + 1] += vyGrid * w10;
          p2g[idx10 + 2] += w10;
        }
      }
      if (y1 >= 1 && y1 < h - 1) {
        const row1 = y1 * w;
        if (x0 >= 1 && x0 < w - 1) {
          const w01 = weight * (1 - tx) * ty;
          const idx01 = (row1 + x0) * 4;
          p2g[idx01] += vxGrid * w01;
          p2g[idx01 + 1] += vyGrid * w01;
          p2g[idx01 + 2] += w01;
        }
        if (x1 >= 1 && x1 < w - 1) {
          const w11 = weight * tx * ty;
          const idx11 = (row1 + x1) * 4;
          p2g[idx11] += vxGrid * w11;
          p2g[idx11 + 1] += vyGrid * w11;
          p2g[idx11 + 2] += w11;
        }
      }
    }

    for (let i = 0; i < FLUID_GRID_CELLS; i++) {
      const idx4 = i * 4;
      const wSum = p2g[idx4 + 2];
      if (wSum > 0.0001) {
        let vx = p2g[idx4] / wSum;
        let vy = p2g[idx4 + 1] / wSum;
        const mag = Math.hypot(vx, vy);
        if (mag > 32) {
          const inv = 32 / mag;
          vx *= inv;
          vy *= inv;
        }
        p2g[idx4] = vx;
        p2g[idx4 + 1] = vy;
        p2g[idx4 + 2] = Math.min(0.24, wSum * 0.045);
      }
    }

    const gl = this.gl;
    if (gl && this.gpuActive && this.p2gTex) {
      gl.bindTexture(gl.TEXTURE_2D, this.p2gTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, p2g);
    }
  }

  clear(): void {
    this.fieldData.fill(0);
    this.velPrevData.fill(0);
    this.p2gUpload.fill(0);
    this.cpuVelX.fill(0);
    this.cpuVelY.fill(0);
    this.cpuDye.fill(0);
    this.cpuPres.fill(0);
    this.hasEnergy = false;

    const gl = this.gl;
    if (!gl || !this.gpuActive) return;

    const wasBlend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);

    const fbos = [
      this.velDyeAFbo,
      this.velDyeBFbo,
      this.velPrevFbo,
      this.curlFbo,
      this.presAFbo,
      this.presBFbo,
      this.divPresMrtFbo,
    ];
    for (const fbo of fbos) {
      if (!fbo) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (wasBlend) gl.enable(gl.BLEND);
  }

  step(params: FluidStepParams): void {
    this.hasEnergy = true;
    const gl = this.gl;
    if (!gl || !this.gpuActive || !this.quadVao) {
      this.stepCpuFallback(params);
      return;
    }

    const wasBlend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, this.width, this.height);
    gl.bindVertexArray(this.quadVao);

    const texelX = 1 / this.width;
    const texelY = 1 / this.height;
    const useFlipP2G = params.modeIdx === 11 ? 1 : 0;

    // 1. Advect (+ FLIP P2G gather) -> MRT(velDyeB, velPrev)
    if (this.advectProg && this.advectMrtFbo && this.velDyeTexA && this.p2gTex) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.advectMrtFbo);
      gl.useProgram(this.advectProg.prog);
      this.bindTex(gl, 0, this.velDyeTexA, this.advectProg.uniforms.uVelDye);
      this.bindTex(gl, 1, this.p2gTex, this.advectProg.uniforms.uP2G);
      gl.uniform2f(this.advectProg.uniforms.uGridSize, this.width, this.height);
      gl.uniform1f(this.advectProg.uniforms.uDt, params.dt);
      gl.uniform1f(this.advectProg.uniforms.uWaveSpeed, params.waveSpeed);
      gl.uniform1f(this.advectProg.uniforms.uDamping, params.damping);
      gl.uniform1i(this.advectProg.uniforms.uReform, params.reformActive ? 1 : 0);
      gl.uniform1i(this.advectProg.uniforms.uUseP2G, useFlipP2G);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 2. Splat (brush SDF + shockwaves + buoyancy + ambient) -> velDyeA
    if (this.splatProg && this.velDyeAFbo && this.velDyeTexB) {
      for (let i = 0; i < 4; i++) {
        const sw = params.shocks[i];
        const b = i * 4;
        this.shockUniformFlat[b] = sw ? sw.normX : 0.5;
        this.shockUniformFlat[b + 1] = sw ? sw.normY : 0.5;
        this.shockUniformFlat[b + 2] = sw ? sw.age : 99;
        this.shockUniformFlat[b + 3] = sw ? sw.strength : 0;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.velDyeAFbo);
      gl.useProgram(this.splatProg.prog);
      this.bindTex(gl, 0, this.velDyeTexB, this.splatProg.uniforms.uVelDye);
      gl.uniform2f(this.splatProg.uniforms.uGridSize, this.width, this.height);
      gl.uniform2f(this.splatProg.uniforms.uSimSize, params.simWidth, params.simHeight);
      gl.uniform1f(this.splatProg.uniforms.uDt, params.dt);
      gl.uniform1f(this.splatProg.uniforms.uElapsed, params.elapsed);
      gl.uniform1i(this.splatProg.uniforms.uMode, params.modeIdx);
      gl.uniform1i(this.splatProg.uniforms.uBrushShape, params.brushShapeIdx);
      gl.uniform1i(this.splatProg.uniforms.uPointerActive, params.pointerActive ? 1 : 0);
      gl.uniform1i(this.splatProg.uniforms.uPointerDown, params.pointerDown ? 1 : 0);
      gl.uniform1i(this.splatProg.uniforms.uReform, params.reformActive ? 1 : 0);
      gl.uniform1i(this.splatProg.uniforms.uAmbient, params.ambientMotion ? 1 : 0);
      gl.uniform2f(this.splatProg.uniforms.uPointerPos, params.pointerX, params.pointerY);
      gl.uniform2f(this.splatProg.uniforms.uPointerVel, params.pointerVelPxX, params.pointerVelPxY);
      gl.uniform1f(this.splatProg.uniforms.uForceRadius, params.forceRadius);
      gl.uniform1f(this.splatProg.uniforms.uForceStrength, params.forceStrength);
      gl.uniform1f(this.splatProg.uniforms.uWaveSpeed, params.waveSpeed);
      gl.uniform1f(this.splatProg.uniforms.uTurbulence, params.turbulence);
      gl.uniform1f(this.splatProg.uniforms.uBrushHardness, params.brushHardness);
      gl.uniform1f(this.splatProg.uniforms.uCrossProportion, params.crossProportion);
      gl.uniform1f(this.splatProg.uniforms.uCrossThickness, params.crossThickness);
      gl.uniform4fv(this.splatProg.uniforms.uShocks, this.shockUniformFlat);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 3. Curl -> curlFbo
    if (this.curlProg && this.curlFbo && this.velDyeTexA) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.curlFbo);
      gl.useProgram(this.curlProg.prog);
      this.bindTex(gl, 0, this.velDyeTexA, this.curlProg.uniforms.uVelDye);
      gl.uniform2f(this.curlProg.uniforms.uTexelSize, texelX, texelY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 4. Vorticity Confinement + Multi-Scale Curl Micro-Forcing -> velDyeB
    if (this.vorticityProg && this.velDyeBFbo && this.velDyeTexA && this.curlTex) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.velDyeBFbo);
      gl.useProgram(this.vorticityProg.prog);
      this.bindTex(gl, 0, this.velDyeTexA, this.vorticityProg.uniforms.uVelDye);
      this.bindTex(gl, 1, this.curlTex, this.vorticityProg.uniforms.uCurl);
      gl.uniform2f(this.vorticityProg.uniforms.uTexelSize, texelX, texelY);
      gl.uniform2f(this.vorticityProg.uniforms.uGridSize, this.width, this.height);
      gl.uniform1f(this.vorticityProg.uniforms.uDt, params.dt);
      gl.uniform1f(this.vorticityProg.uniforms.uElapsed, params.elapsed);
      gl.uniform1f(this.vorticityProg.uniforms.uWaveSpeed, params.waveSpeed);
      gl.uniform1f(this.vorticityProg.uniforms.uTurbulence, params.turbulence);
      gl.uniform1f(this.vorticityProg.uniforms.uForceStrength, params.forceStrength);
      gl.uniform1i(this.vorticityProg.uniforms.uReform, params.reformActive ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 5. Divergence + Pressure Warm-Start Decay -> MRT(div, presB)
    if (this.divergenceProg && this.divPresMrtFbo && this.velDyeTexB && this.presTexA) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.divPresMrtFbo);
      gl.useProgram(this.divergenceProg.prog);
      this.bindTex(gl, 0, this.velDyeTexB, this.divergenceProg.uniforms.uVelDye);
      this.bindTex(gl, 1, this.presTexA, this.divergenceProg.uniforms.uPressure);
      gl.uniform2f(this.divergenceProg.uniforms.uTexelSize, texelX, texelY);
      gl.uniform2f(this.divergenceProg.uniforms.uGridSize, this.width, this.height);
      gl.uniform1i(this.divergenceProg.uniforms.uReform, params.reformActive ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 6. 12 Jacobi Pressure Iterations (presB <-> presA -> final converged pressure in presB)
    if (this.pressureProg && this.presAFbo && this.presBFbo && this.presTexA && this.presTexB && this.divTex) {
      gl.useProgram(this.pressureProg.prog);
      this.bindTex(gl, 1, this.divTex, this.pressureProg.uniforms.uDiv);
      gl.uniform2f(this.pressureProg.uniforms.uTexelSize, texelX, texelY);

      for (let iter = 0; iter < PRESSURE_ITERS; iter++) {
        const readTex = (iter & 1) === 0 ? this.presTexB : this.presTexA;
        const writeFbo = (iter & 1) === 0 ? this.presAFbo : this.presBFbo;
        gl.bindFramebuffer(gl.FRAMEBUFFER, writeFbo);
        this.bindTex(gl, 0, readTex, this.pressureProg.uniforms.uPressure);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    // 7. Gradient Subtract -> MRT(velDyeA = (vx, vy, dye, curl), presA warm-start)
    if (this.gradSubProg && this.gradSubMrtFbo && this.velDyeTexB && this.presTexB && this.curlTex) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.gradSubMrtFbo);
      gl.useProgram(this.gradSubProg.prog);
      this.bindTex(gl, 0, this.velDyeTexB, this.gradSubProg.uniforms.uVelDye);
      this.bindTex(gl, 1, this.presTexB, this.gradSubProg.uniforms.uPressure);
      this.bindTex(gl, 2, this.curlTex, this.gradSubProg.uniforms.uCurl);
      gl.uniform2f(this.gradSubProg.uniforms.uTexelSize, texelX, texelY);
      gl.uniform2f(this.gradSubProg.uniforms.uGridSize, this.width, this.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Read back tiny 128x96 solved Eulerian field for glyph advection & FLIP G2P
    if (this.canReadFloat && this.velDyeAFbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.velDyeAFbo);
      gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.FLOAT, this.fieldData);
      if (useFlipP2G && this.velPrevFbo) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.velPrevFbo);
        gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.FLOAT, this.velPrevData);
      }
    } else if (this.packProg && this.packFbo && this.velDyeTexA) {
      this.readbackViaRgba8(gl, this.velDyeTexA, this.fieldData, 1 / 96, 1 / 96, 1 / 2.5, 1 / 48, 0.5, 0.5, 0, 0.5);
      if (useFlipP2G && this.velPrevTex) {
        this.readbackViaRgba8(gl, this.velPrevTex, this.velPrevData, 1 / 96, 1 / 96, 1, 1, 0.5, 0.5, 0, 0);
      }
    }

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (wasBlend) gl.enable(gl.BLEND);
  }

  private readbackViaRgba8(
    gl: WebGL2RenderingContext,
    srcTex: WebGLTexture,
    outFloat: Float32Array,
    sx: number,
    sy: number,
    sz: number,
    sw: number,
    bx: number,
    by: number,
    bz: number,
    bw: number
  ): void {
    if (!this.packProg || !this.packFbo) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.packFbo);
    gl.useProgram(this.packProg.prog);
    this.bindTex(gl, 0, srcTex, this.packProg.uniforms.uSrc);
    gl.uniform4f(this.packProg.uniforms.uScale, sx, sy, sz, sw);
    gl.uniform4f(this.packProg.uniforms.uBias, bx, by, bz, bw);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, this.readbackU8);

    const inv255 = 1 / 255;
    const isx = 1 / sx;
    const isy = 1 / sy;
    const isz = 1 / sz;
    const isw = 1 / sw;
    const u8 = this.readbackU8;
    for (let i = 0; i < u8.length; i += 4) {
      outFloat[i] = (u8[i] * inv255 - bx) * isx;
      outFloat[i + 1] = (u8[i + 1] * inv255 - by) * isy;
      outFloat[i + 2] = (u8[i + 2] * inv255 - bz) * isz;
      outFloat[i + 3] = (u8[i + 3] * inv255 - bw) * isw;
    }
  }

  private bindTex(
    gl: WebGL2RenderingContext,
    unit: number,
    tex: WebGLTexture,
    loc: WebGLUniformLocation | null
  ): void {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }

  /** Bilinear sample of solved Eulerian (vx, vy, dye, curl) at normalized screen uv [0..1]. */
  sampleField(u: number, v: number, out: [number, number, number, number]): void {
    const w = this.width;
    const h = this.height;
    const gx = Math.max(0, Math.min(1, u)) * (w - 1);
    const gy = Math.max(0, Math.min(1, v)) * (h - 1);
    const x0 = gx | 0;
    const y0 = gy | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : w - 1;
    const y1 = y0 + 1 < h ? y0 + 1 : h - 1;
    const fx = gx - x0;
    const fy = gy - y0;

    const i00 = (y0 * w + x0) * 4;
    const i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4;
    const i11 = (y1 * w + x1) * 4;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    const d = this.fieldData;

    out[0] = d[i00] * w00 + d[i10] * w10 + d[i01] * w01 + d[i11] * w11;
    out[1] = d[i00 + 1] * w00 + d[i10 + 1] * w10 + d[i01 + 1] * w01 + d[i11 + 1] * w11;
    out[2] = d[i00 + 2] * w00 + d[i10 + 2] * w10 + d[i01 + 2] * w01 + d[i11 + 2] * w11;
    out[3] = d[i00 + 3] * w00 + d[i10 + 3] * w10 + d[i01 + 3] * w01 + d[i11 + 3] * w11;
  }

  /** Bilinear sample of pre-projection Eulerian velPrev (for Bridson FLIP delta-v). */
  sampleVelPrev(u: number, v: number, out: [number, number]): void {
    const w = this.width;
    const h = this.height;
    const gx = Math.max(0, Math.min(1, u)) * (w - 1);
    const gy = Math.max(0, Math.min(1, v)) * (h - 1);
    const x0 = gx | 0;
    const y0 = gy | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : w - 1;
    const y1 = y0 + 1 < h ? y0 + 1 : h - 1;
    const fx = gx - x0;
    const fy = gy - y0;

    const i00 = (y0 * w + x0) * 4;
    const i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4;
    const i11 = (y1 * w + x1) * 4;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    const d = this.velPrevData;

    out[0] = d[i00] * w00 + d[i10] * w10 + d[i01] * w01 + d[i11] * w11;
    out[1] = d[i00 + 1] * w00 + d[i10 + 1] * w10 + d[i01 + 1] * w01 + d[i11 + 1] * w11;
  }

  private stepCpuFallback(params: FluidStepParams): void {
    // Minimal CPU fallback only if float/half-float WebGL2 FBOs are unsupported
    const w = this.width;
    const h = this.height;
    const dt = Math.min(0.033, Math.max(0.0005, params.dt));
    const dt60 = Math.min(1.35, Math.max(0.08, dt * 60));
    const decay = params.reformActive ? Math.pow(0.62, dt60) : Math.pow(0.97, dt60);
    const pxToGridX = w / Math.max(1, params.simWidth);
    const pxToGridY = h / Math.max(1, params.simHeight);
    const pVx = params.pointerVelPxX * pxToGridX;
    const pVy = params.pointerVelPxY * pxToGridY;
    const radGrid = Math.max(4, params.forceRadius * Math.min(w, h));

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const idx4 = idx * 4;
        let vx = this.cpuVelX[idx] * decay;
        let vy = this.cpuVelY[idx] * decay;
        let dye = this.cpuDye[idx] * decay;
        this.velPrevData[idx4] = vx;
        this.velPrevData[idx4 + 1] = vy;

        if (!params.reformActive && params.pointerActive) {
          const dx = x - params.pointerX * w;
          const dy = y - params.pointerY * h;
          const d = Math.hypot(dx, dy) / radGrid;
          if (d < 1.35) {
            const m = Math.exp(-d * d * 2.4);
            vx += pVx * m * dt * 10;
            vy += pVy * m * dt * 10;
            dye += m * dt * 4;
          }
        }
        this.cpuVelX[idx] = Math.max(-42, Math.min(42, vx));
        this.cpuVelY[idx] = Math.max(-42, Math.min(42, vy));
        this.cpuDye[idx] = Math.max(0, Math.min(2.5, dye));
        this.fieldData[idx4] = this.cpuVelX[idx];
        this.fieldData[idx4 + 1] = this.cpuVelY[idx];
        this.fieldData[idx4 + 2] = this.cpuDye[idx];
        this.fieldData[idx4 + 3] = 0;
      }
    }
  }

  dispose(): void {
    const gl = this.gl;
    if (gl) {
      const progs = [
        this.advectProg,
        this.splatProg,
        this.curlProg,
        this.vorticityProg,
        this.divergenceProg,
        this.pressureProg,
        this.gradSubProg,
        this.packProg,
      ];
      for (const p of progs) {
        if (p) gl.deleteProgram(p.prog);
      }
      const texes = [
        this.velDyeTexA,
        this.velDyeTexB,
        this.velPrevTex,
        this.curlTex,
        this.divTex,
        this.presTexA,
        this.presTexB,
        this.p2gTex,
        this.packTex,
      ];
      for (const t of texes) {
        if (t) gl.deleteTexture(t);
      }
      const fbos = [
        this.advectMrtFbo,
        this.velDyeAFbo,
        this.velDyeBFbo,
        this.velPrevFbo,
        this.curlFbo,
        this.divPresMrtFbo,
        this.presAFbo,
        this.presBFbo,
        this.gradSubMrtFbo,
        this.packFbo,
      ];
      for (const f of fbos) {
        if (f) gl.deleteFramebuffer(f);
      }
      if (this.quadVao) gl.deleteVertexArray(this.quadVao);
    }
    this.gl = null;
    this.gpuActive = false;
  }
}
