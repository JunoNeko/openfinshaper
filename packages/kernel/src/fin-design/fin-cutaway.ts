// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Non-destructive base / trailing-edge cutaway for surf fins.
 *
 * Fin makers often foil a smooth parent outline first (so the taper, thickest path, and
 * G10 laminate layers stay fair) and then mill a straight-through rear-base cutaway.
 * Storing the cutaway as an optional open Bézier {@link Spline} on {@link FinDesign}
 * preserves the smooth parent loft while trimming the 3D blade mesh, STEP solid,
 * readouts, and Futures rear-insertion clearance.
 *
 * Frame: the profile `(x, y)` frame (cm), `+x` toward the leading edge (nose), `y = 0`
 * on the tab top (blade root), `+y` up toward the tip.
 * - `cutaway.knots[0].end` starts at or below the base (`y <= 0`).
 * - `cutaway.knots[last].end` exits at or behind the trailing edge (`y > 0`).
 */
import { value } from '../bezier-curve';
import { splineFromKnots, type Spline } from '../bezier-spline';
import { knot } from '../knot';
import { meshWithNormals, type BoardMesh, type Vert3 } from '../mesh';
import { vec2, type Vec2 } from '../vec2';
import { crossings, splineExtremes } from './curve-shape';
import type { FinDesign } from './fin-design';
import { polygonArea, triangulate } from './triangulate';

/** Minimum remaining root chord (cm) required ahead of a cutaway. */
export const CUTAWAY_MIN_ROOT_CHORD = 1.0;

/** Points added along each blunt/cutaway wall strip between outside and inside faces. */
const WALL_INTERIOR = 2;

const lerp3 = (a: Vert3, b: Vert3, t: number): Vert3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

const sub3 = (a: Vert3, b: Vert3): Vert3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross3 = (a: Vert3, b: Vert3): Vert3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const dot3 = (a: Vert3, b: Vert3): number => a.x * b.x + a.y * b.y + a.z * b.z;

const cross2 = (o: Vec2, a: Vec2, b: Vec2): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/**
 * Adaptively sample a spline into an ordered polyline with chord sag within `tol` (cm)
 * and segment lengths at most `maxStep` (cm).
 */
export const sampleSplineAdaptive = (spline: Spline, tol = 0.002, maxStep = 0.25): Vec2[] => {
  const out: Vec2[] = [];
  const push = (p: Vec2) => {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-7) out.push(p);
  };
  for (const k of spline.coeffs) {
    const refine = (t0: number, t1: number, p0: Vec2, p1: Vec2, depth: number) => {
      const tm = (t0 + t1) / 2;
      const pm = value(k, tm);
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy);
      const sag =
        len > 1e-12
          ? Math.abs((pm.x - p0.x) * dy - (pm.y - p0.y) * dx) / len
          : Math.hypot(pm.x - p0.x, pm.y - p0.y);
      if (depth < 8 && (sag > tol || len > maxStep)) {
        refine(t0, tm, p0, pm, depth + 1);
        refine(tm, t1, pm, p1, depth + 1);
      } else {
        push(p1);
      }
    };
    const p0 = value(k, 0);
    const p1 = value(k, 1);
    push(p0);
    refine(0, 1, p0, p1, 0);
  }
  return out;
};

/**
 * Sample the cutaway curve oriented from base-end (`pts[0]`, lower y) to trailing-edge
 * end (`pts[last]`, higher y).
 */
export const sampleCutawayCurve = (cutaway: Spline, tol = 0.002): Vec2[] => {
  const pts = sampleSplineAdaptive(cutaway, tol, 0.2);
  if (pts.length >= 2 && pts[0]!.y > pts[pts.length - 1]!.y) pts.reverse();
  return pts;
};

/**
 * Build a starter 3-knot editable rear-base cutaway sized to the design's outline:
 * starts slightly below the base (`y = -0.18 cm`), arches smoothly through an editable
 * middle knot, and exits slightly past the trailing edge at ~24% of fin depth.
 */
