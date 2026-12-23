// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The fin's side profile, editable, front on the left, drawn over its tab: the base line and the tab
 * itself, and on a Futures tab the 4 mm front-overhang limit and the
 * insertion-clearance line behind the tab (fin-clearance.ts). Over the fin, the foil
 * sweep (sweep-overlay.ts): its start along the base and its end across the tip, each a
 * soft green band, and the thickness path between them, all draggable. An FCS single tab drops
 * straight into its plug, so it has neither. Points are dragged through the fin store, which clamps
 * every move to the fin's rules.
 */
import {
  FIN_MAX_FRONT_OVERHANG,
  clearanceAt,
  cutawayDisplayPolygon,
  finTabOutline,
  futuresKind,
  rearClearance,
  sampleCutawayCurve,
  tabProfilePoints,
  type FinBase,
  type Spline,
  type Vec2,
} from '@openshaper/kernel';
import {
  FIN_CANVAS_FONT,
  FinCurveEditor,
  boundsOf,
  sampleSpline,
  type Viewport,
} from '@openshaper/render2d';
import { TIP_FOIL, type FinState } from '@openshaper/store';
import { Button, Tooltip } from '@openshaper/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { fmtLen, type LengthUnit } from '../format';
import { SCALE_BLOCK, scaleBox, scaleFactor, type ScaleBox } from './profile-scale';
import { alsoFromSelection, curveEditorHandlers, pickFromSelection } from './curve-editor-wiring';
import { GhostControl, useGhostRightDrag } from './VectorImport';
import { drawGhost, ghostMarkers, makeGhost, withGhostHandles, type Ghost } from './ghost';
import { vectorLines, type VectorFacing, type VectorPath } from './vector-import';
import { cantLineGuides, sliceGuideHandlers, sliceGuides } from './slice-guides';
import {
  PATH_COLOR,
  SWEEP_BAND,
  SWEEP_LINE,
  pickSweepLine,
  sweepMarkerHandlers,
  sweepOverlay,
} from './sweep-overlay';
import { useFinState } from './use-fin';

/**
 * The profile drawn front on the left, rear on the right, as fin designers draw it and as
 * the foil view runs (owner request): the outline's x (+ toward the nose) mirrored.
 */
const FRONT_LEFT = { a: -1, b: 0, c: 0, d: 1 } as const;

const TAB_FILL = 'rgba(138,155,179,0.18)';
const TAB_LINE = 'rgba(138,155,179,0.7)';
const LIMIT = 'rgba(249,115,22,0.85)';
const SCALE_LINE = 'rgba(56,189,248,0.9)';
const MUTED_OUTLINE = 'rgba(148,163,184,0.45)';
const MUTED_SWEEP = 'rgba(148,163,184,0.4)';
const CUTAWAY_DRAFT_FILL = 'rgba(226,232,240,0.15)';
const CUTAWAY_DRAFT_STROKE = '#E2E8F0';
const CUTAWAY_SAVED_FILL = 'rgba(10,20,36,0.42)';
const CUTAWAY_SAVED_STROKE = 'rgba(203,213,225,0.72)';

/** Each tab's profile and its holes in the blade frame (tab top at y = 0), for drawing. */
const tabPolygons = (base: FinBase, outline?: Spline) => {
  const tab = finTabOutline(base, outline);
  const ring = (segs: Parameters<typeof tabProfilePoints>[0]) =>
    tabProfilePoints(segs, 0.002).map((p) => ({ x: p.x, y: p.y - tab.height }));
  return tab.parts.flatMap((part) => [ring(part.segments), ...part.holes.map(ring)]);
};

/**
 * The owner's Scale icon (scale_icon.svg): a small box inside a larger one, an arrow out of
 * the corner. Inkscape's arrowhead marker is drawn as a plain path, and the colour follows
 * the button's text (muted, or bright while the tool is on).
 */
