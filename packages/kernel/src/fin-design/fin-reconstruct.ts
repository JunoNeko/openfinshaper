// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Reverse-engineer a 3D fin mesh (imported from STEP, IGES, or STL) into an editable
 * parametric {@link FinDesign}.
 *
 * Pure kernel code (no DOM, React, Three.js, or WASM dependencies): accepts raw indexed
 * triangle meshes in centimetres, isolates the blade solid, auto-detects orientation
 * (span, chord, leading edge, outside face), slices the blade horizontally, and fits:
 * - outline spline (preserving sharp raised-rear overhang corners when present),
 * - base cant and optional cant line (when the upper blade bends or twists),
 * - base foil section (symmetric, flat-inside, or double-foiled) plus optional control
 *   sections when the foil shape changes significantly up the span,
 * - thickness taper curve mapped along the smooth blade's thickness spine,
 * and measures the resulting 3D surface deviation (mm) against the imported blade mesh.
 */
import { splineFromKnots, type Spline } from '../bezier-spline';
import { DEG_TO_RAD, RAD_TO_DEG } from '../constants';
import { knot } from '../knot';
import type { BoardMesh } from '../mesh';
import { vec2, type Vec2 } from '../vec2';
import {
  FIN_MAX_CANT,
  FIN_MIN_SLICE_CANT,
  FIN_MIN_THICKNESS,
  FIN_MIN_THICKNESS_LIMITS,
  FIN_SLICE_MIN_GAP,
  defaultFinBase,
  finOutward,
  type FinCantLine,
  type FinDesign,
  type FinHand,
  type FinPosition,
  type FinSection,
  type FinSlice,
} from './fin-design';
import { splineExtremes } from './curve-shape';
import { FIN_SLICE_REACH, cantLineReach, twistAt } from './blade';
import { clearanceAt, finClearanceShortfall, rearClearance } from './fin-clearance';
import { flatFace } from './fin-defaults';
import { FIN_MESH_PREVIEW, finMesh } from './fin-mesh';
import { placeOnBase } from './fin-placement';
import { validateFinDesign, type FinIssue } from './fin-rules';
import { futuresKind, type FinBase } from './fin-tab';
import { sliceMesh } from './mesh-slice';
import { smoothBlade } from './smooth-blade';

/** One raw 3D triangle mesh from a CAD or STL file, in centimetres. */
export interface ImportMesh3D {
  readonly name?: string;
  /** Flat XYZ vertex coordinates (cm). */
  readonly positions: Float32Array;
  /** Triangle indices. */
  readonly indices: Uint32Array;
}

/** Summary of one solid in an imported 3D file (for the import dialog's solid picker). */
export interface ImportSolidInfo {
  readonly index: number;
  readonly name: string;
  readonly triangleCount: number;
  /** Bounding box dimensions in file axes (cm). */
  readonly size: readonly [number, number, number];
  /** Suggested role based on geometry and name. */
  readonly likelyBlade: boolean;
}

/** Optional overrides supplied by the user in the 3D import dialog. */
export interface FinImportOptions {
  /** Which solid index to reconstruct (default: auto-selected blade solid). */
  readonly solidIndex?: number;
  /** Target fin position (default: auto-detected from foil symmetry & filename hints). */
  readonly position?: FinPosition;
  /** Target hand (`'left' | 'right'`, ignored for `'centre'`). */
  readonly hand?: FinHand;
  /** Target OFS tab base (default: auto-detected from filename hints or position). */
  readonly base?: FinBase;
  /** Flip detected leading/trailing edge direction along the chord axis. */
  readonly flipChord?: boolean;
  /** Flip detected root/tip direction along the span axis. */
  readonly flipSpan?: boolean;
  /** Flip detected outside/inside face across the thickness axis. */
  readonly flipSide?: boolean;
  /**
   * Optional cut plane along the detected span axis (cm above the solid's minimum) below
   * which tab geometry is stripped when the file is a single merged solid.
   */
  readonly baseCutCm?: number;
  /** Optional filename (used only as a soft hint for default hand/base). */
  readonly fileName?: string;
}

/** Fit quality metrics comparing the imported 3D blade mesh to the reconstructed OFS fin. */
export interface FinImportFitMetrics {
  /** Root-mean-square lateral surface error across sampled blade slices (mm). */
  readonly rmsMm: number;
  /** 95th-percentile surface error across sampled blade slices (mm). */
  readonly p95Mm: number;
  /** Maximum surface error across sampled blade slices (mm). */
  readonly maxMm: number;
}

/** Result of reconstructing a {@link FinDesign} from imported 3D meshes. */
export interface FinReconstructResult {
  readonly design: FinDesign;
  readonly solids: readonly ImportSolidInfo[];
  readonly selectedSolidIndex: number;
  /** Detected raw blade bounds along span before cutting (cm). */
  readonly rawSpanRange: readonly [number, number];
  /** Applied base cut offset above `rawSpanRange[0]` (cm). */
  readonly appliedBaseCutCm: number;
  readonly detectedSymmetric: boolean;
  readonly detectedRaisedRear: boolean;
  readonly detectedCutaway: boolean;
  readonly detectedCantLine: boolean;
  readonly detectedControlSections: number;
  readonly fit: FinImportFitMetrics;
  readonly issues: readonly FinIssue[];
  readonly warnings: readonly string[];
}

type AxisIdx = 0 | 1 | 2;

interface BBox {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly center: readonly [number, number, number];
}

const bboxOf = (positions: Float32Array): BBox => {
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return {
    min: [x0, y0, z0],
    max: [x1, y1, z1],
    size: [x1 - x0, y1 - y0, z1 - z0],
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  };
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Inspect every solid in the file and pick the most likely fin blade. */
export const analyzeImportSolids = (
  meshes: readonly ImportMesh3D[],
): { readonly solids: ImportSolidInfo[]; readonly bestIndex: number } => {
  let bestIndex = 0;
  let bestScore = -Infinity;
  const scores: number[] = [];

  const solids: ImportSolidInfo[] = meshes.map((m, index) => {
    const bb = bboxOf(m.positions);
    const sorted = [...bb.size].sort((a, b) => a - b);
    const thin = Math.max(0.05, sorted[0]!);
    const mid = sorted[1]!;
    const tall = sorted[2]!;
    const area = mid * tall;
    const aspect = tall / thin;
    let score = area * Math.min(20, aspect);
    const name = m.name?.trim() || `Solid ${index + 1}`;
    if (/blade|fin/i.test(name) && !/base|tab|box|plug/i.test(name)) score *= 2.5;
    if (/base|tab|box|plug|screw|pin/i.test(name)) score *= 0.15;
    scores.push(score);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
    return {
      index,
      name,
      triangleCount: Math.floor(m.indices.length / 3),
      size: bb.size,
      likelyBlade: false,
    };
  });

  return {
    solids: solids.map((s, i) => ({ ...s, likelyBlade: i === bestIndex })),
    bestIndex,
  };
};

/** Parse soft default hints for base and hand from a filename (user can always override). */
export const hintsFromFileName = (
  fileName?: string,
): { readonly hand?: FinHand; readonly position?: FinPosition; readonly base?: FinBase } => {
  if (!fileName) return {};
  const lower = fileName.toLowerCase();
  const base: FinBase | undefined = /gbox|g-box/.test(lower)
    ? 'gbox'
    : /modii/.test(lower)
      ? 'modii'
      : /us[-_ ]?box|single[-_ ]?box|longboard/.test(lower)
        ? 'us-box'
        : /fcs[-_ ]?single/.test(lower)
          ? 'fcs-single'
          : /fcs/.test(lower)
            ? 'fcs-1'
            : /canard|twinzer/.test(lower)
              ? 'futures-canard'
              : /futures/.test(lower)
                ? /cent(re|er)|rear|trailer/.test(lower)
                  ? 'futures-centre'
                  : 'futures-side'
                : undefined;
  const position: FinPosition | undefined = /cent(re|er)|single|trailer/.test(lower)
    ? 'centre'
    : /quad[-_ ]?rear|rear/.test(lower)
      ? 'quad-rear'
      : /left|right|twin|side|keel|quad[-_ ]?front/.test(lower)
        ? 'side'
        : undefined;
  const hand: FinHand | undefined = /\bleft\b|[-_]left[-_.]|[-_]l[-_.]/.test(lower)
    ? 'left'
    : /\bright\b|[-_]right[-_.]|[-_]r[-_.]/.test(lower)
      ? 'right'
      : undefined;
  return {
    ...(hand ? { hand } : {}),
    ...(position ? { position } : {}),
    ...(base ? { base } : {}),
  };
};

/**
 * Determine which raw coordinate axis is thickness, span (up), and chord (fore-aft),
 * plus the natural sign along span (+1 = root at min, tip at max; -1 = flipped).
 */
const detectAxes = (
  blade: ImportMesh3D,
  otherMeshes: readonly ImportMesh3D[],
): {
  readonly thickAxis: AxisIdx;
  readonly spanAxis: AxisIdx;
  readonly chordAxis: AxisIdx;
  readonly spanSign: 1 | -1;
} => {
  const bb = bboxOf(blade.positions);
  const order: AxisIdx[] = ([0, 1, 2] as AxisIdx[]).sort((a, b) => bb.size[a]! - bb.size[b]!);
  const thickAxis = order[0]!;
  const candA = order[1]!;
  const candB = order[2]!;

  // 1. If a separate tab/base solid is present, it sits directly under the blade along span.
  if (otherMeshes.length > 0) {
    let bestAxis: AxisIdx | null = null;
    let bestSep = 0;
    let bestSign: 1 | -1 = 1;
    for (const om of otherMeshes) {
      const ob = bboxOf(om.positions);
      for (const ax of [candA, candB] as const) {
        // Tab below blade min => blade grows in +ax; tab above blade max => blade grows in -ax.
        const belowGap = bb.min[ax]! - ob.center[ax]!;
        const aboveGap = ob.center[ax]! - bb.max[ax]!;
        if (belowGap > bestSep && ob.max[ax]! <= bb.min[ax]! + 0.5) {
          bestSep = belowGap;
          bestAxis = ax;
          bestSign = 1;
        }
        if (aboveGap > bestSep && ob.min[ax]! >= bb.max[ax]! - 0.5) {
          bestSep = aboveGap;
          bestAxis = ax;
          bestSign = -1;
        }
      }
    }
    if (bestAxis !== null) {
      const chordAxis: AxisIdx = bestAxis === candA ? candB : candA;
      return { thickAxis, spanAxis: bestAxis, chordAxis, spanSign: bestSign };
    }
  }

  // 2. Otherwise compare thickness at the two ends of each candidate axis:
  // along span, the root end is thick and the tip end is thin; along chord, both ends are thin.
  const endSpread = (ax: AxisIdx) => {
    const lo = bb.min[ax]!;
    const hi = bb.max[ax]!;
    const span = Math.max(1e-6, hi - lo);
    const band = span * 0.14;
    let loMin = Infinity;
    let loMax = -Infinity;
    let hiMin = Infinity;
    let hiMax = -Infinity;
    const p = blade.positions;
    for (let i = 0; i < p.length; i += 3) {
      const v = p[i + ax]!;
      const t = p[i + thickAxis]!;
      if (v <= lo + band) {
        if (t < loMin) loMin = t;
        if (t > loMax) loMax = t;
      }
      if (v >= hi - band) {
        if (t < hiMin) hiMin = t;
        if (t > hiMax) hiMax = t;
      }
    }
    const loT = loMax > loMin ? loMax - loMin : 0;
    const hiT = hiMax > hiMin ? hiMax - hiMin : 0;
    const ratio = Math.max(loT, hiT) / Math.max(0.05, Math.min(loT, hiT));
    return { loT, hiT, ratio, diff: Math.abs(loT - hiT) };
  };

  const sA = endSpread(candA);
  const sB = endSpread(candB);
  const scoreA = sA.ratio * sA.diff;
  const scoreB = sB.ratio * sB.diff;
  const spanAxis: AxisIdx = scoreA > scoreB ? candA : candB;
  const chordAxis: AxisIdx = spanAxis === candA ? candB : candA;
  const win = spanAxis === candA ? sA : sB;
  const spanSign: 1 | -1 = win.loT >= win.hiT ? 1 : -1;
  return { thickAxis, spanAxis, chordAxis, spanSign };
};

/** Re-map a raw mesh into `(chord, thick, span)` with `span` starting at `0` (after optional cut). */
const remapMesh = (
  mesh: ImportMesh3D,
  chordAxis: AxisIdx,
  thickAxis: AxisIdx,
  spanAxis: AxisIdx,
  chordSign: 1 | -1,
  thickSign: 1 | -1,
  spanSign: 1 | -1,
  spanOffset: number,
): BoardMesh => {
  const src = mesh.positions;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i + chordAxis]! * chordSign;
    out[i + 1] = src[i + thickAxis]! * thickSign;
    out[i + 2] = src[i + spanAxis]! * spanSign - spanOffset;
  }
  return { positions: out, normals: new Float32Array(0), indices: mesh.indices };
};