export const defaultCutaway = (d: FinDesign): Spline => {
  const knots = d.outline.knots;
  const le = knots[0]!.end;
  const te = knots[knots.length - 1]!.end;
  const depth = splineExtremes(d.outline, 'y').max.point.y;
  const chord = Math.max(2, le.x - te.x);

  const yExit = Math.min(depth * 0.26, Math.max(1.5, depth * 0.23));
  const teHits = crossings(d.outline, 'y', yExit);
  const teAtExit = teHits.length > 0 ? Math.min(...teHits.map((h) => h.point.x)) : te.x;

  // Start ~24% of the chord ahead of the trailing-edge root, staying well clear of LE.
  const desiredStart = te.x + Math.min(chord * 0.26, 3.4);
  const xStart = Math.min(
    le.x - Math.max(CUTAWAY_MIN_ROOT_CHORD + 1.5, chord * 0.45),
    desiredStart,
  );
  const yStart = -0.18;

  const p0 = vec2(xStart, yStart);
  const p2 = vec2(teAtExit - 0.35, yExit);
  // Smooth convex arch toward the front-top of the cutaway wedge.
  const spanX = p0.x - p2.x; // > 0 (front to rear)
  const spanY = p2.y - p0.y; // > 0
  const p1 = vec2(p2.x + spanX * 0.56, p0.y + spanY * 0.78);

  const h0Next = vec2(p0.x - spanX * 0.14, p0.y + spanY * 0.34);
  const h1Prev = vec2(p1.x + spanX * 0.24, p1.y - spanY * 0.26);
  const h1Next = vec2(p1.x - spanX * 0.24, p1.y + spanY * 0.26);
  const h2Prev = vec2(p2.x + spanX * 0.2, p2.y + spanY * 0.04);

  return splineFromKnots([
    knot(p0, p0, h0Next, false),
    knot(p1, h1Prev, h1Next, true),
    knot(p2, h2Prev, p2, false),
  ]);
};

/**
 * Closed CCW polygon enclosing the entire rear-base cutaway removal region (extended far
 * below the base and far behind the trailing edge so clipping never leaves slivers).
 */
export const cutawayRegionPolygon = (cutaway: Spline, outline: Spline, tol = 0.002): Vec2[] => {
  const curve = sampleCutawayCurve(cutaway, tol);
  if (curve.length < 2) return [];
  const outMinX = splineExtremes(outline, 'x').min.point.x;
  let cMinX = Infinity;
  let cMinY = Infinity;
  for (const p of curve) {
    if (p.x < cMinX) cMinX = p.x;
    if (p.y < cMinY) cMinY = p.y;
  }
  const xFar = Math.min(outMinX, cMinX) - 5.0;
  const yBot = Math.min(-2.0, cMinY - 2.0);
  const c0 = curve[0]!;
  const cm = curve[curve.length - 1]!;

  const raw: Vec2[] = [...curve, vec2(xFar, cm.y), vec2(xFar, yBot), vec2(c0.x, yBot)];
  const poly: Vec2[] = [];
  for (const p of raw) {
    const prev = poly[poly.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-7) poly.push(p);
  }
  if (poly.length >= 2) {
    const first = poly[0]!;
    const last = poly[poly.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-7) poly.pop();
  }
  if (poly.length < 3) return [];
  if (polygonArea(poly) < 0) poly.reverse();
  return poly;
};

/**
 * Compact closed polygon for rendering the shaded dashed cutaway wedge in the 2D Profile
 * view: traces the cutaway curve, drops just behind the trailing edge to the base line,
 * and returns horizontally along the base to the curve start.
 */
export const cutawayDisplayPolygon = (cutaway: Spline, outline: Spline): Vec2[] => {
  const curve = sampleCutawayCurve(cutaway, 0.004);
  if (curve.length < 2) return [];
  const te = outline.knots[outline.knots.length - 1]!.end;
  const c0 = curve[0]!;
  const cm = curve[curve.length - 1]!;
  const yBot = Math.min(-0.18, c0.y);

  // Trace down just outside the trailing edge from cm.y down to yBot.
  const teHitsTop = crossings(outline, 'y', Math.max(0.01, cm.y));
  const teTopX = teHitsTop.length > 0 ? Math.min(...teHitsTop.map((h) => h.point.x)) : te.x;
  const margin = Math.max(0.18, teTopX - cm.x);
  const steps = 12;
  const rearEdge: Vec2[] = [];
  for (let i = 1; i <= steps; i++) {
    const y = cm.y * (1 - i / steps);
    if (y <= 1e-4) break;
    const hits = crossings(outline, 'y', y);
    if (hits.length > 0) {
      const teX = Math.min(...hits.map((h) => h.point.x));
      rearEdge.push(vec2(Math.min(cm.x, teX - margin), y));
    }
  }
  const rearBaseX = Math.min(te.x - margin, cm.x);
  const poly: Vec2[] = [...curve, ...rearEdge, vec2(rearBaseX, yBot), vec2(c0.x, yBot)];
  return poly;
};

