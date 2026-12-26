// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The 3D view's left-edge control stack and section analysis:
 *
 * 1. **View options** (top): switches the 3D surface display between
 *    **Shaded** (default), **G10**, and **Translucent** (with Jade / Red / Amber resin tints),
 *    plus a camera-follow lighting toggle.
 * 2. **Analysis**: turns on **Vertical** / **Horizontal** section cuts
 *    (which automatically load the transparent Shaded view for maximum clarity),
 *    **Zebra** stripes, **Viridis** thickness heatmap, and **Reset view**.
 * 3. **Panel fit**: rendered below Analysis via `panelFitSlot`.
 * 4. **Foil overhang**: rendered below Panel fit via `foilOverhangSlot`.
 */
import {
  DEG_TO_RAD,
  finMesh,
  finOutward,
  measureSlice,
  sliceMesh,
  type BoardMesh,
  type FinDesign,
  type SliceMeasure,
} from '@openshaper/kernel';
import type { FinDisplayMode, FinSectionPlane, FinTranslucentTint } from '@openshaper/render3d';
import { Button, Tooltip } from '@openshaper/ui';
import { useMemo, useState, type ReactNode } from 'react';
import { NumericInput } from '../components/numeric-input';
import { fmtLen, fmtThick, type LengthUnit } from '../format';
import { readStored, writeStored } from '../persisted';
import { useSyncedText } from '../use-numeric-field';

/** Matches `@openshaper/render3d`'s G10 defaults without pulling Three.js into the main chunk. */
const DEFAULT_G10_LAYERS = 24;
const G10_LAYER_LIMITS = { min: 2, max: 80 } as const;

/** What the analysis shows: which planes, and where each is (0–1 across its range). */
export interface SectionState {
  readonly on: boolean;
  readonly vertical: boolean;
  readonly horizontal: boolean;
  /**
   * Vertical plane, across the blade's length as the starting view shows it: 0 at the
   * screen's left, 1 at its right (the nose is on the left for a left or centre fin, on
   * the right for a right fin).
   */
  readonly x: number;
  /** Horizontal plane: from the tab top (0) to the tip (1). */
  readonly z: number;
  /** Zebra stripes on the blade. */
  readonly zebra: boolean;
  /** Viridis local thickness heatmap on the 3D blade. */
  readonly viridis: boolean;
}

export const SECTION_DEFAULT: SectionState = {
  on: false,
  vertical: true,
  horizontal: false,
  x: 0.5,
  z: 0.5,
  zebra: false,
  viridis: false,
};

export interface ViewDisplayState {
  readonly mode: FinDisplayMode;
  readonly tint: FinTranslucentTint;
  readonly g10Layers: number;
  readonly lightFollow: boolean;
}

export const VIEW_DISPLAY_DEFAULT: ViewDisplayState = {
  mode: 'shaded',
  tint: 'g10',
  g10Layers: DEFAULT_G10_LAYERS,
  lightFollow: true,
};

const VIEW_DISPLAY_KEY = 'bs.fin.display';

const clampG10Layers = (n: number): number =>
  Math.max(G10_LAYER_LIMITS.min, Math.min(G10_LAYER_LIMITS.max, Math.round(n)));

/** Read the user's last 3D view options (mode, tint, G10 layer count, lighting) from storage. */
export const readViewDisplay = (): ViewDisplayState =>
  readStored<ViewDisplayState>(VIEW_DISPLAY_KEY, VIEW_DISPLAY_DEFAULT, (v) => {
    const s = (v ?? {}) as Partial<Record<keyof ViewDisplayState, unknown>>;
    const mode: FinDisplayMode =
      s.mode === 'shaded' || s.mode === 'g10' || s.mode === 'translucent'
        ? s.mode
        : VIEW_DISPLAY_DEFAULT.mode;
    const tint: FinTranslucentTint =
      s.tint === 'g10' || s.tint === 'red' || s.tint === 'amber'
        ? s.tint
        : VIEW_DISPLAY_DEFAULT.tint;
    const g10Layers =
      typeof s.g10Layers === 'number' && Number.isFinite(s.g10Layers)
        ? clampG10Layers(s.g10Layers)
        : VIEW_DISPLAY_DEFAULT.g10Layers;
    const lightFollow =
      typeof s.lightFollow === 'boolean' ? s.lightFollow : VIEW_DISPLAY_DEFAULT.lightFollow;
    return { mode, tint, g10Layers, lightFollow };
  });