/**
 * For a single merged mesh that may contain a tab below the blade, estimate where the
 * blade root sits above `zMin = 0`. Returns `0` when no tab protrusion is detected.
 */
const detectBaseCut = (mesh: BoardMesh, totalSpan: number, hasOtherSolids: boolean): number => {
  if (hasOtherSolids || totalSpan < 4) return 0;
  // Sample chord width across the bottom 25% of the solid. A Futures/FCS/Gbox tab creates
  // a sharp step in chord or a sudden drop in width below the root plane.
  const steps = 25;
  const maxCheck = Math.min(3.5, totalSpan * 0.25);
  const chords: number[] = [];
  const zs: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const z = (i / steps) * maxCheck;
    const segs = sliceMesh(mesh, 'z', z);
    if (segs.length < 6) {
      chords.push(0);
    } else {
      let x0 = Infinity;
      let x1 = -Infinity;
      for (let k = 0; k < segs.length; k += 3) {
        const x = segs[k]!;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
      }
      chords.push(x1 - x0);
    }
    zs.push(z);
  }
  // Check if chord jumps by > 18% between adjacent slices in the bottom 2.6 cm (typical tab height 1.2–2.5 cm).
  let bestJump = 0;
  let cutZ = 0;
  for (let i = 1; i < chords.length; i++) {
    const prev = chords[i - 1]!;
    const cur = chords[i]!;
    if (prev > 1 && cur > prev * 1.18 && zs[i]! <= 2.7) {
      const jump = cur - prev;
      if (jump > bestJump) {
        bestJump = jump;
        cutZ = (zs[i - 1]! + zs[i]!) / 2;
      }
    }
  }
  return cutZ;
};

const FOIL_SAMPLES = 48;

/** Cosine-spaced chord fractions u in [0, 1] (dense near leading & trailing edges). */
const CHORD_US: readonly number[] = Array.from(
  { length: FOIL_SAMPLES + 1 },
  (_, i) => 0.5 * (1 - Math.cos((Math.PI * i) / FOIL_SAMPLES)),
);

interface RawSlice {
  readonly z: number;
  readonly leX: number;
  readonly teX: number;
  readonly chord: number;
  /** `yPlus(u)` and `yMinus(u)` at `CHORD_US` (u = 0 at LE, u = 1 at TE). */
  readonly yPlus: Float64Array;
  readonly yMinus: Float64Array;
  readonly maxThick: number;
  /** Chord fraction u where max thickness occurs. */
  readonly peakU: number;
  readonly yLe: number;
  readonly yTe: number;
}

/** Intersect slice segments with vertical line x = targetX, returning [yMin, yMax] or null. */
const sliceYRangeAtX = (segs: readonly number[], targetX: number): [number, number] | null => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < segs.length; i += 6) {
    const x0 = segs[i]!;
    const x1 = segs[i + 3]!;
    if ((x0 - targetX) * (x1 - targetX) > 0) continue;
    const dx = x1 - x0;
    const t = Math.abs(dx) > 1e-12 ? (targetX - x0) / dx : 0.5;
    if (t < -1e-6 || t > 1 + 1e-6) continue;
    const y = segs[i + 1]! + (segs[i + 4]! - segs[i + 1]!) * clamp(t, 0, 1);
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  return hi >= lo ? [lo, hi] : null;
};

/** Sample one horizontal slice at height `z` (cm). */
const sampleSlice = (mesh: BoardMesh, z: number): RawSlice | null => {
  const segs = sliceMesh(mesh, 'z', z);
  if (segs.length < 12) return null;
  let teX = Infinity;
  let leX = -Infinity;
  for (let i = 0; i < segs.length; i += 3) {
    const x = segs[i]!;
    if (x < teX) teX = x;
    if (x > leX) leX = x;
  }
  const chord = leX - teX;
  if (!(chord > 0.15)) return null;

  const n = CHORD_US.length;
  const yPlus = new Float64Array(n);
  const yMinus = new Float64Array(n);
  const valid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const u = CHORD_US[i]!;
    // Inset endpoints by 0.2% of chord to avoid missing the exact tangent tip vertex.
    const uClamped = clamp(u, 0.002, 0.998);
    const x = leX - uClamped * chord;
    const rng = sliceYRangeAtX(segs, x);
    if (rng) {
      yMinus[i] = rng[0];
      yPlus[i] = rng[1];
      valid[i] = 1;
    }
  }
  // Fill any rare missing sample by linear interpolation from neighbours.
  let firstValid = -1;
  let lastValid = -1;
  for (let i = 0; i < n; i++) {
    if (valid[i]) {
      if (firstValid < 0) firstValid = i;
      lastValid = i;
    }
  }
  if (firstValid < 0 || lastValid - firstValid < 6) return null;
  for (let i = 0; i < firstValid; i++) {
    yMinus[i] = yMinus[firstValid]!;
    yPlus[i] = yPlus[firstValid]!;
  }
  for (let i = lastValid + 1; i < n; i++) {
    yMinus[i] = yMinus[lastValid]!;
    yPlus[i] = yPlus[lastValid]!;
  }
  for (let i = firstValid + 1; i < lastValid; i++) {
    if (valid[i]) continue;
    let j = i + 1;
    while (j < lastValid && !valid[j]) j++;
    const a = i - 1;
    const t = (i - a) / (j - a);
    yMinus[i] = yMinus[a]! + (yMinus[j]! - yMinus[a]!) * t;
    yPlus[i] = yPlus[a]! + (yPlus[j]! - yPlus[a]!) * t;
  }

  let maxThick = 0;
  let peakU = 0.35;
  for (let i = 1; i < n - 1; i++) {
    const t = yPlus[i]! - yMinus[i]!;
    if (t > maxThick) {
      maxThick = t;
      peakU = CHORD_US[i]!;
    }
  }
  if (!(maxThick > 0.01)) return null;

  const yLe = (yPlus[0]! + yMinus[0]!) / 2;
  const yTe = (yPlus[n - 1]! + yMinus[n - 1]!) / 2;
  return { z, leX, teX, chord, yPlus, yMinus, maxThick, peakU, yLe, yTe };
};

/**
 * Fit one endpoint-constrained cubic Bézier segment `[p0, c1, c2, p3]` to ordered points
 * `pts` (at least 2 points), clamping interior handles to keep the curve monotonic along
 * `monoAxis` when requested.
 */
