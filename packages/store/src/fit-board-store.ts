// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Isolated board-fitting store for OpenFinShaper's "Fit Fins" overlay.
 *
 * Board geometry is strictly read-only; only fin setup, fin designs, plug cants,
 * and fin positions are editable (with full undo/redo). Keeps the original source
 * metadata and raw text so Phase 4 can surgically re-export `.board`, `.s3dx`,
 * and `.brd` files with updated fin placements.
 */
import {
  defaultBoardFins,
  finGroups,
  getLength,
  mirrorFinIndex,
  resolveFins,
  specForLockedBox,
  widthBoundsAt,
  withCanardBox,
  withFinSet,
  withFinSystem,
  withLibraryFin,
  withOwnFin,
  withPlugCant,
  type BezierBoard,
  type CanardBox,
  type FinConfig,
  type FinDesign,
  type FinGroup,
  type FinSetup,
  type FinSize,
  type FinSpec,
  type FinSystem,
  type PlugCant,
  type PlugCantGroup,
  type Vec2,
} from '@openshaper/kernel';
import { createStore, type StoreApi } from 'zustand/vanilla';

export type BoardSourceFormat = 'board' | 's3dx' | 's3d' | 'brd' | 'sample';

export interface BoardSourceMeta {
  readonly fileName: string;
  readonly format: BoardSourceFormat;
  /** True for the built-in default board (`rollerskate.board`), so reopening syncs activeFin. */
  readonly isDefault?: boolean;
  /** Original raw text (decrypted for `.brd`) retained for surgical fin-position re-export. */
  readonly rawText?: string;
  readonly model?: string;
  readonly designer?: string;
}

interface FitSnapshot {
  readonly fins: FinConfig;
  readonly label: string;
  readonly liveFinIndex: number | null;
}

export interface FitBoardState {
  readonly board: BezierBoard | null;
  readonly source: BoardSourceMeta | null;
  readonly selectedFin: number | null;
  /** Slot index currently linked live to OpenFinShaper's fin editor (plus its mirror if symmetrical). */
  readonly liveFinIndex: number | null;
  /** Anchored board-plan `boxCenter` (cm) for each fin slot whose box position is locked. */
  readonly lockedBoxes: Readonly<Record<number, Vec2>>;
  readonly past: readonly FitSnapshot[];
  readonly future: readonly FitSnapshot[];
  /** Non-null while dragging a fin dot in the 2D outline view. */
  readonly dragStartFins: FinConfig | null;

  loadBoard: (
    board: BezierBoard,
    source: BoardSourceMeta,
    activeFin?: FinDesign | null,
    activeFinName?: string,
  ) => void;
  selectFin: (index: number | null) => void;
  /** Toggle box-position lock on `index` (and its symmetrical partner when symmetrical). */
  toggleLockBox: (index: number) => void;
  setFinSetup: (setup: FinSetup) => void;
  setFinSystem: (system: FinSystem) => void;
  setFinSymmetrical: (symmetrical: boolean) => void;
  setFinSet: (setId: string, size: FinSize) => void;
  setLibraryFin: (index: number, id: string, size: FinSize) => void;
  setOwnFin: (index: number, design: FinDesign, name?: string, live?: boolean) => void;
  /** Sync edits from OpenFinShaper's active editor into the live-linked slot without polluting board undo. */
  syncLiveFin: (design: FinDesign, name?: string) => void;
  /** Link `index` as the active live-edited fin after loading it into OpenFinShaper's editor. */
  linkLiveFin: (index: number, design: FinDesign, name?: string) => void;
  /** Disconnect the live link without altering board fins or history. */
  unlinkLiveFin: () => void;
  setPlugCant: (which: PlugCantGroup, cant: PlugCant) => void;
  setCanardBox: (box: CanardBox) => void;
  updateFin: (index: number, patch: Partial<FinSpec>, preview?: boolean) => void;
  moveFinToPlanPoint: (index: number, point: Vec2, preview?: boolean) => void;
  beginDrag: () => void;
  endDrag: (label?: string) => void;
  undo: (liveFin?: FinDesign | null, liveName?: string) => void;
  redo: (liveFin?: FinDesign | null, liveName?: string) => void;
}

