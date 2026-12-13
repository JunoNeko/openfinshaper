// SPDX-License-Identifier: GPL-3.0-or-later
import {
  board,
  crossSection,
  defaultFinDesign,
  knot,
  noFins,
  splineFromKnots,
  vec2,
  type BezierBoard,
} from '@openshaper/kernel';
import { describe, expect, it } from 'vitest';
import { createFitBoardStore } from './fit-board-store';

const makeTestBoard = (): BezierBoard => {
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(0, 12)),
    knot(vec2(90, 25), vec2(45, 25), vec2(135, 25)),
    knot(vec2(180, 0), vec2(180, 10), vec2(180, 0)),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 4), vec2(0, 4), vec2(30, 1)),
    knot(vec2(90, 0), vec2(50, 0), vec2(130, 0)),
    knot(vec2(180, 10), vec2(150, 4), vec2(180, 10)),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 5.5), vec2(0, 5.5), vec2(30, 6.2)),
    knot(vec2(90, 6.5), vec2(50, 6.5), vec2(130, 6.5)),
    knot(vec2(180, 11), vec2(150, 8), vec2(180, 11)),
  ]);
  const midProfile = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(10, 0)),
    knot(vec2(25, 2.5), vec2(25, 0.5), vec2(25, 4.5)),
    knot(vec2(0, 6.5), vec2(12, 6.5), vec2(0, 6.5)),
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
    noFins(),
  );
};

describe('createFitBoardStore', () => {
  it('pre-populates a board with the currently open fin design and supports undo/redo', () => {
    const store = createFitBoardStore();
    const myFin = defaultFinDesign('side', 'left');
    store.getState().loadBoard(
      makeTestBoard(),
      { fileName: 'test.board', format: 'board' },
      myFin,
      'My Custom Fin',
    );
    const loaded = store.getState().board!;
    expect(loaded.fins.setup).toBe('thruster');
    expect(loaded.fins.fins[0]!.name).toBe('My Custom Fin');
    expect(loaded.fins.fins[1]!.name).toBe('My Custom Fin');

    const beforeX = loaded.fins.fins[0]!.trailingFromTail;
    store.getState().updateFin(0, { trailingFromTail: beforeX + 2 });
    expect(store.getState().board!.fins.fins[0]!.trailingFromTail).toBeCloseTo(beforeX + 2, 4);
    // Symmetrical mirror updated partner too
    expect(store.getState().board!.fins.fins[1]!.trailingFromTail).toBeCloseTo(beforeX + 2, 4);

    store.getState().undo();
    expect(store.getState().board!.fins.fins[0]!.trailingFromTail).toBeCloseTo(beforeX, 4);
    store.getState().redo();
    expect(store.getState().board!.fins.fins[0]!.trailingFromTail).toBeCloseTo(beforeX + 2, 4);
  });

  it('commits a drag gesture as a single undo step', () => {
    const store = createFitBoardStore();
    store.getState().loadBoard(
      makeTestBoard(),
      { fileName: 'test.board', format: 'board' },
      defaultFinDesign('side', 'left'),
    );
    const initialX = store.getState().board!.fins.fins[0]!.trailingFromTail;
    store.getState().beginDrag();
    store.getState().moveFinToPlanPoint(0, vec2(28, -14), true);
    store.getState().moveFinToPlanPoint(0, vec2(32, -13), true);
    store.getState().endDrag();
    expect(store.getState().past).toHaveLength(1);
    expect(store.getState().board!.fins.fins[0]!.trailingFromTail).toBeCloseTo(32, 3);
    store.getState().undo();
    expect(store.getState().board!.fins.fins[0]!.trailingFromTail).toBeCloseTo(initialX, 3);
  });
});
