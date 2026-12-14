// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { board } from './board';
import { boardChannels } from './channel-layout';
import { channelDepthAt } from './channels';
import { crossSection } from './cross-section';
import { finBoxOutlines, finBoxPatches } from './fin-board';
import { defaultBoardFins, withCanardBox } from './fin-library';
import { knot } from './knot';
import { splineFromKnots } from './bezier-spline';
import { bottomZAt } from './surface';
import { vec2, type Vec2 } from './vec2';

const makeCurvedBoard = () => {
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(0, 14)),
    knot(vec2(90, 26), vec2(45, 26), vec2(135, 26)),
    knot(vec2(180, 0), vec2(180, 12), vec2(180, 0)),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 5.0), vec2(0, 5.0), vec2(25, 1.2)),
    knot(vec2(90, 0), vec2(50, 0), vec2(130, 0)),
    knot(vec2(180, 12), vec2(150, 4), vec2(180, 12)),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 6.8), vec2(0, 6.8), vec2(30, 6.5)),
    knot(vec2(90, 6.8), vec2(50, 6.8), vec2(130, 6.8)),
    knot(vec2(180, 13), vec2(150, 9), vec2(180, 13)),
  ]);
  // Concave bottom in cross-section so flat triangles would poke through the hull
  const midProfile = splineFromKnots([
    knot(vec2(0, 0.5), vec2(0, 0.5), vec2(10, 0.5)),
    knot(vec2(26, 2.2), vec2(26, 0.0), vec2(26, 4.4)),
    knot(vec2(0, 6.8), vec2(12, 6.8), vec2(0, 6.8)),
  ]);
  return board(
    outline,
    bottom,
    deck,
    [
      crossSection(0, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
      crossSection(90, midProfile),
      crossSection(180, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
    ],
    'controlPoint',
    defaultBoardFins('thruster', 'futures'),
  );
};

/** Strict proper intersection test for two 2D line segments (a,b) and (c,d). */
const segmentsCross = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean => {
  const orient = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < -1e-9 && o3 * o4 < -1e-9;
};

const hasSelfIntersection = (poly: readonly Vec2[]): boolean => {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent across wrap
      const c = poly[j]!;
      const d = poly[(j + 1) % n]!;
      if (segmentsCross(a, b, c, d)) return true;
    }
  }
  return false;
};

describe('finBoxOutlines & finBoxPatches', () => {
  it('never produces self-intersecting outlines for Futures, Futures Twinzer, FCS II, or FCS single boxes', () => {
    const base = makeCurvedBoard();
    const configs = [
      defaultBoardFins('thruster', 'futures'),
      defaultBoardFins('thruster', 'fcs-ii'),
      defaultBoardFins('twinzer', 'futures'),
      withCanardBox(defaultBoardFins('twinzer', 'futures'), 'futures-canard'),
    ];
    for (const fins of configs) {
      const b = { ...base, fins };
      const outlines = finBoxOutlines(b);
      expect(outlines.length).toBeGreaterThan(0);
      for (const poly of outlines) {
        expect(hasSelfIntersection(poly)).toBe(false);
      }
    }
  });

  it('subdivides 3D box patches so every vertex conforms strictly below the curved bottom hull', () => {
    const b = makeCurvedBoard();
    const channels = boardChannels(b);
    const outlines = finBoxOutlines(b);
    const patches = finBoxPatches(b);
    expect(patches).toHaveLength(outlines.length);
    for (let k = 0; k < patches.length; k++) {
      const patch = patches[k]!;
      const vertCount = patch.positions.length / 3;
      // Interior subdivision vertices must be present (not boundary-only triangles)
      expect(vertCount).toBeGreaterThan(outlines[k]!.length);
      for (let i = 0; i < patch.positions.length; i += 3) {
        const x = patch.positions[i]!;
        const y = patch.positions[i + 1]!;
        const z = patch.positions[i + 2]!;
        const surfaceZ = bottomZAt(b, x, Math.abs(y)) + channelDepthAt(channels, x, Math.abs(y));
        expect(z).toBeLessThan(surfaceZ - 0.04);
      }
    }
  });
});
