// SPDX-License-Identifier: GPL-3.0-or-later
import {
  board,
  crossSection,
  defaultCanard,
  defaultFinConfig,
  defaultFinDesign,
  knot,
  noFins,
  placeOnBase,
  resolveFins,
  splineFromKnots,
  vec2,
  type BezierBoard,
} from '@openshaper/kernel';
import { describe, expect, it } from 'vitest';
import { createFitBoardStore, isLiveFinSlot } from './fit-board-store';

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
    store
      .getState()
      .loadBoard(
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
    store
      .getState()
      .loadBoard(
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

  it('gives Futures twinzer canards at least 5° cant by default and supports 9°', () => {
    const store = createFitBoardStore();
    const rawTwinzer: BezierBoard = {
      ...makeTestBoard(),
      fins: {
        ...defaultFinConfig('twinzer', 'futures'),
        canardBox: 'futures-canard',
      },
    };
    store.getState().loadBoard(rawTwinzer, { fileName: 'twinzer.s3dx', format: 's3dx' });

    const loaded = store.getState().board!;
    expect(loaded.fins.canardBox).toBe('futures-canard');
    const resolved = resolveFins(loaded);
    expect(resolved[0]!.design?.base).toBe('futures-canard');
    expect(resolved[0]!.design?.cant).toBe(5);
    expect(resolved[0]!.cant).toBe(5);
    expect(resolved[1]!.cant).toBe(5);

    // Switching to 9° updates both canards cleanly
    store.getState().setPlugCant('canard', 9);
    const updated = resolveFins(store.getState().board!);
    expect(updated[0]!.cant).toBe(9);
    expect(updated[1]!.cant).toBe(9);

    // On a fresh twinzer (FCS single default 9°), switching to Futures twinzer box defaults to 5°
    const freshStore = createFitBoardStore();
    freshStore.getState().loadBoard(makeTestBoard(), { fileName: 'fresh.board', format: 'board' });
    freshStore.getState().setFinSetup('twinzer');
    expect(resolveFins(freshStore.getState().board!)[0]!.cant).toBe(9);
    freshStore.getState().setCanardBox('futures-canard');
    const switched = resolveFins(freshStore.getState().board!);
    expect(switched[0]!.cant).toBe(5);
    expect(switched[1]!.cant).toBe(5);
  });

  it('prepopulates a twinzer board only when the active fin is a side fin or canard', () => {
    const twinzerBase: BezierBoard = {
      ...makeTestBoard(),
      fins: defaultFinConfig('twinzer', 'futures'),
    };

    // 1. Side fin -> populates main side/twin pair (indices 2, 3)
    const sideStore = createFitBoardStore();
    sideStore
      .getState()
      .loadBoard(
        twinzerBase,
        { fileName: 'rollerskate.board', format: 'board', isDefault: true },
        defaultFinDesign('side', 'left'),
        'Custom Side',
      );
    expect(sideStore.getState().board!.fins.fins[2]!.name).toBe('Custom Side');
    expect(sideStore.getState().board!.fins.fins[3]!.name).toBe('Custom Side');
    expect(sideStore.getState().board!.fins.fins[0]!.name).toBeUndefined();

    // 2. Futures Twinzer canard -> switches canardBox to futures-canard and populates canards (0, 1)
    const canardStore = createFitBoardStore();
    const futuresCanard = placeOnBase(defaultCanard('left'), 'futures-canard');
    canardStore
      .getState()
      .loadBoard(
        twinzerBase,
        { fileName: 'rollerskate.board', format: 'board', isDefault: true },
        futuresCanard,
        'My Futures Canard',
      );
    const canardBoard = canardStore.getState().board!;
    expect(canardBoard.fins.canardBox).toBe('futures-canard');
    expect(canardBoard.fins.fins[0]!.name).toBe('My Futures Canard');
    expect(canardBoard.fins.fins[1]!.name).toBe('My Futures Canard');
    expect(resolveFins(canardBoard)[0]!.cant).toBeGreaterThanOrEqual(5);

    // 3. Imported twinzer (isDefault: false): centre or quad-rear fin leaves twinzer fins untouched
    const importedCentreStore = createFitBoardStore();
    importedCentreStore
      .getState()
      .loadBoard(
        twinzerBase,
        { fileName: 'custom-twinzer.board', format: 'board' },
        defaultFinDesign('centre'),
        'My Centre Fin',
      );
    expect(
      importedCentreStore.getState().board!.fins.fins.every((f) => f.name !== 'My Centre Fin'),
    ).toBe(true);
    expect(importedCentreStore.getState().liveFinIndex).toBeNull();

    // 4. Default sample board (isDefault: true): centre and quad-rear fins auto-switch setup
    //    so the user's open fin always loads, selects, and links live.
    const centreStore = createFitBoardStore();
    centreStore
      .getState()
      .loadBoard(
        twinzerBase,
        { fileName: 'rollerskate.board', format: 'board', isDefault: true },
        defaultFinDesign('centre'),
        'My Centre Fin',
      );
    expect(centreStore.getState().board!.fins.setup).toBe('single');
    expect(centreStore.getState().board!.fins.fins[0]!.name).toBe('My Centre Fin');
    expect(centreStore.getState().selectedFin).toBe(0);
    expect(centreStore.getState().liveFinIndex).toBe(0);

    const rearStore = createFitBoardStore();
    rearStore
      .getState()
      .loadBoard(
        twinzerBase,
        { fileName: 'rollerskate.board', format: 'board', isDefault: true },
        defaultFinDesign('quad-rear', 'left'),
        'My Quad Rear',
      );
    expect(rearStore.getState().board!.fins.setup).toBe('quad');
    expect(rearStore.getState().selectedFin).toBe(2);
    expect(rearStore.getState().liveFinIndex).toBe(2);
    expect(rearStore.getState().board!.fins.fins[2]!.name).toBe('My Quad Rear');
    expect(rearStore.getState().board!.fins.fins[3]!.name).toBe('My Quad Rear');
  });

  it('auto-selects and live-links the seeded fin, syncs live edits without polluting undo, and unlinks when replaced by a library fin', () => {
    const store = createFitBoardStore();
    const myFin = defaultFinDesign('side', 'left');
    const twinzerBase: BezierBoard = {
      ...makeTestBoard(),
      fins: defaultFinConfig('twinzer', 'futures'),
    };
    store
      .getState()
      .loadBoard(
        twinzerBase,
        { fileName: 'rollerskate.board', format: 'board', isDefault: true },
        myFin,
        'Live Side',
      );

    // Auto-selects P3 (index 2, port side) and links it live (plus its symmetrical mirror S4)
    expect(store.getState().selectedFin).toBe(2);
    expect(store.getState().liveFinIndex).toBe(2);
    expect(isLiveFinSlot(store.getState().board!.fins, store.getState().liveFinIndex, 2)).toBe(
      true,
    );
    expect(isLiveFinSlot(store.getState().board!.fins, store.getState().liveFinIndex, 3)).toBe(
      true,
    );
    expect(isLiveFinSlot(store.getState().board!.fins, store.getState().liveFinIndex, 0)).toBe(
      false,
    );

    // Live sync updates both mirrored slots without adding a board undo entry
    const edited = { ...myFin, cant: 9 };
    store.getState().syncLiveFin(edited, 'Live Side Edited');
    expect(store.getState().past).toHaveLength(0);
    expect(store.getState().board!.fins.fins[2]!.name).toBe('Live Side Edited');
    expect(store.getState().board!.fins.fins[2]!.design?.cant).toBe(9);
    expect(store.getState().board!.fins.fins[3]!.design?.cant).toBe(9);

    // Replacing with a library fin unlinks liveFinIndex; undo restores the live link
    store.getState().setLibraryFin(2, 'keel', 'M');
    expect(store.getState().liveFinIndex).toBeNull();
    expect(isLiveFinSlot(store.getState().board!.fins, store.getState().liveFinIndex, 2)).toBe(
      false,
    );

    store.getState().undo();
    expect(store.getState().liveFinIndex).toBe(2);

    // Linking another slot (canard P1) switches liveFinIndex & selection cleanly
    const canardDesign = store.getState().board!.fins.fins[0]!.design!;
    store.getState().linkLiveFin(0, canardDesign, 'Twinzer Canard M');
    expect(store.getState().liveFinIndex).toBe(0);
    expect(store.getState().selectedFin).toBe(0);
    expect(isLiveFinSlot(store.getState().board!.fins, store.getState().liveFinIndex, 0)).toBe(
      true,
    );
    expect(isLiveFinSlot(store.getState().board!.fins, store.getState().liveFinIndex, 2)).toBe(
      false,
    );

    // Undo after a board dot move + subsequent live fin edit preserves the latest live fin geometry
    const beforeX = store.getState().board!.fins.fins[0]!.trailingFromTail;
    store.getState().updateFin(0, { trailingFromTail: beforeX + 1.5 });
    const updatedCanard = { ...canardDesign, cant: 8 };
    store.getState().syncLiveFin(updatedCanard, 'Edited Canard');
    store.getState().undo(updatedCanard, 'Edited Canard');
    expect(store.getState().board!.fins.fins[0]!.trailingFromTail).toBeCloseTo(beforeX, 4);
    expect(store.getState().board!.fins.fins[0]!.name).toBe('Edited Canard');
    expect(store.getState().board!.fins.fins[0]!.design?.cant).toBe(8);
  });
});
