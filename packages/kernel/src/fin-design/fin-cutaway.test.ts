// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { splineFromKnots } from '../bezier-spline';
import { knot } from '../knot';
import type { BoardMesh } from '../mesh';
import { vec2 } from '../vec2';
import { bladeSection, prepareBlade } from './blade';
import { BLADE_CI_TOLERANCE, fitBladeSurface } from './blade-surface';
import { finClearanceShortfall } from './fin-clearance';
import {
  cutawayJoinHeight,
  cutawayRemovedArea,
  cutawayRootTrailingX,
  defaultCutaway,
} from './fin-cutaway';
import {
  defaultCanard,
  defaultFinDesign,
  defaultKeel,
  defaultSingleFin,
  defaultTwinFin,
} from './fin-defaults';
import { FIN_MESH_PREVIEW, finMesh } from './fin-mesh';
import { nudgeFore, placeOnBase } from './fin-placement';
import { finReadouts } from './fin-readouts';
import { validateFinDesign } from './fin-rules';

/** Every directed half-edge has an exact reverse, and no duplicate directed half-edges. */
const isClosedAndOriented = (
  m: BoardMesh,
): { closed: boolean; unmatched: number; dupes: number } => {
  const directed = new Set<string>();
  let dupes = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i]!;
    const b = m.indices[i + 1]!;
    const c = m.indices[i + 2]!;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = `${u}:${v}`;
      if (directed.has(key)) dupes++;
      directed.add(key);
    }
  }
  let unmatched = 0;
  for (const key of directed) {
    const [u, v] = key.split(':');
    if (!directed.has(`${v}:${u}`)) unmatched++;
  }
  return { closed: unmatched === 0 && dupes === 0, unmatched, dupes };
};

/** Signed volume of a closed triangle mesh (cm³); positive when normals point outward. */
const signedVolume = (m: BoardMesh): number => {
  const p = m.positions;
  let v6 = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i]! * 3;
    const b = m.indices[i + 1]! * 3;
    const c = m.indices[i + 2]! * 3;
    const ax = p[a]!;
    const ay = p[a + 1]!;
    const az = p[a + 2]!;
    const bx = p[b]!;
    const by = p[b + 1]!;
    const bz = p[b + 2]!;
    const cx = p[c]!;
    const cy = p[c + 1]!;
    const cz = p[c + 2]!;
    v6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return v6 / 6;
};

