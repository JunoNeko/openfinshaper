// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Printable shaper Fin Position Diagrams for OpenFinShaper's "Fit Fins" tool.
 *
 * Produces two print-ready, pure-SVG outputs (no DOM dependency):
 *
 * 1. **Workshop Spec Sheet (`buildFinPlacementDiagramSvg`, A4 landscape):**
 *    - Tail-section plan drawing with board outline, swallow tail, bottom channels,
 *      fin box/plug router outlines, fin dots, and toe-in sight-lines.
 *    - Dual shaper marking dimensions:
 *        • Rail-referenced (Surfboard Studio Fin Marker style): tail X, rear & front
 *          inset from rail, toe-in angle, and stringer convergence point.
 *        • Stringer-referenced (Gearbox U-Square style): tail X, rear & front Y from
 *          stringer, and across-stringer dot-to-dot span.
 *    - Full placement & deck-clearance table with hardware callouts and `< 3 mm` alerts.
 *
 * 2. **True 1:1 Physical Tail Template (`buildFinTailTemplate1to1Svg`):**
 *    - `width="<W>mm" height="<H>mm"` at exact 1:1 physical millimetres (`1 unit = 1 mm`).
 *    - Outline, channels, stringer registration ticks, exact router box/plug footprints,
 *      fin dot crosshairs, and a 100 mm / 4" calibration check bar.
 */
import {
  boardChannels,
  bottomZAt,
  CANARD_BOX_LABELS,
  cavityProblems,
  deckZAt,
  FIN_SETUP_LABELS,
  FIN_SYSTEM_LABELS,
  finCavities,
  finGroups,
  finLabel,
  getLength,
  getMaxWidth,
  getThickness,
  getVolume,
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
  type FinCavity,
  type FinGroup,
  type ResolvedFin,
  type Vec2,
} from '@openshaper/kernel';

export type DiagramUnitKey = 'mm' | 'cm' | 'in' | 'ftin';

export interface FinDiagramOptions {
  /** Board title shown in header (e.g. filename or model name). */
  readonly boardName?: string;
  /** Display unit system (default `'mm'`). */
  readonly unit?: DiagramUnitKey;
  /** Optional ISO date string (defaults to today's YYYY-MM-DD). */
  readonly dateLabel?: string;
}

export interface FinMarkingRow {
  readonly index: number;
  readonly code: string;
  readonly role: FinGroup | 'side';
  readonly side: -1 | 0 | 1;
  readonly finName: string;
  readonly hardware: string;
  /** Rear fin dot distance from tail along stringer (cm). */
  readonly tailXCm: number;
  /** Front leading-edge root distance from tail along stringer (cm). */
  readonly foreXCm: number;
  /** Rear fin dot inset from outer rail (cm); null for centre fins. */
  readonly rearFromRailCm: number | null;
  /** Front leading-edge inset from outer rail (cm); null for centre fins. */
  readonly frontFromRailCm: number | null;
  /** Rear fin dot perpendicular distance from stringer (cm). */
  readonly rearFromStringerCm: number;
  /** Front leading-edge perpendicular distance from stringer (cm). */
  readonly frontFromStringerCm: number;
  /** Toe-in angle (degrees). */
  readonly toeDeg: number;
  /** Where the fin's sight-line crosses the stringer, measured from tail (cm); null if parallel/centre. */
  readonly convergenceFromTailCm: number | null;
  /** Across-stringer distance between symmetrical pair fin dots (cm); null if unpaired. */
  readonly pairSpanCm: number | null;
  /** Total fin cant (degrees). */
  readonly cantDeg: number;
  /** Minimum remaining foam above the deepest box cavity floor (cm); null if glass-on/no cavity. */
  readonly deckClearanceCm: number | null;
  readonly clearanceWarn: boolean;
}

