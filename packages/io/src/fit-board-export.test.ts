// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { boardChannels, getLength, hasTailCutout } from '@openshaper/kernel';
import {
  decodeXmlBytes,
  exportFitBoard,
  parseBrd,
  parseBrdFile,
  parseS3dx,
  readBoardJson,
} from './index';

const here = dirname(fileURLToPath(import.meta.url));
const boardFilesDir = join(here, '../../../docs/specs/board files');
const rollerskatePath = join(here, '../../../apps/web/src/fin/fit/rollerskate.board');

describe('surgical original-format Fit Fins board re-export', () => {
  it('surgically updates fins in .board JSON while preserving non-fin geometry and extra fields', () => {
    const raw = readFileSync(rollerskatePath, 'utf8');
    const parsed = readBoardJson(raw);
    const moved = {
      ...parsed.board,
      fins: {
        ...parsed.board.fins,
        fins: parsed.board.fins.fins.map((f, i) =>
          i < 2 ? { ...f, trailingFromTail: 33.5, insetFromRail: 3.1 } : f,
        ),
      },
    };

    const res = exportFitBoard(moved, 'board', 'rollerskate.board', raw);
    expect(res.fileName).toBe('rollerskate.board');
    expect(res.notes).toHaveLength(0);

    const reParsed = readBoardJson(res.text).board;
    expect(reParsed.fins.fins[0]!.trailingFromTail).toBeCloseTo(33.5, 2);
    expect(reParsed.fins.fins[0]!.insetFromRail).toBeCloseTo(3.1, 2);
    expect(hasTailCutout(reParsed.outline)).toBe(true);
    expect(boardChannels(reParsed)).toHaveLength(boardChannels(parsed.board).length);
    expect(getLength(reParsed)).toBeCloseTo(getLength(parsed.board), 3);
  });

  it('surgically updates fin boxes in P Wild twinzer 71.s3dx while preserving leash plug, channels, and Futures twinzer box', () => {
    const rawXml = decodeXmlBytes(readFileSync(join(boardFilesDir, 'P Wild twinzer 71.s3dx')));
    const parsed = parseS3dx(rawXml);
    const moved = {
      ...parsed.board,
      fins: {
        ...parsed.board.fins,
        fins: parsed.board.fins.fins.map((f, i) => {
          if (i < 2) return { ...f, trailingFromTail: 34.0, insetFromRail: 4.8, toe: 2.5 };
          return { ...f, trailingFromTail: 21.5, insetFromRail: 4.0, toe: 2.2 };
        }),
      },
    };

    const res = exportFitBoard(moved, 's3dx', 'P Wild twinzer 71.s3dx', rawXml);
    expect(res.fileName).toBe('P Wild twinzer 71.s3dx');
    // Deck leash plug and bottom channel layer are preserved verbatim
    expect(res.text).toContain('<Name>Leash 3</Name>');
    expect(res.text).toContain('<Nom>Channel</Nom>');
    expect(res.text).toContain('<Nb_Boxes>3</Nb_Boxes>');

    // Re-importing the exported .s3dx recovers the exact updated placements & box type
    const roundTripped = parseS3dx(res.text).board;
    expect(roundTripped.fins.setup).toBe('twinzer');
    expect(roundTripped.fins.canardBox).toBe('futures-canard');
    expect(roundTripped.fins.fins[0]!.trailingFromTail).toBeCloseTo(34.0, 1);
    expect(roundTripped.fins.fins[0]!.insetFromRail).toBeCloseTo(4.8, 1);
    expect(roundTripped.fins.fins[0]!.toe).toBeCloseTo(2.5, 1);
    expect(roundTripped.fins.fins[2]!.trailingFromTail).toBeCloseTo(21.5, 1);
    expect(roundTripped.fins.fins[2]!.insetFromRail).toBeCloseTo(4.0, 1);
    expect(boardChannels(roundTripped)).toHaveLength(1);
  });

  it('surgically updates asymmetric twin boxes in Asymmetric Fish.s3dx', () => {
    const rawXml = decodeXmlBytes(readFileSync(join(boardFilesDir, 'Asymmetric Fish.s3dx')));
    const parsed = parseS3dx(rawXml);
    const moved = {
      ...parsed.board,
      fins: {
        ...parsed.board.fins,
        fins: parsed.board.fins.fins.map((f, i) =>
          i === 0 ? { ...f, trailingFromTail: 16.0 } : { ...f, trailingFromTail: 22.5 },
        ),
      },
    };

    const res = exportFitBoard(moved, 's3dx', 'Asymmetric Fish.s3dx', rawXml);
    const roundTripped = parseS3dx(res.text).board;
    expect(roundTripped.fins.setup).toBe('twin');
    expect(roundTripped.fins.symmetrical).toBe(false);
    expect(roundTripped.fins.fins[0]!.trailingFromTail).toBeCloseTo(16.0, 1);
    expect(roundTripped.fins.fins[1]!.trailingFromTail).toBeCloseTo(22.5, 1);
  });

  it('surgically updates p50 fin coordinates in roundwing509.brd while leaving board curves intact', () => {
    const bytes = readFileSync(join(boardFilesDir, 'roundwing509.brd'));
    const rawText = new TextDecoder('latin1').decode(bytes);
    const parsed = parseBrdFile(bytes);
    const moved = {
      ...parsed.board,
      fins: {
        ...parsed.board.fins,
        fins: parsed.board.fins.fins.map((f) =>
          f.side === 0
            ? { ...f, trailingFromTail: 10.5 }
            : { ...f, trailingFromTail: 28.0, insetFromRail: 3.0, toe: 3.2 },
        ),
      },
    };

    const res = exportFitBoard(moved, 'brd', 'roundwing509.brd', rawText);
    expect(res.fileName).toBe('roundwing509.brd');
    expect(res.notes).toHaveLength(0);

    const roundTripped = parseBrd(res.text).board;
    expect(getLength(roundTripped)).toBeCloseTo(getLength(parsed.board), 3);
    expect(roundTripped.fins.setup).toBe('thruster');
    expect(roundTripped.fins.fins[0]!.trailingFromTail).toBeCloseTo(28.0, 1);
    expect(roundTripped.fins.fins[0]!.insetFromRail).toBeCloseTo(3.0, 1);
    expect(roundTripped.fins.fins[0]!.toe).toBeCloseTo(3.2, 1);
    expect(roundTripped.fins.fins[2]!.trailingFromTail).toBeCloseTo(10.5, 1);
  });
});
