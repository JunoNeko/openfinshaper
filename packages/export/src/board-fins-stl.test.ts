// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  board,
  crossSection,
  defaultBoardFins,
  defaultFinDesign,
  defaultTwinFin,
  getLength,
  knot,
  noFins,
  splineFromKnots,
  vec2,
  type BezierBoard,
  type FinConfig,
  type FinDesign,
} from '@openshaper/kernel';
import { exportBoardWithFinsStl, loadManifold } from './board-fins-stl';

const makeTestShortboard = (fins: FinConfig): BezierBoard => {
  const L = 180;
  const W = 24.5;
  const outline = splineFromKnots([
    knot(vec2(0, 0), vec2(0, 0), vec2(0, 11)),
    knot(vec2(0, 11), vec2(0, 10), vec2(15, 16)),
    knot(vec2(90, W), vec2(45, W), vec2(135, W)),
    knot(vec2(L, 0), vec2(L - 4, 7), vec2(L, 0)),
  ]);
  const bottom = splineFromKnots([
    knot(vec2(0, 4.5), vec2(0, 4.5), vec2(30, 1.5)),
    knot(vec2(90, 0), vec2(45, 0), vec2(135, 0)),
    knot(vec2(L, 11), vec2(L - 20, 4), vec2(L, 11)),
  ]);
  const deck = splineFromKnots([
    knot(vec2(0, 7.0), vec2(0, 7.0), vec2(30, 6.5)),
    knot(vec2(90, 6.2), vec2(45, 6.2), vec2(135, 6.2)),
    knot(vec2(L, 12.2), vec2(L - 20, 7.0), vec2(L, 12.2)),
  ]);
  const sec = (hw: number, th: number) =>
    splineFromKnots([
      knot(vec2(0, 0), vec2(0, 0), vec2(hw * 0.5, 0)),
      knot(vec2(hw, th * 0.35), vec2(hw, th * 0.1), vec2(hw, th * 0.65)),
      knot(vec2(0, th), vec2(hw * 0.5, th), vec2(0, th)),
    ]);
  return board(
    outline,
    bottom,
    deck,
    [
      crossSection(0, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
      crossSection(30, sec(18, 4.5)),
      crossSection(90, sec(W, 6.2)),
      crossSection(150, sec(17, 4.2)),
      crossSection(L, splineFromKnots([knot(vec2(0, 0), vec2(0, 0), vec2(0, 0))])),
    ],
    'controlPoint',
    fins,
  );
};

/** Parse binary STL bytes back into header, triangle count, bounding box, and vertices. */
const parseBinaryStl = (stl: Uint8Array) => {
  const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
  const header = new TextDecoder().decode(stl.subarray(0, 80)).replace(/\0+$/, '');
  const triCount = view.getUint32(80, true);
  expect(stl.byteLength).toBe(84 + triCount * 50);

  const verts = new Float32Array(triCount * 9);
  const tris = new Uint32Array(triCount * 3);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  let o = 84;
  for (let i = 0; i < triCount; i++) {
    o += 12; // skip facet normal
    for (let k = 0; k < 3; k++) {
      const x = view.getFloat32(o, true);
      const y = view.getFloat32(o + 4, true);
      const z = view.getFloat32(o + 8, true);
      o += 12;
      const vi = i * 3 + k;
      verts[vi * 3] = x;
      verts[vi * 3 + 1] = y;
      verts[vi * 3 + 2] = z;
      tris[vi] = vi;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    o += 2;
  }
  return {
    header,
    triCount,
    verts,
    tris,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ },
  };
};

const attachDesign = (cfg: FinConfig, index: number, design: FinDesign | undefined): FinConfig => ({
  ...cfg,
  fins: cfg.fins.map((f, i) => (i === index ? { ...f, design } : f)),
});

describe('exportBoardWithFinsStl (CFD watertight STL)', () => {
  it('unions board hull and designed fin blades into one watertight solid with no plug cavities', async () => {
    const finless = makeTestShortboard(noFins());
    const hullOnly = await exportBoardWithFinsStl(finless, {
      targetFaceSize: 1.5,
      name: 'hull-only',
    });
    expect(hullOnly.watertight).toBe(true);
    expect(hullOnly.finCount).toBe(0);
    expect(hullOnly.warnings).toEqual([]);

    const thrusterCfg = defaultBoardFins('thruster', 'futures');
    const sideLeft = defaultFinDesign('side', 'left');
    const sideRight = defaultFinDesign('side', 'right');
    const centre = defaultFinDesign('centre');
    const withDesigns = makeTestShortboard(
      attachDesign(attachDesign(attachDesign(thrusterCfg, 0, sideLeft), 1, sideRight), 2, centre),
    );

    const res = await exportBoardWithFinsStl(withDesigns, {
      targetFaceSize: 1.5,
      name: 'cfd-thruster',
    });
    expect(res.watertight).toBe(true);
    expect(res.unit).toBe('mm');
    expect(res.finCount).toBe(3);
    expect(res.warnings).toEqual([]);

    const parsedHull = parseBinaryStl(hullOnly.stl);
    const parsedFull = parseBinaryStl(res.stl);
    expect(parsedFull.header).toContain('OpenFinShaper STL cfd-thruster (mm)');
    expect(parsedFull.triCount).toBe(res.triangleCount);

    // Millimetre scale check: board length ≈ 1800 mm, fins extend well below bottom minZ
    expect(parsedFull.bounds.maxX - parsedFull.bounds.minX).toBeCloseTo(
      getLength(withDesigns) * 10,
      -1,
    );
    expect(parsedFull.bounds.minZ).toBeLessThan(parsedHull.bounds.minZ - 80);

    // Re-import exported STL into Manifold to verify it is a SINGLE connected watertight solid
    // with volume strictly larger than the finless hull (no plug cavities subtracted).
    const m = await loadManifold();
    const hullMesh = new m.Mesh({
      numProp: 3,
      vertProperties: parsedHull.verts,
      triVerts: parsedHull.tris,
    });
    hullMesh.merge();
    const hullSolid = new m.Manifold(hullMesh);

    const fullMesh = new m.Mesh({
      numProp: 3,
      vertProperties: parsedFull.verts,
      triVerts: parsedFull.tris,
    });
    fullMesh.merge();
    const fullSolid = new m.Manifold(fullMesh);

    expect(fullSolid.status()).toBe('NoError');
    const parts = fullSolid.decompose();
    expect(parts.length).toBe(1);
    // 3 exposed fins add noticeable positive volume (typically 150–350 cm³ = 150,000–350,000 mm³)
    expect(fullSolid.volume()).toBeGreaterThan(hullSolid.volume() + 50_000);

    for (const p of parts) p.delete();
    fullSolid.delete();
    hullSolid.delete();
  });

  it('unions generic (non-FinDesign) fins cleanly into a single watertight solid', async () => {
    const raw = defaultBoardFins('twin', 'fcs-ii');
    const genericTwin = makeTestShortboard({
      ...raw,
      fins: raw.fins.map((f) => ({ ...f, design: undefined })),
    });
    const res = await exportBoardWithFinsStl(genericTwin, {
      targetFaceSize: 1.8,
      name: 'generic-twin',
    });
    expect(res.watertight).toBe(true);
    expect(res.finCount).toBe(2);
    expect(res.warnings).toEqual([]);

    const parsed = parseBinaryStl(res.stl);
    const m = await loadManifold();
    const mesh = new m.Mesh({
      numProp: 3,
      vertProperties: parsed.verts,
      triVerts: parsed.tris,
    });
    mesh.merge();
    const solid = new m.Manifold(mesh);
    expect(solid.status()).toBe('NoError');
    const parts = solid.decompose();
    expect(parts.length).toBe(1);
    for (const p of parts) p.delete();
    solid.delete();
  });

  it('handles twinzer (4 fins with designed main twin + canards) as one watertight shell', async () => {
    const cfg = defaultBoardFins('twinzer', 'futures');
    const b = makeTestShortboard(
      attachDesign(attachDesign(cfg, 0, defaultTwinFin('left')), 1, defaultTwinFin('right')),
    );
    const res = await exportBoardWithFinsStl(b, {
      targetFaceSize: 1.8,
      name: 'twinzer-cfd',
    });
    expect(res.watertight).toBe(true);
    expect(res.finCount).toBe(4);
    expect(res.warnings).toEqual([]);

    const parsed = parseBinaryStl(res.stl);
    const m = await loadManifold();
    const mesh = new m.Mesh({
      numProp: 3,
      vertProperties: parsed.verts,
      triVerts: parsed.tris,
    });
    mesh.merge();
    const solid = new m.Manifold(mesh);
    expect(solid.status()).toBe('NoError');
    const parts = solid.decompose();
    expect(parts.length).toBe(1);
    for (const p of parts) p.delete();
    solid.delete();
  });
});
