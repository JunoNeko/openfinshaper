// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Foil slices as draggable guides (docs/design/fin-designer.md, foil slices): level
 * lines in the profile and the upright thickness view, one per slice. Picking one makes
 * its foil the one being edited; dragging it moves the slice up or down, one undo step
 * per drag. Guide ids are the slices' foil indices (1-based; 0 is the root foil).
 *
 * A control section is a row of the fin, from edge to edge along it: the profile draws it
 * along its row and a drag moves it to the row under the pointer; the thickness view
 * places it by how far along the fin its row is, as the thickness curve is read there.
 */
import {
  cantLineReach,
  finReadouts,
  smoothBlade,
  smoothEta,
  smoothLocate,
  smoothRowAtEta,
  smoothRowLine,
  smoothSectionDistance,
  smoothSectionHeight,
  smoothSectionRow,
  type FinDesign,
} from '@openshaper/kernel';
import type { FinCurveGuide } from '@openshaper/render2d';
import type { FinState } from '@openshaper/store';
import type { StoreApi } from 'zustand/vanilla';
import { fmtLen, type LengthUnit } from '../format';

// Pink: control sections' own colour (owner review: violet was also the inside face's).
export const SLICE_COLOR = 'rgba(244,114,182,0.9)';

/**
 * The slices as guides. `axis` and `scale` place them: the profile holds y at the
 * height in cm (`'y'`, depth), the taper holds x at the fraction (`'x'`, 1).
 */
export const sliceGuides = (
  d: FinDesign,
  activeFoil: number,
  units: LengthUnit,
  axis: 'x' | 'y',
): FinCurveGuide[] =>
  d.slices.map((sl, i) => {
    const row = smoothSectionRow(d, sl.height);
    return {
      id: String(i + 1),
      axis,
      at: axis === 'y' ? sl.height : smoothEta(d, row),
      ...(axis === 'y' ? { path: smoothRowLine(d, row) } : {}),
      color: SLICE_COLOR,
      selected: activeFoil === i + 1,
      label: `Control section ${fmtLen(smoothSectionDistance(d, sl.height), units)}`,
    };
  });

/** Cant lines' colour: pale, set apart from the curves and the sections' pink. */
export const CANT_LINE_COLOR = 'rgba(226,232,240,0.9)';

const CANT_ID = 'cant-';
const SPINE_SCAN_STEPS = 200;

/**
 * Map a cant line's vertical depth fraction (`z / depth`, 0..1) to its thickness-path
 * fraction `eta` (0..1) so cant lines align with the exact blade thickness in the
 * upright Thickness view.
 */
export const cantLineEta = (d: FinDesign, heightFrac: number): number => {
  if (heightFrac <= 0) return 0;
  if (heightFrac >= 1) return 1;
  const sb = smoothBlade(d);
  const depth = sb.blade.depth;
  if (!(depth > 0)) return heightFrac;
  const targetZ = heightFrac * depth;
  let prev = sb.spine(0);
  for (let k = 1; k <= SPINE_SCAN_STEPS; k++) {
    const s = k / SPINE_SCAN_STEPS;
    const cur = sb.spine(s);
    if (cur.y >= targetZ) {
      const frac = cur.y > prev.y ? (targetZ - prev.y) / (cur.y - prev.y) : 0;
      const sHit = (k - 1 + Math.max(0, Math.min(1, frac))) / SPINE_SCAN_STEPS;
      return sb.eta(sHit);
    }
    prev = cur;
  }
  return 1;
};

/** Inverse of {@link cantLineEta}: thickness-path fraction `eta` → vertical depth fraction. */
export const cantLineHeightAtEta = (d: FinDesign, eta: number): number => {
  const clamped = Math.max(0, Math.min(1, eta));
  const sb = smoothBlade(d);
  const depth = sb.blade.depth;
  if (!(depth > 0)) return clamped;
  const row = smoothRowAtEta(d, clamped);
  return Math.max(0, Math.min(1, sb.spine(row).y / depth));
};

/**
 * The cant lines as level guides.
 * - Profile (`axis = 'y'`): at vertical height in cm; only the selected line shows its transition zone.
 * - Thickness (`axis = 'x'`): at thickness-path fraction `eta`; always shows each line's
 *   transition band and transition size in the label so thickness can be tuned across the bend.
 */
export const cantLineGuides = (
  d: FinDesign,
  active: number,
  units: LengthUnit,
  axis: 'x' | 'y' = 'y',
): FinCurveGuide[] => {
  const depth = finReadouts(d).depth;
  return (d.cantLines ?? []).map((l, i) => {
    const reach = cantLineReach(d, i);
    const selected = active === i + 1;
    const at = axis === 'y' ? l.height * depth : cantLineEta(d, l.height);
    const endFrac = Math.min(1, l.height + reach);
    const showBand = axis === 'x' || selected;
    const bandTo = showBand
      ? axis === 'y'
        ? endFrac * depth
        : cantLineEta(d, endFrac)
      : undefined;
    const label =
      axis === 'x'
        ? `Cant line ${fmtLen(l.height * depth, units)} (+${fmtLen(reach * depth, units)})`
        : `Cant line ${fmtLen(l.height * depth, units)}`;
    return {
      id: `${CANT_ID}${i + 1}`,
      axis,
      at,
      ...(bandTo !== undefined ? { bandTo } : {}),
      color: CANT_LINE_COLOR,
      selected,
      label,
    };
  });
};

/** FinCurveEditor guide handlers wired to the store. */
export const sliceGuideHandlers = (store: StoreApi<FinState>, axis: 'x' | 'y') => {
  const s = store.getState;
  return {
    onGuideSelect: (id: string) => {
      if (id.startsWith(CANT_ID)) s().setActiveCantLine(Number(id.slice(CANT_ID.length)));
      else s().setActiveFoil(Number(id));
    },
    onGuideDragStart: (id: string) =>
      s().beginEdit(id.startsWith(CANT_ID) ? 'Move cant line' : 'Move foil slice'),
    // The dragged slice is the active one (selected as the drag starts), followed by
    // index rather than the guide's id: passing another slice renumbers it.
    onGuideDrag: (id: string, at: number) => {
      const d = s().design;
      if (d && id.startsWith(CANT_ID)) {
        const height = axis === 'x' ? cantLineHeightAtEta(d, at) : at / finReadouts(d).depth;
        s().moveCantLine(Number(id.slice(CANT_ID.length)), height);
        return;
      }
      // The thickness view's; the profile's sections follow the point (onGuideDragPoint).
      if (d && axis === 'x')
        s().moveSlice(s().activeFoil, smoothSectionHeight(d, smoothRowAtEta(d, at)));
    },
    onGuideDragPoint: (id: string, p: { x: number; y: number }) => {
      const d = s().design;
      if (!(d && axis === 'y') || id.startsWith(CANT_ID)) return;
      // The row under the pointer; off the blade, it stays where it is.
      const at = smoothLocate(d, p.x, p.y);
      if (at) s().moveSlice(s().activeFoil, smoothSectionHeight(d, at.s));
    },
    onGuideDragEnd: () => s().endEdit(),
  };
};
