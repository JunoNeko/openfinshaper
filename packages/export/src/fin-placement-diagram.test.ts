// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  board,
  crossSection,
  defaultBoardFins,
  knot,
  splineFromKnots,
  vec2,
  type BezierBoard,
} from '@openshaper/kernel';
import {
  buildFinPlacementDiagramSvg,
  buildFinTailTemplate1to1Svg,
  computeFinMarkings,
  formatDiagramLength,
} from './fin-placement-diagram';

const makeTestShortboard = (): BezierBoard => {
  const L = 180;
  const W = 24.5;
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(0, 11)),
    knot(vec2(0, 11), vec2(0, 10), vec2(15, 16)),
    knot(vec2(90, W), vec2(45, W), vec2(135, W)),
    knot(vec2(L, 0), vec2(L - 4, 7), vec2(L, 0)),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 4.5), vec2(0, 4.5), vec2(30, 1.5)),
    knot(vec2(90, 0), vec2(45, 0), vec2(135, 0)),
    knot(vec2(L, 11), vec2(L - 20, 4), vec2(L, 11)),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 7.0), vec2(0, 7.0), vec2(30, 6.5)),
    knot(vec2(90, 6.2), vec2(45, 6.2), vec2(135, 6.2)),
    knot(vec2(L, 12.2), vec2(L - 20, 7.0), vec2(L, 12.2)),
  ]);
  const sec = (hw: number, th: number) =>
    splineFromKnots([
      knot(vec2(0, 0), vec2(0, 0), vec2(hw * 0.5, 0)),
      knot(vec2(hw, th * 0.35), vec2(hw, th * 0.1), vec2(hw, th * 0.65)),
      knot(vec2(0, th), vec2(hw * 0.5, th), vec2(0, th)),
    ]);
  return board(
    outline,
    bottom,
    deck,
    [
      crossSection(0, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
      crossSection(30, sec(18, 4.5)),
      crossSection(90, sec(W, 6.2)),
      crossSection(150, sec(17, 4.2)),
      crossSection(L, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
    ],
    'controlPoint',
    defaultBoardFins('thruster', 'futures'),
  );
};

describe('Fin Position Diagram & 1:1 tail template SVG', () => {
  it('computes both rail-referenced and stringer-referenced shaper markings', () => {
    const b = makeTestShortboard();
    const rows = computeFinMarkings(b);
    expect(rows).toHaveLength(3);

    const [p1, s2, c3] = rows as [typeof rows[0], typeof rows[0], typeof rows[0]];
    expect(p1.code).toBe('P1');
    expect(s2.code).toBe('S2');
    expect(c3.code).toBe('C3');

    // Symmetrical side fins match rail inset, stringer offset, toe, and pair span
    expect(p1.rearFromRailCm).not.toBeNull();
    expect(p1.frontFromRailCm).not.toBeNull();
    expect(p1.rearFromRailCm!).toBeCloseTo(s2.rearFromRailCm!, 3);
    expect(p1.rearFromStringerCm).toBeCloseTo(s2.rearFromStringerCm, 3);
    // Toed-in side fin sits closer to stringer at front than rear
    expect(p1.frontFromStringerCm).toBeLessThan(p1.rearFromStringerCm);
    expect(p1.convergenceFromTailCm).toBeGreaterThan(p1.tailXCm);
    expect(p1.pairSpanCm).toBeCloseTo(p1.rearFromStringerCm * 2, 2);

    // Centre fin sits on stringer with no rail inset
    expect(c3.rearFromRailCm).toBeNull();
    expect(c3.rearFromStringerCm).toBeCloseTo(0, 4);
    expect(c3.deckClearanceCm).not.toBeNull();
  });

  it('formats fractional inches cleanly for shaper diagrams', () => {
    expect(formatDiagramLength(2.54 * 11.25, 'ftin')).toBe('11 1/4"');
    expect(formatDiagramLength(2.54 * 1.125, 'ftin')).toBe('1 1/8"');
    expect(formatDiagramLength(27.94, 'mm')).toBe('279.4 mm');
  });

  it('generates a print-ready A4 landscape SVG spec sheet and a 1:1 physical mm template', () => {
    const b = makeTestShortboard();
    const sheetSvg = buildFinPlacementDiagramSvg(b, {
      boardName: 'Test Shortboard',
      unit: 'ftin',
      dateLabel: '2026-12-13',
    });
    expect(sheetSvg).toContain('width="297mm" height="210mm"');
    expect(sheetSvg).toContain('FIN POSITION DIAGRAM — Test Shortboard');
    expect(sheetSvg).toContain('Rail (R / F)');
    expect(sheetSvg).toContain('Stringer Y (R / F)');
    expect(sheetSvg).toContain('P1');
    expect(sheetSvg).toContain('S2');
    expect(sheetSvg).toContain('C3');
    expect(sheetSvg).toContain('2026-12-13');

    const tplSvg = buildFinTailTemplate1to1Svg(b, {
      boardName: 'Test Shortboard',
      unit: 'mm',
    });
    expect(tplSvg).toMatch(/width="\d+mm" height="\d+mm"/);
    expect(tplSvg).toContain('1:1 TAIL FIN TEMPLATE');
    expect(tplSvg).toContain('100.0 mm');
    expect(tplSvg).toContain('4.00 in (101.6 mm)');
  });
});