const INCH_CM = 2.54;

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Format a length in cm as crisp fractional inches (nearest 1/16") for shaper callouts. */
const fmtFracInches = (cm: number): string => {
  const neg = cm < 0 ? '-' : '';
  const absIn = Math.abs(cm) / INCH_CM;
  const sixteenths = Math.round(absIn * 16);
  const whole = Math.floor(sixteenths / 16);
  const rem = sixteenths % 16;
  if (rem === 0) return `${neg}${whole}"`;
  const g = gcd(rem, 16);
  const frac = `${rem / g}/${16 / g}"`;
  return whole > 0 ? `${neg}${whole} ${frac}` : `${neg}${frac}`;
};

/** Format a length in cm according to `unit`. */
export const formatDiagramLength = (cm: number, unit: DiagramUnitKey): string => {
  if (!Number.isFinite(cm)) return '—';
  switch (unit) {
    case 'mm':
      return `${(cm * 10).toFixed(1)} mm`;
    case 'cm':
      return `${cm.toFixed(2)} cm`;
    case 'in':
      return `${(cm / INCH_CM).toFixed(2)}"`;
    case 'ftin':
      return fmtFracInches(cm);
  }
};

/** Format board overall length (`ft'in"` for `ftin`, otherwise standard length). */
const formatBoardLength = (cm: number, unit: DiagramUnitKey): string => {
  if (unit !== 'ftin') return formatDiagramLength(cm, unit);
  const totalIn = cm / INCH_CM;
  const ft = Math.floor(totalIn / 12);
  const remIn = totalIn - ft * 12;
  const whole = Math.floor(remIn);
  const sixteenths = Math.round((remIn - whole) * 16);
  if (sixteenths === 16) return `${ft}'${whole + 1}"`;
  if (sixteenths === 0) return `${ft}'${whole}"`;
  const g = gcd(sixteenths, 16);
  return `${ft}'${whole} ${sixteenths / g}/${16 / g}"`;
};

const sidePrefix = (side: -1 | 0 | 1): string => (side < 0 ? 'P' : side > 0 ? 'S' : 'C');

const hardwareName = (b: BezierBoard, cav: FinCavity | undefined, role: FinGroup): string => {
  if (cav) return cav.kind;
  if (b.fins.system === 'glass-on') return 'Glass-on';
  if (role === 'canard') return CANARD_BOX_LABELS[b.fins.canardBox ?? 'fcs-single'];
  return FIN_SYSTEM_LABELS[b.fins.system];
};

const minDeckClearanceCm = (b: BezierBoard, cav: FinCavity | undefined): number | null => {
  if (!cav) return null;
  const deepest = cav.steps.reduce((m, s) => (s.depth > m.depth ? s : m));
  let left = Infinity;
  for (const p of [vec2(cav.origin.x, cav.origin.y), ...planOutline(cav, deepest)]) {
    const t = deckZAt(b, p.x, Math.abs(p.y)) - bottomZAt(b, p.x, Math.abs(p.y));
    if (Number.isFinite(t)) left = Math.min(left, t - deepest.depth);
  }
  return Number.isFinite(left) ? left : null;
};

/** Compute full shaper marking data (rail-referenced & stringer-referenced) for every fin. */
export const computeFinMarkings = (b: BezierBoard): FinMarkingRow[] => {
  const resolved = resolveFins(b);
  const groups = finGroups(b.fins.setup);
  const cavByFin = new Map<number, FinCavity>();
  for (const c of finCavities(b)) cavByFin.set(c.fin, c);

  return resolved.map((fin: ResolvedFin, i: number): FinMarkingRow => {
    const role = groups[i] ?? 'side';
    const cav = cavByFin.get(i);
    const rearX = fin.dot.x;
    const foreX = fin.baseLine.fore.x;
    const rearY = Math.abs(fin.dot.y);
    const foreY = Math.abs(fin.baseLine.fore.y);

    const rearOuter = widthBoundsAt(b, rearX).yOut;
    const foreOuter = widthBoundsAt(b, foreX).yOut;
    const rearFromRailCm = fin.side === 0 ? null : Math.max(0, rearOuter - rearY);
    const frontFromRailCm = fin.side === 0 ? null : Math.max(0, foreOuter - foreY);

    let convergenceFromTailCm: number | null = null;
    if (fin.side !== 0) {
      const dx = foreX - rearX;
      const dy = rearY - foreY; // positive when toed in toward stringer
      if (dy > 1e-4 && dx > 1e-4) {
        convergenceFromTailCm = rearX + (rearY * dx) / dy;
      }
    }

    const partner = mirrorFinIndex(b.fins.fins, i);
    const partnerDot = partner !== null ? resolved[partner]?.dot : undefined;
    const pairSpanCm = partnerDot
      ? Math.hypot(fin.dot.x - partnerDot.x, fin.dot.y - partnerDot.y)
      : null;

    const deckClearanceCm = minDeckClearanceCm(b, cav);

    return {
      index: i,
      code: `${sidePrefix(fin.side)}${i + 1}`,
      role,
      side: fin.side,
      finName: finLabel(fin.spec),
      hardware: hardwareName(b, cav, role),
      tailXCm: rearX,
      foreXCm: foreX,
      rearFromRailCm,
      frontFromRailCm,
      rearFromStringerCm: rearY,
      frontFromStringerCm: foreY,
      toeDeg: fin.spec.toe,
      convergenceFromTailCm,
      pairSpanCm,
      cantDeg: fin.cant,
      deckClearanceCm,
      clearanceWarn: deckClearanceCm !== null && deckClearanceCm < 0.3,
    };
  });
};

const ptsToSvgPath = (pts: readonly Vec2[], close = false): string => {
  if (pts.length === 0) return '';
  let d = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i]!.x.toFixed(2)} ${pts[i]!.y.toFixed(2)}`;
  }
  return close ? `${d} Z` : d;
};

// ---------------------------------------------------------------------------
// 1. A4 Landscape Workshop Spec Sheet SVG
// ---------------------------------------------------------------------------

/**
 * Generate a crisp print-ready A4 Landscape (`297mm × 210mm`) Fin Position Diagram SVG
 * with both rail-referenced (Surfboard Studio Fin Marker) and stringer-referenced
 * (Gearbox U-Square) marking callouts plus a complete shaper placement table.
 */
export const buildFinPlacementDiagramSvg = (
  b: BezierBoard,
  opts: FinDiagramOptions = {},
): string => {
  const unit: DiagramUnitKey = opts.unit ?? 'mm';
  const boardName = opts.boardName?.trim() || 'Surfboard';
  const dateLabel = opts.dateLabel ?? new Date().toISOString().slice(0, 10);

  const len = getLength(b);
  const maxW = getMaxWidth(b);
  const thick = getThickness(b);
  const volL = getVolume(b) / 1000;
  const resolved = resolveFins(b);
  const cavities = finCavities(b);
  const problems = cavityProblems(b, cavities);
  const rows = computeFinMarkings(b);

  // Page geometry: A4 landscape at 96 dpi equivalent (297mm × 210mm -> 1122 × 794)
  const W = 1122;
  const H = 794;

  // Tail plan viewport on the left side of the sheet
  const planBox = { x: 34, y: 108, w: 620, h: 636 };

  // Frame the tail section generously so every fin + box + tail notch is large and legible
  const maxFinX = resolved.reduce(
    (m, f) => Math.max(m, f.baseLine.fore.x + 8, f.dot.x + 18),
    Math.min(len, 55),
  );
  const tailWindowLen = Math.min(len, Math.max(52, maxFinX + 12));
  // Max half-width inside the tail window
  const outlineHalf = sampleOutline(b.outline, 240);
  const tailHalfPts = outlineHalf.filter((p) => p.x <= tailWindowLen + 1);
  let tailHalfW = 15;
  for (const p of tailHalfPts) tailHalfW = Math.max(tailHalfW, Math.abs(p.y));
  if (tailHalfW < 15) tailHalfW = maxW / 2;

  const padLeft = 46;
  const padRight = 32;
  const padTop = 36;
  const padBottom = 64;
  const scale = Math.min(
    (planBox.w - padLeft - padRight) / Math.max(20, tailWindowLen),
    (planBox.h - padTop - padBottom) / Math.max(20, tailHalfW * 2),
  );
  const originX = planBox.x + padLeft;
  const originY = planBox.y + padTop + (planBox.h - padTop - padBottom) / 2;
  // Map board (x, y) in cm to SVG pixels (+x right, +y up on screen for starboard/port clarity)
  const toSvg = (p: Vec2): Vec2 => vec2(originX + p.x * scale, originY - p.y * scale);

  const elements: string[] = [];

  // Background + outer border
  elements.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  elements.push(
    `<rect x="18" y="18" width="${W - 36}" height="${H - 36}" fill="none" stroke="#CBD5E1" stroke-width="1"/>`,
  );

  // Header block
  const setupLabel = FIN_SETUP_LABELS[b.fins.setup];
  const systemLabel =
    b.fins.setup === 'none'
      ? 'No fins'
      : b.fins.setup === 'twinzer'
        ? `${FIN_SYSTEM_LABELS[b.fins.system]} twins / ${CANARD_BOX_LABELS[b.fins.canardBox ?? 'fcs-single']}`
        : FIN_SYSTEM_LABELS[b.fins.system];
  const dimsText = `${formatBoardLength(len, unit)} × ${formatDiagramLength(maxW, unit)} × ${formatDiagramLength(thick, unit)}  ·  ${volL.toFixed(1)} L`;

  elements.push(
    `<text x="34" y="48" font-size="18" font-weight="700" fill="#0F172A">FIN POSITION DIAGRAM — ${esc(boardName)}</text>`,
  );
  elements.push(
    `<text x="34" y="69" font-size="12" fill="#334155">${esc(dimsText)}   |   Setup: ${esc(setupLabel)} (${esc(systemLabel)})</text>`,
  );
  elements.push(
    `<text x="${W - 34}" y="46" font-size="11" fill="#475569" text-anchor="end">OpenFinShaper · Units: ${esc(unit)}</text>`,
  );
  elements.push(
    `<text x="${W - 34}" y="66" font-size="11" fill="#64748B" text-anchor="end">${esc(dateLabel)}</text>`,
  );
  elements.push(
    `<line x1="34" y1="84" x2="${W - 34}" y2="84" stroke="#0F172A" stroke-width="1.5"/>`,
  );

  // Plan drawing frame
  elements.push(
    `<rect x="${planBox.x}" y="${planBox.y}" width="${planBox.w}" height="${planBox.h}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" rx="4"/>`,
  );
  elements.push(
    `<text x="${planBox.x + 12}" y="${planBox.y + 20}" font-size="11" font-weight="600" fill="#334155">TAIL PLAN VIEW (BOTTOM UP — VIEWED FROM BOTTOM, TAIL ON LEFT)</text>`,
  );

  // Clip path for cropped board geometry inside the tail window
  const clipXMax = originX + tailWindowLen * scale;
  elements.push(
    `<defs><clipPath id="tail-clip"><rect x="${planBox.x + 4}" y="${planBox.y + 24}" width="${clipXMax - planBox.x - 4}" height="${planBox.h - 28}"/></clipPath></defs>`,
  );

  const planGeom: string[] = [];

  // Tail reference line x = 0
  planGeom.push(
    `<line x1="${originX.toFixed(2)}" y1="${(originY - tailHalfW * scale - 16).toFixed(2)}" x2="${originX.toFixed(2)}" y2="${(originY + tailHalfW * scale + 28).toFixed(2)}" stroke="#94A3B8" stroke-width="1" stroke-dasharray="4 3"/>`,
  );
  planGeom.push(
    `<text x="${(originX - 4).toFixed(2)}" y="${(originY - tailHalfW * scale - 4).toFixed(2)}" font-size="9.5" fill="#64748B" text-anchor="end">TAIL (0)</text>`,
  );

  // Stringer line
  planGeom.push(
    `<line x1="${originX.toFixed(2)}" y1="${originY.toFixed(2)}" x2="${clipXMax.toFixed(2)}" y2="${originY.toFixed(2)}" stroke="#64748B" stroke-width="1" stroke-dasharray="10 4 2 4"/>`,
  );

  // Bottom channels
  for (const ch of boardChannels(b)) {
    const [x0, x1] = splineSpan(ch.depth);
    const sampleWall = (s: typeof ch.outer, sign: 1 | -1) => {
      const pts: Vec2[] = [];
      for (let i = 0; i <= 40; i++) {
        const x = x0 + ((x1 - x0) * i) / 40;
        const y = valueAt(s, x);
        if (Number.isFinite(y)) pts.push(toSvg(vec2(x, sign * y)));
      }
      return pts;
    };
    for (const sign of [1, -1] as const) {
      planGeom.push(
        `<path d="${ptsToSvgPath(sampleWall(ch.outer, sign))}" fill="none" stroke="#94A3B8" stroke-width="1"/>`,
      );
      if (ch.inner) {
        planGeom.push(
          `<path d="${ptsToSvgPath(sampleWall(ch.inner, sign))}" fill="none" stroke="#94A3B8" stroke-width="1"/>`,
        );
      }
    }
  }

  // Swallow deck line (dashed)
  if (b.swallow) {
    const swPts = swallowDeckLine(b, 40);
    if (swPts.length >= 2) {
      planGeom.push(
        `<path d="${ptsToSvgPath(swPts.map(toSvg))}" fill="none" stroke="#64748B" stroke-width="0.9" stroke-dasharray="4 3"/>`,
      );
      planGeom.push(
        `<path d="${ptsToSvgPath(swPts.map((p) => toSvg(vec2(p.x, -p.y))))}" fill="none" stroke="#64748B" stroke-width="0.9" stroke-dasharray="4 3"/>`,
      );
    }
  }

  // Board outline (mirrored +Y and -Y)
  const topSvg = outlineHalf.map(toSvg);
  const botSvg = outlineHalf.map((p) => toSvg(vec2(p.x, -p.y)));
  planGeom.push(`<path d="${ptsToSvgPath(topSvg)}" fill="none" stroke="#0F172A" stroke-width="1.8"/>`);
  planGeom.push(`<path d="${ptsToSvgPath(botSvg)}" fill="none" stroke="#0F172A" stroke-width="1.8"/>`);

  // Fin box/plug router footprints
  for (const c of cavities) {
    for (let si = 0; si < c.steps.length; si++) {
      const outline = planOutline(c, c.steps[si]!).map(toSvg);
      planGeom.push(
        `<path d="${ptsToSvgPath(outline, true)}" fill="${si === 0 ? 'rgba(37, 99, 235, 0.08)' : 'rgba(37, 99, 235, 0.14)'}" stroke="#1D4ED8" stroke-width="${si === 0 ? '1.1' : '0.8'}"/>`,
      );
    }
  }

  // Fin base lines, toe sight-lines, dots, and labels
  resolved.forEach((fin, i) => {
    const row = rows[i]!;
    const aft = toSvg(fin.baseLine.aft);
    const fore = toSvg(fin.baseLine.fore);
    const dot = toSvg(fin.dot);

    // Subtle toe sight-line extension toward nose/stringer
    const dx = fin.baseLine.fore.x - fin.baseLine.aft.x;
    const dy = fin.baseLine.fore.y - fin.baseLine.aft.y;
    const mag = Math.hypot(dx, dy) || 1;
    const ext = toSvg(vec2(fin.baseLine.fore.x + (dx / mag) * 14, fin.baseLine.fore.y + (dy / mag) * 14));
    planGeom.push(
      `<line x1="${fore.x.toFixed(2)}" y1="${fore.y.toFixed(2)}" x2="${ext.x.toFixed(2)}" y2="${ext.y.toFixed(2)}" stroke="#94A3B8" stroke-width="0.8" stroke-dasharray="3 3"/>`,
    );

    // Base line
    planGeom.push(
      `<line x1="${aft.x.toFixed(2)}" y1="${aft.y.toFixed(2)}" x2="${fore.x.toFixed(2)}" y2="${fore.y.toFixed(2)}" stroke="#0F172A" stroke-width="2.4" stroke-linecap="round"/>`,
    );

    // Fin dot (trailing edge root)
    planGeom.push(
      `<circle cx="${dot.x.toFixed(2)}" cy="${dot.y.toFixed(2)}" r="3.6" fill="#DC2626" stroke="#FFFFFF" stroke-width="1"/>`,
    );

    // Label pill
    const labelY = fin.side >= 0 ? dot.y - 10 : dot.y + 18;
    planGeom.push(
      `<text x="${dot.x.toFixed(2)}" y="${labelY.toFixed(2)}" font-size="10.5" font-weight="700" fill="#0F172A" text-anchor="middle">${esc(row.code)}</text>`,
    );
  });

  elements.push(`<g clip-path="url(#tail-clip)">${planGeom.join('\n')}</g>`);

  // Dual reference dimension callouts (placed outside clip so labels are never truncated):
  // - On upper side (+Y): BLUE rail-inset lines (Surfboard Studio Fin Marker)
  // - On lower side (-Y): TEAL stringer-Y lines (Gearbox U-Square)
  // - Along bottom baseline: Tail-X dimension ticks
  const uniqueTailXs: { x: number; codes: string[] }[] = [];
  for (const r of rows) {
    const existing = uniqueTailXs.find((u) => Math.abs(u.x - r.tailXCm) < 0.08);
    if (existing) existing.codes.push(r.code);
    else uniqueTailXs.push({ x: r.tailXCm, codes: [r.code] });
  }
  uniqueTailXs.sort((a, b) => a.x - b.x);

  const dimBaseY = planBox.y + planBox.h - 22;
  elements.push(
    `<line x1="${originX.toFixed(2)}" y1="${dimBaseY}" x2="${clipXMax.toFixed(2)}" y2="${dimBaseY}" stroke="#475569" stroke-width="0.9"/>`,
  );
  uniqueTailXs.forEach((u, idx) => {
    const sx = originX + u.x * scale;
    const tickY = dimBaseY - 6 - (idx % 2) * 14;
    elements.push(
      `<line x1="${sx.toFixed(2)}" y1="${dimBaseY + 4}" x2="${sx.toFixed(2)}" y2="${tickY}" stroke="#475569" stroke-width="0.9"/>`,
    );
    elements.push(
      `<circle cx="${sx.toFixed(2)}" cy="${dimBaseY}" r="2" fill="#0F172A"/>`,
    );
    elements.push(
      `<text x="${sx.toFixed(2)}" y="${tickY - 3}" font-size="9.5" font-weight="600" fill="#0F172A" text-anchor="middle">${esc(u.codes.join('/'))}: ${esc(formatDiagramLength(u.x, unit))}</text>`,
    );
  });

  // Rail-inset (blue, +Y fins) & Stringer-Y (teal, -Y fins) callout lines on the drawing
  for (const r of rows) {
    const fin = resolved[r.index]!;
    const dot = toSvg(fin.dot);
    if (r.side > 0 && r.rearFromRailCm !== null) {
      const railPt = toSvg(vec2(fin.dot.x, widthBoundsAt(b, fin.dot.x).yOut));
      elements.push(
        `<line x1="${dot.x.toFixed(2)}" y1="${dot.y.toFixed(2)}" x2="${railPt.x.toFixed(2)}" y2="${railPt.y.toFixed(2)}" stroke="#2563EB" stroke-width="1.2" stroke-dasharray="3 2"/>`,
      );
      elements.push(
        `<text x="${(dot.x + 6).toFixed(2)}" y="${((dot.y + railPt.y) / 2 + 3).toFixed(2)}" font-size="9.5" font-weight="600" fill="#1D4ED8">${esc(formatDiagramLength(r.rearFromRailCm, unit))}</text>`,
      );
    } else if (r.side < 0) {
      const strPt = toSvg(vec2(fin.dot.x, 0));
      elements.push(
        `<line x1="${dot.x.toFixed(2)}" y1="${dot.y.toFixed(2)}" x2="${strPt.x.toFixed(2)}" y2="${strPt.y.toFixed(2)}" stroke="#0D9488" stroke-width="1.2" stroke-dasharray="3 2"/>`,
      );
      elements.push(
        `<text x="${(dot.x + 6).toFixed(2)}" y="${((dot.y + strPt.y) / 2 + 3).toFixed(2)}" font-size="9.5" font-weight="600" fill="#0F766E">${esc(formatDiagramLength(r.rearFromStringerCm, unit))}</text>`,
      );
    }
  }

  // Legend at top-right of plan frame
  elements.push(
    `<text x="${planBox.x + planBox.w - 12}" y="${planBox.y + 20}" font-size="9.5" fill="#1D4ED8" text-anchor="end">Blue = Rail inset (Fin Marker) · <tspan fill="#0F766E">Teal = Stringer Y (U-Square)</tspan> · <tspan fill="#DC2626">Red dot = Fin dot (TE root)</tspan></text>`,
  );

  // Right column: Shaper Placement Table + Clearance Check
  const tblX = 670;
  const tblW = W - tblX - 34;
  let curY = 108;

  elements.push(
    `<text x="${tblX}" y="${curY + 14}" font-size="12" font-weight="700" fill="#0F172A">FIN PLACEMENT &amp; MARKING TABLE</text>`,
  );
  curY += 24;

  // Table header
  const cols = [
    { label: 'ID', x: tblX + 6 },
    { label: 'Tail X', x: tblX + 38 },
    { label: 'Rail (R / F)', x: tblX + 106 },
    { label: 'Stringer Y (R / F)', x: tblX + 204 },
    { label: 'Toe / Conv.', x: tblX + 308 },
    { label: 'Deck', x: tblX + 382 },
  ];
  elements.push(
    `<rect x="${tblX}" y="${curY}" width="${tblW}" height="24" fill="#E2E8F0" rx="2"/>`,
  );
  for (const c of cols) {
    elements.push(
      `<text x="${c.x}" y="${curY + 16}" font-size="9.5" font-weight="700" fill="#0F172A">${esc(c.label)}</text>`,
    );
  }
  curY += 24;

  if (rows.length === 0) {
    elements.push(
      `<text x="${tblX + 8}" y="${curY + 20}" font-size="11" fill="#64748B">No fins placed on this board.</text>`,
    );
    curY += 32;
  } else {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const rowH = 44;
      const bg = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      elements.push(
        `<rect x="${tblX}" y="${curY}" width="${tblW}" height="${rowH}" fill="${bg}" stroke="#E2E8F0" stroke-width="0.7"/>`,
      );

      const railRear = r.rearFromRailCm !== null ? formatDiagramLength(r.rearFromRailCm, unit) : 'Centre';
      const railFront = r.frontFromRailCm !== null ? formatDiagramLength(r.frontFromRailCm, unit) : '—';
      const strRear = formatDiagramLength(r.rearFromStringerCm, unit);
      const strFront = formatDiagramLength(r.frontFromStringerCm, unit);
      const toeText = r.side === 0 ? '0°' : `${r.toeDeg.toFixed(1)}°`;
      const convText =
        r.convergenceFromTailCm !== null
          ? `→ ${formatDiagramLength(r.convergenceFromTailCm, unit)}`
          : 'parallel';
      const clrText =
        r.deckClearanceCm !== null ? `${(r.deckClearanceCm * 10).toFixed(1)} mm` : '—';

      // Row line 1: primary numbers
      elements.push(
        `<text x="${cols[0]!.x}" y="${curY + 16}" font-size="10.5" font-weight="700" fill="#0F172A">${esc(r.code)}</text>`,
      );
      elements.push(
        `<text x="${cols[1]!.x}" y="${curY + 16}" font-size="9.5" font-weight="600" fill="#0F172A">${esc(formatDiagramLength(r.tailXCm, unit))}</text>`,
      );
      elements.push(
        `<text x="${cols[2]!.x}" y="${curY + 16}" font-size="9.5" fill="#1D4ED8">${esc(railRear)}</text>`,
      );
      elements.push(
        `<text x="${cols[3]!.x}" y="${curY + 16}" font-size="9.5" fill="#0F766E">${esc(strRear)}</text>`,
      );
      elements.push(
        `<text x="${cols[4]!.x}" y="${curY + 16}" font-size="9.5" fill="#0F172A">${esc(toeText)} · ${r.cantDeg.toFixed(0)}° cant</text>`,
      );
      elements.push(
        `<text x="${cols[5]!.x}" y="${curY + 16}" font-size="9.5" font-weight="600" fill="${r.clearanceWarn ? '#DC2626' : '#15803D'}">${esc(clrText)}</text>`,
      );

      // Row line 2: secondary detail (fin name, hardware, front mark, convergence)
      elements.push(
        `<text x="${cols[0]!.x}" y="${curY + 33}" font-size="8.5" fill="#64748B">${esc(r.finName.slice(0, 18))} · ${esc(r.hardware)}</text>`,
      );
      elements.push(
        `<text x="${cols[2]!.x}" y="${curY + 33}" font-size="8.5" fill="#64748B">F: ${esc(railFront)}</text>`,
      );
      elements.push(
        `<text x="${cols[3]!.x}" y="${curY + 33}" font-size="8.5" fill="#64748B">F: ${esc(strFront)}</text>`,
      );
      elements.push(
        `<text x="${cols[4]!.x}" y="${curY + 33}" font-size="8.5" fill="#64748B">${esc(convText)}</text>`,
      );

      curY += rowH;
    }
  }

  // Pair span summary (Gearbox U-Square quick check)
  const seenPairs = new Set<number>();
  const spanLines: string[] = [];
  for (const r of rows) {
    if (seenPairs.has(r.index)) continue;
    const partner = mirrorFinIndex(b.fins.fins, r.index);
    if (partner !== null && r.pairSpanCm !== null) {
      seenPairs.add(r.index);
      seenPairs.add(partner);
      spanLines.push(
        `${r.code} ↔ ${rows[partner]!.code}: ${formatDiagramLength(r.pairSpanCm, unit)} dot-to-dot across stringer`,
      );
    }
  }
  if (spanLines.length > 0) {
    curY += 14;
    elements.push(
      `<text x="${tblX}" y="${curY}" font-size="10.5" font-weight="700" fill="#0F172A">PAIR SPANS (U-SQUARE CHECK)</text>`,
    );
    curY += 15;
    for (const line of spanLines) {
      elements.push(
        `<text x="${tblX}" y="${curY}" font-size="9.5" fill="#334155">• ${esc(line)}</text>`,
      );
      curY += 14;
    }
  }

  // Clearance / breakthrough check box
  curY += 14;
  const alertBorder = problems.length > 0 ? '#FCA5A5' : '#BBF7D0';
  const alertBg = problems.length > 0 ? '#FEF2F2' : '#F0FDF4';
  const alertFg = problems.length > 0 ? '#991B1B' : '#166534';
  const alertLines =
    problems.length > 0
      ? problems
      : ['All fin boxes clear the deck (≥ 3.0 mm foam above floor) and rails (≥ 10 mm gap).'];
  const boxH = 26 + alertLines.length * 14;
  elements.push(
    `<rect x="${tblX}" y="${curY}" width="${tblW}" height="${boxH}" fill="${alertBg}" stroke="${alertBorder}" stroke-width="1" rx="4"/>`,
  );
  elements.push(
    `<text x="${tblX + 10}" y="${curY + 16}" font-size="10" font-weight="700" fill="${alertFg}">${problems.length > 0 ? 'CLEARANCE ALERTS' : 'CLEARANCE CHECK PASSED'}</text>`,
  );
  alertLines.forEach((msg, idx) => {
    elements.push(
      `<text x="${tblX + 10}" y="${curY + 32 + idx * 14}" font-size="9" fill="${alertFg}">• ${esc(msg)}</text>`,
    );
  });

  // Footer marking guide note
  elements.push(
    `<text x="34" y="${H - 28}" font-size="9.5" fill="#64748B">Marking guide: Fin dots sit at the trailing-edge root. Use Rail (R/F) with a rail fin marker, or Tail X + Stringer Y (R/F) with a U-square. Verify box depth on actual blank before routing.</text>`,
  );

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 ${W} ${H}" font-family="'Instrument Sans', 'Inter', system-ui, -apple-system, sans-serif">`,
    ...elements,
    `</svg>`,
  ].join('\n');
};

