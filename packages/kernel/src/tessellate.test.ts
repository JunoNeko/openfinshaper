// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { board, getLength, getWidthAtPos, type BezierBoard } from './board';
import { crossSection } from './cross-section';
import { knot } from './knot';
import { MIN_DIM } from './loft';
import { splineFromKnots } from './bezier-spline';
import { tessellateBoard, type BoardMesh } from './tessellate';
import { vec2 } from './vec2';

const makeSection = (hw: number, th: number) =>
  splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(hw * 0.5, 0)),
    knot(vec2(hw, th * 0.35), vec2(hw, th * 0.1), vec2(hw, th * 0.65)),
    knot(vec2(0, th), vec2(hw * 0.5, th), vec2(0, th)),
  ]);

const makeRoundEndBoard = (): BezierBoard => {
  const L = 174;
  const W = 24.8;
  // Vertical outline tangents at both tail (x=0) and nose (x=L) -> width ~ sqrt(dx),
  // matching a classic thick-tailed round tail / round nose shortboard (e.g. 509.board).
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(0, 7.0), false),
    knot(vec2(23, 16.6), vec2(9.2, 12.7), vec2(45, 22.0), true),
    knot(vec2(87, W), vec2(55, W), vec2(120, W), true),
    knot(vec2(150, 17.5), vec2(138, 22.0), vec2(165, 11.5), true),
    knot(vec2(L, 0), vec2(L, 6.5), vec2(L, 0), false),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 5.1), vec2(0, 5.1), vec2(25, 1.5), false),
    knot(vec2(87, 0), vec2(35, 0), vec2(140, 0), true),
    knot(vec2(L, 11.0), vec2(L - 20, 4.0), vec2(L, 11.0), false),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 6.4), vec2(0, 6.4), vec2(25, 6.0), false),
    knot(vec2(87, 6.3), vec2(35, 6.3), vec2(140, 6.3), true),
    knot(vec2(L, 12.1), vec2(L - 20, 7.0), vec2(L, 12.1), false),
  ]);
  return board(outline, bottom, deck, [
    crossSection(0, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
    crossSection(25, makeSection(17, 4.0)),
    crossSection(87, makeSection(W, 6.3)),
    crossSection(145, makeSection(18, 4.2)),
    crossSection(L, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
  ]);
};

const makeSquareTailBoard = (): BezierBoard => {
  const L = 180;
  const W = 25;
  // Vertical tail transom segment (0,0) -> (0,11): getWidthAtPos(board, 0) == 0,
  // while 0.001 cm inside the tail the full width is 22 cm.
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(0, 11), false),
    knot(vec2(0, 11), vec2(0, 10), vec2(15, 16), false),
    knot(vec2(90, W), vec2(45, W), vec2(135, W), true),
    knot(vec2(L, 0), vec2(L - 4, 7), vec2(L, 0), false),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 4.5), vec2(0, 4.5), vec2(30, 1.5)),
    knot(vec2(90, 0), vec2(45, 0), vec2(135, 0)),
    knot(vec2(L, 11), vec2(L - 20, 4), vec2(L, 11)),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 6.8), vec2(0, 6.8), vec2(30, 6.5)),
    knot(vec2(90, 6.2), vec2(45, 6.2), vec2(135, 6.2)),
    knot(vec2(L, 12.2), vec2(L - 20, 7.0), vec2(L, 12.2)),
  ]);
  return board(outline, bottom, deck, [
    crossSection(0, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
    crossSection(30, makeSection(18, 4.5)),
    crossSection(90, makeSection(W, 6.2)),
    crossSection(150, makeSection(17, 4.2)),
    crossSection(L, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
  ]);
};

const makeSharpPinTailBoard = (): BezierBoard => {
  const L = 180;
  const W = 24;
  // Sharp pin tail: linear slope ~0.5 -> width at eps (0.18 cm) is ~0.18 cm < MIN_DIM.
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(20, 10), false),
    knot(vec2(90, W), vec2(45, W), vec2(135, W), true),
    knot(vec2(L, 0), vec2(L - 20, 10), vec2(L, 0), false),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 4.0), vec2(0, 4.0), vec2(30, 1.2)),
    knot(vec2(90, 0), vec2(45, 0), vec2(135, 0)),
    knot(vec2(L, 10), vec2(L - 20, 3.5), vec2(L, 10)),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 5.2), vec2(0, 5.2), vec2(30, 5.8)),
    knot(vec2(90, 6.0), vec2(45, 6.0), vec2(135, 6.0)),
    knot(vec2(L, 11.2), vec2(L - 20, 6.5), vec2(L, 11.2)),
  ]);
  return board(outline, bottom, deck, [
    crossSection(0, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
    crossSection(30, makeSection(15, 4.2)),
    crossSection(90, makeSection(W, 6.0)),
    crossSection(150, makeSection(15, 4.2)),
    crossSection(L, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
  ]);
};

/** Verify closed 2-manifold orientation, finite geometry, and positive signed volume. */
const assertWatertight = (mesh: BoardMesh): void => {
  const { positions, indices, normals } = mesh;
  expect(positions.length).toBeGreaterThan(0);
  expect(indices.length).toBeGreaterThan(0);
  for (let i = 0; i < positions.length; i++) expect(Number.isFinite(positions[i])).toBe(true);
  for (let i = 0; i < normals.length; i++) expect(Number.isFinite(normals[i])).toBe(true);

  const directed = new Map<string, number>();
  let signedVol6 = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!;
    const b = indices[t + 1]!;
    const c = indices[t + 2]!;
    const ax = positions[a * 3]!;
    const ay = positions[a * 3 + 1]!;
    const az = positions[a * 3 + 2]!;
    const bx = positions[b * 3]!;
    const by = positions[b * 3 + 1]!;
    const bz = positions[b * 3 + 2]!;
    const cx = positions[c * 3]!;
    const cy = positions[c * 3 + 1]!;
    const cz = positions[c * 3 + 2]!;
    signedVol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      if (u === v) continue;
      const key = `${u},${v}`;
      expect(directed.has(key)).toBe(false);
      directed.set(key, 1);
    }
  }
  for (const key of directed.keys()) {
    const [u, v] = key.split(',');
    expect(directed.has(`${v},${u}`)).toBe(true);
  }
  expect(signedVol6 / 6).toBeGreaterThan(1000);
};

