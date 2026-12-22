// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Custom GLSL blade inspection shader for FinPreview3D:
 * - G10 (mode 0): natural jade-mint fiberglass with soft planar lamination ply rings and weave.
 * - Translucent (mode 1): Beer-Lambert optical thickness absorption (thick = deep/opaque, thin = glowing).
 * - Shaded (mode 2): light-grey matte studio clay for foil curvature and section-cut clarity.
 * - Viridis (mode 3): perceptually uniform scientific thickness heatmap (dark purple -> teal -> yellow).
 */
import { DoubleSide, ShaderMaterial, Vector3 } from 'three';
import type { FinDisplayMode, FinTranslucentTint } from './fin-preview';

export const DISPLAY_MODE_ID: Record<FinDisplayMode | 'viridis', number> = {
  g10: 0,
  translucent: 1,
  shaded: 2,
  viridis: 3,
};

export const TINT_ID: Record<FinTranslucentTint, number> = {
  g10: 0,
  red: 1,
  amber: 2,
};

const VERTEX_SHADER = /* glsl */ `
  attribute float aThick;
  attribute float aBladeY;

  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  varying float vThick;
  varying float vBladeY;
  varying vec2 vUvMm;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNorm = normalize(mat3(modelMatrix) * normal);
    vThick = aThick;
    vBladeY = aBladeY;
    // Physical mm along chord (X) and span (Z) for fiberglass weave scale
    vUvMm = vec2(position.x, position.z) * 10.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  varying float vThick;
  varying float vBladeY;
  varying vec2 vUvMm;

  uniform int uMode;       // 0 = G10, 1 = Translucent, 2 = Shaded, 3 = Viridis
  uniform int uTint;       // 0 = G10 jade, 1 = Red resin, 2 = Amber volan
  uniform vec3 uSheetNormal;
  uniform vec3 uSheetU;
  uniform vec3 uSheetV;
  uniform float uSheetOriginMm;
  uniform float uPlyPitch; // mm per G10 ply layer
  uniform float uPlyContrast;
  uniform float uWeave;
  uniform float uDensity;
  uniform float uBacklight;
  uniform float uMinThick;
  uniform float uMaxThick;
  uniform vec3 uKeyDir;
  uniform vec3 uFillDir;
  uniform vec3 uStudioKey;
  uniform vec3 uStudioFill;
  uniform float uAlpha;

  // Subtle 45-degree E-glass fiberglass cloth weave in physical mm
  float glassWeave(vec2 mm) {
    vec2 r = vec2(mm.x + mm.y, mm.x - mm.y) * 2.75;
    float w1 = sin(r.x) * sin(r.y);
    float w2 = sin(r.x * 2.0 + 0.7) * sin(r.y * 2.0);
    return 0.5 + 0.35 * w1 + 0.15 * w2;
  }

  // Standard 6-stop Matplotlib Viridis colormap (perceptually uniform, colorblind-safe)
  vec3 viridis(float t) {
    float c = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.2670, 0.0049, 0.3294); // #440154
    vec3 c1 = vec3(0.2539, 0.2653, 0.5299); // #414487
    vec3 c2 = vec3(0.1636, 0.4711, 0.5581); // #2a788e
    vec3 c3 = vec3(0.1347, 0.6586, 0.5176); // #22a884
    vec3 c4 = vec3(0.4775, 0.8214, 0.3182); // #7ad151
    vec3 c5 = vec3(0.9932, 0.9062, 0.1439); // #fde725
    float s = c * 5.0;
    if (s < 1.0) return mix(c0, c1, s);
    if (s < 2.0) return mix(c1, c2, s - 1.0);
    if (s < 3.0) return mix(c2, c3, s - 2.0);
    if (s < 4.0) return mix(c3, c4, s - 3.0);
    return mix(c4, c5, s - 4.0);
  }

  void main() {
    vec3 N = normalize(vWorldNorm);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = max(0.0, dot(N, V));
    float fresnel = pow(1.0 - ndv, 3.2);

    vec3 col = vec3(0.5);

    if (uMode == 0) {
      // === 1. G10 LAYERS (CNC-milled flat planar G10 sheet slicing through the 3D blade) ===
      float sheetCoordMm = dot(vWorldPos, uSheetNormal) * 10.0 - uSheetOriginMm;
      float ply = sheetCoordMm / max(0.04, uPlyPitch);
      float fw = max(fwidth(ply), 0.02);
      float phase = fract(ply);
      float wave = 0.5 - 0.5 * cos(phase * 6.2831853);
      float plateau = smoothstep(0.12, 0.40, phase) * (1.0 - smoothstep(0.60, 0.88, phase));
      float softBand = mix(wave, plateau, 0.32);
      float aaFade = clamp(1.0 - fw * 1.25, 0.0, 1.0);
      float band = mix(0.5, softBand, aaFade);
      float seam = (1.0 - smoothstep(0.0, max(0.14, fw * 2.2), min(phase, 1.0 - phase))) * aaFade;

      float thickNorm = clamp((vThick - uMinThick) / max(0.5, uMaxThick - uMinThick), 0.0, 1.0);
      vec3 baseMint = mix(vec3(0.64, 0.80, 0.72), vec3(0.42, 0.67, 0.56), pow(thickNorm, 0.82));

      float c = uPlyContrast;
      vec3 glassTint = vec3(0.085, 0.065, 0.072) * c;
      vec3 resinTint = vec3(-0.095, -0.062, -0.075) * c;
      vec3 albedo = baseMint + mix(resinTint, glassTint, band);
      albedo -= vec3(0.05, 0.035, 0.04) * seam * c;

      vec2 sheetUvMm = vec2(dot(vWorldPos, uSheetU), dot(vWorldPos, uSheetV)) * 10.0;
      float wv = (glassWeave(sheetUvMm) - 0.5) * 0.05 * uWeave;
      albedo += vec3(wv * 0.75, wv, wv * 0.85);

      vec3 L1 = normalize(uStudioKey);
      vec3 L2 = normalize(uStudioFill);
      float diff1 = max(0.0, dot(N, L1));
      float diff2 = max(0.0, dot(N, L2)) * 0.22;
      vec3 H1 = normalize(L1 + V);
      float spec = pow(max(0.0, dot(N, H1)), 34.0) * 0.18;
      float edgeGlow = exp(-vThick * 0.48) * 0.07;
      col =
        albedo * (0.36 + diff1 * 0.44 + diff2) +
        vec3(0.88, 0.96, 0.91) * (spec + fresnel * 0.12 + edgeGlow);
    } else if (uMode == 1) {
      // === 2. TRANSLUCENT (Beer-Lambert optical thickness absorption) ===
      float pathLen = vThick / max(0.42, ndv);
      float trans = exp(-uDensity * pathLen);
      float glow = clamp(trans * (0.48 + uBacklight * 0.68), 0.0, 1.0);

      vec3 deepCol;
      vec3 brightCol;
      vec3 edgeTint;
      if (uTint == 0) {
        deepCol = vec3(0.05, 0.21, 0.16);
        brightCol = vec3(0.50, 0.76, 0.66);
        edgeTint = vec3(0.68, 0.88, 0.80);
      } else if (uTint == 1) {
        deepCol = vec3(0.22, 0.025, 0.03);
        brightCol = vec3(0.78, 0.26, 0.17);
        edgeTint = vec3(0.88, 0.44, 0.30);
      } else {
        deepCol = vec3(0.34, 0.14, 0.015);
        brightCol = vec3(0.78, 0.61, 0.27);
        edgeTint = vec3(0.88, 0.74, 0.44);
      }

      float weaveTex = (glassWeave(vUvMm) - 0.5) * (0.035 + 0.10 * trans) * uWeave;
      vec3 L1 = normalize(uStudioKey);
      float wrapDiff = max(0.0, (dot(N, L1) + 0.35) / 1.35);
      vec3 H1 = normalize(L1 + V);
      float spec = pow(max(0.0, dot(N, H1)), 52.0) * 0.28;

      vec3 body = mix(deepCol * (0.46 + wrapDiff * 0.50), brightCol, pow(glow, 0.92));
      body += edgeTint * pow(trans, 2.2) * uBacklight * 0.18;
      body += vec3(weaveTex);

      float grazingEdge = pow(1.0 - ndv, 4.5);
      body = mix(body, deepCol * 0.42, grazingEdge * 0.55);
      col = body + vec3(0.95, 0.94, 0.92) * (spec + fresnel * 0.12);
    } else if (uMode == 2) {
      // === 3. SHADED (Light-grey matte studio clay) ===
      vec3 L = normalize(uKeyDir);
      vec3 Lfill = normalize(uFillDir);
      float diff = max(0.0, dot(N, L));
      float fill = max(0.0, dot(N, Lfill)) * 0.14;
      float hemi = (N.z * 0.5 + 0.5) * 0.14;

      vec3 H = normalize(L + V);
      float matteSpec = pow(max(0.0, dot(N, H)), 20.0) * 0.22;

      vec3 clay = vec3(0.84, 0.83, 0.81);
      col =
        clay * (0.16 + diff * 0.82 + fill + hemi) +
        vec3(0.98, 0.97, 0.95) * (matteSpec + fresnel * 0.10);
    } else {
      // === 4. VIRIDIS (Perceptually uniform local thickness heatmap + subtle iso-contours) ===
      float span = max(0.2, uMaxThick - uMinThick);
      float t = clamp((vThick - uMinThick) / span, 0.0, 1.0);
      vec3 ramp = viridis(t);

      // Subtle 1 mm iso-thickness contour hairlines to read foil symmetry at a glance
      float iso = vThick;
      float fw = max(fwidth(iso), 0.015);
      float distToLine = abs(fract(iso + 0.5) - 0.5);
      float isoLine = (1.0 - smoothstep(0.0, max(0.03, fw * 1.4), distToLine)) * clamp(1.0 - fw * 2.0, 0.0, 1.0);
      ramp = mix(ramp, ramp * 0.72, isoLine * 0.35);

      vec3 L1 = normalize(uStudioKey);
      vec3 L2 = normalize(uStudioFill);
      float diff1 = max(0.0, dot(N, L1));
      float diff2 = max(0.0, dot(N, L2)) * 0.22;
      vec3 H1 = normalize(L1 + V);
      float spec = pow(max(0.0, dot(N, H1)), 28.0) * 0.14;
      col = ramp * (0.64 + diff1 * 0.34 + diff2) + vec3(1.0) * (spec + fresnel * 0.08);
    }

    float outAlpha = uAlpha < 0.99 ? clamp(uAlpha + fresnel * 0.22, 0.0, 0.78) : 1.0;
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), outAlpha);
  }
`;

