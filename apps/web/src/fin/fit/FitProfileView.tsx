// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Read-only 2D Profile (side / rocker) view for Fit Fins.
 *
 * Displays deck and bottom rocker curves, seated fin blades hanging below the bottom,
 * and translucent fin box cavity depth boxes extending up into the foam toward the deck
 * so deck-breakthrough clearance is immediately visible in side elevation.
 */
import {
  boardFinMesh,
  deckZAt,
  finCavities,
  getLength,
  getMaxThickness,
  pointByTT,
  resolveFins,
  vec2,
  type BezierBoard,
  type Vec2,
} from '@openshaper/kernel';
import type { FitBoardState } from '@openshaper/store';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { fmtLen, type LengthUnit } from '../../format';

interface ViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

const sampleCurve = (pts: readonly Vec2[]): string => {
  if (pts.length === 0) return '';
  // SVG Y grows downward, so negate board Z (+Z up → -Y up in SVG).
  let d = `M ${pts[0]!.x.toFixed(3)} ${(-pts[0]!.y).toFixed(3)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i]!.x.toFixed(3)} ${(-pts[i]!.y).toFixed(3)}`;
  }
  return d;
};

/** Compute the 2D XZ bounding silhouette polygon (convex hull in XZ) of a fin blade mesh. */
const finSideSilhouette = (positions: Float32Array): Vec2[] => {
  const pts: Vec2[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    pts.push(vec2(positions[i]!, positions[i + 2]!));
  }
  if (pts.length < 3) return pts;
  pts.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
};

const defaultProfileBox = (board: BezierBoard): ViewBox => {
  const len = Math.max(10, getLength(board));
  const thick = Math.max(6, getMaxThickness(board));
  let minZ = -18;
  let maxZ = thick + 16;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const b = pointByTT(board.bottom, t);
    const d = pointByTT(board.deck, t);
    minZ = Math.min(minZ, b.y - 16);
    maxZ = Math.max(maxZ, d.y + 6);
  }
  const padX = len * 0.08;
  const h = Math.max(36, maxZ - minZ);
  return {
    minX: -padX,
    minY: -maxZ,
    width: len + 2 * padX,
    height: h,
  };
};

const CANVAS_FONT = "'Instrument Sans Variable', 'Instrument Sans', system-ui, sans-serif";
const CANVAS_LABEL = '#8A9BB3';