/** Group vertices by longitudinal station x (rounded to 0.0001 cm) -> max |y|. */
const ringExtents = (mesh: BoardMesh): { x: number; maxY: number }[] => {
  const map = new Map<string, { x: number; maxY: number }>();
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i]!;
    const y = Math.abs(mesh.positions[i + 1]!);
    const key = x.toFixed(4);
    const cur = map.get(key);
    if (!cur) map.set(key, { x, maxY: y });
    else if (y > cur.maxY) cur.maxY = y;
  }
  return [...map.values()].sort((a, b) => a.x - b.x);
};

describe('tessellateBoard end-cap and round-outline fairness', () => {
  it('smoothly resolves round tail and round nose without pinched tip cones or flat chords', () => {
    const b = makeRoundEndBoard();
    const L = getLength(b);
    const mesh = tessellateBoard(b, { targetFaceSize: 1.0 });
    assertWatertight(mesh);

    const rings = ringExtents(mesh);
    // Tail apex at x = 0, followed immediately by a tiny MIN_DIM (~0.25 cm half-width) ring
    // rather than an eps-inset ~1.6 cm half-width cone.
    expect(rings[0]!.x).toBeCloseTo(0, 4);
    expect(rings[0]!.maxY).toBe(0);
    expect(rings[1]!.x).toBeLessThan(0.02);
    expect(rings[1]!.maxY).toBeLessThanOrEqual(MIN_DIM / 2 + 0.02);

    // Same fairness at the round nose.
    const last = rings[rings.length - 1]!;
    const prev = rings[rings.length - 2]!;
    expect(last.x).toBeCloseTo(L, 4);
    expect(last.maxY).toBe(0);
    expect(L - prev.x).toBeLessThan(0.02);
    expect(prev.maxY).toBeLessThanOrEqual(MIN_DIM / 2 + 0.02);

    // Adaptive refinement keeps lateral steps <= 0.52 cm and midpoint chord sag <= 0.03 cm
    // across the entire curved round tail (x in [rings[1].x, 5 cm]).
    const tailRings = rings.filter((r) => r.x >= rings[1]!.x && r.x <= 5.0);
    expect(tailRings.length).toBeGreaterThanOrEqual(12);
    for (let i = 1; i < tailRings.length; i++) {
      const a = tailRings[i - 1]!;
      const c = tailRings[i]!;
      expect(Math.abs(c.maxY - a.maxY)).toBeLessThanOrEqual(0.52);
      const xm = (a.x + c.x) / 2;
      const trueHalf = getWidthAtPos(b, xm) / 2;
      const chordHalf = (a.maxY + c.maxY) / 2;
      expect(Math.abs(trueHalf - chordHalf)).toBeLessThanOrEqual(0.03);
    }
  });

  it('caps a vertical-edge square tail flat instead of fanning the transom to a cone', () => {
    const b = makeSquareTailBoard();
    const mesh = tessellateBoard(b, { targetFaceSize: 1.0 });
    assertWatertight(mesh);

    const rings = ringExtents(mesh);
    // Outermost tail station sits within 0.002 cm of x = 0 with full transom half-width (~11 cm),
    // and its flat cap hub lies in the same plane (no protruding zero-width pyramid apex at x = 0).
    expect(rings[0]!.x).toBeLessThanOrEqual(0.002);
    expect(rings[0]!.maxY).toBeCloseTo(11, 1);
  });

  it('keeps genuine sharp pin tails fanning to a true apex at x = 0', () => {
    const b = makeSharpPinTailBoard();
    const L = getLength(b);
    const mesh = tessellateBoard(b, { targetFaceSize: 1.0 });
    assertWatertight(mesh);

    const rings = ringExtents(mesh);
    expect(rings[0]!.x).toBeCloseTo(0, 4);
    expect(rings[0]!.maxY).toBe(0);
    expect(rings[rings.length - 1]!.x).toBeCloseTo(L, 4);
    expect(rings[rings.length - 1]!.maxY).toBe(0);
  });
});