const MAX_HISTORY = 100;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

const withFins = (b: BezierBoard, fins: FinConfig): BezierBoard => ({ ...b, fins });

const finSystemFromDesign = (d: FinDesign): FinSystem => {
  switch (d.base) {
    case 'fcs-1':
    case 'fcs-single':
      return 'fcs-ii';
    case 'futures-side':
    case 'futures-centre':
    case 'futures-canard':
    case 'us-box':
    case 'gbox':
    case 'modii':
    default:
      return 'futures';
  }
};

/** Role a fin design naturally fills on a board (`centre`, `rear`, `canard`, or `side`). */
export const designFinRole = (d: FinDesign): FinGroup => {
  if (d.position === 'centre') return 'centre';
  if (d.position === 'quad-rear') return 'rear';
  if (d.base === 'fcs-single' || d.base === 'futures-canard') return 'canard';
  return 'side';
};

const defaultSetupForDesign = (d: FinDesign): FinSetup => {
  if (d.base === 'us-box') return 'single';
  if (d.base === 'futures-canard') return 'twinzer';
  if (d.position === 'centre') return 'single';
  if (d.position === 'quad-rear') return 'quad';
  return 'thruster';
};

const applyLiveFinToConfig = (
  fins: FinConfig,
  liveFinIndex: number,
  design: FinDesign,
  name?: string,
): FinConfig => {
  let next = fins;
  const role = finGroups(next.setup)[liveFinIndex];
  if (role === 'canard') {
    const desiredBox: CanardBox =
      design.base === 'futures-canard' ? 'futures-canard' : 'fcs-single';
    if ((next.canardBox ?? 'fcs-single') !== desiredBox) {
      next = withCanardBox(next, desiredBox);
    }
  }
  return withOwnFin(next, liveFinIndex, design, name);
};

const seedBoardWithFin = (
  b: BezierBoard,
  activeFin?: FinDesign | null,
  activeFinName = 'Current fin',
  isDefault = false,
): { board: BezierBoard; seededIndex: number | null } => {
  let fins = b.fins;
  if (
    fins.setup === 'none' ||
    (isDefault && activeFin && !finGroups(fins.setup).includes(designFinRole(activeFin)))
  ) {
    if (!activeFin) return { board: b, seededIndex: null };
    const baseCfg = defaultBoardFins(
      defaultSetupForDesign(activeFin),
      finSystemFromDesign(activeFin),
    );
    fins = activeFin.base === 'futures-canard' ? withCanardBox(baseCfg, 'futures-canard') : baseCfg;
  } else {
    // Ensure every slot without an explicit design gets a sensible library blade so
    // imported .brd / .s3dx boxes render with real 3D blades immediately.
    const needsDefaults = fins.fins.some((f) => !f.design);
    if (needsDefaults) {
      const baseDefaults = defaultBoardFins(fins.setup, fins.system);
      const defaults = fins.canardBox ? withCanardBox(baseDefaults, fins.canardBox) : baseDefaults;
      fins = {
        ...fins,
        fins: fins.fins.map((f, i) => {
          if (f.design) return f;
          const fallback = defaults.fins[i];
          if (!fallback?.design) return f;
          return {
            ...f,
            design: fallback.design,
            library: fallback.library,
            base: fallback.base,
            depth: fallback.depth,
            cant: fallback.cant,
            foil: fallback.foil,
          };
        }),
      };
    }
  }

  if (!activeFin) return { board: withFins(b, fins), seededIndex: null };

  // Place the user's currently open fin into the slot(s) matching its role.
  // Only overwrite slots whose role genuinely matches (e.g. on a twinzer default board,
  // a side fin populates the side/twin pair and a canard populates the canard pair;
  // on the default sample board, centre/quad-rear fins auto-switch setup above).
  const groups = finGroups(fins.setup);
  const desiredRole = designFinRole(activeFin);
  const targetRole = groups.includes(desiredRole) ? desiredRole : undefined;

  const matchingIndices = targetRole
    ? groups.map((g, idx) => (g === targetRole ? idx : -1)).filter((idx) => idx >= 0)
    : [];
  const preferredIdx =
    matchingIndices.length === 0
      ? -1
      : activeFin.hand === 'right'
        ? (matchingIndices.find((idx) => (fins.fins[idx]?.side ?? 0) > 0) ?? matchingIndices[0]!)
        : activeFin.hand === 'left'
          ? (matchingIndices.find((idx) => (fins.fins[idx]?.side ?? 0) < 0) ?? matchingIndices[0]!)
          : matchingIndices[0]!;

  if (preferredIdx >= 0) {
    // When seating a canard onto a twinzer, match the board's canardBox to the active
    // canard's tab (`futures-canard` vs `fcs-single`) so its tab & cant are preserved.
    if (targetRole === 'canard') {
      const desiredBox: CanardBox =
        activeFin.base === 'futures-canard' ? 'futures-canard' : 'fcs-single';
      if ((fins.canardBox ?? 'fcs-single') !== desiredBox) {
        fins = withCanardBox(fins, desiredBox);
      }
    }
    // Use withOwnFin (temporarily symmetrical=true for initial pair seeding so both
    // port and starboard receive the open fin, then restore the board's symmetry flag).
    const wasSym = fins.symmetrical;
    const seeded = withOwnFin(
      { ...fins, symmetrical: true },
      preferredIdx,
      activeFin,
      activeFinName,
    );
    fins = { ...seeded, symmetrical: wasSym };
  }

  return {
    board: withFins(b, fins),
    seededIndex: preferredIdx >= 0 ? preferredIdx : null,
  };
};

