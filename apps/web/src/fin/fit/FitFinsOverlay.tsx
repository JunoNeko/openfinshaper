// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Full-window "Fit Fins" overlay for OpenFinShaper.
 *
 * Layout mirrors OpenShaper Print Version stripped down to fin-fitting essentials:
 * - Top bar inside view frame: Outline | Profile | 3D tabs, Open board, Undo/Redo, and
 *   the Units selector on the right of the view frame top.
 * - Right-hand panel (present in all 3 views): SPECS headline + X close button +
 *   OpenShaper Print Version's `FitFinPanel` (setup, system, plug cants, Choose fins,
 *   symmetrical mirror toggle, P1/S2/P3/S4... fin selectors, inspector, and clearance
 *   warnings for deck breakthrough / rail gap / channel wall straddle).
 * - 3D view includes the analytical Slice tool (X cross-section or Y longitudinal cut
 *   with live thickness, channel depth, and remaining foam readouts).
 */
import {
  buildFinPlacementDiagramSvg,
  buildFinTailTemplate1to1Svg,
  type DiagramUnitKey,
} from '@openshaper/export';
import {
  exportFileName,
  exportFitBoard,
  type FitExportFormat,
  type ImportWarning,
} from '@openshaper/io';
import {
  boardChannels,
  bottomZAt,
  channelDepthAt,
  deckZAt,
  finCavities,
  finGroups,
  finLabel,
  getLength,
  getMaxWidth,
  getThickness,
  getVolume,
  resolveFins,
  type FinDesign,
} from '@openshaper/kernel';
import {
  createFitBoardStore,
  designFinRole,
  isLiveFinSlot,
  type FitBoardState,
} from '@openshaper/store';
import type { BoardLightingPreset } from '@openshaper/render3d';
import {
  Button,
  Menu,
  MenuBar,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Tooltip,
  type MenuItem,
} from '@openshaper/ui';
import {
  Copy,
  FolderOpen,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Scissors,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { Modal } from '../../components/modal';
import { fmtDimsHeadline, fmtLen, fmtVol, LENGTH_UNITS, type LengthUnit } from '../../format';
import { BOARD_FILE_ACCEPT, createDefaultFitBoard, parseBoardUpload } from './fit-board-files';
import { FitFinPanel } from './FitFinPanel';
import { FitOutlineView } from './FitOutlineView';
import { FitProfileView } from './FitProfileView';

const FitBoard3DView = lazy(() =>
  import('@openshaper/render3d').then((m) => ({ default: m.FitBoard3DView })),
);

type FitViewTab = 'outline' | 'profile' | '3d';

const LIGHTING_OPTIONS: readonly { value: BoardLightingPreset; label: string }[] = [
  { value: 'shaping-bay', label: 'Shaping bay' },
  { value: 'raking', label: 'Raking' },
  { value: 'studio', label: 'Studio' },
  { value: 'bright', label: 'Bright' },
];

export interface FitFinsOverlayProps {
  activeFin: FinDesign | null;
  activeFinName: string;
  /** True when the fin open in OpenFinShaper has unsaved edits (prompts before replacing). */
  activeFinDirty?: boolean;
  initialUnits: LengthUnit;
  onClose: () => void;
  /** Replace the fin currently open in OpenFinShaper's editor with `design`. */
  onLoadFinIntoEditor?: (design: FinDesign, name: string) => void;
  /** Open the Save dialog for the current editor fin, running `onSaved` once saved. */
  onRequestSaveThenLoad?: (onSaved: () => void) => void;
}

/** Cyan fin-profile curve with Bezier tip handle badge for Live Edit in Fit Fin 3D mode. */
function LiveEditIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="26"
        height="26"
        rx="7"
        fill="#0B1E26"
        stroke="#27364B"
        strokeWidth="1.25"
      />
      <path
        d="M4.2 23.2C7.4 16.4 11.7 10.7 15.8 9.8C19.6 9.0 21.1 11.4 20.6 15.6C20.2 18.8 19.3 21.4 19.2 23.8"
        stroke="#00B4D8"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="4.4"
        y1="14"
        x2="24.6"
        y2="6.2"
        stroke="#C4C9CE"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="4.4" cy="14" r="2.1" fill="#C4C9CE" />
      <circle cx="24.6" cy="6.2" r="2.1" fill="#C4C9CE" />
      <circle cx="15.3" cy="9.8" r="2.35" fill="#FFFFFF" />
    </svg>
  );
}

interface FloatRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const FLOAT_MIN_W = 440;
const FLOAT_MIN_H = 320;
const FLOAT_MARGIN = 12;

const clampFloatRect = (rect: FloatRect): FloatRect => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const maxW = Math.max(FLOAT_MIN_W, vw - FLOAT_MARGIN * 2);
  const maxH = Math.max(FLOAT_MIN_H, vh - FLOAT_MARGIN * 2);
  const w = Math.max(FLOAT_MIN_W, Math.min(maxW, rect.w));
  const h = Math.max(FLOAT_MIN_H, Math.min(maxH, rect.h));
  const maxX = Math.max(FLOAT_MARGIN, vw - w - FLOAT_MARGIN);
  const maxY = Math.max(FLOAT_MARGIN, vh - 48);
  return {
    x: Math.min(maxX, Math.max(FLOAT_MARGIN, rect.x)),
    y: Math.min(maxY, Math.max(FLOAT_MARGIN, rect.y)),
    w,
    h,
  };
};