const fitSingleCubic = (
  pts: readonly Vec2[],
  monoAxis?: 'x' | 'y',
): readonly [Vec2, Vec2, Vec2, Vec2] => {
  const p0 = pts[0]!;
  const p3 = pts[pts.length - 1]!;
  if (pts.length <= 2) {
    return [
      p0,
      vec2(p0.x + (p3.x - p0.x) / 3, p0.y + (p3.y - p0.y) / 3),
      vec2(p0.x + ((p3.x - p0.x) * 2) / 3, p0.y + ((p3.y - p0.y) * 2) / 3),
      p3,
    ];
  }
  // Chord-length parameterization.
  const n = pts.length;
  const ts = new Float64Array(n);
  let total = 0;
  for (let i = 1; i < n; i++) {
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    ts[i] = total;
  }
  if (!(total > 1e-12)) {
    return [p0, p0, p3, p3];
  }
  for (let i = 1; i < n; i++) ts[i] = ts[i]! / total;

  // Minimize sum_i || B1(t)*c1 + B2(t)*c2 - (pts[i] - B0(t)*p0 - B3(t)*p3) ||^2 (2x2 normal eq).
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let bx1 = 0;
  let bx2 = 0;
  let by1 = 0;
  let by2 = 0;
  for (let i = 1; i < n - 1; i++) {
    const t = ts[i]!;
    const u = 1 - t;
    const b0 = u * u * u;
    const b1 = 3 * u * u * t;
    const b2 = 3 * u * t * t;
    const b3 = t * t * t;
    const rx = pts[i]!.x - b0 * p0.x - b3 * p3.x;
    const ry = pts[i]!.y - b0 * p0.y - b3 * p3.y;
    a11 += b1 * b1;
    a12 += b1 * b2;
    a22 += b2 * b2;
    bx1 += b1 * rx;
    bx2 += b2 * rx;
    by1 += b1 * ry;
    by2 += b2 * ry;
  }
  const det = a11 * a22 - a12 * a12;
  let c1: Vec2;
  let c2: Vec2;
  if (Math.abs(det) > 1e-12) {
    c1 = vec2((a22 * bx1 - a12 * bx2) / det, (a22 * by1 - a12 * by2) / det);
    c2 = vec2((-a12 * bx1 + a11 * bx2) / det, (-a12 * by1 + a11 * by2) / det);
  } else {
    c1 = vec2(p0.x + (p3.x - p0.x) / 3, p0.y + (p3.y - p0.y) / 3);
    c2 = vec2(p0.x + ((p3.x - p0.x) * 2) / 3, p0.y + ((p3.y - p0.y) * 2) / 3);
  }

  // Clamp handles along the monotonic axis to [min(p0, p3), max(p0, p3)] so Bernstein
  // monotonicity guarantees zero sign reversals.
  if (monoAxis === 'x') {
    const lo = Math.min(p0.x, p3.x);
    const hi = Math.max(p0.x, p3.x);
    c1 = vec2(clamp(c1.x, lo, hi), c1.y);
    c2 = vec2(clamp(c2.x, lo, hi), c2.y);
  } else if (monoAxis === 'y') {
    const lo = Math.min(p0.y, p3.y);
    const hi = Math.max(p0.y, p3.y);
    c1 = vec2(c1.x, clamp(c1.y, lo, hi));
    c2 = vec2(c2.x, clamp(c2.y, lo, hi));
  }
  return [p0, c1, c2, p3];
};

/** Max Euclidean error of a fitted cubic against its sample points. */
const cubicMaxError = (
  [p0, c1, c2, p3]: readonly [Vec2, Vec2, Vec2, Vec2],
  pts: readonly Vec2[],
): { readonly err: number; readonly worstIdx: number } => {
  const n = pts.length;
  let total = 0;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    cum[i] = total;
  }
  if (!(total > 1e-12)) return { err: 0, worstIdx: Math.floor(n / 2) };
  let err = 0;
  let worstIdx = Math.floor(n / 2);
  for (let i = 1; i < n - 1; i++) {
    const t = cum[i]! / total;
    const u = 1 - t;
    const x = u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x;
    const y = u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y;
    const d = Math.hypot(x - pts[i]!.x, y - pts[i]!.y);
    if (d > err) {
      err = d;
      worstIdx = i;
    }
  }
  return { err, worstIdx };
};

/**
 * Recursively fit a chain of cubic Béziers to `pts` up to `maxSegs` segments or `tol`
 * error, preserving monotonicity along `monoAxis`.
 */
const fitCubicChain = (
  pts: readonly Vec2[],
  tol: number,
  maxSegs: number,
  monoAxis?: 'x' | 'y',
): (readonly [Vec2, Vec2, Vec2, Vec2])[] => {
  const seg = fitSingleCubic(pts, monoAxis);
  if (maxSegs <= 1 || pts.length <= 4) return [seg];
  const { err, worstIdx } = cubicMaxError(seg, pts);
  if (err <= tol) return [seg];
  const split = clamp(worstIdx, 2, pts.length - 3);
  const leftBudget = Math.max(1, Math.floor(maxSegs / 2));
  const rightBudget = Math.max(1, maxSegs - leftBudget);
  return [
    ...fitCubicChain(pts.slice(0, split + 1), tol, leftBudget, monoAxis),
    ...fitCubicChain(pts.slice(split), tol, rightBudget, monoAxis),
  ];
};

/** Convert a list of connected cubic segments into a {@link Spline}, smoothing interior C¹ joins. */
const segmentsToSpline = (
  segs: readonly (readonly [Vec2, Vec2, Vec2, Vec2])[],
  sharpJoinIndices: ReadonlySet<number> = new Set(),
  monoAxis?: 'x' | 'y',
): Spline => {
  const n = segs.length;
  const knots = [];
  for (let i = 0; i <= n; i++) {
    const end = i === 0 ? segs[0]![0] : segs[i - 1]![3];
    let prev = i === 0 ? end : segs[i - 1]![2];
    let next = i === n ? end : segs[i]![1];
    const smooth = i > 0 && i < n && !sharpJoinIndices.has(i);
    if (smooth) {
      // Only blend tangents across smooth joins that are already close to collinear;
      // rotating a sharp bend after least-squares fitting pulls the spline off the points.
      const vin = vec2(end.x - prev.x, end.y - prev.y);
      const vout = vec2(next.x - end.x, next.y - end.y);
      const lin = Math.hypot(vin.x, vin.y);
      const lout = Math.hypot(vout.x, vout.y);
      const cosAng =
        lin > 1e-9 && lout > 1e-9 ? (vin.x * vout.x + vin.y * vout.y) / (lin * lout) : -1;
      if (cosAng > 0.85) {
        const tx = vin.x / lin + vout.x / lout;
        const ty = vin.y / lin + vout.y / lout;
        const tlen = Math.hypot(tx, ty);
        if (tlen > 1e-9) {
          let ux = tx / tlen;
          let uy = ty / tlen;
          if (monoAxis === 'x' && ux < 0) {
            ux = 0;
            uy = Math.sign(uy) || 1;
          }
          prev = vec2(end.x - ux * lin, end.y - uy * lin);
          next = vec2(end.x + ux * lout, end.y + uy * lout);
          if (monoAxis === 'x') {
            const pLo = Math.min(segs[i - 1]![0].x, end.x);
            const pHi = Math.max(segs[i - 1]![0].x, end.x);
            const nLo = Math.min(end.x, segs[i]![3].x);
            const nHi = Math.max(end.x, segs[i]![3].x);
            prev = vec2(clamp(prev.x, pLo, pHi), prev.y);
            next = vec2(clamp(next.x, nLo, nHi), next.y);
          } else if (monoAxis === 'y') {
            const pLo = Math.min(segs[i - 1]![0].y, end.y);
            const pHi = Math.max(segs[i - 1]![0].y, end.y);
            const nLo = Math.min(end.y, segs[i]![3].y);
            const nHi = Math.max(end.y, segs[i]![3].y);
            prev = vec2(prev.x, clamp(prev.y, pLo, pHi));
            next = vec2(next.x, clamp(next.y, nLo, nHi));
          }
        }
        knots.push(knot(end, prev, next, true));
        continue;
      }
    }
    knots.push(knot(end, prev, next, false));
  }
  return splineFromKnots(knots);
};

/** Fit a smooth normalized foil face spline from `(0, 0)` to `(1, 0)` through `ys[i]` at `CHORD_US[i]`. */
const fitFoilFaceSpline = (ys: Float64Array, peakIdx: number): Spline => {
  const n = CHORD_US.length;
  const peakVal = Math.max(1e-4, Math.abs(ys[peakIdx] ?? 0));
  // Fit in aspect-balanced (x, y / peakVal) space so thin symmetric foils keep accurate nose curvature.
  const yScale = 0.25 / peakVal;
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const y = i === 0 || i === n - 1 ? 0 : ys[i]! * yScale;
    pts.push(vec2(CHORD_US[i]!, y));
  }
  const split = clamp(peakIdx, 3, n - 4);
  const segA = fitSingleCubic(pts.slice(0, split + 1), 'x');
  const segB = fitSingleCubic(pts.slice(split), 'x');
  const foilTol = 0.005;
  const leftSegs =
    cubicMaxError(segA, pts.slice(0, split + 1)).err > foilTol
      ? fitCubicChain(pts.slice(0, split + 1), foilTol * 0.8, 2, 'x')
      : [segA];
  const rightSegs =
    cubicMaxError(segB, pts.slice(split)).err > foilTol
      ? fitCubicChain(pts.slice(split), foilTol * 0.8, 2, 'x')
      : [segB];
  const unscale = (p: Vec2): Vec2 => vec2(p.x, p.y / yScale);
  const unscaled = [...leftSegs, ...rightSegs].map(
    ([p0, c1, c2, p3]) => [unscale(p0), unscale(c1), unscale(c2), unscale(p3)] as const,
  );
  return segmentsToSpline(unscaled, new Set(), 'x');
};

