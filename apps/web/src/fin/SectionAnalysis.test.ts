// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it } from 'vitest';
import {
  VIEW_DISPLAY_DEFAULT,
  readViewDisplay,
  writeViewDisplay,
  type ViewDisplayState,
} from './SectionAnalysis';

afterEach(() => {
  localStorage.removeItem('bs.fin.display');
});

describe('view display persistence', () => {
  it('returns defaults when nothing is stored', () => {
    expect(readViewDisplay()).toEqual(VIEW_DISPLAY_DEFAULT);
  });

  it('persists chosen 3D view mode, tint, G10 layer count, and lighting toggle', () => {
    const chosen: ViewDisplayState = {
      mode: 'g10',
      tint: 'amber',
      g10Layers: 36,
      lightFollow: false,
    };
    writeViewDisplay(chosen);
    expect(readViewDisplay()).toEqual(chosen);
  });

  it('clamps out-of-range G10 layer counts and ignores invalid fields', () => {
    localStorage.setItem(
      'bs.fin.display',
      JSON.stringify({
        mode: 'invalid',
        tint: 'red',
        g10Layers: 999,
        lightFollow: 'yes',
      }),
    );
    expect(readViewDisplay()).toEqual({
      mode: 'shaded',
      tint: 'red',
      g10Layers: 80,
      lightFollow: true,
    });

    localStorage.setItem('bs.fin.display', JSON.stringify({ mode: 'g10', g10Layers: 0 }));
    expect(readViewDisplay().g10Layers).toBe(2);

    localStorage.setItem('bs.fin.display', 'not-json');
    expect(readViewDisplay()).toEqual(VIEW_DISPLAY_DEFAULT);
  });
});