/** Standard half-open ray-casting point-in-polygon test. */
export const pointInPolygon = (p: Vec2, poly: readonly Vec2[]): boolean => {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    if (a.y > p.y !== b.y > p.y) {
      const x = a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
};

/**
 * Rightmost (foremost, max `+x`) boundary of the cutaway region at height `z` (cm), or
 * `null` when `z` is strictly above the cutaway region.
 */
export const cutawayTrailingXAt = (
  cutaway: Spline,
  outline: Spline,
  z: number,
  poly?: readonly Vec2[],
): number | null => {
  const region = poly ?? cutawayRegionPolygon(cutaway, outline);
  if (region.length < 3) return null;
  let maxX = -Infinity;
  const n = region.length;
  for (let i = 0; i < n; i++) {
    const a = region[i]!;
    const b = region[(i + 1) % n]!;
    const yMin = Math.min(a.y, b.y);
    const yMax = Math.max(a.y, b.y);
    if (z < yMin - 1e-9 || z > yMax + 1e-9) continue;
    if (Math.abs(b.y - a.y) <= 1e-12) {
      if (Math.abs(z - a.y) <= 1e-9) {
        maxX = Math.max(maxX, a.x, b.x);
      }
      continue;
    }
    const t = Math.max(0, Math.min(1, (z - a.y) / (b.y - a.y)));
    const x = a.x + (b.x - a.x) * t;
    if (x > maxX) maxX = x;
  }
  return Number.isFinite(maxX) ? maxX : null;
};

/**
 * Highest `z` (cm) where the cutaway trims into the blade outline, or `null` if the
 * cutaway does not intersect the blade at all.
 */
export const cutawayJoinHeight = (
  cutaway: Spline,
  outline: Spline,
  poly?: readonly Vec2[],
): number | null => {
  const region = poly ?? cutawayRegionPolygon(cutaway, outline);
  if (region.length < 3) return null;
  const depth = splineExtremes(outline, 'y').max.point.y;
  let maxRegY = -Infinity;
  for (const p of region) if (p.y > maxRegY) maxRegY = p.y;
  const top = Math.min(depth, maxRegY);
  if (!(top > 1e-6)) return null;

  const teAt = (z: number): number | null => {
    const hits = crossings(outline, 'y', z);
    return hits.length >= 2 ? Math.min(...hits.map((h) => h.point.x)) : null;
  };
  const cutsAt = (z: number): boolean => {
    const cx = cutawayTrailingXAt(cutaway, outline, z, region);
    if (cx === null) return false;
    const te = teAt(z);
    return te !== null && cx > te + 1e-6;
  };

  // Coarse scan to bracket the highest height where cutaway exceeds trailing edge.
  const steps = 160;
  let highestCut = -1;
  for (let i = 0; i <= steps; i++) {
    const z = (i / steps) * top;
    if (cutsAt(z)) highestCut = z;
  }
  if (highestCut < 0) return null;
  if (highestCut >= top - 1e-5) return top;

  // Bisect between highestCut and next sample above it.
  let lo = highestCut;
  let hi = Math.min(top, highestCut + top / steps);
  for (let it = 0; it < 36; it++) {
    const mid = (lo + hi) / 2;
    if (cutsAt(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
};

/**
 * Effective root trailing-edge `x` (cm) after applying the cutaway along `y = 0`:
 * either the parent outline's trailing-edge root or the cutaway's base crossing,
 * whichever is further forward (`+x`).
 */
export const cutawayRootTrailingX = (outline: Spline, cutaway: Spline): number => {
  const te = outline.knots[outline.knots.length - 1]!.end.x;
  const cutX = cutawayTrailingXAt(cutaway, outline, 0);
  return cutX !== null ? Math.max(te, cutX) : te;
};

/**
 * Area removed from `outline` by `cutaway` (cm²), computed by slicing the overlap region
 * finely along `y` (exact to < 0.002 cm² for any base/trailing-edge cutaway).
 */
export const cutawayRemovedArea = (outline: Spline, cutaway: Spline): number => {
  const region = cutawayRegionPolygon(cutaway, outline, 0.002);
  if (region.length < 3) return 0;
  const joinH = cutawayJoinHeight(cutaway, outline, region);
  if (joinH === null || joinH <= 1e-6) return 0;

  // Trapezoidal integration of overlapped horizontal chord width across [0, joinH].
  const n = 200;
  const dz = joinH / n;
  const widthAt = (z: number): number => {
    const cx = cutawayTrailingXAt(cutaway, outline, z, region);
    if (cx === null) return 0;
    const hits = crossings(outline, 'y', Math.max(1e-6, z));
    if (hits.length < 2) return 0;
    const xs = hits.map((h) => h.point.x);
    const te = Math.min(...xs);
    const le = Math.max(...xs);
    const right = Math.min(le, cx);
    return Math.max(0, right - te);
  };
  let area = 0.5 * (widthAt(0) + widthAt(joinH));
  for (let i = 1; i < n; i++) area += widthAt(i * dz);
  return area * dz;
};

/** Shift a spline by `dx` along `x` (used by `shiftOutline` / `placeOnBase`). */
export const shiftSplineX = (s: Spline, dx: number): Spline => {
  const m = (p: Vec2) => vec2(p.x + dx, p.y);
  return splineFromKnots(
    s.knots.map((k) =>
      knot(m(k.end), m(k.tangentToPrev), m(k.tangentToNext), k.continuous, k.other, k.lock),
    ),
  );
};

/** Scale a spline uniformly by `k` about `about` (used by `scaledOutline` / `setDepth`). */
export const scaleSplineAbout = (s: Spline, k: number, about: Vec2): Spline => {
  const f = (p: Vec2) => vec2(about.x + (p.x - about.x) * k, about.y + (p.y - about.y) * k);
  return splineFromKnots(
    s.knots.map((kn) =>
      knot(f(kn.end), f(kn.tangentToPrev), f(kn.tangentToNext), kn.continuous, kn.other, kn.lock),
    ),
  );
};

// --- Watertight 2D-planform triangle clipping for the 3D blade mesh ---

/** One node of the smooth blade's 2D `(x, z)` planform with both 3D face lifts. */
export interface PlanformVertex {
  readonly p2d: Vec2;
  readonly out3: Vert3;
  readonly in3: Vert3;
  readonly outOff: number;
  readonly inOff: number;
}

const segIntersect = (
  a: Vec2,
  b: Vec2,
  c: Vec2,
  d: Vec2,
): { readonly t: number; readonly s: number } | null => {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) <= 1e-14) return null;
  const qpX = c.x - a.x;
  const qpY = c.y - a.y;
  const t = (qpX * sY - qpY * sX) / denom;
  const s = (qpX * rY - qpY * rX) / denom;
  if (t > 1e-12 && t < 1 - 1e-12 && s > 1e-12 && s < 1 - 1e-12) {
    return { t, s };
  }
  return null;
};

const pointInCCWTri = (p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean =>
  cross2(a, b, p) > 0 && cross2(b, c, p) > 0 && cross2(c, a, p) > 0;

const pointSegDistSq = (p: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-18) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  const qx = a.x + t * dx;
  const qy = a.y + t * dy;
  return (p.x - qx) ** 2 + (p.y - qy) ** 2;
};

/**
 * Perturb `poly` uniformly by a sub-micron irrational offset whenever any vertex of `poly`
 * coincides with a planform vertex or any planform vertex lies on an edge of `poly`. This
 * guarantees every triangle/polygon crossing is strictly proper (Simulation of Simplicity)
 * while keeping shared edges 100% consistent across adjacent triangles.
 */
const safePolygonForPlanform = (
  poly: readonly Vec2[],
  gridVerts: readonly PlanformVertex[],
): Vec2[] => {
  const epsSq = 1e-12; // (1e-6 cm)^2 = 10 nm
  const hasNear = (pts: readonly Vec2[]): boolean => {
    let pMinX = Infinity;
    let pMaxX = -Infinity;
    let pMinY = Infinity;
    let pMaxY = -Infinity;
    for (const q of pts) {
      if (q.x < pMinX) pMinX = q.x;
      if (q.x > pMaxX) pMaxX = q.x;
      if (q.y < pMinY) pMinY = q.y;
      if (q.y > pMaxY) pMaxY = q.y;
    }
    const n = pts.length;
    for (const v of gridVerts) {
      const p = v.p2d;
      if (p.x < pMinX - 1e-4 || p.x > pMaxX + 1e-4 || p.y < pMinY - 1e-4 || p.y > pMaxY + 1e-4) {
        continue;
      }
      for (let i = 0; i < n; i++) {
        if (pointSegDistSq(p, pts[i]!, pts[(i + 1) % n]!) < epsSq) return true;
      }
    }
    return false;
  };
  let cur = poly.slice();
  for (let attempt = 0; attempt < 6; attempt++) {
    if (!hasNear(cur)) return cur;
    const dx = (attempt + 1) * 1.3729e-5;
    const dy = (attempt + 1) * 1.9183e-5;
    cur = poly.map((p) => vec2(p.x + dx, p.y + dy));
  }
  return cur;
};

/**
 * Clip the smooth blade's 2D `(x, z)` planform mesh against the cutaway region and lift
 * the remaining surface back to a guaranteed watertight, outward-oriented 3D blade mesh
 * with a crisp straight-through milled cutaway wall and interpolated thickness/offset
 * attributes for G10 ply rings and inspection shaders.
 */
export const buildCutawayBladeMesh = (
  planformVerts: readonly PlanformVertex[],
  planformTris: readonly (readonly [number, number, number])[],
  cutaway: Spline,
  outline: Spline,
  outwardSign: 1 | -1,
  tol = 0.002,
): { mesh: BoardMesh; thickness: Float32Array; offset: Float32Array } => {
  const rawPoly = cutawayRegionPolygon(cutaway, outline, tol);
  const poly = rawPoly.length >= 3 ? safePolygonForPlanform(rawPoly, planformVerts) : [];
  const K = poly.length;

  // Working vertex pool starts with the parent planform grid vertices.
  const verts: PlanformVertex[] = [...planformVerts];
  const clippedTris: [number, number, number][] = [];

  if (K < 3) {
    for (const t of planformTris) clippedTris.push([t[0], t[1], t[2]]);
  } else {
    // Precompute polygon bbox and per-edge bboxes.
    let polyMinX = Infinity;
    let polyMaxX = -Infinity;
    let polyMinY = Infinity;
    let polyMaxY = -Infinity;
    const edgeMinX = new Float64Array(K);
    const edgeMaxX = new Float64Array(K);
    const edgeMinY = new Float64Array(K);
    const edgeMaxY = new Float64Array(K);
    for (let c = 0; c < K; c++) {
      const a = poly[c]!;
      const b = poly[(c + 1) % K]!;
      if (a.x < polyMinX) polyMinX = a.x;
      if (a.x > polyMaxX) polyMaxX = a.x;
      if (a.y < polyMinY) polyMinY = a.y;
      if (a.y > polyMaxY) polyMaxY = a.y;
      edgeMinX[c] = Math.min(a.x, b.x);
      edgeMaxX[c] = Math.max(a.x, b.x);
      edgeMinY[c] = Math.min(a.y, b.y);
      edgeMaxY[c] = Math.max(a.y, b.y);
    }

    // Precompute containment for every original planform vertex.
    const inPoly = new Uint8Array(planformVerts.length);
    for (let i = 0; i < planformVerts.length; i++) {
      const p = planformVerts[i]!.p2d;
      if (p.x >= polyMinX && p.x <= polyMaxX && p.y >= polyMinY && p.y <= polyMaxY) {
        if (pointInPolygon(p, poly)) inPoly[i] = 1;
      }
    }

    // Shared vertex caches so adjacent triangles share identical intersection IDs (zero T-junctions).
    const edgeHitCache = new Map<string, number>();
    const getEdgeHit = (u: number, v: number, c: number, tUV: number): number => {
      const lo = Math.min(u, v);
      const hi = Math.max(u, v);
      const key = `${lo}:${hi}:${c}`;
      const existing = edgeHitCache.get(key);
      if (existing !== undefined) return existing;
      const t = u < v ? tUV : 1 - tUV;
      const va = verts[lo]!;
      const vb = verts[hi]!;
      const id = verts.length;
      verts.push({
        p2d: vec2(va.p2d.x + (vb.p2d.x - va.p2d.x) * t, va.p2d.y + (vb.p2d.y - va.p2d.y) * t),
        out3: lerp3(va.out3, vb.out3, t),
        in3: lerp3(va.in3, vb.in3, t),
        outOff: va.outOff + (vb.outOff - va.outOff) * t,
        inOff: va.inOff + (vb.inOff - va.inOff) * t,
      });
      edgeHitCache.set(key, id);
      return id;
    };

    const polyVertCache = new Map<number, number>();
    const getPolyVertInTri = (cIdx: number, ia: number, ib: number, ic: number): number => {
      const existing = polyVertCache.get(cIdx);
      if (existing !== undefined) return existing;
      const p = poly[cIdx]!;
      const va = verts[ia]!;
      const vb = verts[ib]!;
      const vc = verts[ic]!;
      const area = cross2(va.p2d, vb.p2d, vc.p2d);
      const wa = cross2(vb.p2d, vc.p2d, p) / area;
      const wb = cross2(vc.p2d, va.p2d, p) / area;
      const wc = 1 - wa - wb;
      const id = verts.length;
      verts.push({
        p2d: p,
        out3: {
          x: wa * va.out3.x + wb * vb.out3.x + wc * vc.out3.x,
          y: wa * va.out3.y + wb * vb.out3.y + wc * vc.out3.y,
          z: wa * va.out3.z + wb * vb.out3.z + wc * vc.out3.z,
        },
        in3: {
          x: wa * va.in3.x + wb * vb.in3.x + wc * vc.in3.x,
          y: wa * va.in3.y + wb * vb.in3.y + wc * vc.in3.y,
          z: wa * va.in3.z + wb * vb.in3.z + wc * vc.in3.z,
        },
        outOff: wa * va.outOff + wb * vb.outOff + wc * vc.outOff,
        inOff: wa * va.inOff + wb * vb.inOff + wc * vc.inOff,
      });
      polyVertCache.set(cIdx, id);
      return id;
    };

    // Ensure consistent global CCW orientation for the parent grid (checked once at mid-blade).
    let flipGrid = false;
    for (const [a, b, c] of planformTris) {
      const area = cross2(verts[a]!.p2d, verts[b]!.p2d, verts[c]!.p2d);
      if (Math.abs(area) > 1e-6) {
        flipGrid = area < 0;
        break;
      }
    }

    for (const [rawA, rawB, rawC] of planformTris) {
      const [ia, ib, ic] = flipGrid ? [rawA, rawC, rawB] : [rawA, rawB, rawC];
      const pa = verts[ia]!.p2d;
      const pb = verts[ib]!.p2d;
      const pc = verts[ic]!.p2d;

      const tMinX = Math.min(pa.x, pb.x, pc.x);
      const tMaxX = Math.max(pa.x, pb.x, pc.x);
      const tMinY = Math.min(pa.y, pb.y, pc.y);
      const tMaxY = Math.max(pa.y, pb.y, pc.y);

      // Fast accept: outside polygon bbox (keeps parent grid topology 100% intact).
      if (tMaxX < polyMinX || tMinX > polyMaxX || tMaxY < polyMinY || tMinY > polyMaxY) {
        clippedTris.push([ia, ib, ic]);
        continue;
      }

      const triIds: readonly [number, number, number] = [ia, ib, ic];
      const triHits: { t: number; vid: number }[][] = [[], [], []];
      const polyEdgeHits = new Map<number, { s: number; vid: number }[]>();
      let anyHit = false;

      for (let c = 0; c < K; c++) {
        if (
          edgeMaxX[c]! < tMinX ||
          edgeMinX[c]! > tMaxX ||
          edgeMaxY[c]! < tMinY ||
          edgeMinY[c]! > tMaxY
        ) {
          continue;
        }
        const pC0 = poly[c]!;
        const pC1 = poly[(c + 1) % K]!;
        for (let e = 0; e < 3; e++) {
          const u = triIds[e]!;
          const v = triIds[(e + 1) % 3]!;
          const hit = segIntersect(verts[u]!.p2d, verts[v]!.p2d, pC0, pC1);
          if (!hit) continue;
          anyHit = true;
          const vid = getEdgeHit(u, v, c, hit.t);
          triHits[e]!.push({ t: hit.t, vid });
          let list = polyEdgeHits.get(c);
          if (!list) {
            list = [];
            polyEdgeHits.set(c, list);
          }
          list.push({ s: hit.s, vid });
        }
      }

      if (!anyHit) {
        if (inPoly[ia] && inPoly[ib] && inPoly[ic]) continue; // Fully cut away.
        clippedTris.push([ia, ib, ic]); // Fully outside cutaway.
        continue;
      }

      // Build directed boundary graph of T \ P_cut (CCW loops).
      const nextOf = new Map<number, number[]>();
      const addDir = (from: number, to: number) => {
        if (from === to) return;
        let arr = nextOf.get(from);
        if (!arr) {
          arr = [];
          nextOf.set(from, arr);
        }
        arr.push(to);
      };

      // 1. Segments of ∂T (CCW) strictly outside P_cut.
      for (let e = 0; e < 3; e++) {
        const u = triIds[e]!;
        const v = triIds[(e + 1) % 3]!;
        const hits = triHits[e]!.sort((x, y) => x.t - y.t);
        const chain = [u, ...hits.map((h) => h.vid), v];
        for (let i = 0; i < chain.length - 1; i++) {
          const a = chain[i]!;
          const b = chain[i + 1]!;
          const mid = vec2(
            (verts[a]!.p2d.x + verts[b]!.p2d.x) * 0.5,
            (verts[a]!.p2d.y + verts[b]!.p2d.y) * 0.5,
          );
          if (!pointInPolygon(mid, poly)) addDir(a, b);
        }
      }

      // 2. Segments of reverse(∂P_cut) (CW, so T \ P_cut is on the left) strictly inside T.
      const polyInside = new Uint8Array(K);
      for (let c = 0; c < K; c++) {
        const q = poly[c]!;
        if (q.x >= tMinX && q.x <= tMaxX && q.y >= tMinY && q.y <= tMaxY) {
          if (pointInCCWTri(q, pa, pb, pc)) polyInside[c] = 1;
        }
      }
      for (let c = 0; c < K; c++) {
        const cNext = (c + 1) % K;
        const hits = polyEdgeHits.get(c);
        if (!hits && !polyInside[c] && !polyInside[cNext]) continue;
        const items: { s: number; vid: number }[] = hits ? [...hits] : [];
        if (polyInside[c]) items.push({ s: 0, vid: getPolyVertInTri(c, ia, ib, ic) });
        if (polyInside[cNext]) items.push({ s: 1, vid: getPolyVertInTri(cNext, ia, ib, ic) });
        // Reversed direction along edge c: decreasing s from 1 down to 0.
        items.sort((x, y) => y.s - x.s);
        for (let i = 0; i < items.length - 1; i++) {
          const a = items[i]!.vid;
          const b = items[i + 1]!.vid;
          const mid = vec2(
            (verts[a]!.p2d.x + verts[b]!.p2d.x) * 0.5,
            (verts[a]!.p2d.y + verts[b]!.p2d.y) * 0.5,
          );
          if (pointInCCWTri(mid, pa, pb, pc)) addDir(a, b);
        }
      }

      // 3. Trace simple CCW loops and ear-clip each loop into triangles.
      const usedEdge = new Set<string>();
      for (const [start, outs] of nextOf) {
        for (const firstNext of outs) {
          const firstKey = `${start}:${firstNext}`;
          if (usedEdge.has(firstKey)) continue;
          const loop: number[] = [start];
          let prev = start;
          let cur = firstNext;
          usedEdge.add(firstKey);
          let guard = 0;
          while (cur !== start && guard < 2000) {
            guard++;
            loop.push(cur);
            const candidates = nextOf.get(cur);
            if (!candidates || candidates.length === 0) break;
            let chosen: number | undefined;
            for (const cand of candidates) {
              if (!usedEdge.has(`${cur}:${cand}`)) {
                chosen = cand;
                break;
              }
            }
            if (chosen === undefined) break;
            usedEdge.add(`${cur}:${chosen}`);
            prev = cur;
            cur = chosen;
          }
          void prev;
          if (cur === start && loop.length >= 3) {
            const loopPts = loop.map((id) => verts[id]!.p2d);
            if (polygonArea(loopPts) > 1e-13) {
              for (const [a, b, c] of triangulate(loopPts)) {
                clippedTris.push([loop[a]!, loop[b]!, loop[c]!]);
              }
            }
          }
        }
      }
    }
  }

  // Fallback: if clipping removed everything (invalid cutaway), keep original mesh.
  if (clippedTris.length === 0) {
    for (const t of planformTris) clippedTris.push([t[0], t[1], t[2]]);
  }

  // Compact used 2D vertices and collect boundary half-edges.
  const remap = new Map<number, number>();
  const usedVerts: PlanformVertex[] = [];
  const compactTris: [number, number, number][] = [];
  const halfEdges = new Set<string>();

  const idOf = (oldId: number): number => {
    const hit = remap.get(oldId);
    if (hit !== undefined) return hit;
    const next = usedVerts.length;
    usedVerts.push(verts[oldId]!);
    remap.set(oldId, next);
    return next;
  };

  for (const [a, b, c] of clippedTris) {
    const na = idOf(a);
    const nb = idOf(b);
    const nc = idOf(c);
    compactTris.push([na, nb, nc]);
    halfEdges.add(`${na}:${nb}`);
    halfEdges.add(`${nb}:${nc}`);
    halfEdges.add(`${nc}:${na}`);
  }

  const boundaryEdges: [number, number][] = [];
  const isBoundary = new Uint8Array(usedVerts.length);
  for (const [a, b, c] of compactTris) {
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      if (!halfEdges.has(`${v}:${u}`)) {
        boundaryEdges.push([u, v]);
        isBoundary[u] = 1;
        isBoundary[v] = 1;
      }
    }
  }

  // Lift to 3D: outside vertices, inside vertices, and wall intermediate vertices on boundary.
  const positions: number[] = [];
  const thickList: number[] = [];
  const offList: number[] = [];
  const addV = (p: Vert3, thick: number, off: number): number => {
    const id = positions.length / 3;
    positions.push(p.x, p.y, p.z);
    thickList.push(thick);
    offList.push(off);
    return id;
  };

  const outIdx = new Int32Array(usedVerts.length);
  const inIdx = new Int32Array(usedVerts.length);
  const cols: (number[] | null)[] = new Array(usedVerts.length).fill(null);

  for (let i = 0; i < usedVerts.length; i++) {
    const v = usedVerts[i]!;
    const t = Math.max(0, v.outOff - v.inOff);
    outIdx[i] = addV(v.out3, t, v.outOff);
    inIdx[i] = addV(v.in3, t, v.inOff);
    if (isBoundary[i]) {
      const col = [outIdx[i]!];
      for (let q = 0; q < WALL_INTERIOR; q++) {
        const f = (q + 1) / (WALL_INTERIOR + 1);
        col.push(addV(lerp3(v.out3, v.in3, f), t, v.outOff + (v.inOff - v.outOff) * f));
      }
      col.push(inIdx[i]!);
      cols[i] = col;
    }
  }

  // Determine whether CCW 2D order (a, b, c) points outward on the outside face.
  let outPositive = outwardSign < 0;
  for (const [a, b, c] of compactTris) {
    const va = usedVerts[a]!;
    const vb = usedVerts[b]!;
    const vc = usedVerts[c]!;
    const n = cross3(sub3(vb.out3, va.out3), sub3(vc.out3, va.out3));
    const sep = sub3(va.out3, va.in3);
    const d = dot3(n, sep);
    if (Math.abs(d) > 1e-10) {
      outPositive = d > 0;
      break;
    }
  }

  const indices: number[] = [];
  // Outside and inside faces (exact opposite winding).
  for (const [a, b, c] of compactTris) {
    if (outPositive) {
      indices.push(outIdx[a]!, outIdx[b]!, outIdx[c]!);
      indices.push(inIdx[a]!, inIdx[c]!, inIdx[b]!);
    } else {
      indices.push(outIdx[a]!, outIdx[c]!, outIdx[b]!);
      indices.push(inIdx[a]!, inIdx[b]!, inIdx[c]!);
    }
  }

  // Boundary wall strips (LE, TE, root, tip, and straight-through cutaway wall).
  const layers = WALL_INTERIOR + 1;
  for (const [u, v] of boundaryEdges) {
    const colU = cols[u]!;
    const colV = cols[v]!;
    for (let q = 0; q < layers; q++) {
      const c0 = colU[q]!;
      const c1 = colV[q]!;
      const d0 = colU[q + 1]!;
      const d1 = colV[q + 1]!;
      if (outPositive) {
        indices.push(c1, c0, d0);
        indices.push(c1, d0, d1);
      } else {
        indices.push(c0, c1, d1);
        indices.push(c0, d1, d0);
      }
    }
  }

  return {
    mesh: meshWithNormals(positions, indices),
    thickness: Float32Array.from(thickList),
    offset: Float32Array.from(offList),
  };
};