/** Extract a normalized {@link FinSection} from a set of slices (averaged to reduce tessellation noise). */
const extractSectionFromSlices = (
  slices: readonly RawSlice[],
  outward: 1 | -1,
  forceSymmetric: boolean,
): { readonly section: FinSection; readonly isFlatInside: boolean } => {
  const n = CHORD_US.length;
  const outAvg = new Float64Array(n);
  const inAvg = new Float64Array(n);
  let count = 0;

  for (const sl of slices) {
    const chord = sl.chord;
    if (!(chord > 0.2)) continue;
    const outArr = outward > 0 ? sl.yPlus : sl.yMinus;
    const inArr = outward > 0 ? sl.yMinus : sl.yPlus;
    const yLe = sl.yLe;
    const yTe = sl.yTe;
    for (let i = 0; i < n; i++) {
      const u = CHORD_US[i]!;
      const yChord = yLe + (yTe - yLe) * u;
      outAvg[i]! += (outward * (outArr[i]! - yChord)) / chord;
      inAvg[i]! += (outward * (inArr[i]! - yChord)) / chord;
    }
    count++;
  }
  if (count > 0) {
    for (let i = 0; i < n; i++) {
      outAvg[i] = outAvg[i]! / count;
      inAvg[i] = inAvg[i]! / count;
    }
  }

  if (forceSymmetric) {
    const sym = new Float64Array(n);
    for (let i = 0; i < n; i++) sym[i] = Math.max(0, (outAvg[i]! - inAvg[i]!) / 2);
    // Subtract blunt edge half-thickness (minThickness/2) so blade.ts doesn't double-add it.
    const edgeBase = Math.min(sym[0]!, sym[n - 1]!);
    let peakIdx = 1;
    let peakVal = 0;
    for (let i = 1; i < n - 1; i++) {
      const half = Math.max(0, sym[i]! - edgeBase);
      sym[i] = half;
      if (half > peakVal) {
        peakVal = half;
        peakIdx = i;
      }
    }
    return {
      section: { outside: fitFoilFaceSpline(sym, peakIdx), inside: null },
      isFlatInside: false,
    };
  }

  // Check if the inside face is essentially flat by measuring its deviation from a straight
  // line across the interior chord [0.08..0.92] (immune to blunt LE/TE min-thickness offsets).
  let maxThick = 0;
  let outPeakIdx = 1;
  let outPeakVal = -Infinity;
  let inPeakIdx = 1;
  let inPeakAbs = 0;
  let inLo = Infinity;
  let inHi = -Infinity;
  for (let i = 1; i < n - 1; i++) {
    const t = outAvg[i]! - inAvg[i]!;
    if (t > maxThick) maxThick = t;
    const u = CHORD_US[i]!;
    if (u >= 0.08 && u <= 0.92) {
      if (inAvg[i]! < inLo) inLo = inAvg[i]!;
      if (inAvg[i]! > inHi) inHi = inAvg[i]!;
    }
    const absIn = Math.abs(inAvg[i]!);
    if (absIn > inPeakAbs) {
      inPeakAbs = absIn;
      inPeakIdx = i;
    }
    if (outAvg[i]! > outPeakVal) {
      outPeakVal = outAvg[i]!;
      outPeakIdx = i;
    }
  }

  // Fit a line to inAvg across u in [0.08..0.92] to test flatness even if there is slight toe.
  let sU = 0;
  let sV = 0;
  let sUU = 0;
  let sUV = 0;
  let nIn = 0;
  for (let i = 1; i < n - 1; i++) {
    const u = CHORD_US[i]!;
    if (u < 0.08 || u > 0.92) continue;
    const v = inAvg[i]!;
    sU += u;
    sV += v;
    sUU += u * u;
    sUV += u * v;
    nIn++;
  }
  const denIn = nIn * sUU - sU * sU;
  const slopeIn = denIn > 1e-12 ? (nIn * sUV - sU * sV) / denIn : 0;
  const interceptIn = nIn > 0 ? (sV - slopeIn * sU) / nIn : 0;
  let flatDev = 0;
  for (let i = 1; i < n - 1; i++) {
    const u = CHORD_US[i]!;
    if (u < 0.08 || u > 0.92) continue;
    flatDev = Math.max(flatDev, Math.abs(inAvg[i]! - (interceptIn + slopeIn * u)));
  }

  const isFlatInside = flatDev <= Math.max(0.0015, maxThick * 0.035);
  if (isFlatInside) {
    // Re-reference outside face directly against the flat inside face and strip blunt edge minThickness.
    const flatOut = new Float64Array(n);
    for (let i = 0; i < n; i++) flatOut[i] = Math.max(0, outAvg[i]! - inAvg[i]!);
    const edgeBase = Math.min(flatOut[0]!, flatOut[n - 1]!);
    let pIdx = 1;
    let pVal = 0;
    for (let i = 1; i < n - 1; i++) {
      const v = Math.max(0, flatOut[i]! - edgeBase);
      flatOut[i] = v;
      if (v > pVal) {
        pVal = v;
        pIdx = i;
      }
    }
    return {
      section: { outside: fitFoilFaceSpline(flatOut, pIdx), inside: flatFace() },
      isFlatInside: true,
    };
  }

  // Double-foiled / curved inside face: guarantee outside stays >= inside everywhere.
  for (let i = 1; i < n - 1; i++) {
    if (outAvg[i]! < inAvg[i]!) {
      const mid = (outAvg[i]! + inAvg[i]!) / 2;
      outAvg[i] = mid;
      inAvg[i] = mid;
    }
  }
  return {
    section: {
      outside: fitFoilFaceSpline(outAvg, outPeakIdx),
      inside: fitFoilFaceSpline(inAvg, inPeakIdx),
    },
    isFlatInside: false,
  };
};

/** Integrated lateral slide `∫_0^z tan(cant(u)) du` for a candidate cant profile (cm). */
const integrateSlide = (
  depth: number,
  baseCant: number,
  line: FinCantLine | null,
  zs: readonly number[],
): Float64Array => {
  const N = 256;
  const dz = depth / N;
  const dummy = {
    cant: baseCant,
    toe: 0,
    ...(line ? { cantLines: [line] } : {}),
  } as unknown as FinDesign;
  const lean = (z: number) =>
    Math.tan(twistAt(dummy, depth > 0 ? clamp(z / depth, 0, 1) : 0).cant * DEG_TO_RAD);
  const tbl = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) {
    const z0 = (i - 1) * dz;
    tbl[i] = tbl[i - 1]! + (dz / 6) * (lean(z0) + 4 * lean(z0 + dz / 2) + lean(z0 + dz));
  }
  const out = new Float64Array(zs.length);
  for (let k = 0; k < zs.length; k++) {
    const pos = clamp(zs[k]! / depth, 0, 1) * N;
    const i0 = Math.min(N - 1, Math.floor(pos));
    const frac = pos - i0;
    out[k] = tbl[i0]! + (tbl[i0 + 1]! - tbl[i0]!) * frac;
  }
  return out;
};

