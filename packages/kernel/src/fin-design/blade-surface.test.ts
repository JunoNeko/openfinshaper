// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  evalSurface,
  evalSurfaceDeriv,
  knotMultiplicities,
  splitSurfaceU,
} from '../bspline-surface';
import { splineFromKnots } from '../bezier-spline';
import { knot } from '../knot';
import { vec2 } from '../vec2';
import { FIN_TIP_CAP, bladeTop, chordAt, prepareBlade } from './blade';
import {
  BLADE_CI_TOLERANCE,
  BLADE_DEFAULTS,
  bladeSurfaceDeviation,
  fitBladeSurface,
} from './blade-surface';
import { defaultFinDesign, defaultKeel, defaultTwinFin } from './fin-defaults';
import { finMesh } from './fin-mesh';
import { FIN_POSITIONS, type FinDesign } from './fin-design';

const designs: [string, FinDesign][] = [
  ...FIN_POSITIONS.map((p): [string, FinDesign] => [p, defaultFinDesign(p, 'right')]),
  ['left side', defaultFinDesign('side', 'left')],
  ['side at 20° cant', { ...defaultFinDesign('side', 'right'), cant: 20 }],
];

describe.each(designs)('fitBladeSurface(%s)', (_, d) => {
  const m = fitBladeSurface(d);
  const s = m.surface;

  it('meets its own accuracy target', () => {
    expect(m.deviation).toBeLessThanOrEqual(BLADE_DEFAULTS.tolerance);
  });

  it('follows the blade when measured on different slices than the fit used', () => {
    const b = prepareBlade(d);
    expect(bladeSurfaceDeviation(b, s, m.topZ, 31, 211)).toBeLessThanOrEqual(BLADE_CI_TOLERANCE);
    // Everything but the last 0.5% under the tip holds the fit target itself.
    expect(bladeSurfaceDeviation(b, s, m.topZ, 31, 211, 0.995)).toBeLessThanOrEqual(
      BLADE_DEFAULTS.tolerance,
    );
  });

  it('closes on its seam exactly', () => {
    expect(s.ctrl[s.ctrl.length - 1]).toEqual(s.ctrl[0]);
  });

  it('sits its root on the tab top and its top just under the tip', () => {
    for (const row of s.ctrl) {
      expect(Math.abs(row[0]!.z)).toBeLessThan(1e-12);
      expect(Math.abs(row[row.length - 1]!.z - m.topZ)).toBeLessThan(1e-12);
    }
    expect(m.topZ).toBeCloseTo(bladeTop(prepareBlade(d), BLADE_DEFAULTS.tipGap), 12);
  });

  it('creases at the four section corners and nowhere else around', () => {
    const { mults } = knotMultiplicities(s.uKnots);
    // Three interior corners; the fourth is the seam at u = 0 / 1.
    expect(mults.slice(1, -1).filter((k) => k === s.uDegree)).toHaveLength(3);
    expect(m.corners).toHaveLength(3);
  });

  it('stays smooth up the blade past the outline corner', () => {
    // The FinFoil outline has one sharp knot, on the trailing edge near the tip. The foil
    // is laid over smoothed edges, so it no longer creases the blade all the way round.
    const { mults } = knotMultiplicities(s.vKnots);
    expect(mults.slice(1, -1).filter((k) => k === s.vDegree)).toHaveLength(0);
  });
});

describe('bladeSurfaceDeviation', () => {
  it('notices a fit that is too coarse', () => {
    // Guards the metric itself: a 4-row, 4-station grid cannot follow the blade.
    const d = defaultFinDesign('side');
    const m = fitBladeSurface(d, { rows: 4, stations: 4, maxRefinements: 0 });
    expect(m.deviation).toBeGreaterThan(10 * BLADE_DEFAULTS.tolerance);
  });
});

