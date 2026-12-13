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
import type { ImportWarning } from '@openshaper/io';
import {
  boardChannels,
  bottomZAt,
  channelDepthAt,
  deckZAt,
  finCavities,
  getLength,
  getMaxWidth,
  getThickness,
  getVolume,
  resolveFins,
  type FinDesign,
} from '@openshaper/kernel';
import { createFitBoardStore, type FitBoardState } from '@openshaper/store';
import { Button } from '@openshaper/ui';
import { Copy, FolderOpen, Redo2, Scissors, Undo2, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import {
  fmtDimsHeadline,
  fmtLen,
  fmtVol,
  LENGTH_UNITS,
  type LengthUnit,
} from '../../format';
import { BOARD_FILE_ACCEPT, createDefaultFitBoard, parseBoardUpload } from './fit-board-files';
import { FitFinPanel } from './FitFinPanel';
import { FitOutlineView } from './FitOutlineView';
import { FitProfileView } from './FitProfileView';

const FitBoard3DView = lazy(() =>
  import('@openshaper/render3d').then((m) => ({ default: m.FitBoard3DView })),
);

type FitViewTab = 'outline' | 'profile' | '3d';

export interface FitFinsOverlayProps {
  activeFin: FinDesign | null;
  activeFinName: string;
  initialUnits: LengthUnit;
  onClose: () => void;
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

export function FitFinsOverlay({
  activeFin,
  activeFinName,
  initialUnits,
  onClose,
}: FitFinsOverlayProps) {
  const store = useMemo(() => getFitStore(), []);
  const board = useSyncExternalStore(store.subscribe, () => store.getState().board);
  const source = useSyncExternalStore(store.subscribe, () => store.getState().source);
  const selectedFin = useSyncExternalStore(store.subscribe, () => store.getState().selectedFin);
  const canUndo = useSyncExternalStore(store.subscribe, () => store.getState().past.length > 0);
  const canRedo = useSyncExternalStore(store.subscribe, () => store.getState().future.length > 0);

  const [tab, setTab] = useState<FitViewTab>('outline');
  const [units, setUnits] = useState<LengthUnit>(initialUnits);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<readonly ImportWarning[]>([]);
  const [dragOver, setDragOver] = useState(false);

  // 3D analytical Slice & display controls (Cross-section X only)
  const [translucent, setTranslucent] = useState(false);
  const [showBoxes, setShowBoxes] = useState(true);
  const [sliceOn, setSliceOn] = useState(false);
  const [slicePosCm, setSlicePosCm] = useState<number>(28);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load rollerskate.board by default on first open if no board has been loaded yet.
  useEffect(() => {
    if (!store.getState().board) {
      const def = createDefaultFitBoard();
      store.getState().loadBoard(def.board, def.source, activeFin, activeFinName);
    }
  }, [store, activeFin, activeFinName]);

  // Close on Escape (unless a child modal is open — handled by native bubbling / stopPropagation).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[data-modal="fit-fin-chooser"]')) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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

  const copySpecs = () => {
    if (!specsHeadline) return;
    void navigator.clipboard?.writeText(`${specsHeadline} · ${volumeText}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fit Fins"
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
      className="fixed inset-0 z-50 flex bg-[#07101C] text-foreground"
    >
      {/* Left: Main view frame */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* View frame top bar */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-[#0A1424] px-3">
          <div className="flex items-center gap-1">
            {(['outline', 'profile', '3d'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => setTab(t)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === t
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                }`}
              >
                {t === '3d' ? '3D' : t[0]!.toUpperCase() + t.slice(1)}
              </button>
            ))}

            <div className="mx-2 h-4 w-px bg-border" />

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
              onClick={() => fileInputRef.current?.click()}
              className="gap-1.5"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Open board
            </Button>
            {source && (
              <span
                className="ml-1 max-w-[14rem] truncate text-xs text-muted-foreground"
                title={source.fileName}
              >
                {source.fileName}
              </span>
            )}

            <div className="mx-1 h-4 w-px bg-border" />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Undo fin edit"
              title="Undo"
              disabled={!canUndo}
              onClick={() => store.getState().undo()}
              className="h-7 w-7"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Redo fin edit"
              title="Redo"
              disabled={!canRedo}
              onClick={() => store.getState().redo()}
              className="h-7 w-7"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Right side of view frame top: Units selector (matches mockup) */}
          <div className="flex items-center gap-2">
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
          </div>
        </header>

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
                  slice={sliceOn ? { on: true, axis: 'x', at: slicePosCm } : null}
                />
              </Suspense>

              {/* 3D Analytical toolbar — Slice & box visibility */}
              <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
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
      <aside className="flex w-72 shrink-0 flex-col border-l border-border bg-[#0A1424]">
        <div className="flex items-start justify-between gap-2 border-b border-border px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              SPECS
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="truncate font-mono text-xs text-foreground" title={specsHeadline}>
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
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          <FitFinPanel
            store={store}
            units={units}
            activeFin={activeFin}
            activeFinName={activeFinName}
          />
        </div>
      </aside>
    </div>
  );
}