/** Fit base cant and an optional cant line to lateral slice positions `yOut(z)` (cm). */
const fitCantProfile = (
  slices: readonly RawSlice[],
  depth: number,
  outward: 1 | -1,
  isFlatInside: boolean,
  canHaveBaseCant: boolean,
): { readonly cant: number; readonly cantLines: readonly FinCantLine[] } => {
  const usable = slices.filter((sl) => sl.z >= depth * 0.02 && sl.z <= depth * 0.96);
  if (usable.length < 6) return { cant: 0, cantLines: [] };

  const rawZ = usable.map((sl) => sl.z);
  const rawYAll = usable.map((sl) => {
    const idx = Math.round(clamp(sl.peakU, 0.1, 0.9) * (CHORD_US.length - 1));
    if (isFlatInside) {
      const inArr = outward > 0 ? sl.yMinus : sl.yPlus;
      return outward * inArr[idx]!;
    }
    const yMid = sl.yLe + (sl.yTe - sl.yLe) * CHORD_US[idx]!;
    return outward * yMid;
  });

  // Resample onto 40 uniformly spaced heights so cosine-clustered slices near root/tip
  // never bias the cant or cant-line fit.
  const zLo = rawZ[0]!;
  const zHi = rawZ[rawZ.length - 1]!;
  const U_N = 40;
  const zs: number[] = [];
  const rawY: number[] = [];
  let cursor = 0;
  for (let k = 0; k < U_N; k++) {
    const z = zLo + ((zHi - zLo) * k) / (U_N - 1);
    while (cursor < rawZ.length - 2 && rawZ[cursor + 1]! < z) cursor++;
    const z0 = rawZ[cursor]!;
    const z1 = rawZ[cursor + 1]!;
    const f = z1 > z0 ? clamp((z - z0) / (z1 - z0), 0, 1) : 0;
    zs.push(z);
    rawY.push(rawYAll[cursor]! + (rawYAll[cursor + 1]! - rawYAll[cursor]!) * f);
  }

  // Extrapolate y0 at z = 0 from the lowest 25% of uniform heights.
  const lowCount = Math.max(3, Math.floor(zs.length * 0.25));
  let sZ = 0;
  let sY = 0;
  let sZZ = 0;
  let sZY = 0;
  for (let i = 0; i < lowCount; i++) {
    const z = zs[i]!;
    const y = rawY[i]!;
    sZ += z;
    sY += y;
    sZZ += z * z;
    sZY += z * y;
  }
  const denomLow = lowCount * sZZ - sZ * sZ;
  const lowSlope = denomLow > 1e-9 ? (lowCount * sZY - sZ * sY) / denomLow : 0;
  const y0 = (sY - lowSlope * sZ) / lowCount;
  const ys = rawY.map((y) => y - y0);

  // Full-blade linear fit through (0, 0).
  let fullZZ = 0;
  let fullZY = 0;
  for (let i = 0; i < zs.length; i++) {
    fullZZ += zs[i]! * zs[i]!;
    fullZY += zs[i]! * ys[i]!;
  }
  const fullSlope = fullZZ > 1e-9 ? fullZY / fullZZ : 0;
  const fullCantDeg = canHaveBaseCant
    ? clamp(Math.atan(fullSlope) * RAD_TO_DEG, 0, FIN_MAX_CANT)
    : 0;
  const fullTan = Math.tan(fullCantDeg * DEG_TO_RAD);

  let linearMaxErr = 0;
  let linearRms = 0;
  for (let i = 0; i < zs.length; i++) {
    const e = Math.abs(ys[i]! - zs[i]! * fullTan);
    if (e > linearMaxErr) linearMaxErr = e;
    linearRms += e * e;
  }
  linearRms = Math.sqrt(linearRms / zs.length);

  // If a straight blade fits within 0.45 mm max error, no cant line is needed.
  if (linearMaxErr <= 0.045) {
    return { cant: Math.round(fullCantDeg * 10) / 10, cantLines: [] };
  }

  // Otherwise fit base cant (from the lower blade) + one smooth cant line above it.
  const baseCant = canHaveBaseCant
    ? clamp(Math.round(Math.atan(lowSlope) * RAD_TO_DEG * 10) / 10, 0, FIN_MAX_CANT)
    : 0;

  let bestErr = linearRms;
  let bestLine: FinCantLine | null = null;
  const baseTan = Math.tan(baseCant * DEG_TO_RAD);

  // Estimate upper-blade slope for candidate cant1 values.
  const evalCandidate = (height: number, transition: number, cant1: number): number => {
    const line: FinCantLine = { height, cant: cant1, toe: 0, transition };
    const pred = integrateSlide(depth, baseCant, line, zs);
    let sse = 0;
    for (let i = 0; i < zs.length; i++) {
      const d = ys[i]! - pred[i]!;
      sse += d * d;
    }
    return Math.sqrt(sse / zs.length);
  };

  // For each (height, transition), estimate optimal upper cant analytically from the residual
  // above `height`, then refine cant1 by 1D search.
  const fitCantFor = (height: number, transition: number): { cant1: number; rms: number } => {
    const hZ = height * depth;
    let num = 0;
    let den = 0;
    for (let i = 0; i < zs.length; i++) {
      if (zs[i]! <= hZ) continue;
      const dz = zs[i]! - hZ;
      num += dz * (ys[i]! - baseTan * zs[i]!);
      den += dz * dz;
    }
    const deltaTan = den > 1e-6 ? num / den : 0;
    let cEst = clamp(Math.atan(baseTan + deltaTan) * RAD_TO_DEG, FIN_MIN_SLICE_CANT, FIN_MAX_CANT);
    let rEst = evalCandidate(height, transition, cEst);
    for (const step of [3, 1, 0.25]) {
      for (const dir of [-1, 1]) {
        const cTry = clamp(cEst + dir * step, FIN_MIN_SLICE_CANT, FIN_MAX_CANT);
        const rTry = evalCandidate(height, transition, cTry);
        if (rTry < rEst) {
          cEst = cTry;
          rEst = rTry;
        }
      }
    }
    return { cant1: cEst, rms: rEst };
  };

  for (let h = 0.15; h <= 0.801; h += 0.05) {
    for (let tr = 0.08; tr <= 0.361; tr += 0.07) {
      const maxTr = Math.max(FIN_SLICE_MIN_GAP, 1 - h);
      const tClamped = Math.min(tr, maxTr);
      const { cant1, rms } = fitCantFor(h, tClamped);
      if (rms < bestErr) {
        bestErr = rms;
        bestLine = { height: h, cant: cant1, toe: 0, transition: tClamped };
      }
    }
  }

  // Fine local refinement around the winning cant line.
  if (bestLine) {
    const h0 = bestLine.height;
    const t0 = bestLine.transition ?? FIN_SLICE_REACH;
    for (let dh = -0.04; dh <= 0.041; dh += 0.01) {
      const h = clamp(h0 + dh, FIN_SLICE_MIN_GAP + 0.02, 1 - FIN_SLICE_MIN_GAP - 0.02);
      for (let dt = -0.05; dt <= 0.051; dt += 0.02) {
        const tr = clamp(t0 + dt, FIN_SLICE_MIN_GAP, Math.max(FIN_SLICE_MIN_GAP, 1 - h));
        const { cant1, rms } = fitCantFor(h, tr);
        if (rms < bestErr) {
          bestErr = rms;
          bestLine = {
            height: Math.round(h * 100) / 100,
            cant: Math.round(cant1 * 10) / 10,
            toe: 0,
            transition: Math.round(tr * 100) / 100,
          };
        }
      }
    }
  }

  // Only keep the cant line if it meaningfully reduces RMS error AND changes cant by >= 1°.
  if (
    bestLine &&
    bestErr < linearRms * 0.65 &&
    Math.abs(bestLine.cant - baseCant) >= 1.0 &&
    cantLineReach({ cantLines: [bestLine] } as unknown as FinDesign, 0) >= FIN_SLICE_MIN_GAP - 1e-9
  ) {
    return { cant: baseCant, cantLines: [bestLine] };
  }
  return { cant: Math.round(fullCantDeg * 10) / 10, cantLines: [] };
};

interface DetectedCutaway {
  /** Index into `slices` where the cutaway meets the normal trailing edge. */
  readonly joinIdx: number;
  /** Height (cm) where the cutaway meets the normal trailing edge. */
  readonly zJoin: number;
  /** Root trailing-edge x (raw bladeMesh coords) of the cutaway wall at z = 0. */
  readonly cutRootX: number;
  /** Smoothly extrapolated parent trailing-edge x at z = 0 (strictly < cutRootX). */
  readonly parentRootX: number;
  /** Smooth extrapolated parent TE x(z) for z in [0, zJoin]. */
  readonly parentTeAt: (z: number) => number;
}

/**
 * Detect a straight-through milled rear-base cutaway in the imported blade mesh.
 *
 * A straight-through cutaway leaves a blunt, full-foil-thickness wall along the lower
 * trailing edge (`teThick` markedly thicker than the upper trailing edge) and departs the
 * base steeply (`|dx/dz| <= 1.8`, unlike a shallow raised-rear clearance overhang).
 */
const detectBaseCutaway = (
  slices: readonly RawSlice[],
  depth: number,
  bladeMesh: BoardMesh,
): DetectedCutaway | null => {
  if (slices.length < 16) return null;
  const n = CHORD_US.length;
  const teThick = (sl: RawSlice): number => sl.yPlus[n - 1]! - sl.yMinus[n - 1]!;

  // Reference upper trailing-edge thickness: median across mid-blade [35%..72%].
  const midThicks = slices
    .filter((sl) => sl.z >= depth * 0.35 && sl.z <= depth * 0.72)
    .map(teThick)
    .sort((a, b) => a - b);
  if (midThicks.length < 4) return null;
  const refTeThick = midThicks[Math.floor(midThicks.length / 2)]!;

  // Lowest slices near the root must show a genuinely blunt cutaway wall.
  const lowSlices = slices.filter((sl) => sl.z <= Math.min(0.5, depth * 0.055));
  const lowCheck = lowSlices.length >= 2 ? lowSlices : slices.slice(0, 3);
  const lowMedThick = lowCheck.map(teThick).sort((a, b) => a - b)[Math.floor(lowCheck.length / 2)]!;
  if (lowMedThick < Math.max(refTeThick * 1.4, refTeThick + 0.08)) return null;

  // Measure actual root trailing-edge x from mesh vertices at z <= 0.015 cm.
  const pos = bladeMesh.positions;
  let rootMinX = Infinity;
  let rootMaxX = -Infinity;
  let rootCount = 0;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 2]! <= 0.015) {
      const x = pos[i]!;
      if (x < rootMinX) rootMinX = x;
      if (x > rootMaxX) rootMaxX = x;
      rootCount++;
    }
  }
  const cutRootX = rootCount >= 4 && rootMaxX > rootMinX + 0.5 ? rootMinX : slices[0]!.teX;

  // Distinguish a steep cutaway from a shallow raised-rear board-clearance underside:
  // a raised rear sweeps back gently (< 29° above horizontal, |dx/dz| > 1.8) right off z = 0.
  const lowProbe = slices.find((sl) => sl.z >= Math.min(0.28, depth * 0.03)) ?? slices[1]!;
  const baseDxDz = (cutRootX - lowProbe.teX) / Math.max(0.05, lowProbe.z);
  if (baseDxDz > 1.8) return null;

  // Walk upward from z = 0 to find where teThick settles back to the normal trailing edge
  // (3 consecutive slices within tolerance).
  const thickTol = refTeThick + Math.max(0.015, refTeThick * 0.08);
  const maxJoinZ = depth * 0.52;
  let joinIdx = -1;
  for (let i = 2; i < slices.length - 4; i++) {
    if (slices[i]!.z > maxJoinZ) break;
    if (slices[i]!.z < 0.35) continue;
    if (
      teThick(slices[i]!) <= thickTol &&
      teThick(slices[i + 1]!) <= thickTol &&
      teThick(slices[i + 2]!) <= thickTol
    ) {
      joinIdx = i;
      break;
    }
  }
  if (joinIdx < 2) return null;

  // Ensure we didn't stop inside a rapid trailing-edge bend just below the true merge point.
  const upperEnd = Math.min(slices.length - 2, joinIdx + 8);
  const upperSlope =
    (slices[upperEnd]!.teX - slices[joinIdx + 2]!.teX) /
    Math.max(0.1, slices[upperEnd]!.z - slices[joinIdx + 2]!.z);
  while (joinIdx < slices.length - 6 && slices[joinIdx]!.z < maxJoinZ) {
    const localSlope =
      (slices[joinIdx + 1]!.teX - slices[joinIdx]!.teX) /
      Math.max(0.02, slices[joinIdx + 1]!.z - slices[joinIdx]!.z);
    if (Math.abs(localSlope - upperSlope) <= Math.max(0.25, Math.abs(upperSlope) * 0.45)) break;
    joinIdx++;
  }

  const zJoin = slices[joinIdx]!.z;
  const xJoin = slices[joinIdx]!.teX;
  if (!(zJoin >= 0.35 && zJoin <= maxJoinZ)) return null;

  // Extrapolate the smooth upper trailing edge linearly from the window right above zJoin
  // down to z = 0 (linear extrapolation never curves back wildly on swept fins).
  const fitWin = slices.filter(
    (sl, idx) =>
      idx >= joinIdx && sl.z <= Math.min(depth * 0.7, zJoin + Math.max(2.2, depth * 0.22)),
  );
  if (fitWin.length < 3) return null;
  let sZZ = 0;
  let sZX = 0;
  for (const sl of fitWin) {
    const dz = sl.z - zJoin;
    const dx = sl.teX - xJoin;
    sZZ += dz * dz;
    sZX += dz * dx;
  }
  // Constrained through (zJoin, xJoin): slope = sum(dz * dx) / sum(dz^2).
  const slope = sZZ > 1e-6 ? sZX / sZZ : 0;
  const parentTeAt = (z: number): number => xJoin + slope * (z - zJoin);
  const parentRootX = parentTeAt(0);
  // Cutaway must remove at least 2 mm forward of the extrapolated parent trailing-edge root.
  if (!(cutRootX > parentRootX + 0.2)) return null;

  return { joinIdx, zJoin, cutRootX, parentRootX, parentTeAt };
};

