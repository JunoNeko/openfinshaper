// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  boardChannels,
  finCavities,
  getLength,
  getMaxWidth,
  getThickness,
  getVolume,
  hasTailCutout,
  loftRing,
  resolveFins,
  tessellateBoard,
  valueAt,
} from '@openshaper/kernel';
import { decodeXmlBytes, parseBrdFile, parseS3dx, readBoardJson, writeBoardJson } from './index';

const here = dirname(fileURLToPath(import.meta.url));
const boardFilesDir = join(here, '../../../docs/specs/board files');

describe('board importers with embedded fins, channels, and swallow tails', () => {
  it('imports roundwing509.brd geometry and p50 thruster fin placements', () => {
    const raw = readFileSync(join(boardFilesDir, 'roundwing509.brd'));
    const { board, warnings } = parseBrdFile(raw);
    expect(warnings).toHaveLength(0);
    expect(getLength(board)).toBeCloseTo(173.63, 1);
    expect(getMaxWidth(board)).toBeCloseTo(49.53, 1);
    expect(getThickness(board)).toBeCloseTo(6.3, 1);
    expect(board.fins.setup).toBe('thruster');
    expect(board.fins.fins).toHaveLength(3);
    expect(board.fins.fins[0]!.trailingFromTail).toBeCloseTo(26.74, 1);
    expect(board.fins.fins[0]!.toe).toBeCloseTo(2.86, 1);
    expect(board.fins.fins[2]!.trailingFromTail).toBeCloseTo(16.54, 1);
    const mesh = tessellateBoard(board, { targetFaceSize: 1.0 });
    expect(mesh.indices.length).toBeGreaterThan(1000);
    // Round tail must resolve smoothly near x = 0 (no wide pinched cone cap at x = eps)
    const tailRingWidths = new Map<string, { x: number; maxY: number }>();
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i]!;
      if (x > 2.0) continue;
      const key = x.toFixed(4);
      const y = Math.abs(mesh.positions[i + 1]!);
      const cur = tailRingWidths.get(key);
      if (!cur) tailRingWidths.set(key, { x, maxY: y });
      else if (y > cur.maxY) cur.maxY = y;
    }
    const sortedTail = [...tailRingWidths.values()].sort((a, b) => a.x - b.x);
    expect(sortedTail[0]!.x).toBeCloseTo(0, 4);
    expect(sortedTail[1]!.x).toBeLessThan(0.02);
    expect(sortedTail[1]!.maxY).toBeLessThanOrEqual(0.3);
    expect(sortedTail.length).toBeGreaterThanOrEqual(12);
  });

  it('imports FBJB.s3dx geometry and Box_N thruster fin boxes (skipping deck leash plug)', () => {
    const raw = readFileSync(join(boardFilesDir, 'FBJB.s3dx'));
    const { board, warnings } = parseS3dx(decodeXmlBytes(raw));
    expect(warnings).toHaveLength(0);
    expect(getLength(board)).toBeCloseTo(195.58, 1);
    expect(getMaxWidth(board)).toBeCloseTo(50.48, 1);
    expect(getThickness(board)).toBeCloseTo(6.67, 1);
    expect(getVolume(board) / 1000).toBeCloseTo(35.38, 1);
    expect(board.fins.setup).toBe('thruster');
    expect(board.fins.system).toBe('futures');
    expect(board.fins.fins).toHaveLength(3);
    expect(board.fins.fins[0]!.trailingFromTail).toBeCloseTo(26.15, 1);
    expect(board.fins.fins[0]!.toe).toBeCloseTo(1.79, 1);
    expect(board.fins.fins[2]!.trailingFromTail).toBeCloseTo(9.51, 1);
    expect(tessellateBoard(board).indices.length).toBeGreaterThan(1000);
  });

  it('imports twinzer - 6.s3dx swallow tail, bottom channels, twinzer boxes, and real cross-sections', () => {
    const raw = readFileSync(join(boardFilesDir, 'twinzer - 6.s3dx'));
    const { board } = parseS3dx(decodeXmlBytes(raw));
    expect(getLength(board)).toBeCloseTo(181.38, 1);
    expect(getMaxWidth(board)).toBeCloseTo(56.19, 1);
    // Swallow tail preserved (not squared off)
    expect(hasTailCutout(board.outline)).toBe(true);
    expect(board.swallow).toBeDefined();
    expect(board.outline.knots[0]!.end.x).toBeCloseTo(9.92, 1);
    // Bottom channel extracted from Calque_1 (DeckBot=256), skipping deck bevels (512)
    expect(boardChannels(board)).toHaveLength(1);
    // Twinzer fin boxes extracted: canards first (x=31.36), twins second (x=20.00)
    expect(board.fins.setup).toBe('twinzer');
    expect(board.fins.fins).toHaveLength(4);
    expect(board.fins.fins[0]!.trailingFromTail).toBeCloseTo(31.36, 1);
    expect(board.fins.fins[0]!.insetFromRail).toBeCloseTo(2.61, 1);
    expect(board.fins.fins[2]!.trailingFromTail).toBeCloseTo(20.0, 1);
    expect(board.fins.fins[2]!.insetFromRail).toBeCloseTo(4.25, 1);
    // Stringer-arc-length thickness deck maps smoothly to the nose with no upward chimney bump
    expect(valueAt(board.deck, 178)).toBeLessThan(valueAt(board.deck, 180));
    expect(valueAt(board.deck, 180)).toBeLessThanOrEqual(valueAt(board.deck, 181.37) + 0.01);
    const noseDeckKnot = board.deck.knots[board.deck.knots.length - 2]!;
    expect(noseDeckKnot.tangentToNext.y).toBeLessThanOrEqual(noseDeckKnot.end.y);
    // Tessellates cleanly with channels + swallow tail running all the way to the clipped tips
    const mesh = tessellateBoard(board);
    expect(mesh.indices.length).toBeGreaterThan(1000);
    let minX = Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      if (mesh.positions[i]! < minX) minX = mesh.positions[i]!;
    }
    expect(minX).toBeLessThan(0.02);
    // Round-trips cleanly via .board JSON
    const roundTripped = readBoardJson(writeBoardJson(board)).board;
    expect(roundTripped.fins.setup).toBe('twinzer');
    expect(boardChannels(roundTripped)).toHaveLength(1);
    expect(hasTailCutout(roundTripped.outline)).toBe(true);
  });

  it('imports P Wild twinzer 71.s3dx without pinching ends and detects Futures twinzer canard boxes', () => {
    const raw = readFileSync(join(boardFilesDir, 'P Wild twinzer 71.s3dx'));
    const { board } = parseS3dx(decodeXmlBytes(raw));
    expect(getLength(board)).toBeCloseTo(214.17, 1);
    expect(getMaxWidth(board)).toBeCloseTo(55.55, 1);
    // Degenerate zero-width tip slices dropped so the rounded tail is not pinched
    const tailRing = loftRing(board, 1.0, 32);
    expect(tailRing).not.toBeNull();
    const tailHalfW = Math.max(...tailRing!.map((v) => Math.abs(v.y)));
    expect(tailHalfW).toBeGreaterThan(3.5);
    // Futures twinzer canard box auto-detected from Style2=42 (2-step: 101×23 mm flange + 14.16 mm body)
    expect(board.fins.setup).toBe('twinzer');
    expect(board.fins.canardBox).toBe('futures-canard');
    const cavities = finCavities(board);
    const canardCavs = cavities.filter((c) => c.kind === 'Futures twinzer');
    expect(canardCavs).toHaveLength(2);
    expect(canardCavs[0]!.steps).toHaveLength(2);
    expect(canardCavs[0]!.steps[0]!.depth).toBeCloseTo(0.24, 2);
    expect(canardCavs[0]!.steps[1]!.depth).toBeCloseTo(1.416, 3);
    // Flange is offset +7.385 mm forward of the slot centre (26.31 mm front vs 11.54 mm back boss)
    const flangeXs = canardCavs[0]!.steps[0]!.outline.map((p) => p.x);
    const flangeYs = canardCavs[0]!.steps[0]!.outline.map((p) => p.y);
    expect(Math.max(...flangeXs) - Math.min(...flangeXs)).toBeCloseTo(10.1, 2);
    expect(Math.max(...flangeYs) - Math.min(...flangeYs)).toBeCloseTo(2.3, 2);
    expect((Math.max(...flangeXs) + Math.min(...flangeXs)) / 2).toBeCloseTo(0.7385, 3);
    // Futures twinzer canards always have at least 5° cant
    const resolved = resolveFins(board);
    expect(resolved[0]!.cant).toBeGreaterThanOrEqual(5);
    expect(resolved[1]!.cant).toBeGreaterThanOrEqual(5);
  });

  it('imports Asymmetric Fish.s3dx cleanly without exploding and preserves asymmetric twin fin boxes', () => {
    const raw = readFileSync(join(boardFilesDir, 'Asymmetric Fish.s3dx'));
    const { board, warnings } = parseS3dx(decodeXmlBytes(raw));
    expect(getLength(board)).toBeCloseTo(173.65, 1);
    expect(getMaxWidth(board)).toBeCloseTo(52.52, 1);
    expect(warnings.some((w) => /asymmetric/i.test(w.message))).toBe(true);
    // Mesh stays tightly bounded to the board's true half-width (~26.26 cm), never exploding
    const mesh = tessellateBoard(board);
    let maxAbsY = 0;
    for (let i = 1; i < mesh.positions.length; i += 3) {
      maxAbsY = Math.max(maxAbsY, Math.abs(mesh.positions[i]!));
    }
    expect(maxAbsY).toBeGreaterThan(25);
    expect(maxAbsY).toBeLessThan(27);
    // Asymmetric individual side boxes parsed as an unsymmetrical twin setup
    expect(board.fins.setup).toBe('twin');
    expect(board.fins.symmetrical).toBe(false);
    expect(board.fins.fins[0]!.trailingFromTail).toBeCloseTo(14.91, 1);
    expect(board.fins.fins[1]!.trailingFromTail).toBeCloseTo(21.14, 1);
  });
});