export function FitProfileView({
  board,
  store,
  selectedFin,
  units,
}: {
  board: BezierBoard;
  store: StoreApi<FitBoardState>;
  selectedFin: number | null;
  units: LengthUnit;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const baseBox = useMemo(() => defaultProfileBox(board), [board.bottom, board.deck]);
  const [vb, setVb] = useState<ViewBox>(baseBox);
  const [svgPx, setSvgPx] = useState<{ w: number; h: number }>({ w: 960, h: 540 });
  const [draggingFin, setDraggingFin] = useState<number | null>(null);
  const panRef = useRef<{ startX: number; startY: number; vb: ViewBox; moved: boolean } | null>(
    null,
  );

  useEffect(() => {
    setVb(baseBox);
  }, [baseBox]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSvgPx({ w: r.width, h: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { bottomPath, deckPath } = useMemo(() => {
    const bot: Vec2[] = [];
    const dk: Vec2[] = [];
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      bot.push(pointByTT(board.bottom, t));
      dk.push(pointByTT(board.deck, t));
    }
    return { bottomPath: sampleCurve(bot), deckPath: sampleCurve(dk) };
  }, [board.bottom, board.deck]);

  const resolvedFins = useMemo(() => resolveFins(board), [board]);
  const finSilhouettes = useMemo(
    () =>
      resolvedFins.map((fin) => {
        const mesh = boardFinMesh(board, fin);
        return finSideSilhouette(mesh.positions);
      }),
    [board, resolvedFins],
  );

  // Project each cavity's deepest box depth upward from its local bottom Z into the foam.
  const cavityBoxes = useMemo(() => {
    return finCavities(board).map((c) => {
      const deepest = c.steps.reduce((m, s) => (s.depth > m.depth ? s : m));
      let minAlong = Infinity;
      let maxAlong = -Infinity;
      for (const p of deepest.outline) {
        minAlong = Math.min(minAlong, p.x);
        maxAlong = Math.max(maxAlong, p.x);
      }
      const xAft = c.origin.x + c.along.x * minAlong;
      const xFore = c.origin.x + c.along.x * maxAlong;
      const zBot = c.origin.z;
      const zTop = zBot + deepest.depth;
      const localDeck = deckZAt(board, c.origin.x, Math.abs(c.origin.y));
      const skinLeft = Number.isFinite(localDeck) ? localDeck - zTop : Infinity;
      return {
        fin: c.fin,
        xAft,
        xFore,
        zBot,
        zTop,
        tooShallow: skinLeft < 0.3,
        skinLeft,
      };
    });
  }, [board]);

  const clientToBoardXZ = (clientX: number, clientY: number): Vec2 | null => {
    const el = svgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
    const drawW = vb.width * scale;
    const drawH = vb.height * scale;
    const offsetX = rect.left + (rect.width - drawW) / 2;
    const offsetY = rect.top + (rect.height - drawH) / 2;
    return vec2(vb.minX + (clientX - offsetX) / scale, -(vb.minY + (clientY - offsetY) / scale));
  };

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const p = clientToBoardXZ(e.clientX, e.clientY);
    if (!p) return;
    const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    setVb((cur) => {
      const nextW = Math.max(15, Math.min(baseBox.width * 3, cur.width * factor));
      const nextH = (nextW / cur.width) * cur.height;
      const rx = (p.x - cur.minX) / cur.width;
      const ry = (-p.y - cur.minY) / cur.height;
      return {
        minX: p.x - rx * nextW,
        minY: -p.y - ry * nextH,
        width: nextW,
        height: nextH,
      };
    });
  };

  const onBackgroundDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    panRef.current = { startX: e.clientX, startY: e.clientY, vb, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingFin !== null) {
      const pt = clientToBoardXZ(e.clientX, e.clientY);
      if (pt) {
        const len = getLength(board);
        const x = Math.max(0.5, Math.min(len - 0.5, pt.x));
        store.getState().updateFin(draggingFin, { trailingFromTail: x }, true);
      }
      return;
    }
    const pan = panRef.current;
    const el = svgRef.current;
    if (!pan || !el) return;
    if (Math.hypot(e.clientX - pan.startX, e.clientY - pan.startY) > 3) pan.moved = true;
    const rect = el.getBoundingClientRect();
    const scale = Math.min(rect.width / pan.vb.width, rect.height / pan.vb.height);
    if (scale <= 0) return;
    setVb({
      ...pan.vb,
      minX: pan.vb.minX - (e.clientX - pan.startX) / scale,
      minY: pan.vb.minY - (e.clientY - pan.startY) / scale,
    });
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingFin !== null) {
      store.getState().endDrag('Move fin');
      setDraggingFin(null);
    } else if (panRef.current && !panRef.current.moved) {
      store.getState().selectFin(null);
    }
    panRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startFinDrag = (index: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    store.getState().selectFin(index);
    store.getState().beginDrag();
    setDraggingFin(index);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const pxPerUnit = Math.max(1e-4, Math.min(svgPx.w / vb.width, svgPx.h / vb.height));
  const unitPerPx = 1 / pxPerUnit;
  const selFin = selectedFin !== null ? resolvedFins[selectedFin] : null;

  return (
    <div className="relative h-full w-full select-none overflow-hidden bg-[#07101C]">
      <svg
        ref={svgRef}
        viewBox={`${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={onWheel}
        onPointerDown={onBackgroundDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`h-full w-full ${draggingFin !== null ? 'cursor-ew-resize' : 'cursor-grab'}`}
        role="img"
        aria-label="Board side profile with fin blades and box depths"
      >
        {/* Reference baseline z = 0 */}
        <line
          x1={-5}
          y1={0}
          x2={getLength(board) + 5}
          y2={0}
          stroke="#475569"
          strokeOpacity={0.35}
          strokeWidth={1}
          strokeDasharray="6 6"
          vectorEffect="non-scaling-stroke"
        />

        {/* Deck & Bottom rocker splines */}
        <path
          d={deckPath}
          fill="none"
          stroke="#22D3EE"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={bottomPath}
          fill="none"
          stroke="#22D3EE"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />

        {/* Fin box cavity depth projections inside the foam */}
        {cavityBoxes.map((b, i) => {
          const isSel = selectedFin === b.fin;
          const x = Math.min(b.xAft, b.xFore);
          const w = Math.abs(b.xFore - b.xAft);
          const y = -b.zTop;
          const h = b.zTop - b.zBot;
          const stroke = b.tooShallow ? '#EF4444' : isSel ? '#F59E0B' : '#A78BFA';
          const fill = b.tooShallow
            ? 'rgba(239, 68, 68, 0.3)'
            : isSel
              ? 'rgba(245, 158, 11, 0.2)'
              : 'rgba(167, 139, 250, 0.14)';
          return (
            <rect
              key={`cbox-${i}`}
              x={x}
              y={y}
              width={w}
              height={h}
              fill={fill}
              stroke={stroke}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
              className="cursor-ew-resize"
              onPointerDown={startFinDrag(b.fin)}
            />
          );
        })}

        {/* Fin blade side silhouettes */}
        {finSilhouettes.map((poly, i) => {
          const isSel = selectedFin === i;
          return (
            <path
              key={`fblade-${i}`}
              d={`${sampleCurve(poly)} Z`}
              fill={isSel ? 'rgba(245, 158, 11, 0.26)' : 'rgba(34, 211, 238, 0.16)'}
              stroke={isSel ? '#F59E0B' : '#22D3EE'}
              strokeWidth={isSel ? 1.5 : 1.2}
              vectorEffect="non-scaling-stroke"
              className="cursor-ew-resize"
              onPointerDown={startFinDrag(i)}
            />
          );
        })}

        {/* Selected fin tail-distance label */}
        {selFin && (
          <g pointerEvents="none">
            <circle
              cx={selFin.dot.x}
              cy={-selFin.surfaceZ}
              r={unitPerPx * 4}
              fill="#F59E0B"
              stroke="#07101C"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={selFin.dot.x}
              y={-selFin.surfaceZ + unitPerPx * 20}
              fill={CANVAS_LABEL}
              fontSize={unitPerPx * 12}
              fontWeight={400}
              textAnchor="middle"
              fontFamily={CANVAS_FONT}
            >
              {fmtLen(selFin.spec.trailingFromTail, units)} from tail
            </text>
          </g>
        )}
      </svg>

      <div className="pointer-events-none absolute bottom-2 left-3 flex items-center gap-3 text-xs text-muted-foreground">
        <button
          type="button"
          onClick={() => setVb(baseBox)}
          className="pointer-events-auto rounded border border-border bg-card/85 px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
        >
          Fit view
        </button>
        <span>Click/drag a fin fore-aft · Box cavities show depth toward deck (red &lt; 3 mm)</span>
      </div>
    </div>
  );
}