/** Fit the blade's 2D profile spline (and optional cutaway spline) from horizontal slices. */
const fitOutlineSpline = (
  slices: readonly RawSlice[],
  depth: number,
  bladeMesh: BoardMesh,
  cutawayInfo: DetectedCutaway | null,
): { readonly outline: Spline; readonly cutaway?: Spline; readonly hasRaisedRear: boolean } => {
  // Use exact root-plane mesh vertices (z <= 0.015 cm) for LE/TE when available.
  const first = slices[0]!;
  const second = slices[Math.min(1, slices.length - 1)]!;
  const dzRoot = second.z - first.z;
  let leRootRaw =
    dzRoot > 1e-6 ? first.leX - ((second.leX - first.leX) * first.z) / dzRoot : first.leX;
  let teRootRaw =
    dzRoot > 1e-6 ? first.teX - ((second.teX - first.teX) * first.z) / dzRoot : first.teX;
  const p = bladeMesh.positions;
  let rootMinX = Infinity;
  let rootMaxX = -Infinity;
  let rootCount = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 2]! <= 0.015) {
      const x = p[i]!;
      if (x < rootMinX) rootMinX = x;
      if (x > rootMaxX) rootMaxX = x;
      rootCount++;
    }
  }
  if (rootCount >= 4 && rootMaxX > rootMinX + 0.5) {
    leRootRaw = rootMaxX;
    teRootRaw = rootMinX;
  }
  const teShift = cutawayInfo ? cutawayInfo.parentRootX : teRootRaw;

  // Find actual apex x at the very top of the blade (within 0.15 mm of depth).
  let tipXSum = 0;
  let tipCount = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 2]! >= depth - 0.015) {
      tipXSum += p[i]! - teShift;
      tipCount++;
    }
  }
  const last = slices[slices.length - 1]!;
  const tipX = tipCount > 0 ? tipXSum / tipCount : (last.leX + last.teX) / 2 - teShift;

  // Build strictly rising LE points from (leRoot, 0) to (tipX, depth).
  const lePts: Vec2[] = [vec2(leRootRaw - teShift, 0)];
  for (const sl of slices) {
    if (sl.z > 0.02 && sl.z < depth - 0.02) {
      lePts.push(vec2(sl.leX - teShift, sl.z));
    }
  }
  lePts.push(vec2(tipX, depth));

  // Build strictly falling parent TE points from (tipX, depth) down to (0, 0).
  const tePts: Vec2[] = [vec2(tipX, depth)];
  if (cutawayInfo) {
    for (let i = slices.length - 1; i >= cutawayInfo.joinIdx; i--) {
      const sl = slices[i]!;
      if (sl.z > 0.02 && sl.z < depth - 0.02) {
        tePts.push(vec2(sl.teX - teShift, sl.z));
      }
    }
    // Smooth extrapolated parent trailing edge below zJoin down to (0, 0).
    for (let k = 3; k >= 1; k--) {
      const z = (cutawayInfo.zJoin * k) / 4;
      tePts.push(vec2(cutawayInfo.parentTeAt(z) - teShift, z));
    }
    tePts.push(vec2(0, 0));
  } else {
    for (let i = slices.length - 1; i >= 0; i--) {
      const sl = slices[i]!;
      if (sl.z > 0.02 && sl.z < depth - 0.02) {
        tePts.push(vec2(sl.teX - teShift, sl.z));
      }
    }
    tePts.push(vec2(0, 0));
  }

  // Detect a raised-rear overhang corner on the lower half of the trailing edge (only when not a cutaway).
  let rearIdx = -1;
  let rearMinX = 0;
  if (!cutawayInfo) {
    for (let i = 1; i < tePts.length - 1; i++) {
      const pt = tePts[i]!;
      if (pt.y <= depth * 0.45 && pt.y >= 0.15 && pt.x < rearMinX) {
        rearMinX = pt.x;
        rearIdx = i;
      }
    }
  }
  // Confirm it turns forward toward the root (not just a monotonic backward-swept base).
  const hasRaisedRear =
    !cutawayInfo && rearIdx > 0 && rearIdx < tePts.length - 2 && rearMinX < -0.25;

  const leSegs = fitCubicChain(lePts, 0.006, 5, 'y');
  let teSegs: (readonly [Vec2, Vec2, Vec2, Vec2])[];
  const sharpJoins = new Set<number>();

  // Keep the tip smooth across LE -> TE unless the tip is sharp.
  if (hasRaisedRear) {
    const upperTe = fitCubicChain(tePts.slice(0, rearIdx + 1), 0.006, 5, 'y');
    const underTe = fitCubicChain(tePts.slice(rearIdx), 0.008, 3, 'y');
    sharpJoins.add(leSegs.length + upperTe.length);
    teSegs = [...upperTe, ...underTe];
  } else {
    teSegs = fitCubicChain(tePts, 0.006, 5, 'y');
  }

  const allSegs = [...leSegs, ...teSegs];
  // Check whether the tip is rounded (both LE and TE approach horizontally near depth).
  const leLast = leSegs[leSegs.length - 1]!;
  const teFirst = teSegs[0]!;
  const leTipVec = vec2(leLast[3].x - leLast[2].x, leLast[3].y - leLast[2].y);
  const teTipVec = vec2(teFirst[1].x - teFirst[0].x, teFirst[1].y - teFirst[0].y);
  const roundedTip =
    leTipVec.x < 0 &&
    teTipVec.x < 0 &&
    Math.abs(leTipVec.y) < Math.abs(leTipVec.x) * 0.6 &&
    Math.abs(teTipVec.y) < Math.abs(teTipVec.x) * 0.6;
  if (roundedTip) {
    // Flatten both tip handles to horizontal at y = depth so the tip is C¹ smooth without
    // ever overshooting above depth.
    allSegs[leSegs.length - 1] = [leLast[0], leLast[1], vec2(leLast[2].x, depth), leLast[3]];
    allSegs[leSegs.length] = [teFirst[0], vec2(teFirst[1].x, depth), teFirst[2], teFirst[3]];
  } else {
    sharpJoins.add(leSegs.length);
  }

  let cutaway: Spline | undefined;
  if (cutawayInfo) {
    // Collect cutaway points from base (cutRootX, 0) up to (teX(zJoin), zJoin), plus small
    // clean overshoots past y = 0 and past the trailing edge so clipping leaves zero slivers.
    const rawCut: Vec2[] = [vec2(cutawayInfo.cutRootX - teShift, 0)];
    for (let i = 0; i <= cutawayInfo.joinIdx; i++) {
      const sl = slices[i]!;
      if (sl.z > 0.015) rawCut.push(vec2(sl.teX - teShift, sl.z));
    }
    // Check for a sharp knee (e.g. a vertical-to-horizontal cutaway corner) using a ~1.5 mm
    // span on each side so densely spaced slices don't hide a tight fillet corner.
    let kneeIdx = -1;
    let worstCos = 0.6; // > ~53° turn
    for (let i = 1; i < rawCut.length - 1; i++) {
      const b = rawCut[i]!;
      let ia = i - 1;
      while (ia > 0 && Math.hypot(b.x - rawCut[ia]!.x, b.y - rawCut[ia]!.y) < 0.15) ia--;
      let ic = i + 1;
      while (ic < rawCut.length - 1 && Math.hypot(rawCut[ic]!.x - b.x, rawCut[ic]!.y - b.y) < 0.15)
        ic++;
      const a = rawCut[ia]!;
      const c = rawCut[ic]!;
      const v1 = vec2(b.x - a.x, b.y - a.y);
      const v2 = vec2(c.x - b.x, c.y - b.y);
      const l1 = Math.hypot(v1.x, v1.y);
      const l2 = Math.hypot(v2.x, v2.y);
      if (l1 > 0.08 && l2 > 0.08) {
        const cosA = (v1.x * v2.x + v1.y * v2.y) / (l1 * l2);
        if (cosA < worstCos) {
          worstCos = cosA;
          kneeIdx = i;
        }
      }
    }
    const baseEntry = vec2(rawCut[0]!.x, -0.15);
    const teExit = vec2(rawCut[rawCut.length - 1]!.x - 0.25, rawCut[rawCut.length - 1]!.y);
    let cutSegs: (readonly [Vec2, Vec2, Vec2, Vec2])[];
    const cutSharp = new Set<number>();
    if (kneeIdx > 0 && kneeIdx < rawCut.length - 1) {
      const lower = fitCubicChain([baseEntry, ...rawCut.slice(0, kneeIdx + 1)], 0.008, 2, 'y');
      const upper = fitCubicChain([...rawCut.slice(kneeIdx), teExit], 0.008, 3, 'y');
      cutSharp.add(lower.length);
      cutSegs = [...lower, ...upper];
    } else {
      cutSegs = fitCubicChain([baseEntry, ...rawCut, teExit], 0.008, 4, 'y');
    }
    cutaway = segmentsToSpline(cutSegs, cutSharp, 'y');
  }

  return {
    outline: segmentsToSpline(allSegs, sharpJoins, 'y'),
    ...(cutaway ? { cutaway } : {}),
    hasRaisedRear,
  };
};