function ScaleIcon() {
  return (
    <svg
      viewBox="163.6 17.3 10.6 10"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="168.4985" y="22.134506" width="5.298315" height="4.7096133" strokeWidth="0.562576" />
      <rect
        x="164.07071"
        y="17.771286"
        width="7.561759"
        height="6.7215629"
        strokeWidth="0.656287"
      />
      <path d="M 165.6287,19.357094 167.75179,21.493294" strokeWidth="0.547325" />
      <path
        d="M 167.853,19.267 165.532,19.26 165.525,21.581"
        strokeWidth="0.547325"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const FinOutlinePane = memo(function FinOutlinePane({
  store,
  units,
  onViewport,
  frameKey = '',
  gridStep,
  ghost,
  onGhost,
}: {
  store: StoreApi<FinState>;
  units: LengthUnit;
  onViewport?: (vp: Viewport) => void;
  /** Change it to re-fit the view (the pane moving large or small). */
  frameKey?: string;
  /** The grid's spacing (cm, File settings); fits the zoom if unset. */
  gridStep?: number;
  /** The drawing shown behind the profile to trace over, and setting it. */
  ghost?: Ghost | null;
  onGhost?: (g: Ghost | null) => void;
}) {
  const design = useFinState(store, (s) => s.design);
  const selection = useFinState(store, (s) => s.selection);
  const activeFoil = useFinState(store, (s) => s.activeFoil);
  const activeCantLine = useFinState(store, (s) => s.activeCantLine);
  const cutawayDraft = useFinState(store, (s) => s.cutawayDraft);
  const editingCutaway = cutawayDraft !== null;
  const position = design?.position ?? 'side';
  const guides = useMemo(
    () =>
      design && !editingCutaway
        ? [
            ...sliceGuides(design, activeFoil, units, 'y'),
            ...cantLineGuides(design, activeCantLine, units),
          ]
        : [],
    [design, editingCutaway, activeFoil, activeCantLine, units],
  );
  const guideHandlers = useMemo(() => sliceGuideHandlers(store, 'y'), [store]);

  const base = design?.base ?? 'futures-side';
  // A US box head follows the fin; every other base is fixed.
  const follows = base === 'us-box' ? design?.outline : undefined;
  const tabOutline = useMemo(() => finTabOutline(base, follows), [base, follows]);
  const tab = useMemo(() => tabPolygons(base, follows), [base, follows]);
  const kind = futuresKind(base);
  const { rear: tabRear, length: tabLen, height: tabHeight } = tabOutline;
  const outlineMinX = useMemo(
    () => (design ? boundsOf(sampleSpline(design.outline)).minX : 0),
    [design],
  );
  const frameBounds = useMemo(
    () => ({ minX: tabRear, maxX: tabRear + tabLen, minY: -tabHeight, maxY: 0 }),
    [tabRear, tabLen, tabHeight],
  );

  const sweep = useMemo(() => (design ? sweepOverlay(design) : null), [design]);
  // Scale: a box round the profile, its block dragged to scale the fin; letting go ends it.
  const [scaling, setScaling] = useState(false);
  const scaleDrag = useRef<{ box: ScaleBox; k: number } | null>(null);
  useEffect(() => {
    if (!scaling) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !scaleDrag.current) setScaling(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scaling]);
  useEffect(() => {
    if (editingCutaway && scaling) setScaling(false);
  }, [editingCutaway, scaling]);
  useEffect(() => {
    if (!editingCutaway) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') store.getState().cancelCutaway();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingCutaway, store]);
  const box = useMemo(
    () => (scaling && !editingCutaway && design ? scaleBox(design.outline) : null),
    [scaling, editingCutaway, design],
  );
  const markerHandlers = useMemo(() => {
    const h = withGhostHandles(sweepMarkerHandlers(store), ghost, onGhost);
    let ours = false;
    return {
      ...h,
      onMarkerDragStart: (id: string) => {
        ours = id === SCALE_BLOCK;
        if (!ours) return h.onMarkerDragStart(id);
        const d = store.getState().design;
        if (!d) return;
        scaleDrag.current = { box: scaleBox(d.outline), k: 1 };
        store.getState().beginEdit('Scale fin');
      },
      onMarkerDrag: (id: string, to: Vec2) => {
        if (id !== SCALE_BLOCK) return h.onMarkerDrag(id, to);
        const drag = scaleDrag.current;
        if (!drag) return;
        drag.k = scaleFactor(drag.box, to);
        store.getState().scaleOutline(drag.k, drag.box.origin);
      },
      onMarkerDragEnd: () => {
        if (!ours) return h.onMarkerDragEnd();
        ours = false;
        if (scaleDrag.current) store.getState().endEdit();
        scaleDrag.current = null;
        setScaling(false);
      },
    };
  }, [store, ghost, onGhost]);
  const ghostRightDrag = useGhostRightDrag(ghost, onGhost);
  const markers = useMemo(
    () =>
      editingCutaway
        ? []
        : box
          ? [
              {
                id: SCALE_BLOCK,
                at: box.corner,
                color: SCALE_LINE,
                label: 'Drag to scale the fin',
                square: true,
                first: true,
              },
            ]
          : [...(sweep?.markers ?? []), ...(ghost ? ghostMarkers(ghost) : [])],
    [editingCutaway, box, sweep, ghost],
  );
  // Real size, standing on the tab top in the middle of the fin.
  const makeGhostHere = useCallback(
    (paths: readonly VectorPath[], facing: VectorFacing) =>
      makeGhost(vectorLines(paths, facing, true), ({ h }) => {
        const k = design?.outline.knots ?? [];
        const x = ((k[0]?.end.x ?? 0) + (k[k.length - 1]?.end.x ?? 0)) / 2;
        return { x, y: h / 2, scale: 1 };
      }),
    [design],
  );

  const layers = useMemo(() => {
    if (!design) return [];
    if (cutawayDraft) {
      return [
        { id: 'outline', spline: design.outline, editable: false, color: MUTED_OUTLINE },
        { id: 'cutaway', spline: cutawayDraft, editable: true, color: CUTAWAY_DRAFT_STROKE },
      ];
    }
    return [{ id: 'outline', spline: design.outline, editable: true }];
  }, [design, cutawayDraft]);

  const drawUnder = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport,
      toScreen: (p: { x: number; y: number }) => { x: number; y: number },
    ) => {
      if (!design) return;
      if (ghost) drawGhost(ctx, ghost, toScreen);
      // The tab, with its weight-saving holes cut out.
      ctx.beginPath();
      for (const ring of tab) {
        ring.forEach((p, i) => {
          const s = toScreen(p);
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.closePath();
      }
      ctx.fillStyle = TAB_FILL;
      ctx.fill('evenodd');
      ctx.strokeStyle = TAB_LINE;
      ctx.lineWidth = 1;
      ctx.stroke();

      const line = (a: { x: number; y: number }, b: { x: number; y: number }, color: string) => {
        const sa = toScreen(a);
        const sb = toScreen(b);
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.strokeStyle = color;
        ctx.stroke();
      };
      ctx.save();
      ctx.setLineDash([5, 4]);
      // The base: the board's bottom surface, across the whole view.
      const rear = Math.min(-3, outlineMinX - 1);
      line({ x: rear, y: 0 }, { x: tabLen + 3, y: 0 }, TAB_LINE);
      if (kind) {
        // Front-overhang limit.
        const front = tabLen + FIN_MAX_FRONT_OVERHANG;
        line({ x: front, y: -0.6 }, { x: front, y: 1.2 }, LIMIT);
        // Insertion clearance behind the tab.
        const c = rearClearance(kind);
        line({ x: 0, y: clearanceAt(c, 0) }, { x: rear, y: clearanceAt(c, rear) }, LIMIT);
      }
      ctx.restore();

      if (sweep) {
        ctx.save();
        const path = (pts: readonly { x: number; y: number }[]) => {
          ctx.beginPath();
          pts.forEach((p, i) => {
            const q = toScreen(p);
            if (i === 0) ctx.moveTo(q.x, q.y);
            else ctx.lineTo(q.x, q.y);
          });
        };
        // The sweep's start and end: thin lines; the one whose foil is being edited
        // glows. Greyed out while shaping a cutaway.
        ctx.lineCap = 'round';
        for (const [foil, line] of [
          [0, sweep.base],
          [TIP_FOIL, sweep.tip],
        ] as const) {
          path(line);
          if (!editingCutaway && activeFoil === foil) {
            ctx.strokeStyle = SWEEP_BAND;
            ctx.lineWidth = 10;
            ctx.stroke();
          }
          ctx.strokeStyle = editingCutaway ? MUTED_SWEEP : SWEEP_LINE;
          ctx.lineWidth = !editingCutaway && activeFoil === foil ? 2 : 1.25;
          ctx.stroke();
        }
        // The thickness path.
        path(sweep.path);
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = editingCutaway ? MUTED_SWEEP : PATH_COLOR;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = FIN_CANVAS_FONT;
        ctx.fillStyle = editingCutaway ? MUTED_SWEEP : SWEEP_LINE;
        // Labels placed in pixels from their lines, so they read at any zoom.
        const mid = (pts: readonly { x: number; y: number }[]) =>
          toScreen(pts[Math.floor(pts.length / 2)]!);
        const b = mid(sweep.base);
        ctx.textAlign = 'center';
        ctx.fillText('Base foil', b.x, b.y - 10);
        const t = mid(sweep.tip);
        ctx.textAlign = 'left';
        ctx.fillText('Tip foil', t.x + 12, t.y + 4);
        ctx.restore();
      }

      // When editing a cutaway, show muted non-interactive parent profile knots and the
      // shaded dashed cutaway wedge; otherwise subtly indicate any committed cutaway.
      if (cutawayDraft) {
        ctx.save();
        // Faint parent outline knots (greyed out, non-interactive).
        for (const k of design.outline.knots) {
          const e = toScreen(k.end);
          ctx.fillStyle = MUTED_OUTLINE;
          ctx.beginPath();
          ctx.arc(e.x, e.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        const wedge = cutawayDisplayPolygon(cutawayDraft, design.outline);
        if (wedge.length >= 3) {
          ctx.beginPath();
          wedge.forEach((p, i) => {
            const s = toScreen(p);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.closePath();
          ctx.fillStyle = CUTAWAY_DRAFT_FILL;
          ctx.fill();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = CUTAWAY_DRAFT_STROKE;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();
      } else if (design.cutaway) {
        ctx.save();
        const wedge = cutawayDisplayPolygon(design.cutaway, design.outline);
        if (wedge.length >= 3) {
          ctx.beginPath();
          wedge.forEach((p, i) => {
            const s = toScreen(p);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.closePath();
          ctx.fillStyle = CUTAWAY_SAVED_FILL;
          ctx.fill();
        }
        const cutPts = sampleCutawayCurve(design.cutaway, 0.004);
        if (cutPts.length >= 2) {
          ctx.beginPath();
          cutPts.forEach((p, i) => {
            const s = toScreen(p);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.strokeStyle = CUTAWAY_SAVED_STROKE;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();
      }

      if (box) {
        // The box, and the profile's size as it scales.
        const a = toScreen(box.rear);
        const b = toScreen(box.corner);
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = SCALE_LINE;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(
          Math.min(a.x, b.x),
          Math.min(a.y, b.y),
          Math.abs(b.x - a.x),
          Math.abs(b.y - a.y),
        );
        ctx.setLineDash([]);
        const k = design.outline.knots;
        const baseLen = Math.abs(k[0]!.end.x - k[k.length - 1]!.end.x);
        const drag = scaleDrag.current;
        const size = `Depth ${fmtLen(box.corner.y, units)} · Base ${fmtLen(baseLen, units)}`;
        ctx.font = FIN_CANVAS_FONT;
        ctx.fillStyle = SCALE_LINE;
        ctx.textAlign = 'left';
        ctx.fillText(
          drag ? `${Math.round(drag.k * 100)}% · ${size}` : size,
          Math.min(a.x, b.x) + 14,
          Math.min(a.y, b.y) - 10,
        );
        ctx.restore();
      }
    },
    [
      design,
      tab,
      tabLen,
      outlineMinX,
      kind,
      sweep,
      activeFoil,
      editingCutaway,
      cutawayDraft,
      ghost,
      box,
      units,
    ],
  );

  const onBackgroundClick = useCallback(
    (at: { x: number; y: number }, unitsPerPx: number) => {
      if (editingCutaway) return;
      // A click off the block puts the Scale tool away.
      if (scaling) return setScaling(false);
      const foil = sweep && pickSweepLine(sweep, at, unitsPerPx);
      if (foil !== null && foil !== undefined) store.getState().setActiveFoil(foil);
    },
    [editingCutaway, sweep, store, scaling],
  );

  const handlers = useMemo(() => curveEditorHandlers(store), [store]);
  const activeCurves = useMemo(
    () => (editingCutaway ? (['cutaway'] as const) : (['outline'] as const)),
    [editingCutaway],
  );
  return (
    <div className="relative h-full">
      {onGhost && !editingCutaway && (
        <GhostControl
          what="vector outline"
          ghost={ghost ?? null}
          make={makeGhostHere}
          onGhost={onGhost}
        />
      )}
      {!editingCutaway && (
        <Tooltip label="Scale the fin: drag the box's corner block">
          <button
            type="button"
            aria-label="Scale the fin"
            aria-pressed={scaling}
            className={`absolute left-2 z-10 grid h-8 w-8 place-items-center rounded-md ${onGhost ? 'top-11' : 'top-2'} ${scaling ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            onClick={() => setScaling((on) => !on)}
          >
            <ScaleIcon />
          </button>
        </Tooltip>
      )}
      {editingCutaway && (
        <div
          role="toolbar"
          aria-label="Cutaway actions"
          className="absolute right-2 top-2 z-10 flex items-center gap-1.5 rounded-md border border-border bg-card/95 px-2 py-1.5 shadow-md backdrop-blur-sm"
        >
          <span className="mr-1 text-xs font-medium text-muted-foreground">Cutaway</span>
          <Button variant="selected" size="sm" onClick={() => store.getState().acceptCutaway()}>
            Accept
          </Button>
          {design?.cutaway && (
            <Button variant="outline" size="sm" onClick={() => store.getState().removeCutaway()}>
              Remove
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => store.getState().cancelCutaway()}>
            Cancel
          </Button>
        </div>
      )}
      <FinCurveEditor
        gridStep={gridStep}
        label="Profile"
        layers={layers}
        selection={pickFromSelection(selection, activeCurves)}
        alsoSelected={alsoFromSelection(selection, activeCurves)}
        frameBounds={frameBounds}
        yScale={FRONT_LEFT}
        frameKey={`${position}-${base}-${frameKey}`}
        drawUnder={drawUnder}
        onViewport={onViewport}
        guides={guides}
        markers={markers}
        onBackgroundClick={onBackgroundClick}
        {...ghostRightDrag}
        {...markerHandlers}
        {...guideHandlers}
        {...handlers}
      />
    </div>
  );
});
