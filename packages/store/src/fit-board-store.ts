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
}

export interface FitBoardState {
  readonly board: BezierBoard | null;
  readonly source: BoardSourceMeta | null;
  readonly selectedFin: number | null;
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
  setFinSetup: (setup: FinSetup) => void;
  setFinSystem: (system: FinSystem) => void;
  setFinSymmetrical: (symmetrical: boolean) => void;
  setFinSet: (setId: string, size: FinSize) => void;
  setLibraryFin: (index: number, id: string, size: FinSize) => void;
  setOwnFin: (index: number, design: FinDesign, name?: string) => void;
  setPlugCant: (which: PlugCantGroup, cant: PlugCant) => void;
  setCanardBox: (box: CanardBox) => void;
  updateFin: (index: number, patch: Partial<FinSpec>, preview?: boolean) => void;
  moveFinToPlanPoint: (index: number, point: Vec2, preview?: boolean) => void;
  beginDrag: () => void;
  endDrag: (label?: string) => void;
  undo: () => void;
  redo: () => void;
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

const defaultSetupForDesign = (d: FinDesign): FinSetup => {
  if (d.base === 'us-box') return 'single';
  if (d.base === 'futures-canard') return 'twinzer';
  if (d.position === 'centre') return 'single';
  if (d.position === 'quad-rear') return 'quad';
  return 'thruster';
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
): BezierBoard => {
  let fins = b.fins;
  if (fins.setup === 'none') {
    if (!activeFin) return b;
    const baseCfg = defaultBoardFins(defaultSetupForDesign(activeFin), finSystemFromDesign(activeFin));
    fins =
      activeFin.base === 'futures-canard'
        ? withCanardBox(baseCfg, 'futures-canard')
        : baseCfg;
  } else {
    // Ensure every slot without an explicit design gets a sensible library blade so
    // imported .brd / .s3dx boxes render with real 3D blades immediately.
    const needsDefaults = fins.fins.some((f) => !f.design);
    if (needsDefaults) {
      const baseDefaults = defaultBoardFins(fins.setup, fins.system);
      const defaults = fins.canardBox
        ? withCanardBox(baseDefaults, fins.canardBox)
        : baseDefaults;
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

  if (!activeFin) return withFins(b, fins);

  // Place the user's currently open fin into the slot(s) matching its role.
  // Only overwrite slots whose role genuinely matches (e.g. on a twinzer default board,
  // a side fin populates the side/twin pair and a canard populates the canard pair,
  // while centre or quad-rear fins leave the twinzer's fins untouched).
  const groups = finGroups(fins.setup);
  const isCanard = activeFin.base === 'fcs-single' || activeFin.base === 'futures-canard';
  const targetRole =
    activeFin.position === 'centre'
      ? groups.includes('centre')
        ? 'centre'
        : undefined
      : activeFin.position === 'quad-rear'
        ? groups.includes('rear')
          ? 'rear'
          : undefined
        : isCanard
          ? groups.includes('canard')
            ? 'canard'
            : undefined
          : groups.includes('side')
            ? 'side'
            : undefined;

  const firstIdx = targetRole ? groups.indexOf(targetRole) : -1;
  if (firstIdx >= 0) {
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
    const seeded = withOwnFin({ ...fins, symmetrical: true }, firstIdx, activeFin, activeFinName);
    fins = { ...seeded, symmetrical: wasSym };
  }

  return withFins(b, fins);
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
    const commitFins = (nextFins: FinConfig, label: string) => {
      const { board, past } = get();
      if (!board) return;
      const nextPast = [...past.slice(-(MAX_HISTORY - 1)), { fins: board.fins, label }];
      const curSel = get().selectedFin;
      const nextSelected =
        curSel !== null && curSel < nextFins.fins.length ? curSel : null;
      set({
        board: withFins(board, nextFins),
        selectedFin: nextSelected,
        past: nextPast,
        future: [],
      });
    };

    return {
      board: null,
      source: null,
      selectedFin: null,
      past: [],
      future: [],
      dragStartFins: null,

      loadBoard: (rawBoard, source, activeFin, activeFinName) => {
        const prepared = prepopulateBoardWithFin(rawBoard, activeFin, activeFinName);
        set({
          board: prepared,
          source,
          selectedFin: null,
          past: [],
          future: [],
          dragStartFins: null,
        });
      },

      selectFin: (index) => set({ selectedFin: index }),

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
        commitFins(next, 'Change fin setup');
      },

      setFinSystem: (system) => {
        const { board } = get();
        if (!board) return;
        commitFins(withFinSystem(board.fins, system), 'Change fin system');
      },

      setFinSymmetrical: (symmetrical) => {
        const { board } = get();
        if (!board) return;
        commitFins({ ...board.fins, symmetrical }, 'Toggle fin symmetry');
      },

      setFinSet: (setId, size) => {
        const { board } = get();
        if (!board) return;
        commitFins(withFinSet(board.fins, setId, size), 'Change fin set');
      },

      setLibraryFin: (index, id, size) => {
        const { board } = get();
        if (!board || index < 0 || index >= board.fins.fins.length) return;
        commitFins(withLibraryFin(board.fins, index, id, size), 'Change fin');
      },

      setOwnFin: (index, design, name) => {
        const { board } = get();
        if (!board || index < 0 || index >= board.fins.fins.length) return;
        commitFins(withOwnFin(board.fins, index, design, name), 'Apply fin design');
      },

      setPlugCant: (which, cant) => {
        const { board } = get();
        if (!board) return;
        commitFins(withPlugCant(board.fins, which, cant), 'Change plug cant');
      },

      setCanardBox: (box) => {
        const { board } = get();
        if (!board) return;
        commitFins(withCanardBox(board.fins, box), 'Change canard box');
      },

      updateFin: (index, patch, preview = false) => {
        const { board } = get();
        if (!board) return;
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
        const { board } = get();
        if (!board) return;
        const next = applyFinPlanPoint(board, index, point);
        if (preview) {
          set({ board: next });
        } else {
          commitFins(next.fins, 'Move fin');
        }
      },

      endDrag: (label = 'Move fin') => {
        const { board, dragStartFins, past } = get();
        if (!board || !dragStartFins) {
          set({ dragStartFins: null });
          return;
        }
        if (board.fins === dragStartFins) {
          set({ dragStartFins: null });
          return;
        }
        set({
          past: [...past.slice(-(MAX_HISTORY - 1)), { fins: dragStartFins, label }],
          future: [],
          dragStartFins: null,
        });
      },

      undo: () => {
        const { board, past, future } = get();
        if (!board || past.length === 0) return;
        const prev = past[past.length - 1]!;
        set({
          board: withFins(board, prev.fins),
          past: past.slice(0, -1),
          future: [{ fins: board.fins, label: prev.label }, ...future],
          selectedFin:
            get().selectedFin !== null && get().selectedFin! < prev.fins.fins.length
              ? get().selectedFin
              : null,
        });
      },

      redo: () => {
        const { board, past, future } = get();
        if (!board || future.length === 0) return;
        const next = future[0]!;
        set({
          board: withFins(board, next.fins),
          past: [...past, { fins: board.fins, label: next.label }],
          future: future.slice(1),
          selectedFin:
            get().selectedFin !== null && get().selectedFin! < next.fins.fins.length
              ? get().selectedFin
              : null,
        });
      },
    };
  });