/** Fit the thickness taper curve (fraction along thickness spine -> thickness cm). */
const fitTaperSpline = (
  slices: readonly RawSlice[],
  draftDesign: FinDesign,
  minThick: number,
): Spline => {
  const sb = smoothBlade(draftDesign);
  const depth = sb.blade.depth;
  const teShift = draftDesign.outline.knots[0]!.end.x - slices[0]!.leX;
  const cantAt = (z: number) => twistAt(draftDesign, depth > 0 ? clamp(z / depth, 0, 1) : 0).cant;

  // Map each slice's thickest point (xPeak, z) onto the smooth blade's actual thickness spine
  // so raked fins evaluate taper at the exact tilted row rather than assuming horizontal rows.
  const rawPts: Vec2[] = [];
  for (const sl of slices) {
    const c = cantAt(sl.z);
    // Horizontal slice thickness = true blade thickness / cos(cant) -> multiply by cos(cant).
    const trueThick = Math.max(minThick, sl.maxThick * Math.cos(c * DEG_TO_RAD));
    const xPeak = sl.leX - sl.peakU * sl.chord + teShift;
    const hit = sb.nearest(xPeak, sl.z);
    rawPts.push(vec2(sb.eta(hit.s), trueThick));
  }

  // Sort by eta and fit robust root/tip endpoints (immune to local root fillets/notches).
  rawPts.sort((a, b) => a.x - b.x);
  const lowBand = rawPts.filter((pt) => pt.x <= 0.2);
  const lowPts = lowBand.length >= 3 ? lowBand : rawPts.slice(0, Math.min(5, rawPts.length));
  // Linear regression over the lower 20% for a clean root thickness estimate.
  let sX = 0;
  let sY = 0;
  let sXX = 0;
  let sXY = 0;
  for (const pt of lowPts) {
    sX += pt.x;
    sY += pt.y;
    sXX += pt.x * pt.x;
    sXY += pt.x * pt.y;
  }
  const denL = lowPts.length * sXX - sX * sX;
  const slpL = denL > 1e-9 ? (lowPts.length * sXY - sX * sY) / denL : 0;
  const tRootReg = (sY - slpL * sX) / Math.max(1, lowPts.length);
  const maxLow = Math.max(...lowPts.map((pt) => pt.y));
  const tRoot = clamp(Math.max(tRootReg, maxLow * 0.97), minThick, 3.0);

  const last = rawPts[rawPts.length - 1]!;
  const prev = rawPts[Math.max(0, rawPts.length - 3)]!;
  const de1 = last.x - prev.x;
  const tTip = clamp(
    de1 > 1e-4 ? last.y + ((last.y - prev.y) * (1 - last.x)) / de1 : last.y,
    minThick,
    tRoot,
  );

  const pts: Vec2[] = [vec2(0, tRoot)];
  for (const pt of rawPts) {
    if (pt.x > 0.02 && pt.x < 0.985 && pt.x > pts[pts.length - 1]!.x + 0.005) {
      pts.push(pt);
    }
  }
  pts.push(vec2(1, tTip));

  const segs = fitCubicChain(pts, 0.01, 4, 'x');
  // Clamp control point y values >= minThick so the cubic never dips below minThickness.
  const clampedSegs = segs.map(
    ([p0, c1, c2, p3]) =>
      [
        vec2(p0.x, Math.max(minThick, p0.y)),
        vec2(c1.x, Math.max(minThick, c1.y)),
        vec2(c2.x, Math.max(minThick, c2.y)),
        vec2(p3.x, Math.max(minThick, p3.y)),
      ] as const,
  );
  return segmentsToSpline(clampedSegs, new Set(), 'x');
};

/**
 * Measure surface deviation (mm) between the imported blade mesh and the reconstructed
 * OFS fin blade by comparing horizontal cross-sections at 24 heights from 5% to 92% depth.
 */
const measureFitDeviation = (
  importedBlade: BoardMesh,
  design: FinDesign,
  depth: number,
  outward: 1 | -1,
): FinImportFitMetrics => {
  const recon = finMesh(design, FIN_MESH_PREVIEW).blade;
  // Align x and y origins at z = 5% depth so pure shape error is measured (independent of tab shift).
  const zRef = depth * 0.05;
  const refImp = sampleSlice(importedBlade, zRef);
  const refRec = sampleSlice(recon, zRef);
  if (!refImp || !refRec) return { rmsMm: 0, p95Mm: 0, maxMm: 0 };

  const midIdx = Math.floor(CHORD_US.length / 3);
  const dx = refRec.leX - refImp.leX;
  const dy =
    design.section.inside === null
      ? (refRec.yPlus[midIdx]! + refRec.yMinus[midIdx]!) / 2 -
        (refImp.yPlus[midIdx]! + refImp.yMinus[midIdx]!) / 2
      : outward > 0
        ? refRec.yMinus[midIdx]! - refImp.yMinus[midIdx]!
        : refRec.yPlus[midIdx]! - refImp.yPlus[midIdx]!;

  const errs: number[] = [];
  for (let k = 1; k <= 24; k++) {
    const z = depth * (0.04 + (0.88 * k) / 25);
    const imp = sampleSlice(importedBlade, z);
    const rec = sampleSlice(recon, z);
    if (!imp || !rec) continue;
    // Edge outline errors (LE & TE in mm)
    errs.push(Math.abs(rec.leX - (imp.leX + dx)) * 10);
    errs.push(Math.abs(rec.teX - (imp.teX + dx)) * 10);
    // Lateral surface errors across 15 chord stations (mm)
    for (let j = 2; j < CHORD_US.length - 2; j += 3) {
      errs.push(Math.abs(rec.yPlus[j]! - (imp.yPlus[j]! + dy)) * 10);
      errs.push(Math.abs(rec.yMinus[j]! - (imp.yMinus[j]! + dy)) * 10);
    }
  }
  if (errs.length === 0) return { rmsMm: 0, p95Mm: 0, maxMm: 0 };
  errs.sort((a, b) => a - b);
  const rmsMm = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length);
  const p95Mm = errs[Math.min(errs.length - 1, Math.floor(errs.length * 0.95))]!;
  const maxMm = errs[errs.length - 1]!;
  return { rmsMm, p95Mm, maxMm };
};

/**
 * Reconstruct an editable OpenFinShaper {@link FinDesign} from raw 3D triangle meshes
 * (STEP, IGES, or STL) in centimetres.
 */