// ---------------------------------------------------------------------------
// 2. True 1:1 Physical-Scale Tail Template SVG (1 user unit = 1 mm)
// ---------------------------------------------------------------------------

/**
 * Generate a true 1:1 physical-scale SVG template (`width="...mm" height="...mm"`,
 * `1 SVG unit = 1 mm`) for tile-printing at 100% scale or plotting to mark boxes directly
 * on a blank. Includes a 100 mm / 4" calibration check bar.
 */
export const buildFinTailTemplate1to1Svg = (
  b: BezierBoard,
  opts: FinDiagramOptions = {},
): string => {
  const unit: DiagramUnitKey = opts.unit ?? 'mm';
  const boardName = opts.boardName?.trim() || 'Surfboard';
  const lenMm = getLength(b) * 10;
  const resolved = resolveFins(b);
  const cavities = finCavities(b);
  const rows = computeFinMarkings(b);

  const maxFinXMm = resolved.reduce(
    (m, f) => Math.max(m, f.baseLine.fore.x * 10 + 70, f.dot.x * 10 + 160),
    Math.min(lenMm, 480),
  );
  const windowLenMm = Math.min(lenMm, Math.max(400, Math.ceil(maxFinXMm / 10) * 10));

  const outlineHalf = sampleOutline(b.outline, 240);
  let maxHalfWMm = 180;
  for (const p of outlineHalf) {
    if (p.x * 10 <= windowLenMm + 10) maxHalfWMm = Math.max(maxHalfWMm, Math.abs(p.y) * 10);
  }

  const marginLeft = 25;
  const marginRight = 25;
  const marginTop = 32;
  const marginBottom = 38;
  const svgW = Math.ceil(windowLenMm + marginLeft + marginRight);
  const svgH = Math.ceil(maxHalfWMm * 2 + marginTop + marginBottom);

  const ox = marginLeft;
  const oy = marginTop + maxHalfWMm;
  const pt = (pCm: Vec2): Vec2 => vec2(ox + pCm.x * 10, oy - pCm.y * 10);

  const els: string[] = [];
  els.push(`<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#FFFFFF"/>`);
  els.push(
    `<text x="${ox}" y="14" font-size="5" font-weight="700" fill="#0F172A">1:1 TAIL FIN TEMPLATE — ${esc(boardName)} (${esc(FIN_SETUP_LABELS[b.fins.setup])} · ${esc(FIN_SYSTEM_LABELS[b.fins.system])}) — PRINT AT 100% SCALE</text>`,
  );

  // Clip geometry cleanly at windowLenMm
  els.push(
    `<defs><clipPath id="tpl-clip"><rect x="${ox - 10}" y="${marginTop - 10}" width="${windowLenMm + 10}" height="${maxHalfWMm * 2 + 20}"/></clipPath></defs>`,
  );

  const geom: string[] = [];

  // Tail x = 0 reference line
  geom.push(
    `<line x1="${ox}" y1="${marginTop}" x2="${ox}" y2="${svgH - marginBottom}" stroke="#64748B" stroke-width="0.35" stroke-dasharray="3 2"/>`,
  );

  // Stringer with 50 mm ticks and 100 mm labels
  geom.push(
    `<line x1="${ox}" y1="${oy}" x2="${ox + windowLenMm}" y2="${oy}" stroke="#0F172A" stroke-width="0.4" stroke-dasharray="8 3 1.5 3"/>`,
  );
  for (let mm = 0; mm <= windowLenMm; mm += 50) {
    const x = ox + mm;
    const major = mm % 100 === 0;
    const tick = major ? 4 : 2;
    geom.push(
      `<line x1="${x}" y1="${oy - tick}" x2="${x}" y2="${oy + tick}" stroke="#475569" stroke-width="0.3"/>`,
    );
    if (major && mm > 0) {
      geom.push(
        `<text x="${x}" y="${oy - 5.5}" font-size="3.5" fill="#475569" text-anchor="middle">${mm} mm</text>`,
      );
    }
  }

  // Board outline (true 1:1 mm)
  geom.push(
    `<path d="${ptsToSvgPath(outlineHalf.map(pt))}" fill="none" stroke="#0F172A" stroke-width="0.6"/>`,
  );
  geom.push(
    `<path d="${ptsToSvgPath(outlineHalf.map((p) => pt(vec2(p.x, -p.y))))}" fill="none" stroke="#0F172A" stroke-width="0.6"/>`,
  );

  // Bottom channels
  for (const ch of boardChannels(b)) {
    const [x0, x1] = splineSpan(ch.depth);
    const sampleWall = (s: typeof ch.outer, sign: 1 | -1) => {
      const pts: Vec2[] = [];
      for (let i = 0; i <= 40; i++) {
        const x = x0 + ((x1 - x0) * i) / 40;
        const y = valueAt(s, x);
        if (Number.isFinite(y)) pts.push(pt(vec2(x, sign * y)));
      }
      return pts;
    };
    for (const sign of [1, -1] as const) {
      geom.push(
        `<path d="${ptsToSvgPath(sampleWall(ch.outer, sign))}" fill="none" stroke="#94A3B8" stroke-width="0.35"/>`,
      );
      if (ch.inner) {
        geom.push(
          `<path d="${ptsToSvgPath(sampleWall(ch.inner, sign))}" fill="none" stroke="#94A3B8" stroke-width="0.35"/>`,
        );
      }
    }
  }

  // Exact router box/plug cavity outlines (true 1:1 mm)
  for (const c of cavities) {
    for (let si = 0; si < c.steps.length; si++) {
      const ring = planOutline(c, c.steps[si]!).map(pt);
      geom.push(
        `<path d="${ptsToSvgPath(ring, true)}" fill="none" stroke="#1D4ED8" stroke-width="${si === 0 ? '0.45' : '0.3'}"/>`,
      );
    }
  }

  // Fin base lines & crosshair dots
  resolved.forEach((fin, i) => {
    const row = rows[i]!;
    const aft = pt(fin.baseLine.aft);
    const fore = pt(fin.baseLine.fore);
    const dot = pt(fin.dot);
    geom.push(
      `<line x1="${aft.x.toFixed(2)}" y1="${aft.y.toFixed(2)}" x2="${fore.x.toFixed(2)}" y2="${fore.y.toFixed(2)}" stroke="#0F172A" stroke-width="0.6"/>`,
    );
    // Crosshair at fin dot (exact trailing edge root)
    geom.push(
      `<line x1="${(dot.x - 4).toFixed(2)}" y1="${dot.y.toFixed(2)}" x2="${(dot.x + 4).toFixed(2)}" y2="${dot.y.toFixed(2)}" stroke="#DC2626" stroke-width="0.35"/>`,
    );
    geom.push(
      `<line x1="${dot.x.toFixed(2)}" y1="${(dot.y - 4).toFixed(2)}" x2="${dot.x.toFixed(2)}" y2="${(dot.y + 4).toFixed(2)}" stroke="#DC2626" stroke-width="0.35"/>`,
    );
    geom.push(
      `<circle cx="${dot.x.toFixed(2)}" cy="${dot.y.toFixed(2)}" r="1.5" fill="none" stroke="#DC2626" stroke-width="0.35"/>`,
    );
    const ly = fin.side >= 0 ? dot.y - 6 : dot.y + 9;
    geom.push(
      `<text x="${dot.x.toFixed(2)}" y="${ly.toFixed(2)}" font-size="3.8" font-weight="700" fill="#0F172A" text-anchor="middle">${esc(row.code)} (${esc(formatDiagramLength(row.tailXCm, unit))})</text>`,
    );
  });

  els.push(`<g clip-path="url(#tpl-clip)">${geom.join('\n')}</g>`);

  // Calibration check bars at bottom: 100 mm metric bar + 4 inch (101.6 mm) imperial bar
  const calY = svgH - 22;
  els.push(
    `<text x="${ox}" y="${calY - 4}" font-size="3.8" font-weight="700" fill="#0F172A">SCALE CALIBRATION CHECK — MEASURE BEFORE CUTTING / MARKING:</text>`,
  );
  // 100 mm bar
  els.push(`<rect x="${ox}" y="${calY}" width="100" height="4" fill="none" stroke="#0F172A" stroke-width="0.4"/>`);
  els.push(`<rect x="${ox}" y="${calY}" width="50" height="4" fill="#0F172A"/>`);
  els.push(`<text x="${ox + 50}" y="${calY + 9}" font-size="3.6" fill="#0F172A" text-anchor="middle">100.0 mm</text>`);
  // 4 inch (101.6 mm) bar beside it
  const inX = ox + 125;
  els.push(`<rect x="${inX}" y="${calY}" width="101.6" height="4" fill="none" stroke="#0F172A" stroke-width="0.4"/>`);
  els.push(`<rect x="${inX}" y="${calY}" width="50.8" height="4" fill="#0F172A"/>`);
  els.push(`<text x="${inX + 50.8}" y="${calY + 9}" font-size="3.6" fill="#0F172A" text-anchor="middle">4.00 in (101.6 mm)</text>`);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}mm" height="${svgH}mm" viewBox="0 0 ${svgW} ${svgH}" font-family="'Instrument Sans', 'Inter', system-ui, -apple-system, sans-serif">`,
    ...els,
    `</svg>`,
  ].join('\n');
};