/** Create a ShaderMaterial configured for OpenFinShaper's 3D fin inspection modes. */
export const createFinBladeMaterial = (): ShaderMaterial =>
  new ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: DoubleSide,
    toneMapped: false,
    uniforms: {
      uMode: { value: 0 },
      uTint: { value: 0 },
      uSheetNormal: { value: new Vector3(0, 1, 0) },
      uSheetU: { value: new Vector3(1, 0, 0) },
      uSheetV: { value: new Vector3(0, 0, 1) },
      uSheetOriginMm: { value: 0 },
      uPlyPitch: { value: 0.3 },
      uPlyContrast: { value: 0.35 },
      uWeave: { value: 0.4 },
      uDensity: { value: 0.42 },
      uBacklight: { value: 0.58 },
      uMinThick: { value: 0.8 },
      uMaxThick: { value: 8.0 },
      uKeyDir: { value: new Vector3(0.55, 0.65, 0.52).normalize() },
      uFillDir: { value: new Vector3(-0.6, -0.45, -0.35).normalize() },
      uStudioKey: { value: new Vector3(0.45, 0.72, 0.55).normalize() },
      uStudioFill: { value: new Vector3(-0.6, -0.45, 0.3).normalize() },
      uAlpha: { value: 1.0 },
    },
  });

/** Contrasting section-cut outline colour tailored to the active blade visual mode. */
export const sectionCutColor = (opts: {
  mode: FinDisplayMode;
  tint: FinTranslucentTint;
  zebra: boolean;
  viridis: boolean;
  hasSections: boolean;
}): string => {
  if (opts.zebra) return '#FF3B6B';
  if (opts.viridis) return '#FFFFFF';
  // When section cuts are active without Zebra/Viridis, the blade loads Shaded view (matte light grey)
  if (opts.hasSections || opts.mode === 'shaded') return '#22D3EE';
  if (opts.mode === 'g10') return '#FF5E42';
  if (opts.tint === 'red') return '#00C8E8';
  if (opts.tint === 'amber') return '#2563EB';
  return '#E03A2E';
};
