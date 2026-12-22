// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { defaultFinDesign, FUTURES_TABS, prepareBlade } from '@openshaper/kernel';
import { Vector3 } from 'three';
import {
  sectionPlaneCorners,
  FIN_PREVIEW_FOV,
  ZEBRA_STRIPES,
  finCameraPosition,
  finScene,
  zebraTexture,
} from './fin-preview';
import { sectionCutColor } from './fin-shader';
import { finViewcubeFaces, upForFinViewDirection } from './FinViewcube';

describe('finScene', () => {
  const d = defaultFinDesign('side', 'right');
  const s = finScene(d);

  it('keeps the kernel frame: tab under the blade, touching at z = 0', () => {
    const blade = s.blade.boundingBox!;
    const tab = s.tab.boundingBox!;
    expect(blade.min.z).toBeCloseTo(0, 5);
    expect(blade.max.z).toBeCloseTo(prepareBlade(d).depth, 3); // up to the top of the tip
    expect(tab.max.z).toBeCloseTo(0, 5);
    expect(tab.min.z).toBeCloseTo(-FUTURES_TABS.side.height, 5);
    expect(tab.max.x - tab.min.x).toBeCloseTo(FUTURES_TABS.side.length, 5);
  });

  it('frames everything', () => {
    const c = new Vector3(...s.center);
    for (const b of [s.blade.boundingBox!, s.tab.boundingBox!]) {
      for (const p of [b.min, b.max]) expect(c.distanceTo(p)).toBeLessThanOrEqual(s.radius + 1e-6);
    }
  });

  it('has normals, thickness, and planar ply offset for every vertex', () => {
    const count = s.blade.getAttribute('position').count;
    expect(s.blade.getAttribute('normal').count).toBe(count);
    expect(s.blade.getAttribute('aThick').count).toBe(count);
    expect(s.blade.getAttribute('aBladeY').count).toBe(count);
    expect(s.minThicknessMm).toBeGreaterThan(0.5);
    expect(s.maxThicknessMm).toBeGreaterThan(s.minThicknessMm + 3);
  });

  it('computes a flat CNC-milled G10 sheet plane that slices diagonally across a cant line', () => {
    const flat = finScene(defaultFinDesign('side', 'left'));
    const { normal, tangentU, tangentV, minMm, maxMm, thicknessMm, fromPanel } = flat.g10Sheet;
    expect(fromPanel).toBe(false);
    // Orthonormal sheet basis
    const n = new Vector3(...normal);
    const u = new Vector3(...tangentU);
    const v = new Vector3(...tangentV);
    expect(n.length()).toBeCloseTo(1, 6);
    expect(u.length()).toBeCloseTo(1, 6);
    expect(v.length()).toBeCloseTo(1, 6);
    expect(Math.abs(n.dot(u))).toBeLessThan(1e-6);
    expect(Math.abs(n.dot(v))).toBeLessThan(1e-6);
    expect(Math.abs(u.dot(v))).toBeLessThan(1e-6);
    // On a single-cant flat-inside fin, milled span equals the blade's max foil thickness.
    expect(maxMm - minMm).toBeCloseTo(flat.maxThicknessMm, 1);
    expect(thicknessMm).toBeCloseTo(maxMm - minMm, 6);

    // Adding a cant line bends the upper blade out of the flat G10 sheet, so a truly flat
    // milled sheet spans more plies than the local blade thickness (not surface-projected).
    const base = defaultFinDesign('side', 'left');
    const bent = finScene({
      ...base,
      cantLines: [{ height: 0.45, cant: base.cant + 10, toe: 0, transition: 0.15 }],
    });
    expect(bent.g10Sheet.maxMm - bent.g10Sheet.minMm).toBeGreaterThan(bent.maxThicknessMm + 3);

    // When a CNC panel is configured, the G10 sheet aligns with that panel and thickness.
    const paneled = finScene({
      ...base,
      panel: { thickness: 0.9525, angle: 0, tilt: base.cant },
    });
    expect(paneled.g10Sheet.fromPanel).toBe(true);
    expect(paneled.g10Sheet.thicknessMm).toBeCloseTo(9.525, 6);
  });

  it('splits sharp 90° crease normals at the blade root and tab sides (no base shadow or pillow-shading)', () => {
    // Blade outside vertices along z = 0 should point sideways (outward), never dragged
    // 45° downward by averaging with the flat −Z root cap.
    const pos = s.blade.getAttribute('position');
    const norm = s.blade.getAttribute('normal');
    let sideRootVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      if (Math.abs(z) < 1e-4 && Math.abs(ny) > 0.5) {
        sideRootVerts++;
        expect(nz).toBeGreaterThan(-0.3);
      }
    }
    expect(sideRootVerts).toBeGreaterThan(20);

    // Flat tab side triangles should have clean ±Y normals rather than pillow-shaded averages.
    const tPos = s.tab.getAttribute('position');
    const tNorm = s.tab.getAttribute('normal');
    const yMax = s.tab.boundingBox!.max.y;
    let flatSideVerts = 0;
    for (let i = 0; i < tPos.count; i++) {
      if (Math.abs(tPos.getY(i) - yMax) < 1e-4 && tNorm.getY(i) > 0.5) {
        flatSideVerts++;
        expect(tNorm.getY(i)).toBeGreaterThan(0.99);
      }
    }
    expect(flatSideVerts).toBeGreaterThan(10);
  });
});