/** Persist the user's chosen 3D view options across reloads and sessions. */
export const writeViewDisplay = (state: ViewDisplayState): void => {
  writeStored(VIEW_DISPLAY_KEY, {
    ...state,
    g10Layers: clampG10Layers(state.g10Layers),
  });
};

const DISPLAY_MODES: readonly { id: FinDisplayMode; label: string }[] = [
  { id: 'shaded', label: 'Shaded' },
  { id: 'g10', label: 'G10' },
  { id: 'translucent', label: 'Translucent' },
];

const TRANSLUCENT_TINTS: readonly { id: FinTranslucentTint; label: string; dot: string }[] = [
  { id: 'g10', label: 'Jade', dot: '#7ED6B5' },
  { id: 'red', label: 'Red', dot: '#E04438' },
  { id: 'amber', label: 'Amber', dot: '#E89B2C' },
];

/** Finer than the preview, so the cut and its numbers follow the surface closely. */
const ANALYSIS_MESH = { rows: 120, stations: 64, tipGap: 0.01, arcTolerance: 0.001 };

/** How far inside the blade's ends a plane stops (cm): 0.001 mm. */
const EDGE = 1e-4;

/** Slider steps across a plane's range. */
const STEPS = 400;

interface Cut {
  readonly plane: FinSectionPlane;
  /** The blade's numbers at the cut, thickness square to the blade; null off the blade. */
  readonly measure: SliceMeasure | null;
}

export interface SectionCuts {
  readonly vertical: Cut | null;
  readonly horizontal: Cut | null;
  /** The blade's leading-edge root (cm): what the vertical plane's position is read from. */
  readonly leadingRoot: number;
  /** The planes to draw, or null when the analysis is off. */
  readonly planes: readonly FinSectionPlane[] | null;
}

const bounds = (m: BoardMesh, k: 0 | 2) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = k; i < m.positions.length; i += 3) {
    lo = Math.min(lo, m.positions[i]!);
    hi = Math.max(hi, m.positions[i]!);
  }
  return { lo, hi };
};

/** The cuts for the analysis's planes; nothing is computed while it is off. */
export function useSectionCuts(design: FinDesign | null, state: SectionState): SectionCuts | null {
  const needsCuts = state.on && (state.vertical || state.horizontal);
  const mesh = useMemo(
    () => (design && needsCuts ? finMesh(design, ANALYSIS_MESH) : null),
    [design, needsCuts],
  );
  return useMemo(() => {
    if (!design || !mesh) return null;
    const square = Math.cos(design.cant * DEG_TO_RAD);
    const cut = (axis: 'x' | 'z', at: number): Cut => {
      const blade = sliceMesh(mesh.blade, axis, at);
      const m = measureSlice(blade, axis);
      return {
        plane: { axis, at, cut: [...blade, ...sliceMesh(mesh.tab, axis, at)] },
        measure: m && { length: m.length, thickness: m.thickness * square },
      };
    };
    const inset = ({ lo, hi }: { lo: number; hi: number }) => ({ lo: lo + EDGE, hi: hi - EDGE });
    const xs = inset(bounds(mesh.blade, 0));
    const zs = inset(bounds(mesh.blade, 2));
    const along = finOutward(design.hand) > 0 ? 1 - state.x : state.x;
    const vertical = state.vertical ? cut('x', xs.lo + (xs.hi - xs.lo) * along) : null;
    const root = Math.max(EDGE, zs.lo);
    const horizontal = state.horizontal ? cut('z', root + (zs.hi - root) * state.z) : null;
    return {
      vertical,
      horizontal,
      leadingRoot: design.outline.knots[0]!.end.x,
      planes: [vertical?.plane, horizontal?.plane].filter((p): p is FinSectionPlane => !!p),
    };
  }, [design, mesh, state.vertical, state.horizontal, state.x, state.z]);
}