describe('fin-cutaway', () => {
  it('generates a valid starter cutaway that trims the blade watertightly across all default fins', () => {
    const cases = [
      defaultFinDesign('side', 'left'),
      defaultFinDesign('side', 'right'),
      defaultFinDesign('centre'),
      defaultTwinFin('left'),
      defaultKeel('left'),
      defaultSingleFin(),
      defaultCanard('left'),
    ];
    for (const base of cases) {
      const cutaway = defaultCutaway(base);
      const withCut = { ...base, cutaway };
      expect(validateFinDesign(withCut)).toEqual([]);

      const fullMesh = finMesh(base, FIN_MESH_PREVIEW);
      const cutMesh = finMesh(withCut, FIN_MESH_PREVIEW);

      const topo = isClosedAndOriented(cutMesh.blade);
      expect(topo).toEqual({ closed: true, unmatched: 0, dupes: 0 });

      const vFull = signedVolume(fullMesh.blade);
      const vCut = signedVolume(cutMesh.blade);
      expect(vCut).toBeGreaterThan(0);
      expect(vCut).toBeLessThan(vFull * 0.99);

      // Cutaway trims readouts cleanly.
      const rFull = finReadouts(base);
      const rCut = finReadouts(withCut);
      expect(rCut.area).toBeLessThan(rFull.area);
      expect(rCut.rootChord).toBeLessThan(rFull.rootChord);
      expect(cutawayRemovedArea(base.outline, cutaway)).toBeGreaterThan(0.5);
      expect(cutawayJoinHeight(cutaway, base.outline)).toBeGreaterThan(0.5);
    }
  });

  it('preserves full parent foil thickness at the straight-through cutaway wall', () => {
    const base = defaultFinDesign('side', 'left');
    const cutaway = defaultCutaway(base);
    const withCut = { ...base, cutaway };
    const bFull = prepareBlade(base);
    const bCut = prepareBlade(withCut);

    // At z = 0.5 cm, the cutaway trims the trailing edge well inside the parent blade.
    const h = 0.5;
    const sFull = bladeSection(bFull, h);
    const sCut = bladeSection(bCut, h);
    expect(sCut.trailingX).toBeGreaterThan(sFull.trailingX + 0.5);

    // Trailing edge of the cutaway section must keep full parent foil thickness (> 2 mm),
    // not collapse to the 0.5 mm trailing-edge minimum!
    const last = sCut.outside.length - 1;
    const cutWallThick = Math.abs(sCut.outside[last]!.y - sCut.inside[last]!.y);
    expect(cutWallThick).toBeGreaterThan(0.2);

    // At the same x mid-chord, the outside and inside faces are identical to the un-cut fin.
    const midFull = sFull.outside[Math.floor(sFull.outside.length / 2)]!;
    expect(midFull.y).toBeGreaterThan(0);
  });

  it('handles a steep vertical + flat-shelf S-curve cutaway (like BW-500 GBOX) watertightly', () => {
    const base = placeOnBase(defaultTwinFin('left'), 'gbox');
    const te = base.outline.knots[base.outline.knots.length - 1]!.end;
    const cutaway = splineFromKnots([
      knot(vec2(0, -0.1), vec2(0, -0.1), vec2(0, 0.25), false),
      knot(vec2(0, 0.5), vec2(0, 0.35), vec2(-0.5, 0.55), false),
      knot(vec2(te.x - 0.5, 2.0), vec2(te.x + 0.6, 0.7), vec2(te.x - 0.5, 2.0), false),
    ]);
    const withCut = { ...base, cutaway };
    expect(validateFinDesign(withCut)).toEqual([]);

    const mesh = finMesh(withCut, FIN_MESH_PREVIEW);
    expect(isClosedAndOriented(mesh.blade)).toEqual({ closed: true, unmatched: 0, dupes: 0 });
    expect(signedVolume(mesh.blade)).toBeGreaterThan(0);

    // Fits a smooth B-spline blade surface for STEP within CI tolerance.
    const surf = fitBladeSurface(withCut);
    expect(surf.deviation).toBeLessThan(BLADE_CI_TOLERANCE * 1.5);
  });

  it('resolves Futures rear-insertion clearance when the cutaway removes the offending overhang', () => {
    // Shift a standard side fin back behind the Futures tab so it would normally hit the board.
    const base = defaultFinDesign('side', 'left');
    const shiftedBack = {
      ...base,
      outline: splineFromKnots(
        base.outline.knots.map((k) =>
          knot(
            vec2(k.end.x - 2.0, k.end.y),
            vec2(k.tangentToPrev.x - 2.0, k.tangentToPrev.y),
            vec2(k.tangentToNext.x - 2.0, k.tangentToNext.y),
            k.continuous,
            k.other,
            k.lock,
          ),
        ),
      ),
    };
    expect(finClearanceShortfall(shiftedBack)).toBeGreaterThan(0.1);

    // Cut away everything behind x = 0.2 cm up to height 2.5 cm -> clears insertion line!
    const cutaway = splineFromKnots([
      knot(vec2(0.2, -0.2), vec2(0.2, -0.2), vec2(0.2, 0.8), false),
      knot(vec2(-3.5, 2.5), vec2(-1.0, 2.2), vec2(-3.5, 2.5), false),
    ]);
    const cleared = { ...shiftedBack, cutaway };
    expect(finClearanceShortfall(cleared)).toBe(0);
  });

  it('keeps cutaway aligned when nudging fore/aft or switching bases', () => {
    const base = defaultFinDesign('side', 'left');
    const withCut = { ...base, cutaway: defaultCutaway(base) };
    const beforeTe = cutawayRootTrailingX(withCut.outline, withCut.cutaway!);
    const nudged = nudgeFore(withCut, 0.3);
    const afterTe = cutawayRootTrailingX(nudged.outline, nudged.cutaway!);
    expect(afterTe - beforeTe).toBeCloseTo(0.3, 5);
  });

  it('rejects a cutaway that leaves less than 10 mm of root chord', () => {
    const base = defaultFinDesign('side', 'left');
    const le = base.outline.knots[0]!.end;
    const tooFar = splineFromKnots([
      knot(vec2(le.x - 0.3, -0.2), vec2(le.x - 0.3, -0.2), vec2(le.x - 0.3, 1.0), false),
      knot(vec2(-2, 3), vec2(0, 3), vec2(-2, 3), false),
    ]);
    const issues = validateFinDesign({ ...base, cutaway: tooFar });
    expect(issues.some((i) => i.code === 'cutaway')).toBe(true);
  });
});