const defaultFloatRect = (): FloatRect => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const w = Math.max(FLOAT_MIN_W, Math.min(vw - FLOAT_MARGIN * 2, Math.round(vw * 0.5)));
  const h = Math.max(FLOAT_MIN_H, Math.min(vh - FLOAT_MARGIN * 2, Math.round(vh * 0.55)));
  return clampFloatRect({
    x: vw - w - 16,
    y: vh - h - 16,
    w,
    h,
  });
};

interface PendingLiveLoad {
  readonly slotIndex: number;
  readonly design: FinDesign;
  readonly label: string;
}

/** Shared singleton store across overlay open/close so reopening keeps the loaded board. */
let sharedFitStore: StoreApi<FitBoardState> | null = null;
const getFitStore = (): StoreApi<FitBoardState> => {
  if (!sharedFitStore) sharedFitStore = createFitBoardStore();
  return sharedFitStore;
};

/** Test hook to reset the shared overlay store between tests. */
export const resetFitFinsStoreForTests = (): void => {
  sharedFitStore = null;
};

const downloadTextFile = (fileName: string, text: string, mimeType: string): void => {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const downloadBinaryFile = (fileName: string, bytes: Uint8Array, mimeType: string): void => {
  const blob = new Blob([bytes.slice()], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const diagramUnitFromLengthUnit = (key: LengthUnit['key']): DiagramUnitKey =>
  key === 'mm' || key === 'cm' || key === 'in' || key === 'ftin' ? key : 'mm';

/** Open a clean print-formatted window containing the A4 landscape diagram for Print / Save PDF. */
const printSvgDiagram = (title: string, svg: string): boolean => {
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return false;
  const safeTitle = title.replace(/[<>&"]/g, '');
  win.document.open();
  win.document.write(
    `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${safeTitle} — Fin Position Diagram</title>
  <style>
    @page { size: A4 landscape; margin: 6mm; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body { display: grid; place-items: center; min-height: 100vh; }
    svg { width: 100%; height: auto; max-height: 100vh; display: block; }
    @media print {
      body { display: block; min-height: 0; }
      svg { width: 100%; height: auto; page-break-inside: avoid; }
    }
  </style>
</head>
<body>${svg}</body>
</html>`,
  );
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 150);
  return true;
};

export function FitFinsOverlay({
  activeFin,
  activeFinName,
  activeFinDirty = true,
  initialUnits,
  onClose,
  onLoadFinIntoEditor,
  onRequestSaveThenLoad,
}: FitFinsOverlayProps) {
  const store = useMemo(() => getFitStore(), []);
  const board = useSyncExternalStore(store.subscribe, () => store.getState().board);
  const source = useSyncExternalStore(store.subscribe, () => store.getState().source);
  const selectedFin = useSyncExternalStore(store.subscribe, () => store.getState().selectedFin);
  const liveFinIndex = useSyncExternalStore(store.subscribe, () => store.getState().liveFinIndex);
  const canUndo = useSyncExternalStore(store.subscribe, () => store.getState().past.length > 0);
  const canRedo = useSyncExternalStore(store.subscribe, () => store.getState().future.length > 0);

  const [tab, setTab] = useState<FitViewTab>('outline');
  const [units, setUnits] = useState<LengthUnit>(initialUnits);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportingStl, setExportingStl] = useState(false);
  const [warnings, setWarnings] = useState<readonly ImportWarning[]>([]);
  const [dragOver, setDragOver] = useState(false);

  // Floating Live Edit window state (sidebar collapses on float for a roomy 3D viewport)
  const [floating, setFloating] = useState(false);
  const [floatRect, setFloatRect] = useState<FloatRect>(defaultFloatRect);
  const [floatSidebarOpen, setFloatSidebarOpen] = useState(false);
  const [pendingLiveLoad, setPendingLiveLoad] = useState<PendingLiveLoad | null>(null);

  // 3D analytical Slice & display controls (Cross-section X only)
  const [translucent, setTranslucent] = useState(false);
  const [showBoxes, setShowBoxes] = useState(true);
  const [lighting, setLighting] = useState<BoardLightingPreset>('shaping-bay');
  const [sliceOn, setSliceOn] = useState(false);
  const [slicePosCm, setSlicePosCm] = useState<number>(28);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(false);
  const lastSyncedRef = useRef<{ fin: FinDesign | null; name: string }>({
    fin: activeFin,
    name: activeFinName,
  });

  // Load rollerskate.board by default on first open, and keep it synced to the user's
  // currently viewed fin when reopening without unsaved board edits. On custom/edited
  // boards, only re-sync if the open fin still matches the live slot's role.
  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;
    lastSyncedRef.current = { fin: activeFin, name: activeFinName };
    const state = store.getState();
    if (!state.board || (state.source?.isDefault && state.past.length === 0)) {
      const def = createDefaultFitBoard();
      store.getState().loadBoard(def.board, def.source, activeFin, activeFinName);
    } else if (state.liveFinIndex !== null && activeFin) {
      const slotRole = finGroups(state.board.fins.setup)[state.liveFinIndex];
      if (slotRole && slotRole === designFinRole(activeFin)) {
        store.getState().syncLiveFin(activeFin, activeFinName);
        store.getState().selectFin(state.liveFinIndex);
      } else {
        store.getState().unlinkLiveFin();
      }
    }
  }, [store, activeFin, activeFinName]);

  // Reflect live edits made in OpenFinShaper into the live-linked Fit Fin slot(s) across
  // Outline, Profile, 3D, and the Fin panel without resetting board history or camera.
  // If the user switches to an incompatible fin role (e.g. side -> centre) in the editor,
  // unlink instead of corrupting the board's slot.
  useEffect(() => {
    if (!mountedRef.current) return;
    if (lastSyncedRef.current.fin === activeFin && lastSyncedRef.current.name === activeFinName) {
      return;
    }
    lastSyncedRef.current = { fin: activeFin, name: activeFinName };
    if (!activeFin) return;
    const state = store.getState();
    if (state.board && state.liveFinIndex !== null) {
      const slotRole = finGroups(state.board.fins.setup)[state.liveFinIndex];
      if (slotRole && slotRole === designFinRole(activeFin)) {
        state.syncLiveFin(activeFin, activeFinName);
      } else {
        state.unlinkLiveFin();
      }
    }
  }, [store, activeFin, activeFinName]);

  // When maximized, handle Escape (close Fit Fins) and Cmd/Ctrl+Z (undo/redo Fit Fins).
  // When floating, leave keyboard shortcuts free for the fin editor behind it.
  useEffect(() => {
    if (floating) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[data-modal]:not([data-modal="fit-fins"])')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inField =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inField) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          store.getState().redo(activeFin, activeFinName);
        } else {
          store.getState().undo(activeFin, activeFinName);
        }
      } else if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.getState().redo(activeFin, activeFinName);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [floating, onClose, store, activeFin, activeFinName]);

  // Keep the floating window clamped inside the viewport whenever the browser resizes.
  useEffect(() => {
    if (!floating) return;
    const onResize = () => setFloatRect((r) => clampFloatRect(r));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [floating]);

  const enterFloating = useCallback(() => {
    setFloatRect(defaultFloatRect());
    setFloatSidebarOpen(false);
    setFloating(true);
  }, []);

  const finishLoadIntoEditor = useCallback(
    (pending: PendingLiveLoad) => {
      lastSyncedRef.current = { fin: pending.design, name: pending.label };
      store.getState().linkLiveFin(pending.slotIndex, pending.design, pending.label);
      onLoadFinIntoEditor?.(pending.design, pending.label);
      if (!floating) {
        enterFloating();
      }
    },
    [store, onLoadFinIntoEditor, floating, enterFloating],
  );

  const selectedIsLive = Boolean(
    board && selectedFin !== null && isLiveFinSlot(board.fins, liveFinIndex, selectedFin),
  );

  const liveEditTargetIndex = useMemo(() => {
    if (!board || board.fins.fins.length === 0) return null;
    if (selectedFin !== null && board.fins.fins[selectedFin]) return selectedFin;
    if (liveFinIndex !== null && board.fins.fins[liveFinIndex]) return liveFinIndex;
    return 0;
  }, [board, selectedFin, liveFinIndex]);

  const liveEditTargetSpec =
    board && liveEditTargetIndex !== null ? board.fins.fins[liveEditTargetIndex] : undefined;

  const liveEditAriaLabel = useMemo(() => {
    if (selectedIsLive) {
      return floating
        ? 'Live edit fin — maximize Fit Fins'
        : 'Live edit fin — float Fit Fins over editor';
    }
    return liveEditTargetSpec
      ? `Live edit ${finLabel(liveEditTargetSpec)} — load into editor`
      : 'Live edit fin';
  }, [selectedIsLive, floating, liveEditTargetSpec]);

  const handleLiveEditClick = useCallback(
    (slotOverride?: number) => {
      if (!board || board.fins.fins.length === 0) return;
      const targetIdx =
        slotOverride !== undefined && board.fins.fins[slotOverride]
          ? slotOverride
          : selectedFin !== null && board.fins.fins[selectedFin]
            ? selectedFin
            : liveFinIndex !== null && board.fins.fins[liveFinIndex]
              ? liveFinIndex
              : 0;
      const targetSpec = board.fins.fins[targetIdx];
      if (!targetSpec) return;

      if (selectedFin !== targetIdx) {
        store.getState().selectFin(targetIdx);
      }

      if (isLiveFinSlot(board.fins, liveFinIndex, targetIdx)) {
        if (floating) {
          setFloating(false);
        } else {
          enterFloating();
        }
        return;
      }

      if (!targetSpec.design) return;
      const pending: PendingLiveLoad = {
        slotIndex: targetIdx,
        design: targetSpec.design,
        label: finLabel(targetSpec),
      };
      if (activeFin && activeFinDirty) {
        setPendingLiveLoad(pending);
      } else {
        finishLoadIntoEditor(pending);
      }
    },
    [
      board,
      selectedFin,
      liveFinIndex,
      store,
      floating,
      enterFloating,
      activeFin,
      activeFinDirty,
      finishLoadIntoEditor,
    ],
  );

  const startDragMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!floating || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, select, input, a, [role="menuitem"], [role="menu"]')) return;
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const orig = floatRect;

      const onMove = (ev: PointerEvent) => {
        setFloatRect(
          clampFloatRect({
            ...orig,
            x: orig.x + (ev.clientX - startX),
            y: orig.y + (ev.clientY - startY),
          }),
        );
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        window.removeEventListener('blur', cleanup);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
      window.addEventListener('blur', cleanup);
    },
    [floating, floatRect],
  );

  const startResize = useCallback(
    (edge: ResizeEdge) => (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!floating || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const orig = floatRect;

      const onMove = (ev: PointerEvent) => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        let { x, y, w, h } = orig;

        if (edge.includes('e')) {
          w = Math.max(FLOAT_MIN_W, Math.min(vw - x - FLOAT_MARGIN, orig.w + dx));
        }
        if (edge.includes('s')) {
          h = Math.max(FLOAT_MIN_H, Math.min(vh - y - FLOAT_MARGIN, orig.h + dy));
        }
        if (edge.includes('w')) {
          const right = orig.x + orig.w;
          const nextX = Math.max(FLOAT_MARGIN, Math.min(right - FLOAT_MIN_W, orig.x + dx));
          x = nextX;
          w = right - nextX;
        }
        if (edge.includes('n')) {
          const bottom = orig.y + orig.h;
          const nextY = Math.max(FLOAT_MARGIN, Math.min(bottom - FLOAT_MIN_H, orig.y + dy));
          y = nextY;
          h = bottom - nextY;
        }
        setFloatRect({ x, y, w, h });
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        window.removeEventListener('blur', cleanup);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
      window.addEventListener('blur', cleanup);
    },
    [floating, floatRect],
  );

  const boardLen = board ? getLength(board) : 180;

  // Snap slice plane to the selected fin when toggling Slice ON.
  const snapSliceToSelectedFin = () => {
    if (!board) return;
    const resolved = resolveFins(board);
    const fin = selectedFin !== null ? resolved[selectedFin] : resolved[0];
    setSlicePosCm(fin ? fin.center.x : boardLen * 0.16);
  };

  const handleBoardFile = async (file: File) => {
    try {
      setError(null);
      const buf = await file.arrayBuffer();
      const loaded = parseBoardUpload(file.name, new Uint8Array(buf));
      store.getState().loadBoard(loaded.board, loaded.source, activeFin, activeFinName);
      setWarnings(loaded.warnings);
      const resolved = resolveFins(store.getState().board!);
      if (resolved[0]) {
        setSlicePosCm(resolved[0].center.x);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open board file.');
    }
  };

  const specsHeadline = useMemo(() => {
    if (!board) return '';
    return fmtDimsHeadline(getLength(board), getMaxWidth(board), getThickness(board), units);
  }, [board, units]);

  const volumeText = useMemo(() => (board ? fmtVol(getVolume(board)) : ''), [board]);

  // Live numeric readouts at the 3D cross-section slice plane
  const sliceReadout = useMemo(() => {
    if (!board || !sliceOn) return null;
    const resolved = resolveFins(board);
    const active = selectedFin !== null ? resolved[selectedFin] : resolved[0];
    const sampleX = slicePosCm;
    const sampleY = Math.abs(active?.center.y ?? 0);
    const dz = deckZAt(board, sampleX, sampleY);
    const bz = bottomZAt(board, sampleX, sampleY);
    const thickness = Number.isFinite(dz) && Number.isFinite(bz) ? Math.max(0, dz - bz) : null;
    const ch = boardChannels(board);
    const chDepth = ch.length > 0 ? channelDepthAt(ch, sampleX, sampleY) : 0;

    // Nearest box depth at this slice station (if any cavity spans this x)
    let boxSkinLeft: number | null = null;
    for (const c of finCavities(board)) {
      const deepest = c.steps.reduce((m, s) => (s.depth > m.depth ? s : m));
      if (Math.abs(c.origin.x - slicePosCm) < 9 && thickness !== null) {
        const left = thickness - deepest.depth;
        if (boxSkinLeft === null || left < boxSkinLeft) boxSkinLeft = left;
      }
    }
    return { thickness, chDepth, boxSkinLeft };
  }, [board, sliceOn, slicePosCm, selectedFin]);

  const handleExportBoard = (targetFormat: FitExportFormat) => {
    if (!board) return;
    try {
      setError(null);
      const sourceName = source?.fileName ?? 'board';
      const rawText = source?.format === targetFormat ? source.rawText : undefined;
      const res = exportFitBoard(board, targetFormat, sourceName, rawText);
      downloadTextFile(res.fileName, res.text, res.mimeType);
      setExportNotice(
        res.notes.length > 0 ? `Saved ${res.fileName} — ${res.notes[0]}` : `Saved ${res.fileName}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not export board file.');
    }
  };

  const handleExportDiagramSvg = () => {
    if (!board) return;
    const sourceName = source?.fileName ?? 'board';
    const svg = buildFinPlacementDiagramSvg(board, {
      boardName: source?.model || sourceName,
      unit: diagramUnitFromLengthUnit(units.key),
    });
    const outName = exportFileName(sourceName, '-fin-diagram.svg');
    downloadTextFile(outName, svg, 'image/svg+xml');
    setExportNotice(`Saved ${outName}`);
  };

  const handlePrintDiagramPdf = () => {
    if (!board) return;
    const sourceName = source?.fileName ?? 'board';
    const svg = buildFinPlacementDiagramSvg(board, {
      boardName: source?.model || sourceName,
      unit: diagramUnitFromLengthUnit(units.key),
    });
    const ok = printSvgDiagram(source?.model || sourceName, svg);
    if (!ok) {
      setError(
        'Popup blocked — allow popups to print/save PDF, or use "Fin position diagram (SVG)".',
      );
    }
  };

  const handleExportTemplate1to1Svg = () => {
    if (!board) return;
    const sourceName = source?.fileName ?? 'board';
    const svg = buildFinTailTemplate1to1Svg(board, {
      boardName: source?.model || sourceName,
      unit: diagramUnitFromLengthUnit(units.key),
    });
    const outName = exportFileName(sourceName, '-fin-template-1to1.svg');
    downloadTextFile(outName, svg, 'image/svg+xml');
    setExportNotice(`Saved ${outName} (1:1 physical mm scale — check 100 mm bar after printing)`);
  };

  const handleExportBoardFinsStl = async () => {
    if (!board || exportingStl) return;
    setError(null);
    setExportingStl(true);
    setExportNotice('Building watertight board + fins STL…');
    try {
      const sourceName = source?.fileName ?? 'board';
      const stem = sourceName.replace(/\.[^.]+$/, '') || 'board';
      const { exportBoardWithFins } = await import('./board-fins-stl-loader');
      const res = await exportBoardWithFins(board, {
        unit: 'mm',
        name: stem,
      });
      const outName = `${stem}-board-fins.stl`;
      downloadBinaryFile(outName, res.stl, 'model/stl');
      const finLabel = res.finCount === 1 ? '1 fin' : `${res.finCount} fins`;
      const shellLabel = res.watertight ? 'watertight manifold' : 'multi-shell';
      const tail = res.warnings.length > 0 ? ` — ${res.warnings[0]}` : '';
      setExportNotice(
        `Saved ${outName} (${res.unit}, ${shellLabel}, ${finLabel}, no plugs)${tail}`,
      );
    } catch (e) {
      setExportNotice(null);
      setError(e instanceof Error ? e.message : 'Could not export board + fins STL.');
    } finally {
      setExportingStl(false);
    }
  };

  const originalExportFormat: FitExportFormat =
    source && source.format !== 'sample' ? source.format : 'board';

  const exportItems: MenuItem[] = [
    {
      kind: 'action',
      label: `Save updated .${originalExportFormat}`,
      title: `Save board with updated fin positions in original .${originalExportFormat} format`,
      onSelect: () => handleExportBoard(originalExportFormat),
    },
    ...(originalExportFormat !== 'board'
      ? ([
          {
            kind: 'action',
            label: 'Save as OpenShaper (.board)',
            title: 'Save board with all fin designs and box settings as OpenShaper .board',
            onSelect: () => handleExportBoard('board'),
          },
        ] as MenuItem[])
      : []),
    { kind: 'separator' },
    {
      kind: 'action',
      label: exportingStl ? 'Exporting STL…' : 'Board + fins (.stl)',
      title:
        'Watertight binary STL (mm) of board and mounted fins for CFD / 3D analysis — no plug or box data',
      disabled: exportingStl,
      onSelect: () => {
        void handleExportBoardFinsStl();
      },
    },
    { kind: 'separator' },
    {
      kind: 'action',
      label: 'Fin position diagram (SVG)',
      title: 'A4 workshop spec sheet with rail-referenced & stringer-referenced callouts',
      onSelect: handleExportDiagramSvg,
    },
    {
      kind: 'action',
      label: 'Print / Save PDF diagram',
      title: 'Open A4 landscape print view to print or Save as PDF',
      onSelect: handlePrintDiagramPdf,
    },
    {
      kind: 'action',
      label: '1:1 tail template (SVG)',
      title: 'True 1:1 physical millimetre template with 100 mm / 4" scale check bar',
      onSelect: handleExportTemplate1to1Svg,
    },
  ];

  const copySpecs = () => {
    if (!specsHeadline) return;
    void navigator.clipboard?.writeText(`${specsHeadline} · ${volumeText}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const showSidebar = !floating || floatSidebarOpen;

  const topHeader = (
    <header
      onPointerDown={startDragMove}
      onDoubleClick={(e) => {
        if (!floating) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, select, input, a, [role="menuitem"], [role="menu"]')) return;
        setFloating(false);
      }}
      className={`flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-[#0A1424] px-3 ${
        floating ? 'cursor-move select-none' : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-1">
        {(['outline', 'profile', '3d'] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
            className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${
              tab === t
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
            }`}
          >
            {t === '3d' ? '3D' : t[0]!.toUpperCase() + t.slice(1)}
          </button>
        ))}

        <div className="mx-1 h-4 w-px shrink-0 bg-border" />

        <input
          ref={fileInputRef}
          type="file"
          aria-label="Open board file"
          accept={BOARD_FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleBoardFile(f);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          variant="outline"
          aria-label={floating ? 'Open board' : undefined}
          title="Open board"
          onClick={() => fileInputRef.current?.click()}
          className={floating ? 'h-7 w-7 shrink-0 px-0' : 'shrink-0 gap-1.5'}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          {!floating && 'Open board'}
        </Button>
        {(!floating || floatRect.w >= 540) && (
          <MenuBar>
            <Menu
              label="Export ▾"
              items={exportItems}
              triggerClassName="h-7 rounded-md bg-primary px-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
              panelClassName="min-w-60"
            />
          </MenuBar>
        )}
        {source && !floating && (
          <span
            className="ml-1 max-w-[14rem] truncate text-xs text-muted-foreground"
            title={source.fileName}
          >
            {source.fileName}
          </span>
        )}

        <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />
        <Button
          size="icon"
          variant="ghost"
          aria-label="Undo fin edit"
          title="Undo"
          disabled={!canUndo}
          onClick={() => store.getState().undo(activeFin, activeFinName)}
          className="h-7 w-7 shrink-0"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Redo fin edit"
          title="Redo"
          disabled={!canRedo}
          onClick={() => store.getState().redo(activeFin, activeFinName)}
          className="h-7 w-7 shrink-0"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Right side of view frame top: Units + floating window controls */}
      <div className="flex shrink-0 items-center gap-1">
        {floating && liveFinIndex !== null && floatRect.w >= 500 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Live
          </span>
        )}
        {(!floating || floatRect.w >= 720) && (
          <select
            aria-label="Units"
            value={units.key}
            onChange={(e) => {
              const next = LENGTH_UNITS.find((u) => u.key === e.target.value);
              if (next) setUnits(next);
            }}
            className="h-7 rounded-md border border-primary/60 bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            {LENGTH_UNITS.map((u) => (
              <option key={u.key} value={u.key}>
                {u.label}
              </option>
            ))}
          </select>
        )}
        {floating && (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={floatSidebarOpen ? 'Hide fin panel' : 'Show fin panel'}
              title={floatSidebarOpen ? 'Hide fin panel' : 'Show fin panel'}
              onClick={() => setFloatSidebarOpen((v) => !v)}
              className="h-7 w-7"
            >
              {floatSidebarOpen ? (
                <PanelRightClose className="h-3.5 w-3.5" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Maximize Fit Fins"
              title="Maximize Fit Fins"
              onClick={() => setFloating(false)}
              className="h-7 w-7"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Close Fit Fins"
              title="Close Fit Fins"
              onClick={onClose}
              className="h-7 w-7"
            >
              <X className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>
    </header>
  );

  return (
    <>
      <div
        role="dialog"
        aria-modal={floating ? 'false' : 'true'}
        aria-label="Fit Fins"
        data-modal={floating ? undefined : 'fit-fins'}
        data-floating={floating ? 'true' : 'false'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleBoardFile(f);
        }}
        style={
          floating
            ? {
                left: floatRect.x,
                top: floatRect.y,
                width: floatRect.w,
                height: floatRect.h,
              }
            : undefined
        }
        className={
          floating
            ? 'fixed z-40 flex flex-col overflow-hidden rounded-xl border border-sky-400/50 bg-[#07101C] text-foreground shadow-2xl ring-1 ring-black/70'
            : 'fixed inset-0 z-40 flex bg-[#07101C] text-foreground'
        }
      >
        {floating && topHeader}

        <div className={floating ? 'flex min-h-0 flex-1' : 'contents'}>
          {/* Left: Main view frame */}
          <div className="flex min-w-0 flex-1 flex-col">
            {!floating && topHeader}

            {/* Error / import warnings strip */}
            {error && (
              <div
                role="alert"
                className="flex items-center justify-between border-b border-destructive/40 bg-destructive/15 px-3 py-1.5 text-xs text-destructive"
              >
                <span>{error}</span>
                <button type="button" onClick={() => setError(null)} className="ml-2 underline">
                  Dismiss
                </button>
              </div>
            )}
            {exportNotice && (
              <div
                role="status"
                className="flex items-center justify-between border-b border-primary/30 bg-primary/10 px-3 py-1 text-[11px] text-foreground"
              >
                <span>{exportNotice}</span>
                <button
                  type="button"
                  onClick={() => setExportNotice(null)}
                  className="ml-2 text-muted-foreground underline hover:text-foreground"
                >
                  Dismiss
                </button>
              </div>
            )}
            {warnings.length > 0 && (
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3 py-1 text-[11px] text-muted-foreground">
                <span>
                  Import notes ({warnings.length}): {warnings[0]!.message}
                </span>
                <button type="button" onClick={() => setWarnings([])} className="ml-2 underline">
                  Dismiss
                </button>
              </div>
            )}

            {/* Active viewport */}
            <div className="relative min-h-0 flex-1">
              {board && tab === 'outline' && (
                <FitOutlineView
                  board={board}
                  store={store}
                  selectedFin={selectedFin}
                  units={units}
                />
              )}
              {board && tab === 'profile' && (
                <FitProfileView
                  board={board}
                  store={store}
                  selectedFin={selectedFin}
                  units={units}
                />
              )}
              {board && tab === '3d' && (
                <div className="relative h-full w-full">
                  <Suspense
                    fallback={
                      <div className="grid h-full place-items-center text-xs text-muted-foreground">
                        Loading 3D board view…
                      </div>
                    }
                  >
                    <FitBoard3DView
                      board={board}
                      selectedFin={selectedFin}
                      onSelectFin={(idx) => store.getState().selectFin(idx)}
                      translucent={translucent}
                      showBoxes={showBoxes}
                      lighting={lighting}
                      slice={sliceOn ? { on: true, axis: 'x', at: slicePosCm } : null}
                    />
                  </Suspense>

                  {/* 3D Analytical toolbar — Slice, box visibility, and lighting */}
                  <div className="absolute left-3 right-32 top-3 z-10 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={sliceOn ? 'selected' : 'outline'}
                      aria-pressed={sliceOn}
                      onClick={() => {
                        const next = !sliceOn;
                        setSliceOn(next);
                        if (next) snapSliceToSelectedFin();
                      }}
                      className="gap-1.5 bg-card/85 backdrop-blur"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      Slice
                    </Button>
                    <Button
                      size="sm"
                      variant={translucent ? 'selected' : 'outline'}
                      aria-pressed={translucent}
                      onClick={() => setTranslucent((v) => !v)}
                      className="bg-card/85 backdrop-blur"
                    >
                      X-Ray blank
                    </Button>
                    <Button
                      size="sm"
                      variant={showBoxes ? 'selected' : 'outline'}
                      aria-pressed={showBoxes}
                      onClick={() => setShowBoxes((v) => !v)}
                      className="bg-card/85 backdrop-blur"
                    >
                      {showBoxes ? 'Hide boxes' : 'Show boxes'}
                    </Button>
                    <label
                      title="3D lighting preset"
                      className="flex h-8 items-center gap-1.5 rounded-md border border-border bg-card/85 px-2 text-xs text-muted-foreground backdrop-blur"
                    >
                      <Sun className="h-3.5 w-3.5 shrink-0" />
                      <select
                        aria-label="3D lighting"
                        value={lighting}
                        onChange={(e) => setLighting(e.target.value as BoardLightingPreset)}
                        className="bg-transparent text-xs font-medium text-foreground focus:outline-none"
                      >
                        {LIGHTING_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value} className="bg-card text-foreground">
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Top-right 3D Live Edit button */}
                  <div className="absolute right-3 top-3 z-10">
                    <Tooltip
                      label={
                        selectedIsLive
                          ? floating
                            ? 'Live editing — click to maximize Fit Fins'
                            : 'Live edit fin — float Fit Fins over the editor'
                          : 'Live edit selected fin — load into OpenFinShaper'
                      }
                    >
                      <button
                        type="button"
                        aria-label={liveEditAriaLabel}
                        aria-pressed={floating && selectedIsLive}
                        onClick={() => handleLiveEditClick()}
                        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#27364B] bg-[#0B1E26]/90 p-1 pr-2 text-xs font-medium text-sky-100 shadow-md backdrop-blur transition-transform hover:scale-[1.03] hover:border-sky-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                          floating && selectedIsLive ? 'ring-2 ring-sky-400' : ''
                        }`}
                      >
                        <LiveEditIcon className="h-6 w-6 shrink-0" />
                        <span className="whitespace-nowrap">
                          {floating && selectedIsLive ? 'Live' : 'Live edit'}
                        </span>
                      </button>
                    </Tooltip>
                  </div>

                  {/* 3D Slice slider & live readouts */}
                  {sliceOn && (
                    <div className="absolute bottom-3 left-3 right-32 z-10 flex flex-col gap-1.5 rounded-md border border-border bg-card/90 px-3 py-2 text-xs backdrop-blur">
                      <div className="flex items-center gap-3">
                        <span className="shrink-0 font-medium text-muted-foreground">
                          From tail (X)
                        </span>
                        <input
                          type="range"
                          aria-label="Slice X position"
                          min={0.5}
                          max={boardLen - 0.5}
                          step={0.1}
                          value={slicePosCm}
                          onChange={(e) => setSlicePosCm(Number(e.target.value))}
                          className="flex-1 accent-sky-400"
                        />
                        <span className="w-20 text-right tabular-nums">
                          {fmtLen(slicePosCm, units)}
                        </span>
                      </div>
                      {sliceReadout && (
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                          {sliceReadout.thickness !== null && (
                            <span>
                              Board thickness:{' '}
                              <strong className="text-foreground">
                                {fmtLen(sliceReadout.thickness, units)}
                              </strong>
                            </span>
                          )}
                          {sliceReadout.chDepth > 0.01 && (
                            <span>
                              Channel depth:{' '}
                              <strong className="text-emerald-400">
                                {fmtLen(sliceReadout.chDepth, units)}
                              </strong>
                            </span>
                          )}
                          {sliceReadout.boxSkinLeft !== null && (
                            <span>
                              Foam above box:{' '}
                              <strong
                                className={
                                  sliceReadout.boxSkinLeft < 0.3
                                    ? 'text-destructive'
                                    : 'text-sky-300'
                                }
                              >
                                {Math.max(0, sliceReadout.boxSkinLeft * 10).toFixed(1)} mm
                              </strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {dragOver && (
                <div className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-lg border-2 border-dashed border-sky-400 bg-sky-950/75 text-sm font-medium text-sky-200">
                  Drop `.board`, `.s3dx`, `.s3d`, or `.brd` file to open
                </div>
              )}
            </div>
          </div>

          {/* Right sidebar: SPECS + X close button + persistent Fins panel */}
          {showSidebar && (
            <aside
              className={`flex shrink-0 flex-col border-l border-border bg-[#0A1424] ${
                floating ? 'w-60' : 'w-72'
              }`}
            >
              <div className="flex items-start justify-between gap-2 border-b border-border px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    SPECS
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span
                      className="truncate font-mono text-xs text-foreground"
                      title={specsHeadline}
                    >
                      {specsHeadline}
                    </span>
                    <button
                      type="button"
                      onClick={copySpecs}
                      title={copied ? 'Copied!' : 'Copy board specs'}
                      aria-label="Copy board specs"
                      className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {volumeText && (
                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {volumeText}
                    </div>
                  )}
                </div>
                {!floating && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Close Fit Fins"
                    title="Close Fit Fins"
                    onClick={onClose}
                    className="h-7 w-7 shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                <FitFinPanel
                  store={store}
                  units={units}
                  activeFin={activeFin}
                  activeFinName={activeFinName}
                  floating={floating}
                  onLiveEdit={(idx) => handleLiveEditClick(idx)}
                />
              </div>
            </aside>
          )}
        </div>

        {/* Edge & corner resize handles when floating */}
        {floating && (
          <>
            <div
              data-resize-handle="n"
              onPointerDown={startResize('n')}
              className="absolute inset-x-2 top-0 z-20 h-1.5 cursor-ns-resize"
            />
            <div
              data-resize-handle="s"
              onPointerDown={startResize('s')}
              className="absolute inset-x-2 bottom-0 z-20 h-1.5 cursor-ns-resize"
            />
            <div
              data-resize-handle="w"
              onPointerDown={startResize('w')}
              className="absolute inset-y-2 left-0 z-20 w-1.5 cursor-ew-resize"
            />
            <div
              data-resize-handle="e"
              onPointerDown={startResize('e')}
              className="absolute inset-y-2 right-0 z-20 w-1.5 cursor-ew-resize"
            />
            <div
              data-resize-handle="nw"
              onPointerDown={startResize('nw')}
              className="absolute left-0 top-0 z-30 h-3 w-3 cursor-nwse-resize"
            />
            <div
              data-resize-handle="ne"
              onPointerDown={startResize('ne')}
              className="absolute right-0 top-0 z-30 h-3 w-3 cursor-nesw-resize"
            />
            <div
              data-resize-handle="sw"
              onPointerDown={startResize('sw')}
              className="absolute bottom-0 left-0 z-30 h-3 w-3 cursor-nesw-resize"
            />
            <div
              data-resize-handle="se"
              onPointerDown={startResize('se')}
              title="Drag to resize"
              className="absolute bottom-0 right-0 z-30 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5 text-muted-foreground/70 hover:text-sky-300"
            >
              <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
                <path
                  d="M9 1L1 9M9 5L5 9"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </>
        )}
      </div>

      {/* Confirmation dialog when live-editing a fin different from the one open in the editor */}
      {pendingLiveLoad && (
        <Modal
          name="fit-live-edit-confirm"
          label="Load fin into editor"
          onClose={() => setPendingLiveLoad(null)}
          className="grid place-items-center p-4"
        >
          <Panel className="flex w-full max-w-md flex-col" onClick={(e) => e.stopPropagation()}>
            <PanelHeader className="flex items-center justify-between">
              <PanelTitle>Load fin into editor?</PanelTitle>
              <Button
                size="sm"
                variant="ghost"
                title="Cancel"
                onClick={() => setPendingLiveLoad(null)}
              >
                ✕
              </Button>
            </PanelHeader>
            <PanelBody className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                Live editing <strong className="text-foreground">{pendingLiveLoad.label}</strong>{' '}
                will replace <strong className="text-foreground">{activeFinName}</strong> currently
                open in the fin editor. Unsaved changes to your current fin will be lost if you
                discard it, and this cannot be undone.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setPendingLiveLoad(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    const next = pendingLiveLoad;
                    setPendingLiveLoad(null);
                    finishLoadIntoEditor(next);
                  }}
                >
                  Discard &amp; load
                </Button>
                {onRequestSaveThenLoad && (
                  <Button
                    size="sm"
                    variant="default"
                    onClick={() => {
                      const next = pendingLiveLoad;
                      setPendingLiveLoad(null);
                      onRequestSaveThenLoad(() => finishLoadIntoEditor(next));
                    }}
                  >
                    Save current &amp; load
                  </Button>
                )}
              </div>
            </PanelBody>
          </Panel>
        </Modal>
      )}
    </>
  );
}