/** Compact layer count stepper/input shown inside View options when G10 mode is active. */
function G10LayersControl({
  layers,
  onChange,
}: {
  layers: number;
  onChange: (next: number) => void;
}) {
  const clampLayers = (n: number) =>
    Math.max(G10_LAYER_LIMITS.min, Math.min(G10_LAYER_LIMITS.max, Math.round(n)));
  const shown = String(layers);
  const [text, setText] = useSyncedText(shown);
  const commit = () => {
    const parsed = Number(text.trim());
    if (Number.isFinite(parsed) && parsed >= G10_LAYER_LIMITS.min) {
      const clamped = clampLayers(parsed);
      onChange(clamped);
      setText(String(clamped));
    } else {
      setText(shown);
    }
  };
  return (
    <Tooltip
      label={`Number of laminated G10 layers across the milled sheet (${G10_LAYER_LIMITS.min}–${G10_LAYER_LIMITS.max})`}
    >
      <div
        role="group"
        aria-label="G10 layers"
        className="ml-0.5 flex items-center gap-1 border-l border-border/70 pl-1.5"
      >
        <span className="text-muted-foreground">Layers</span>
        <Button
          size="sm"
          variant="outline"
          aria-label="Decrease G10 layers"
          disabled={layers <= G10_LAYER_LIMITS.min}
          className="h-7 w-6 px-0"
          onClick={() => onChange(clampLayers(layers - 1))}
        >
          −
        </Button>
        <NumericInput
          value={text}
          onValueChange={setText}
          onCommit={commit}
          onEscape={() => setText(shown)}
          ariaLabel="G10 layers"
          className="h-7 w-12 text-center tabular-nums"
        />
        <Button
          size="sm"
          variant="outline"
          aria-label="Increase G10 layers"
          disabled={layers >= G10_LAYER_LIMITS.max}
          className="h-7 w-6 px-0"
          onClick={() => onChange(clampLayers(layers + 1))}
        >
          +
        </Button>
      </div>
    </Tooltip>
  );
}

/**
 * The left-edge controls over the 3D view:
 * View options, Analysis, Panel fit, and Foil overhang, plus sliders & Viridis legend.
 */