describe('3D display modes and view cube helpers', () => {
  it('picks high-contrast section-cut colours for Shaded, Zebra, and Viridis', () => {
    expect(
      sectionCutColor({
        mode: 'g10',
        tint: 'g10',
        zebra: false,
        viridis: false,
        hasSections: true,
      }),
    ).toBe('#22D3EE');
    expect(
      sectionCutColor({
        mode: 'g10',
        tint: 'g10',
        zebra: true,
        viridis: false,
        hasSections: true,
      }),
    ).toBe('#FF3B6B');
    expect(
      sectionCutColor({
        mode: 'g10',
        tint: 'g10',
        zebra: false,
        viridis: true,
        hasSections: true,
      }),
    ).toBe('#FFFFFF');
  });

  it('aligns TOP/BASE view-cube clicks with nose up (+X) and side clicks with +Z up', () => {
    expect(upForFinViewDirection(new Vector3(0, 0, 1))).toEqual([1, 0, 0]);
    expect(upForFinViewDirection(new Vector3(0, 0, -1))).toEqual([1, 0, 0]);
    expect(upForFinViewDirection(new Vector3(0, 1, 0))).toEqual([0, 0, 1]);
    expect(upForFinViewDirection(new Vector3(1, 0, 0))).toEqual([0, 0, 1]);
  });
});

describe('finCameraPosition', () => {
  it('looks at the outside face of either hand', () => {
    expect(finCameraPosition([0, 0, 5], 10, 1)[1]).toBeGreaterThan(0);
    expect(finCameraPosition([0, 0, 5], 10, -1)[1]).toBeLessThan(0);
  });

  it('stands far enough back to fit the sphere in the view', () => {
    const p = new Vector3(...finCameraPosition([0, 0, 0], 10, 1));
    const half = ((FIN_PREVIEW_FOV / 2) * Math.PI) / 180;
    // The sphere's angular radius is under half the field of view.
    expect(Math.asin(10 / p.length())).toBeLessThan(half);
    // A narrow view (aspect < 1) stands further back.
    expect(new Vector3(...finCameraPosition([0, 0, 0], 10, 1, 0.5)).length()).toBeGreaterThan(
      p.length(),
    );
  });
});