/**
 * Seat `activeFin` into a freshly loaded board's matching slots without disturbing
 * box coordinates imported from `.board`, `.s3dx`, or `.brd`. When the file had no
 * fins (`setup === 'none'`), seeds a sensible setup for `activeFin` first.
 */
export const prepopulateBoardWithFin = (
  b: BezierBoard,
  activeFin?: FinDesign | null,
  activeFinName = 'Current fin',
): BezierBoard => seedBoardWithFin(b, activeFin, activeFinName).board;

/** True when slot `index` is the live-linked fin (or its symmetrical mirror). */
export const isLiveFinSlot = (
  fins: FinConfig,
  liveFinIndex: number | null,
  index: number,
): boolean => {
  if (liveFinIndex === null || index < 0 || index >= fins.fins.length) return false;
  if (index === liveFinIndex) return true;
  return fins.symmetrical && mirrorFinIndex(fins.fins, liveFinIndex) === index;
};

const affectsSlot = (fins: FinConfig, target: number | null, edited: number): boolean =>
  isLiveFinSlot(fins, target, edited);

const isSlotOrMirrorLocked = (
  fins: FinConfig,
  lockedBoxes: Readonly<Record<number, Vec2>>,
  index: number,
): boolean => {
  if (lockedBoxes[index]) return true;
  if (!fins.symmetrical) return false;
  const mirror = mirrorFinIndex(fins.fins, index);
  return mirror !== null && Boolean(lockedBoxes[mirror]);
};

const preserveLockedBoxes = (
  b: BezierBoard,
  nextFins: FinConfig,
  lockedBoxes: Readonly<Record<number, Vec2>>,
): FinConfig => {
  let changed = false;
  const fins = nextFins.fins.map((spec, i) => {
    const locked = lockedBoxes[i];
    if (!locked) return spec;
    const adjusted = specForLockedBox(b, spec, locked);
    if (
      adjusted.trailingFromTail !== spec.trailingFromTail ||
      adjusted.insetFromRail !== spec.insetFromRail
    ) {
      changed = true;
      return adjusted;
    }
    return spec;
  });
  return changed ? { ...nextFins, fins } : nextFins;
};

const pruneLockedBoxes = (
  lockedBoxes: Readonly<Record<number, Vec2>>,
  finCount: number,
): Readonly<Record<number, Vec2>> => {
  const next: Record<number, Vec2> = {};
  let changed = false;
  for (const [key, pos] of Object.entries(lockedBoxes)) {
    const idx = Number(key);
    if (idx >= 0 && idx < finCount) next[idx] = pos;
    else changed = true;
  }
  return changed ? next : lockedBoxes;
};

