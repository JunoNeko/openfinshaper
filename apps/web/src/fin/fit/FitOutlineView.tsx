// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Read-only 2D Outline view for Fit Fins (bottom/plan view).
 *
 * Shows the board outline (mirrored port & starboard, swallow tails included), stringer,
 * bottom channels, fin box/plug footprints, trailing-edge fin dots, and rail-offset guides.
 * Board geometry is strictly read-only; dragging a fin dot repositions that fin (mirrored
 * when `Symmetrical` is checked).
 */
import {
  boardChannels,
  finCavities,
  getLength,
  getMaxWidth,
  mirrorFinIndex,
  planOutline,
  resolveFins,
  sampleOutline,
  splineSpan,
  swallowDeckLine,
  valueAt,
  vec2,
  widthBoundsAt,
  type BezierBoard,
  type Vec2,
} from '@openshaper/kernel';
import type { FitBoardState } from '@openshaper/store';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { fmtLen, type LengthUnit } from '../../format';

interface ViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

const ptsToPath = (pts: readonly Vec2[], close = false): string => {
  if (pts.length === 0) return '';
  let d = `M ${pts[0]!.x.toFixed(3)} ${pts[0]!.y.toFixed(3)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i]!.x.toFixed(3)} ${pts[i]!.y.toFixed(3)}`;
  }
  return close ? `${d} Z` : d;
};

const defaultViewBox = (board: BezierBoard): ViewBox => {
  const len = Math.max(10, getLength(board));
  const halfW = Math.max(10, getMaxWidth(board) / 2);
  const padX = len * 0.08;
  const padY = halfW * 0.35;
  return {
    minX: -padX,
    minY: -(halfW + padY),
    width: len + 2 * padX,
    height: 2 * (halfW + padY),
  };
};

const CANVAS_FONT = "'Instrument Sans Variable', 'Instrument Sans', system-ui, sans-serif";
const CANVAS_LABEL = '#8A9BB3';