export function SectionOverlay({
  state,
  onChange,
  display,
  onDisplayChange,
  onReset,
  cuts,
  units,
  thicknessRange,
  panelFitSlot,
  foilOverhangSlot,
}: {
  state: SectionState;
  onChange: (next: SectionState) => void;
  display: ViewDisplayState;
  onDisplayChange: (next: ViewDisplayState) => void;
  onReset: () => void;
  cuts: SectionCuts | null;
  units: LengthUnit;
  thicknessRange?: readonly [number, number] | null;
  panelFitSlot?: ReactNode;
  foilOverhangSlot?: ReactNode;
}) {
  const [viewOpen, setViewOpen] = useState(false);
  const set = (patch: Partial<SectionState>) => onChange({ ...state, ...patch });
  const setDisplay = (patch: Partial<ViewDisplayState>) =>
    onDisplayChange({ ...display, ...patch });
  const len = (cm: number) => fmtLen(cm, units);
  const v = cuts?.vertical;
  const h = cuts?.horizontal;
  const hasSectionBar = state.on && (state.vertical || state.horizontal);

  return (
    <>
      <div className="absolute left-2 top-2 z-10 flex flex-col items-start gap-1.5 text-xs">
        {/* 1. View options (above Analysis) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={viewOpen ? 'selected' : 'outline'}
            aria-expanded={viewOpen}
            onClick={() => setViewOpen((o) => !o)}
          >
            View options
          </Button>
          {viewOpen && (
            <div
              role="group"
              aria-label="View options"
              className="flex flex-wrap items-center gap-1 rounded-md border border-border/70 bg-background/85 px-1.5 py-1 backdrop-blur-sm"
            >
              {DISPLAY_MODES.map((m) => (
                <Button
                  key={m.id}
                  size="sm"
                  variant={display.mode === m.id ? 'selected' : 'outline'}
                  aria-pressed={display.mode === m.id}
                  onClick={() => setDisplay({ mode: m.id })}
                >
                  {m.label}
                </Button>
              ))}
              {display.mode === 'g10' && (
                <G10LayersControl
                  layers={display.g10Layers}
                  onChange={(g10Layers) => setDisplay({ g10Layers })}
                />
              )}
              {display.mode === 'translucent' && (
                <div
                  role="group"
                  aria-label="Translucent tint"
                  className="ml-0.5 flex items-center gap-1 border-l border-border/70 pl-1.5"
                >
                  {TRANSLUCENT_TINTS.map((t) => (
                    <Button
                      key={t.id}
                      size="sm"
                      variant={display.tint === t.id ? 'selected' : 'outline'}
                      aria-pressed={display.tint === t.id}
                      onClick={() => setDisplay({ tint: t.id })}
                    >
                      <span
                        className="mr-1 inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: t.dot }}
                        aria-hidden="true"
                      />
                      {t.label}
                    </Button>
                  ))}
                </div>
              )}
              <Tooltip label="Toggle whether studio lighting follows the camera or stays fixed in world space">
                <Button
                  size="sm"
                  variant={display.lightFollow ? 'selected' : 'outline'}
                  aria-pressed={display.lightFollow}
                  className="ml-0.5"
                  onClick={() => setDisplay({ lightFollow: !display.lightFollow })}
                >
                  {display.lightFollow ? 'Light: Follow' : 'Light: Fixed'}
                </Button>
              </Tooltip>
            </div>
          )}
        </div>

        {/* 2. Analysis */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={state.on ? 'selected' : 'outline'}
            aria-pressed={state.on}
            onClick={() => set({ on: !state.on })}
          >
            Analysis
          </Button>
          {state.on && (
            <>
              <label className="flex items-center gap-1 rounded bg-background/80 px-1.5 py-1">
                <input
                  type="checkbox"
                  checked={state.vertical}
                  onChange={(e) => set({ vertical: e.target.checked })}
                />
                Vertical
              </label>
              <label className="flex items-center gap-1 rounded bg-background/80 px-1.5 py-1">
                <input
                  type="checkbox"
                  checked={state.horizontal}
                  onChange={(e) => set({ horizontal: e.target.checked })}
                />
                Horizontal
              </label>
              <label className="flex items-center gap-1 rounded bg-background/80 px-1.5 py-1">
                <input
                  type="checkbox"
                  checked={state.zebra}
                  onChange={(e) =>
                    set({
                      zebra: e.target.checked,
                      ...(e.target.checked ? { viridis: false } : {}),
                    })
                  }
                />
                Zebra
              </label>
              <label className="flex items-center gap-1 rounded bg-background/80 px-1.5 py-1">
                <input
                  type="checkbox"
                  checked={state.viridis}
                  onChange={(e) =>
                    set({
                      viridis: e.target.checked,
                      ...(e.target.checked ? { zebra: false } : {}),
                    })
                  }
                />
                Viridis
              </label>
              <Button size="sm" variant="outline" onClick={onReset}>
                Reset view
              </Button>
            </>
          )}
        </div>

        {/* 3. Panel fit (below Analysis) */}
        {panelFitSlot}

        {/* 4. Foil overhang (below Panel fit) */}
        {foilOverhangSlot}
      </div>

      {/* Section cut sliders & readouts — offset clear of the bottom-right view cube */}
      {hasSectionBar && (
        <div className="absolute bottom-2 left-2 right-32 z-10 flex flex-col gap-1 rounded bg-background/80 px-2 py-1 text-xs">
          {state.vertical && (
            <input
              type="range"
              min={0}
              max={STEPS}
              value={Math.round(state.x * STEPS)}
              onChange={(e) => set({ x: Number(e.target.value) / STEPS })}
              aria-label="Vertical plane position"
              className="fin-range w-full"
            />
          )}
          {state.vertical && v && (
            <span className="tabular-nums" aria-live="polite">
              {`${len(cuts!.leadingRoot - v.plane.at)} back · ` +
                (v.measure
                  ? `${len(v.measure.length)} high · ${fmtThick(v.measure.thickness, units)} thick`
                  : 'clear of the blade')}
            </span>
          )}
          {state.horizontal && h && (
            <span className="tabular-nums" aria-live="polite">
              {`${len(h.plane.at)} up · ` +
                (h.measure
                  ? `chord ${len(h.measure.length)} · ${fmtThick(h.measure.thickness, units)} thick`
                  : 'above the tip')}
            </span>
          )}
        </div>
      )}

      {/* Viridis thickness legend — bottom-left, opposite the bottom-right view cube */}
      {state.on && state.viridis && thicknessRange && (
        <div
          aria-label="Viridis thickness scale"
          className={`absolute left-2 z-10 flex items-center gap-2 rounded bg-background/85 px-2 py-1 text-[11px] tabular-nums backdrop-blur-sm ${
            hasSectionBar ? 'bottom-16' : 'bottom-2'
          }`}
        >
          <span className="text-muted-foreground">{fmtThick(thicknessRange[0] / 10, units)}</span>
          <span
            className="h-2.5 w-24 rounded-sm"
            style={{
              background:
                'linear-gradient(to right, #440154, #414487, #2a788e, #22a884, #7ad151, #fde725)',
            }}
            aria-hidden="true"
          />
          <span className="text-foreground">{fmtThick(thicknessRange[1] / 10, units)}</span>
        </div>
      )}

      {state.on && state.horizontal && (
        <div className="absolute bottom-32 right-2 top-12 z-10 flex flex-col items-end">
          <input
            type="range"
            min={0}
            max={STEPS}
            value={Math.round(state.z * STEPS)}
            onChange={(e) => set({ z: Number(e.target.value) / STEPS })}
            aria-label="Horizontal plane height"
            className="fin-range min-h-0 flex-1"
            style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
          />
        </div>
      )}
    </>
  );
}