const applyFinPatch = (b: BezierBoard, index: number, patch: Partial<FinSpec>): BezierBoard => {
  if (index < 0 || index >= b.fins.fins.length) return b;
  const mirror = b.fins.symmetrical ? mirrorFinIndex(b.fins.fins, index) : null;
  const { side: _side, ...geomPatch } = patch;
  void _side;
  const fins = b.fins.fins.map((f, i) => {
    if (i === index) return { ...f, ...patch };
    if (i === mirror) return { ...f, ...geomPatch };
    return f;
  });
  return withFins(b, { ...b.fins, fins });
};

const applyFinPlanPoint = (b: BezierBoard, index: number, point: Vec2): BezierBoard => {
  const spec = b.fins.fins[index];
  if (!spec) return b;
  const length = getLength(b);
  const trailingFromTail = clamp(point.x, 0.1, length - 0.1);
  const patch: Partial<FinSpec> =
    spec.side === 0
      ? { trailingFromTail }
      : {
          trailingFromTail,
          insetFromRail: Math.max(0, widthBoundsAt(b, trailingFromTail).yOut - Math.abs(point.y)),
        };
  return applyFinPatch(b, index, patch);
};

export const createFitBoardStore = (): StoreApi<FitBoardState> =>
  createStore<FitBoardState>((set, get) => {
    const commitFins = (
      nextFins: FinConfig,
      label: string,
      nextLiveFinIndex?: number | null,
      nextSelectedFin?: number | null,
      nextLockedBoxes?: Readonly<Record<number, Vec2>>,
    ) => {
      const { board, past, liveFinIndex, selectedFin, lockedBoxes } = get();
      if (!board) return;
      const nextPast = [
        ...past.slice(-(MAX_HISTORY - 1)),
        { fins: board.fins, label, liveFinIndex },
      ];
      const targetSel = nextSelectedFin !== undefined ? nextSelectedFin : selectedFin;
      const boundedSel = targetSel !== null && targetSel < nextFins.fins.length ? targetSel : null;
      const targetLive = nextLiveFinIndex !== undefined ? nextLiveFinIndex : liveFinIndex;
      const boundedLive =
        targetLive !== null && targetLive < nextFins.fins.length ? targetLive : null;
      const targetLocked = pruneLockedBoxes(
        nextLockedBoxes !== undefined ? nextLockedBoxes : lockedBoxes,
        nextFins.fins.length,
      );
      set({
        board: withFins(board, nextFins),
        selectedFin: boundedSel,
        liveFinIndex: boundedLive,
        lockedBoxes: targetLocked,
        past: nextPast,
        future: [],
      });
    };

    return {
      board: null,
      source: null,
      selectedFin: null,
      liveFinIndex: null,
      lockedBoxes: {},
      past: [],
      future: [],
      dragStartFins: null,

      loadBoard: (rawBoard, source, activeFin, activeFinName) => {
        const { board: prepared, seededIndex } = seedBoardWithFin(
          rawBoard,
          activeFin,
          activeFinName,
          Boolean(source.isDefault),
        );
        set({
          board: prepared,
          source,
          selectedFin: seededIndex,
          liveFinIndex: seededIndex,
          lockedBoxes: {},
          past: [],
          future: [],
          dragStartFins: null,
        });
      },

      selectFin: (index) => set({ selectedFin: index }),

      toggleLockBox: (index) => {
        const { board, lockedBoxes } = get();
        if (!board || index < 0 || index >= board.fins.fins.length) return;
        const mirror = board.fins.symmetrical ? mirrorFinIndex(board.fins.fins, index) : null;
        const targets = mirror !== null ? [index, mirror] : [index];
        const next: Record<number, Vec2> = { ...lockedBoxes };
        if (lockedBoxes[index]) {
          for (const t of targets) delete next[t];
        } else {
          const resolved = resolveFins(board);
          for (const t of targets) {
            const r = resolved[t];
            if (r) next[t] = r.boxCenter;
          }
        }
        set({ lockedBoxes: next });
      },

      setFinSetup: (setup) => {
        const { board } = get();
        if (!board) return;
        let next = defaultBoardFins(setup, setup === 'twinzer' ? 'futures' : board.fins.system);
        next = { ...next, symmetrical: board.fins.symmetrical };
        if (board.fins.plugCant) {
          next = withPlugCant(next, 'front', board.fins.plugCant.front);
          next = withPlugCant(next, 'rear', board.fins.plugCant.rear);
          if (board.fins.plugCant.canard) {
            next = withPlugCant(next, 'canard', board.fins.plugCant.canard);
          }
        }
        commitFins(next, 'Change fin setup', null, undefined, {});
      },

      setFinSystem: (system) => {
        const { board, lockedBoxes } = get();
        if (!board) return;
        commitFins(
          preserveLockedBoxes(board, withFinSystem(board.fins, system), lockedBoxes),
          'Change fin system',
        );
      },

      setFinSymmetrical: (symmetrical) => {
        const { board, lockedBoxes } = get();
        if (!board) return;
        let nextLocked = lockedBoxes;
        if (symmetrical && Object.keys(lockedBoxes).length > 0) {
          const resolved = resolveFins(board);
          const expanded: Record<number, Vec2> = { ...lockedBoxes };
          for (const key of Object.keys(lockedBoxes)) {
            const idx = Number(key);
            const mirror = mirrorFinIndex(board.fins.fins, idx);
            if (mirror !== null && !expanded[mirror] && resolved[mirror]) {
              expanded[mirror] = resolved[mirror]!.boxCenter;
            }
          }
          nextLocked = expanded;
        }
        commitFins(
          { ...board.fins, symmetrical },
          'Toggle fin symmetry',
          undefined,
          undefined,
          nextLocked,
        );
      },

      setFinSet: (setId, size) => {
        const { board, lockedBoxes } = get();
        if (!board) return;
        commitFins(
          preserveLockedBoxes(board, withFinSet(board.fins, setId, size), lockedBoxes),
          'Change fin set',
          null,
        );
      },

      setLibraryFin: (index, id, size) => {
        const { board, liveFinIndex, lockedBoxes } = get();
        if (!board || index < 0 || index >= board.fins.fins.length) return;
        const nextLive = affectsSlot(board.fins, liveFinIndex, index) ? null : liveFinIndex;
        commitFins(
          preserveLockedBoxes(board, withLibraryFin(board.fins, index, id, size), lockedBoxes),
          'Change fin',
          nextLive,
        );
      },

      setOwnFin: (index, design, name, live = false) => {
        const { board, liveFinIndex, lockedBoxes } = get();
        if (!board || index < 0 || index >= board.fins.fins.length) return;
        const nextLive = live
          ? index
          : affectsSlot(board.fins, liveFinIndex, index)
            ? null
            : liveFinIndex;
        commitFins(
          preserveLockedBoxes(board, withOwnFin(board.fins, index, design, name), lockedBoxes),
          'Apply fin design',
          nextLive,
          live ? index : undefined,
        );
      },

      syncLiveFin: (design, name) => {
        const { board, liveFinIndex, lockedBoxes } = get();
        if (!board || liveFinIndex === null || liveFinIndex >= board.fins.fins.length) return;
        const nextFins = preserveLockedBoxes(
          board,
          applyLiveFinToConfig(board.fins, liveFinIndex, design, name),
          lockedBoxes,
        );
        set({ board: withFins(board, nextFins) });
      },

      linkLiveFin: (index, design, name) => {
        const { board, lockedBoxes } = get();
        if (!board || index < 0 || index >= board.fins.fins.length) return;
        const nextFins = preserveLockedBoxes(
          board,
          applyLiveFinToConfig(board.fins, index, design, name),
          lockedBoxes,
        );
        set({
          board: withFins(board, nextFins),
          selectedFin: index,
          liveFinIndex: index,
        });
      },

      unlinkLiveFin: () => set({ liveFinIndex: null }),

      setPlugCant: (which, cant) => {
        const { board } = get();
        if (!board) return;
        commitFins(withPlugCant(board.fins, which, cant), 'Change plug cant');
      },

      setCanardBox: (box) => {
        const { board, lockedBoxes } = get();
        if (!board) return;
        commitFins(
          preserveLockedBoxes(board, withCanardBox(board.fins, box), lockedBoxes),
          'Change canard box',
        );
      },

      updateFin: (index, patch, preview = false) => {
        const { board, lockedBoxes } = get();
        if (!board) return;
        if (
          isSlotOrMirrorLocked(board.fins, lockedBoxes, index) &&
          (patch.trailingFromTail !== undefined ||
            patch.insetFromRail !== undefined ||
            patch.toe !== undefined)
        ) {
          return;
        }
        const next = applyFinPatch(board, index, patch);
        if (preview) {
          set({ board: next });
        } else {
          commitFins(next.fins, 'Edit fin');
        }
      },

      beginDrag: () => {
        const { board } = get();
        if (!board) return;
        set({ dragStartFins: board.fins });
      },

      moveFinToPlanPoint: (index, point, preview = false) => {
        const { board, lockedBoxes } = get();
        if (!board) return;
        if (isSlotOrMirrorLocked(board.fins, lockedBoxes, index)) return;
        const next = applyFinPlanPoint(board, index, point);
        if (preview) {
          set({ board: next });
        } else {
          commitFins(next.fins, 'Move fin');
        }
      },

      endDrag: (label = 'Move fin') => {
        const { board, dragStartFins, past, liveFinIndex } = get();
        if (!board || !dragStartFins) {
          set({ dragStartFins: null });
          return;
        }
        if (board.fins === dragStartFins) {
          set({ dragStartFins: null });
          return;
        }
        set({
          past: [...past.slice(-(MAX_HISTORY - 1)), { fins: dragStartFins, label, liveFinIndex }],
          future: [],
          dragStartFins: null,
        });
      },

      undo: (liveFin, liveName) => {
        const { board, past, future, liveFinIndex, lockedBoxes } = get();
        if (!board || past.length === 0) return;
        const prev = past[past.length - 1]!;
        const nextLocked = pruneLockedBoxes(lockedBoxes, prev.fins.fins.length);
        const restoredFins =
          prev.liveFinIndex !== null && liveFin && prev.liveFinIndex < prev.fins.fins.length
            ? preserveLockedBoxes(
                board,
                applyLiveFinToConfig(prev.fins, prev.liveFinIndex, liveFin, liveName),
                nextLocked,
              )
            : prev.fins;
        set({
          board: withFins(board, restoredFins),
          liveFinIndex: prev.liveFinIndex,
          lockedBoxes: nextLocked,
          past: past.slice(0, -1),
          future: [{ fins: board.fins, label: prev.label, liveFinIndex }, ...future],
          selectedFin:
            get().selectedFin !== null && get().selectedFin! < restoredFins.fins.length
              ? get().selectedFin
              : null,
        });
      },

      redo: (liveFin, liveName) => {
        const { board, past, future, liveFinIndex, lockedBoxes } = get();
        if (!board || future.length === 0) return;
        const next = future[0]!;
        const nextLocked = pruneLockedBoxes(lockedBoxes, next.fins.fins.length);
        const restoredFins =
          next.liveFinIndex !== null && liveFin && next.liveFinIndex < next.fins.fins.length
            ? preserveLockedBoxes(
                board,
                applyLiveFinToConfig(next.fins, next.liveFinIndex, liveFin, liveName),
                nextLocked,
              )
            : next.fins;
        set({
          board: withFins(board, restoredFins),
          liveFinIndex: next.liveFinIndex,
          lockedBoxes: nextLocked,
          past: [...past, { fins: board.fins, label: next.label, liveFinIndex }],
          future: future.slice(1),
          selectedFin:
            get().selectedFin !== null && get().selectedFin! < restoredFins.fins.length
              ? get().selectedFin
              : null,
        });
      },
    };
  });