export const reconstructFinFromMeshes = (
  meshes: readonly ImportMesh3D[],
  options: FinImportOptions = {},
): FinReconstructResult => {
  if (meshes.length === 0) {
    throw new Error('The 3D file contains no solid geometry.');
  }

  const warnings: string[] = [];
  const hints = hintsFromFileName(options.fileName);
  const { solids, bestIndex } = analyzeImportSolids(meshes);
  const selectedSolidIndex =
    options.solidIndex !== undefined &&
    options.solidIndex >= 0 &&
    options.solidIndex < meshes.length
      ? options.solidIndex
      : bestIndex;
  const bladeRaw = meshes[selectedSolidIndex]!;
  const otherMeshes = meshes.filter((_, i) => i !== selectedSolidIndex);

  const {
    thickAxis,
    spanAxis,
    chordAxis,
    spanSign: autoSpanSign,
  } = detectAxes(bladeRaw, otherMeshes);
  const spanSign: 1 | -1 = options.flipSpan ? (autoSpanSign === 1 ? -1 : 1) : autoSpanSign;
  const rawBb = bboxOf(bladeRaw.positions);
  const rawSpanLo = spanSign === 1 ? rawBb.min[spanAxis]! : -rawBb.max[spanAxis]!;
  const rawSpanHi = spanSign === 1 ? rawBb.max[spanAxis]! : -rawBb.min[spanAxis]!;
  const rawTotalSpan = rawSpanHi - rawSpanLo;
  if (!(rawTotalSpan > 1.0)) {
    throw new Error('Selected solid is too small to reconstruct as a fin blade.');
  }

  // Initial remap with span starting at 0 so we can inspect base cut and chord orientation.
  const preMesh = remapMesh(bladeRaw, chordAxis, thickAxis, spanAxis, 1, 1, spanSign, rawSpanLo);
  const autoBaseCut = detectBaseCut(preMesh, rawTotalSpan, otherMeshes.length > 0);
  const appliedBaseCutCm = clamp(
    options.baseCutCm ?? autoBaseCut,
    0,
    Math.max(0, rawTotalSpan - 2.0),
  );
  const depth = rawTotalSpan - appliedBaseCutCm;

  // Auto-detect leading edge direction (+X = nose in OFS): foil is thickest in front half (u < 0.5).
  let peakUSum = 0;
  let peakCount = 0;
  for (const f of [0.12, 0.22, 0.32, 0.42]) {
    const sl = sampleSlice(preMesh, appliedBaseCutCm + depth * f);
    if (sl) {
      peakUSum += sl.peakU;
      peakCount++;
    }
  }
  // In sampleSlice, u = 0 is leX (max x) and u = 1 is teX (min x).
  // So if peakU > 0.5, the thickest point is near min x => leading edge is at min x => flip chord!
  const autoChordSign: 1 | -1 = peakCount > 0 && peakUSum / peakCount > 0.5 ? -1 : 1;
  const chordSign: 1 | -1 = options.flipChord ? (autoChordSign === 1 ? -1 : 1) : autoChordSign;

  // Remap with chosen chord direction and base cut offset applied.
  let bladeMesh = remapMesh(
    bladeRaw,
    chordAxis,
    thickAxis,
    spanAxis,
    chordSign,
    1,
    spanSign,
    rawSpanLo + appliedBaseCutCm,
  );

  // Sample slices along the blade from root to tip (cosine-clustered near root and tip).
  const NUM_SLICES = 72;
  const slices: RawSlice[] = [];
  for (let i = 0; i < NUM_SLICES; i++) {
    const u = (i + 0.5) / NUM_SLICES;
    const f = 0.5 * (1 - Math.cos(Math.PI * u));
    const z = depth * (0.004 + 0.992 * f);
    const sl = sampleSlice(bladeMesh, z);
    if (sl) slices.push(sl);
  }
  if (slices.length < 8) {
    throw new Error('Could not extract enough clean horizontal cross-sections from this 3D fin.');
  }

  // Detect foil symmetry & outside face direction from the lower 35% of slices.
  const lowerSlices = slices.filter((sl) => sl.z >= depth * 0.04 && sl.z <= depth * 0.35);
  const probeSlices = lowerSlices.length >= 3 ? lowerSlices : slices.slice(0, 6);
  let posBulge = 0;
  let negBulge = 0;
  for (const sl of probeSlices) {
    let pMax = 0;
    let nMax = 0;
    for (let i = 1; i < CHORD_US.length - 1; i++) {
      const yChord = sl.yLe + (sl.yTe - sl.yLe) * CHORD_US[i]!;
      pMax = Math.max(pMax, sl.yPlus[i]! - yChord);
      nMax = Math.max(nMax, yChord - sl.yMinus[i]!);
    }
    posBulge += pMax;
    negBulge += nMax;
  }
  const maxBulge = Math.max(posBulge, negBulge, 1e-6);
  const detectedSymmetric = Math.abs(posBulge - negBulge) / maxBulge < 0.08;

  const position: FinPosition =
    options.position ?? (detectedSymmetric ? 'centre' : (hints.position ?? 'side'));
  const hand: FinHand | null =
    position === 'centre' ? null : (options.hand ?? hints.hand ?? 'left');
  const base: FinBase = options.base ?? hints.base ?? defaultFinBase(position);
  const outward = finOutward(hand);

  // Flip blade thickness axis if the detected outside face (+Y vs -Y) doesn't match `outward`.
  const naturalOutSign: 1 | -1 = posBulge >= negBulge ? 1 : -1;
  const wantedOutSign: 1 | -1 = options.flipSide ? (outward === 1 ? -1 : 1) : outward;
  if (naturalOutSign !== wantedOutSign) {
    bladeMesh = remapMesh(
      bladeRaw,
      chordAxis,
      thickAxis,
      spanAxis,
      chordSign,
      -1,
      spanSign,
      rawSpanLo + appliedBaseCutCm,
    );
    slices.length = 0;
    for (let i = 0; i < NUM_SLICES; i++) {
      const u = (i + 0.5) / NUM_SLICES;
      const f = 0.5 * (1 - Math.cos(Math.PI * u));
      const z = depth * (0.004 + 0.992 * f);
      const sl = sampleSlice(bladeMesh, z);
      if (sl) slices.push(sl);
    }
  }

  // 0. Detect any straight-through base/trailing-edge cutaway before fitting the base foil.
  const cutawayInfo = detectBaseCutaway(slices, depth, bladeMesh);

  // 1. Extract base foil section from uncut lower blade slices (above any cutaway).
  const foilLoZ = cutawayInfo ? Math.max(depth * 0.04, cutawayInfo.zJoin + 0.15) : depth * 0.04;
  const foilHiZ = cutawayInfo
    ? Math.min(depth * 0.55, Math.max(depth * 0.25, cutawayInfo.zJoin + depth * 0.2))
    : depth * 0.25;
  const baseFoilSlices = slices.filter((sl) => sl.z >= foilLoZ && sl.z <= foilHiZ);
  const { section: baseSection, isFlatInside } = extractSectionFromSlices(
    baseFoilSlices.length >= 2 ? baseFoilSlices : slices.slice(0, 4),
    outward,
    position === 'centre',
  );

  // 2. Fit cant and optional cant line (when the upper blade bends away from base cant).
  const canHaveBaseCant = position !== 'centre' && futuresKind(base) !== null;
  const { cant, cantLines } = fitCantProfile(slices, depth, outward, isFlatInside, canHaveBaseCant);

  // 3. Fit outline spline (and optional cutaway spline or raised-rear overhang).
  const { outline, cutaway, hasRaisedRear } = fitOutlineSpline(
    slices,
    depth,
    bladeMesh,
    cutawayInfo,
  );

  // 4. Determine minimum thickness from the thinnest tip slice (clamped to valid limits).
  const topSlice = slices[slices.length - 1]!;
  const minThickness = clamp(
    Math.min(FIN_MIN_THICKNESS, Math.max(FIN_MIN_THICKNESS_LIMITS.min, topSlice.maxThick * 0.5)),
    FIN_MIN_THICKNESS_LIMITS.min,
    FIN_MIN_THICKNESS_LIMITS.max,
  );

  // 5. Build draft design to compute the thickness spine, then fit the thickness taper curve.
  const draftTaper = splineFromKnots([
    knot(
      vec2(0, Math.max(minThickness, slices[0]!.maxThick)),
      vec2(0, slices[0]!.maxThick),
      vec2(0.3, slices[0]!.maxThick),
      false,
    ),
    knot(vec2(1, minThickness), vec2(0.7, minThickness), vec2(1, minThickness), false),
  ]);
  const draft: FinDesign = {
    position,
    hand,
    cant,
    base: defaultFinBase(position),
    toe: 0,
    outline,
    ...(cutaway ? { cutaway } : {}),
    lateralOffset: 0,
    section: baseSection,
    slices: [],
    ...(cantLines.length ? { cantLines } : {}),
    taper: draftTaper,
    ...(Math.abs(minThickness - FIN_MIN_THICKNESS) > 1e-4 ? { minThickness } : {}),
  };
  const taper = fitTaperSpline(slices, draft, minThickness);

  // 6. Check if the upper foil shape diverges significantly from the base foil -> add a control section.
  const extraSlices: FinSlice[] = [];
  const upperFoilSlices = slices.filter((sl) => sl.z >= depth * 0.55 && sl.z <= depth * 0.72);
  if (upperFoilSlices.length >= 3) {
    const upperRes = extractSectionFromSlices(upperFoilSlices, outward, position === 'centre');
    const basePeakX = splineExtremes(baseSection.outside, 'y').max.point.x;
    const upperPeakX = splineExtremes(upperRes.section.outside, 'y').max.point.x;
    if (Math.abs(upperPeakX - basePeakX) > 0.08) {
      extraSlices.push({ height: 0.65, section: upperRes.section });
    }
  }

  let design: FinDesign = {
    ...draft,
    taper,
    slices: extraSlices,
  };

  // Place cleanly onto the requested OFS base (Futures, Gbox, FCS, US box, Modii).
  design = placeOnBase(design, base);
  // Restore detected base cant if target base supports it (placeOnBase zeroes cant only for non-Futures).
  if (canHaveBaseCant && design.cant !== cant) {
    design = { ...design, cant };
  }

  // For a raised-rear Futures fin, if curve-fitting sag on the underside dipped slightly
  // below the rear-pin clearance line (< 1.5 mm), lift those underside handles so a valid
  // raised-rear fin round-trips cleanly.
  const fKind = futuresKind(design.base);
  if (fKind && hasRaisedRear) {
    const short = finClearanceShortfall(design);
    if (short > 1e-6 && short < 0.15) {
      const c = rearClearance(fKind);
      const lift = (pt: Vec2): Vec2 =>
        pt.x < -1e-4 && pt.y > 1e-4 && pt.y < clearanceAt(c, pt.x) + short
          ? vec2(pt.x, Math.max(pt.y, clearanceAt(c, pt.x) + 0.05))
          : pt;
      const lifted = splineFromKnots(
        design.outline.knots.map((k, idx, arr) =>
          idx === 0 || idx === arr.length - 1
            ? knot(k.end, lift(k.tangentToPrev), k.tangentToNext, k.continuous)
            : knot(lift(k.end), lift(k.tangentToPrev), lift(k.tangentToNext), k.continuous),
        ),
      );
      const candidate = { ...design, outline: lifted };
      if (finClearanceShortfall(candidate) <= 1e-6 && validateFinDesign(candidate).length === 0) {
        design = candidate;
      }
    }
  }

  const issues = validateFinDesign(design);
  if (issues.length > 0) {
    warnings.push(...issues.map((i) => i.message));
  }

  // Measure actual 3D surface fit deviation against the imported blade mesh.
  const fit = measureFitDeviation(bladeMesh, design, depth, outward);

  return {
    design,
    solids,
    selectedSolidIndex,
    rawSpanRange: [rawSpanLo, rawSpanHi],
    appliedBaseCutCm,
    detectedSymmetric,
    detectedRaisedRear: hasRaisedRear,
    detectedCutaway: Boolean(cutaway),
    detectedCantLine: cantLines.length > 0,
    detectedControlSections: extraSlices.length,
    fit,
    issues,
    warnings,
  };
};
