// SPDX-License-Identifier: GPL-3.0-or-later
import { defaultFinDesign, finReadouts, smoothBlade, smoothEta } from '@openshaper/kernel';
import { createFinStore } from '@openshaper/store';
import { describe, expect, it } from 'vitest';
import {
  cantLineEta,
  cantLineGuides,
  cantLineHeightAtEta,
  sliceGuideHandlers,
  sliceGuides,
} from './slice-guides';
import { lengthUnitByKey } from '../format';

describe('sliceGuideHandlers', () => {
  it('keeps dragging the same slice after it passes another and is renumbered', () => {
    const store = createFinStore();
    store.getState().load(defaultFinDesign('side', 'right'));
    store.getState().addSlice(0.3);
    store.getState().applyNaca('0008'); // its own foil, to tell it from the other
    store.getState().addSlice(0.7);
    store.getState().setActiveFoil(0);
    const sb = smoothBlade(store.getState().design!);
    const on = sliceGuideHandlers(store, 'y');
    // The editor reports the guide it grabbed ('1') for the whole drag.
    on.onGuideSelect('1');
    on.onGuideDragStart('1');
    on.onGuideDragPoint('1', sb.point(0.8 * sb.sTip, 0.5)); // past the slice at 0.7: now the second slice
    on.onGuideDragPoint('1', sb.point(0.9 * sb.sTip, 0.5));
    on.onGuideDragEnd();
    const slices = store.getState().design!.slices;
    expect(slices[0]!.height).toBeCloseTo(0.7, 9);
    expect(slices[1]!.height).toBeCloseTo(0.9, 5);
    // The slice grabbed, not the one it passed: its symmetric 0008 went with it.
    expect(slices[1]!.section.inside).toBeNull();
    expect(slices[0]!.section.inside).not.toBeNull();
    expect(store.getState().activeFoil).toBe(2);
  });

  it('draws a section along its row and drags it to the row under the pointer', () => {
    const store = createFinStore();
    store.getState().load(defaultFinDesign('side', 'left'));
    store.getState().addSlice(0.4);
    const d = store.getState().design!;
    const mm = lengthUnitByKey('mm');
    const [profile] = sliceGuides(d, 1, mm, 'y');
    // Its row, edge to edge: from the leading edge to the trailing edge.
    const sb = smoothBlade(d);
    expect(profile!.path!.length).toBeGreaterThan(10);
    const lead = sb.point(0.4 * sb.sTip, 0);
    expect(profile!.path![0]!.x).toBeCloseTo(lead.x, 6);
    // The thickness view places it by how far along the fin its row is.
    const [taper] = sliceGuides(d, 1, mm, 'x');
    expect(taper!.at).toBeCloseTo(smoothEta(d, 0.4 * sb.sTip), 9);
    const on = sliceGuideHandlers(store, 'y');
    on.onGuideSelect('1');
    on.onGuideDragStart('1');
    const to = sb.point(0.65 * sb.sTip, 0.5);
    on.onGuideDragPoint('1', to);
    on.onGuideDragEnd();
    expect(store.getState().design!.slices[0]!.height).toBeCloseTo(0.65, 6);
  });

  it('shows the transition zone band only on the selected cant line', () => {
    const store = createFinStore();
    store.getState().load(defaultFinDesign('side', 'left'));
    store.getState().addCantLine(0.4);
    store.getState().setCantLine(1, { transition: 0.2 });
    store.getState().addCantLine(0.7);
    const d = store.getState().design!;
    const depth = finReadouts(d).depth;
    const mm = lengthUnitByKey('mm');

    const firstSelected = cantLineGuides(d, 1, mm);
    expect(firstSelected[0]!.bandTo).toBeCloseTo(0.6 * depth, 9);
    expect(firstSelected[1]!.bandTo).toBeUndefined();

    const noneSelected = cantLineGuides(d, 0, mm);
    expect(noneSelected[0]!.bandTo).toBeUndefined();
    expect(noneSelected[1]!.bandTo).toBeUndefined();
  });

  it('shows cant line positions, transition bands, and transition sizes in the thickness view and drags them', () => {
    const store = createFinStore();
    store.getState().load(defaultFinDesign('side', 'left'));
    store.getState().addCantLine(0.4);
    store.getState().setCantLine(1, { transition: 0.2 });
    const d = store.getState().design!;
    const depth = finReadouts(d).depth;
    const mm = lengthUnitByKey('mm');

    // Even when unselected (active = 0), the thickness view shows position, transition band, and size.
    const [guide] = cantLineGuides(d, 0, mm, 'x');
    expect(guide!.axis).toBe('x');
    expect(guide!.at).toBeCloseTo(cantLineEta(d, 0.4), 9);
    expect(guide!.bandTo).toBeCloseTo(cantLineEta(d, 0.6), 9);
    expect(guide!.bandTo!).toBeGreaterThan(guide!.at);
    expect(guide!.label).toContain(`(+${(0.2 * depth * 10).toFixed(1)} mm)`);

    // Round-trip eta <-> vertical height fraction
    expect(cantLineHeightAtEta(d, cantLineEta(d, 0.4))).toBeCloseTo(0.4, 3);

    // Dragging the cant line in the thickness view moves it cleanly in the store
    const on = sliceGuideHandlers(store, 'x');
    on.onGuideSelect(guide!.id);
    on.onGuideDragStart(guide!.id);
    on.onGuideDrag(guide!.id, cantLineEta(d, 0.65));
    on.onGuideDragEnd();
    expect(store.getState().design!.cantLines![0]!.height).toBeCloseTo(0.65, 2);
  });
});