export function FitOutlineView({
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
  const baseBox = useMemo(() => defaultViewBox(board), [board.outline]);
  const [vb, setVb] = useState<ViewBox>(baseBox);
  const [svgPx, setSvgPx] = useState<{ w: number; h: number }>({ w: 960, h: 540 });
  const [draggingFin, setDraggingFin] = useState<number | null>(null);
  const lockedBoxes = useSyncExternalStore(store.subscribe, () => store.getState().lockedBoxes);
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

  const len = getLength(board);
  const halfPts = useMemo(() => sampleOutline(board.outline, 240), [board.outline]);
  const topOutlinePath = useMemo(() => ptsToPath(halfPts), [halfPts]);
  const botOutlinePath = useMemo(() => ptsToPath(halfPts.map((p) => vec2(p.x, -p.y))), [halfPts]);

  // Swallow deck line (dashed, when a swallow tail is present).
  const swallowDeckPts = useMemo(() => {
    if (!board.swallow) return null;
    const pts = swallowDeckLine(board, 40);
    return pts.length >= 2 ? pts : null;
  }, [board]);

  // Bottom channels drawn as subtle green wall lines (port & starboard).
  const channelPaths = useMemo(() => {
    const list = boardChannels(board);
    const out: string[] = [];
    for (const ch of list) {
      const [x0, x1] = splineSpan(ch.depth);
      const sampleWall = (s: typeof ch.outer, sign: 1 | -1) => {
        const pts: Vec2[] = [];
        for (let i = 0; i <= 40; i++) {
          const x = x0 + ((x1 - x0) * i) / 40;
          const y = valueAt(s, x);
          if (Number.isFinite(y)) pts.push(vec2(x, sign * y));
        }
        return ptsToPath(pts);
      };
      out.push(sampleWall(ch.outer, 1), sampleWall(ch.outer, -1));
      if (ch.inner) out.push(sampleWall(ch.inner, 1), sampleWall(ch.inner, -1));
    }
    return out;
  }, [board]);

  const resolvedFins = useMemo(() => resolveFins(board), [board]);
  const cavities = useMemo(() => finCavities(board), [board]);

  const clientToBoard = (clientX: number, clientY: number): Vec2 | null => {
    const el = svgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    // Account for preserveAspectRatio="xMidYMid meet"
    const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
    const drawW = vb.width * scale;
    const drawH = vb.height * scale;
    const offsetX = rect.left + (rect.width - drawW) / 2;
    const offsetY = rect.top + (rect.height - drawH) / 2;
    const x = vb.minX + (clientX - offsetX) / scale;
    const y = vb.minY + (clientY - offsetY) / scale;
    return vec2(x, y);
  };

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const p = clientToBoard(e.clientX, e.clientY);
    if (!p) return;
    const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    setVb((cur) => {
      const nextW = Math.max(15, Math.min(baseBox.width * 3, cur.width * factor));
      const nextH = (nextW / cur.width) * cur.height;
      const rx = (p.x - cur.minX) / cur.width;
      const ry = (p.y - cur.minY) / cur.height;
      return {
        minX: p.x - rx * nextW,
        minY: p.y - ry * nextH,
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
      const pt = clientToBoard(e.clientX, e.clientY);
      if (pt) store.getState().moveFinToPlanPoint(draggingFin, pt, true);
      return;
    }
    const pan = panRef.current;
    const el = svgRef.current;
    if (!pan || !el) return;
    if (Math.hypot(e.clientX - pan.startX, e.clientY - pan.startY) > 3) pan.moved = true;
    const rect = el.getBoundingClientRect();
    const scale = Math.min(rect.width / pan.vb.width, rect.height / pan.vb.height);
    if (scale <= 0) return;
    const dx = (e.clientX - pan.startX) / scale;
    const dy = (e.clientY - pan.startY) / scale;
    setVb({
      ...pan.vb,
      minX: pan.vb.minX - dx,
      minY: pan.vb.minY - dy,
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
    const { lockedBoxes: locked, board: curBoard } = store.getState();
    const mirror = curBoard?.fins.symmetrical ? mirrorFinIndex(curBoard.fins.fins, index) : null;
    if (locked[index] || (mirror !== null && locked[mirror])) return;
    store.getState().beginDrag();
    setDraggingFin(index);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  // Convert exact CSS pixels to SVG world units so dots & labels match OFS 12px cleanly.
  const pxPerUnit = Math.max(1e-4, Math.min(svgPx.w / vb.width, svgPx.h / vb.height));
  const unitPerPx = 1 / pxPerUnit;
  const selFin = selectedFin !== null ? resolvedFins[selectedFin] : null;
  const selRailY = selFin
    ? selFin.side === 0
      ? 0
      : selFin.side * widthBoundsAt(board, selFin.dot.x).yOut
    : null;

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
        className={`h-full w-full ${draggingFin !== null ? 'cursor-grabbing' : 'cursor-grab'}`}
        role="img"
        aria-label="Board outline with fin placements"
      >
        {/* Stringer line */}
        <line
          x1={0}
          y1={0}
          x2={len}
          y2={0}
          stroke="#22C55E"
          strokeOpacity={0.4}
          strokeWidth={1}
          strokeDasharray="8 6"
          vectorEffect="non-scaling-stroke"
        />

        {/* Bottom channel walls */}
        {channelPaths.map((d, i) => (
          <path
            key={`ch-${i}`}
            d={d}
            fill="none"
            stroke="#22C55E"
            strokeOpacity={0.6}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}

        {/* Swallow tail deck bevel line */}
        {swallowDeckPts && (
          <>
            <path
              d={ptsToPath(swallowDeckPts)}
              fill="none"
              stroke="#38BDF8"
              strokeOpacity={0.45}
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={ptsToPath(swallowDeckPts.map((p) => vec2(p.x, -p.y)))}
              fill="none"
              stroke="#38BDF8"
              strokeOpacity={0.45}
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}

        {/* Board outline (mirrored port & starboard, read-only) */}
        <path
          d={topOutlinePath}
          fill="none"
          stroke="#22D3EE"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={botOutlinePath}
          fill="none"
          stroke="#22D3EE"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />

        {/* Fin box/plug footprints */}
        {cavities.map((c, idx) => {
          const isSel = selectedFin === c.fin;
          return (
            <g key={`cav-${idx}`}>
              {c.steps.map((step, si) => {
                const outline = planOutline(c, step);
                return (
                  <path
                    key={`step-${si}`}
                    d={ptsToPath(outline, true)}
                    fill={isSel ? 'rgba(245, 158, 11, 0.16)' : 'rgba(167, 139, 250, 0.08)'}
                    stroke={isSel ? '#F59E0B' : '#A78BFA'}
                    strokeOpacity={isSel ? 0.95 : 0.65}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    className="cursor-pointer"
                    onPointerDown={startFinDrag(c.fin)}
                  />
                );
              })}
            </g>
          );
        })}

        {/* Fin base lines & draggable trailing-edge fin dots */}
        {resolvedFins.map((fin, i) => {
          const isSel = selectedFin === i;
          const isLocked = Boolean(lockedBoxes[i]);
          return (
            <g key={`fin-${i}`}>
              <line
                x1={fin.baseLine.aft.x}
                y1={fin.baseLine.aft.y}
                x2={fin.baseLine.fore.x}
                y2={fin.baseLine.fore.y}
                stroke={isSel ? '#F59E0B' : '#A78BFA'}
                strokeWidth={isSel ? 2.5 : 2}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className={isLocked ? 'cursor-pointer' : 'cursor-grab'}
                onPointerDown={startFinDrag(i)}
              />
              {/* Rail-offset dotted guide */}
              {fin.side !== 0 && (
                <line
                  x1={fin.dot.x}
                  y1={fin.dot.y}
                  x2={fin.dot.x}
                  y2={fin.side * widthBoundsAt(board, fin.dot.x).yOut}
                  stroke={isSel ? '#F59E0B' : '#8A9BB3'}
                  strokeOpacity={isSel ? 0.8 : 0.35}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {/* Draggable trailing-edge fin dot */}
              <circle
                cx={fin.dot.x}
                cy={fin.dot.y}
                r={unitPerPx * (isSel ? 4.5 : 3.5)}
                fill={isSel ? '#F59E0B' : '#22D3EE'}
                stroke="#07101C"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                className={isLocked ? 'cursor-pointer' : 'cursor-grab'}
                onPointerDown={startFinDrag(i)}
              />
            </g>
          );
        })}

        {/* Live measurement callout lines for the selected fin */}
        {selFin && (
          <g pointerEvents="none">
            <line
              x1={0}
              y1={selFin.dot.y}
              x2={selFin.dot.x}
              y2={selFin.dot.y}
              stroke="#8A9BB3"
              strokeOpacity={0.55}
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={selFin.dot.x / 2}
              y={selFin.dot.y - unitPerPx * 8}
              fill={CANVAS_LABEL}
              fontSize={unitPerPx * 12}
              fontWeight={400}
              textAnchor="middle"
              fontFamily={CANVAS_FONT}
            >
              {fmtLen(selFin.spec.trailingFromTail, units)}
            </text>
            {selFin.side !== 0 && selRailY !== null && (
              <text
                x={selFin.dot.x + unitPerPx * 8}
                y={(selFin.dot.y + selRailY) / 2 + unitPerPx * 4}
                fill={CANVAS_LABEL}
                fontSize={unitPerPx * 12}
                fontWeight={400}
                fontFamily={CANVAS_FONT}
              >
                {fmtLen(selFin.spec.insetFromRail, units)}
              </text>
            )}
          </g>
        )}
      </svg>

      {/* Bottom-left reset zoom & quick hint */}
      <div className="pointer-events-none absolute bottom-2 left-3 flex items-center gap-3 text-xs text-muted-foreground">
        <button
          type="button"
          onClick={() => setVb(baseBox)}
          className="pointer-events-auto rounded border border-border bg-card/85 px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
        >
          Fit view
        </button>
        <span>Drag a fin dot to move · Scroll to zoom · Drag blank space to pan</span>
      </div>
    </div>
  );
}