describe("the cap under the tip (round 4 testing: a flat on the keel's top edge)", () => {
  const chord = (b: ReturnType<typeof prepareBlade>, h: number) => {
    const c = chordAt(b, h);
    return c.leading - c.trailing;
  };
  const gap = BLADE_DEFAULTS.tipGap;

  it.each([
    ['keel', defaultKeel()],
    ['twin', defaultTwinFin()],
    ['side', defaultFinDesign('side', 'right')],
  ] as const)('is at most FIN_TIP_CAP long, and never lower than the gap: %s', (_, d) => {
    const b = prepareBlade(d);
    const top = bladeTop(b, gap);
    expect(top).toBeGreaterThanOrEqual(b.depth - gap);
    expect(top).toBeLessThan(b.depth);
    expect(chord(b, top)).toBeLessThanOrEqual(FIN_TIP_CAP + 1e-9);
    // Raised only as far as it takes.
    if (top > b.depth - gap) expect(chord(b, top)).toBeCloseTo(FIN_TIP_CAP, 6);
  });

  it('closes the keel and twin with a short cap in the STEP surface and the mesh', () => {
    for (const d of [defaultKeel(), defaultTwinFin()]) {
      const b = prepareBlade(d);
      // What a cap at the old fixed gap would have been: several mm of flat.
      expect(chord(b, b.depth - gap)).toBeGreaterThan(0.5);
      const m = fitBladeSurface(d);
      const xs = Array.from({ length: 401 }, (_, i) => evalSurface(m.surface, i / 400, 1).x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(FIN_TIP_CAP + 1e-3);
      for (const row of m.surface.ctrl) {
        expect(Math.abs(row[row.length - 1]!.z - m.topZ)).toBeLessThan(1e-12);
      }
      const mesh = finMesh(d).blade;
      const p = mesh.positions;
      let zMax = -Infinity;
      for (let i = 2; i < p.length; i += 3) zMax = Math.max(zMax, p[i]!);
      const top: number[] = [];
      for (let i = 0; i < p.length; i += 3) if (p[i + 2] === zMax) top.push(p[i]!);
      expect(zMax).toBeCloseTo(b.depth, 2); // up to the top of the tip
      expect(top.length).toBeGreaterThan(0);
    }
  });

  it('closes a broad flat-topped raked tip without inverting surface normals (no tip ripple)', () => {
    // Regression: a broad horizontal top crown (test56.fin.json) previously bridged the
    // final 10 mm of chord closure in a single cubic span with smeared vParams, inverting
    // nz to -0.90 right under the top edge.
    const base = defaultFinDesign('centre');
    const d: FinDesign = {
      ...base,
      base: 'futures-side',
      outline: splineFromKnots([
        knot(vec2(11.7, 0), vec2(11.7, 0), vec2(9.808, 1.07), false),
        knot(vec2(-4.623, 15.879), vec2(3.959, 15.879), vec2(-6.453, 15.879), true),
        knot(vec2(-6.518, 14.989), vec2(-6.518, 15.099), vec2(-6.518, 14.463), true),
        knot(vec2(-2.435, 7.496), vec2(-3.926, 13.067), vec2(-2.012, 5.917), true),
        knot(vec2(-3.055, 2.328), vec2(-2.743, 3.41), vec2(-3.236, 1.7), true),
        knot(vec2(0, 0), vec2(-0.718, 0.363), vec2(0, 0), false),
      ]),
    };
    const m = fitBladeSurface(d);
    const s = m.surface;
    const nU = s.ctrl.length - 1;
    const rTe = m.corners[0]!;
    for (const v of [0.94, 0.96, 0.975, 0.985, 0.992, 0.996, 0.999]) {
      for (const f of [0.15, 0.3, 0.45, 0.6, 0.75]) {
        const u = (f * rTe) / nU;
        const { du, dv } = evalSurfaceDeriv(s, u, v);
        let ny = du.z * dv.x - du.x * dv.z;
        let nz = du.x * dv.y - du.y * dv.x;
        const len = Math.hypot(du.y * dv.z - du.z * dv.y, ny, nz) || 1;
        if (ny < 0) {
          ny = -ny;
          nz = -nz;
        }
        // Outside normal slopes consistently upward into the top edge (never inverts negative).
        expect(nz / len, `v=${v} f=${f}`).toBeGreaterThan(0);
      }
    }
  });

  it('closes a lifted-nose elliptical tip smoothly without an edge step or ringing', () => {
    const d: FinDesign = {
      ...defaultFinDesign('side', 'left'),
      base: 'gbox',
      cant: 0,
      minThickness: 0.076,
      thicknessMid: 0.3568,
      tipLine: { start: 0.4646464983691334, end: 0.6014981137844102 },
      outline: splineFromKnots([
        knot(vec2(7.3025, 0), vec2(7.3025, 0), vec2(6.2718, 2.6992), false),
        knot(vec2(2.1811, 7.9383), vec2(4.1962, 7.9196), vec2(0.3197, 7.9555), true),
        knot(vec2(0, 0), vec2(0.0216, 2.547), vec2(0, 0), false),
      ]),
      section: {
        outside: splineFromKnots([
          knot(vec2(0, 0.01878), vec2(0, 0.01878), vec2(0.00085, 0.03387), false),
          knot(vec2(0.41096, 0.05754), vec2(0.13439, 0.05795), vec2(0.7128, 0.0571), true),
          knot(vec2(1, 0), vec2(0.99964, 0.00047), vec2(1, 0), false),
        ]),
        inside: splineFromKnots([
          knot(vec2(0, 0.01878), vec2(0, 0.01878), vec2(0, 0.00591), false),
          knot(vec2(0.26366, 0.00069), vec2(0.07627, 0.00071), vec2(0.57201, 0.00067), true),
          knot(vec2(1, 0), vec2(0.64105, 0.02257), vec2(1, 0), false),
        ]),
      },
      tipSection: {
        outside: splineFromKnots([
          knot(vec2(0, 0.03317), vec2(0, 0.03317), vec2(0.00091, 0.09666), false),
          knot(vec2(0.41683, 0.20219), vec2(0.16866, 0.20237), vec2(0.73504, 0.20195), true),
          knot(vec2(1, 0), vec2(0.98113, 0.03647), vec2(1, 0), false),
        ]),
        inside: splineFromKnots([
          knot(vec2(0, 0.03317), vec2(0, 0.03317), vec2(-0.00036, -0.00013), false),
          knot(vec2(0.32268, 0.00098), vec2(0.05168, 0.00119), vec2(0.54003, 0.0008), true),
          knot(vec2(1, 0), vec2(0.75969, 0.02674), vec2(1, 0), false),
        ]),
      },
      taper: splineFromKnots([
        knot(vec2(0, 0.79616), vec2(0, 0.79616), vec2(0.79642, 0.45187), false),
        knot(vec2(1, 0.076), vec2(0.999999999, 0.24392), vec2(1, 0.076), false),
      ]),
    };

    // Design minimum (0.76 mm): at the top cap, outside face stays convex and unimodal
    // (no LE spike and no concave dip down the middle of the outside face).
    const m = fitBladeSurface(d);
    expect(m.deviation).toBeLessThanOrEqual(BLADE_DEFAULTS.tolerance);
    const nU = m.surface.ctrl.length - 1;
    const rTe = m.corners[0]!;
    const leTop = evalSurface(m.surface, 0, 1);
    const midTop = evalSurface(m.surface, (0.5 * rTe) / nU, 1);
    const teTop = evalSurface(m.surface, rTe / nU, 1);
    expect(leTop.y).toBeLessThan(midTop.y);
    // LE and TE meet smoothly across the tiny top cap without a step or dip to y = 0.
    expect(Math.abs(leTop.y - teTop.y)).toBeLessThan(0.002);
    const topYs = Array.from(
      { length: 11 },
      (_, i) => evalSurface(m.surface, ((i / 10) * rTe) / nU, 1).y,
    );
    let peak = 0;
    for (let i = 1; i < topYs.length; i++) if (topYs[i]! > topYs[peak]!) peak = i;
    for (let i = 1; i <= peak; i++) expect(topYs[i]!).toBeGreaterThanOrEqual(topYs[i - 1]! - 1e-5);
    for (let i = peak + 1; i < topYs.length; i++) {
      expect(topYs[i]!).toBeLessThanOrEqual(topYs[i - 1]! + 1e-5);
    }

    // Export minimums thicker than the design tip (1.0 mm default & 1.5875 mm):
    // smoothly lifting the taper avoids a C⁰ clamp kink before the tip, preventing
    // B-spline ringing (90° normal inversions and concave dips under the top cap).
    for (const exportMin of [0.1, 0.15875]) {
      const mExport = fitBladeSurface(d, { minThickness: exportMin });
      expect(mExport.deviation).toBeLessThanOrEqual(BLADE_DEFAULTS.tolerance);
      const leInsideRow = mExport.corners[2]!;
      let minY = Infinity;
      for (const p of mExport.surface.ctrl[leInsideRow]!) minY = Math.min(minY, p.y);
      expect(minY).toBeGreaterThan(-0.0005);

      const [outStrip, , inStrip] = splitSurfaceU(mExport.surface);
      for (const v of [0.92, 0.96, 0.985, 0.995, 1]) {
        for (const f of [0.05, 0.2, 0.5, 0.8, 0.95]) {
          const { point: pOut, du, dv } = evalSurfaceDeriv(outStrip!, f, v);
          const pIn = evalSurface(inStrip!, 1 - f, v);
          // Never dips thinner than the export minimum.
          expect(pOut.y - pIn.y, `m=${exportMin} v=${v} f=${f}`).toBeGreaterThanOrEqual(
            exportMin - 1e-4,
          );
          let nx = du.y * dv.z - du.z * dv.y;
          let ny = du.z * dv.x - du.x * dv.z;
          let nz = du.x * dv.y - du.y * dv.x;
          const len = Math.hypot(nx, ny, nz);
          if (ny < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          // Outside normal slopes smoothly upward into the top cap (never flips negative).
          expect(nz / len, `m=${exportMin} v=${v} f=${f}`).toBeGreaterThan(0);
        }
        // No flat-clamped shelf or micro-dip right beside LE (u=0..0.02) or TE (u=0.98..1).
        let prevLe = evalSurface(outStrip!, 0, v).y;
        let prevTe = evalSurface(outStrip!, 1, v).y;
        for (let k = 1; k <= 20; k++) {
          const f = (0.02 * k) / 20;
          const yLe = evalSurface(outStrip!, f, v).y;
          const yTe = evalSurface(outStrip!, 1 - f, v).y;
          expect(yLe, `LE dip m=${exportMin} v=${v} f=${f}`).toBeGreaterThanOrEqual(prevLe - 1e-6);
          expect(yTe, `TE dip m=${exportMin} v=${v} f=${f}`).toBeGreaterThanOrEqual(prevTe - 1e-6);
          prevLe = yLe;
          prevTe = yTe;
        }
      }
      // Corner normals at (u = 0, v = 1) and (u = 1, v = 1) must stay continuous with
      // v = 0.995 rather than flipping 110°+ downward into a CAD display-mesh split.
      const mid = evalSurfaceDeriv(outStrip!, 0.5, 0.5);
      const across = evalSurface(inStrip!, 0.5, 0.5);
      const mnx = mid.du.y * mid.dv.z - mid.du.z * mid.dv.y;
      const mny = mid.du.z * mid.dv.x - mid.du.x * mid.dv.z;
      const mnz = mid.du.x * mid.dv.y - mid.du.y * mid.dv.x;
      const orient =
        mnx * (mid.point.x - across.x) +
          mny * (mid.point.y - across.y) +
          mnz * (mid.point.z - across.z) >
        0
          ? 1
          : -1;
      const unitNormal = (s: typeof outStrip, u: number, v: number) => {
        const { du, dv } = evalSurfaceDeriv(s!, u, v);
        const nx = orient * (du.y * dv.z - du.z * dv.y);
        const ny = orient * (du.z * dv.x - du.x * dv.z);
        const nz = orient * (du.x * dv.y - du.y * dv.x);
        const len = Math.hypot(nx, ny, nz);
        return { x: nx / len, y: ny / len, z: nz / len };
      };
      for (const [label, strip, u] of [
        ['outLE', outStrip, 0],
        ['outTE', outStrip, 1],
        ['inLE', inStrip, 1],
      ] as const) {
        const nPrev = unitNormal(strip, u, 0.995);
        const nTop = unitNormal(strip, u, 1);
        const cosAng = nPrev.x * nTop.x + nPrev.y * nTop.y + nPrev.z * nTop.z;
        expect(nTop.z, `${label} nz m=${exportMin}`).toBeGreaterThan(0);
        expect(cosAng, `${label} continuity m=${exportMin}`).toBeGreaterThan(
          Math.cos(Math.PI / 12),
        );
      }
      // At the top cap (v = 1), the outside face arches smoothly rather than squaring
      // off into a flat-topped "top-hat" rectangle with steep walls at u = 0.01 / u = 0.99.
      const capLe = evalSurface(outStrip!, 0, 1).y;
      const capTe = evalSurface(outStrip!, 1, 1).y;
      const capMid = evalSurface(outStrip!, 0.5, 1).y;
      const capRise = capMid - (capLe + capTe) / 2;
      const leStep = evalSurface(outStrip!, 0.01, 1).y - capLe;
      const teStep = evalSurface(outStrip!, 0.99, 1).y - capTe;
      expect(leStep).toBeLessThan(capRise * 0.45);
      expect(teStep).toBeLessThan(capRise * 0.25);
    }
  });
});