describe('sectionPlaneCorners', () => {
  const scene = finScene(defaultFinDesign('side', 'left'));

  it('lays a horizontal plane across the fin at its height, with a margin', () => {
    const c = sectionPlaneCorners(scene, { axis: 'z', at: 3 });
    for (const p of c) expect(p[2]).toBe(3);
    expect(Math.min(...c.map((p) => p[0]))).toBeLessThan(scene.min[0]);
    expect(Math.max(...c.map((p) => p[0]))).toBeGreaterThan(scene.max[0]);
    expect(Math.min(...c.map((p) => p[1]))).toBeLessThan(scene.min[1]);
    expect(Math.max(...c.map((p) => p[1]))).toBeGreaterThan(scene.max[1]);
  });

  it('stands an upright plane across the fin at its point along the base', () => {
    const c = sectionPlaneCorners(scene, { axis: 'x', at: 4 });
    for (const p of c) expect(p[0]).toBe(4);
    expect(Math.min(...c.map((p) => p[2]))).toBeLessThan(scene.min[2]);
    expect(Math.max(...c.map((p) => p[2]))).toBeGreaterThan(scene.max[2]);
  });
});

describe('the panel fit view', () => {
  it('looks along the panel from behind the fin, level, turned with the fin', () => {
    const c: [number, number, number] = [5, 0, 4];
    const straight = new Vector3(...finCameraPosition(c, 10, 1, 1, 'panel')).sub(new Vector3(...c));
    // From behind (−X, the tail end), level with the centre.
    expect(straight.x).toBeLessThan(0);
    expect(straight.y).toBeCloseTo(0, 9);
    expect(straight.z).toBeCloseTo(0, 9);
    const turned = new Vector3(...finCameraPosition(c, 10, 1, 1, 'panel', 10)).sub(
      new Vector3(...c),
    );
    expect((Math.atan2(turned.y, turned.x) * 180) / Math.PI).toBeCloseTo(-170, 6);
    // Far back, for its narrow field of view: all but flat.
    expect(straight.length()).toBeGreaterThan(
      20 * new Vector3(...finCameraPosition(c, 10, 1)).sub(new Vector3(...c)).length(),
    );
  });
});

describe('the zebra stripes', () => {
  it('alternate black and white across the texture, the same all the way up', () => {
    const t = zebraTexture(1024);
    const px = (x: number, y: number) => (t.image.data as Uint8Array)[(y * 1024 + x) * 4]!;
    const w = 1024 / ZEBRA_STRIPES;
    // The middle of each stripe, light then dark.
    for (let k = 0; k < ZEBRA_STRIPES; k++) {
      const v = px(Math.floor((k + 0.5) * w), 100);
      if (k % 2 === 0) expect(v).toBeGreaterThan(200);
      else expect(v).toBeLessThan(40);
      expect(px(Math.floor((k + 0.5) * w), 3)).toBe(v);
    }
  });

  it('are drawn on a finer mesh than the preview', () => {
    const d = defaultFinDesign('side', 'left');
    const plain = finScene(d).blade.getAttribute('position').count;
    expect(finScene(d, true).blade.getAttribute('position').count).toBeGreaterThan(2 * plain);
  });
});

describe('finViewcubeFaces', () => {
  it('maps OUT/IN to the outward/inward Y faces while keeping fixed UV rotations per face slot', () => {
    const left = finViewcubeFaces('left');
    const right = finViewcubeFaces('right');
    const centre = finViewcubeFaces(null);

    // Face slot 2 (+Y) always has rotation Math.PI; slot 3 (-Y) always has rotation 0.
    expect(left[2]).toEqual({ text: 'OUT', rotation: Math.PI });
    expect(left[3]).toEqual({ text: 'IN', rotation: 0 });
    expect(right[2]).toEqual({ text: 'IN', rotation: Math.PI });
    expect(right[3]).toEqual({ text: 'OUT', rotation: 0 });
    expect(centre[2]).toEqual({ text: 'LEFT', rotation: Math.PI });
    expect(centre[3]).toEqual({ text: 'RIGHT', rotation: 0 });
  });
});
