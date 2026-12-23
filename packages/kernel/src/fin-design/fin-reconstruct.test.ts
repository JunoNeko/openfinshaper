// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { defaultCutaway } from './fin-cutaway';
import { defaultFinDesign, defaultKeel, defaultTwinFin } from './fin-defaults';
import { finMesh, FIN_MESH_PREVIEW } from './fin-mesh';
import { finReadouts } from './fin-readouts';
import { hintsFromFileName, reconstructFinFromMeshes, type ImportMesh3D } from './fin-reconstruct';
import { validateFinDesign } from './fin-rules';

/** Convert a FinDesign's blade + tab meshes into raw ImportMesh3D solids (optionally flipped in X). */
const designToImportMeshes = (
  d: ReturnType<typeof defaultFinDesign>,
  flipX = false,
): ImportMesh3D[] => {
  const m = finMesh(d, FIN_MESH_PREVIEW);
  const copy = (pos: Float32Array) => {
    const out = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      out[i] = flipX ? -pos[i]! : pos[i]!;
      out[i + 1] = pos[i + 1]!;
      out[i + 2] = pos[i + 2]!;
    }
    return out;
  };
  return [
    {
      name: 'blade',
      positions: copy(m.blade.positions),
      indices: new Uint32Array(m.blade.indices),
    },
    { name: 'tab', positions: copy(m.tab.positions), indices: new Uint32Array(m.tab.indices) },
  ];
};

describe('reconstructFinFromMeshes', () => {
  it('round-trips a default side fin (even with reversed X axis) within tight tolerance', () => {
    const src = defaultFinDesign('side', 'left');
    const srcRead = finReadouts(src);
    const res = reconstructFinFromMeshes(designToImportMeshes(src, true), {
      fileName: 'Thruster-Left-Futures.step',
    });
    expect(res.selectedSolidIndex).toBe(0);
    expect(res.detectedSymmetric).toBe(false);
    expect(res.issues).toEqual([]);
    expect(validateFinDesign(res.design)).toEqual([]);

    const gotRead = finReadouts(res.design);
    expect(gotRead.depth).toBeCloseTo(srcRead.depth, 1);
    expect(gotRead.rootChord).toBeCloseTo(srcRead.rootChord, 0);
    expect(Math.abs(res.design.cant - src.cant)).toBeLessThan(0.6);
    expect(res.fit.rmsMm).toBeLessThan(0.25);
  });

  it('detects a symmetric centre fin cleanly within 0.2 mm RMS', () => {
    const src = defaultFinDesign('centre');
    const res = reconstructFinFromMeshes(designToImportMeshes(src));
    expect(res.detectedSymmetric).toBe(true);
    expect(res.design.position).toBe('centre');
    expect(res.design.hand).toBeNull();
    expect(res.design.section.inside).toBeNull();
    expect(res.issues).toEqual([]);
    expect(res.fit.rmsMm).toBeLessThan(0.2);
  });

  it('reconstructs a raised-rear twin fin and keel without breaking validation', () => {
    for (const src of [defaultTwinFin('left'), defaultKeel('right')]) {
      const res = reconstructFinFromMeshes(designToImportMeshes(src), {
        hand: src.hand!,
      });
      expect(res.detectedRaisedRear).toBe(true);
      expect(res.issues).toEqual([]);
      expect(res.fit.rmsMm).toBeLessThan(0.65);
    }
  });

  it('detects a cant line bend on a fin whose upper blade leans differently from its base', () => {
    const base = defaultFinDesign('side', 'left');
    const bent = {
      ...base,
      cant: 0,
      base: 'gbox' as const,
      cantLines: [{ height: 0.5, cant: -6, toe: 0, transition: 0.15 }],
    };
    const res = reconstructFinFromMeshes(designToImportMeshes(bent), {
      base: 'gbox',
      hand: 'left',
    });
    expect(res.detectedCantLine).toBe(true);
    expect(res.design.cantLines).toHaveLength(1);
    expect(res.design.cantLines![0]!.cant).toBeLessThan(-3);
    expect(res.issues).toEqual([]);
    expect(res.fit.rmsMm).toBeLessThan(0.25);
  });

  it('detects and reconstructs a straight-through rear-base cutaway cleanly', () => {
    const base = defaultFinDesign('side', 'left');
    const src = { ...base, cutaway: defaultCutaway(base) };
    const res = reconstructFinFromMeshes(designToImportMeshes(src), {
      fileName: 'Cutaway-Side-Left-Futures.step',
    });
    expect(res.detectedCutaway).toBe(true);
    expect(res.design.cutaway).toBeDefined();
    expect(res.issues).toEqual([]);
    expect(res.fit.rmsMm).toBeLessThan(0.35);
    expect(finReadouts(res.design).rootChord).toBeCloseTo(finReadouts(src).rootChord, 0);
  });

  it('extracts helpful defaults from filenames', () => {
    expect(hintsFromFileName('BW-500-TWIN-Left-GBOX-2026.3.step')).toEqual({
      hand: 'left',
      position: 'side',
      base: 'gbox',
    });
    expect(hintsFromFileName('Center-Futures-Fin.igs')).toEqual({
      position: 'centre',
      base: 'futures-centre',
    });
  });
});
