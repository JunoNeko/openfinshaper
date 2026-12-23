// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Lazy-loaded 3D CAD file loader for OpenFinShaper: reads STEP (`.step`/`.stp`),
 * IGES (`.igs`/`.iges`), and binary/ASCII STL (`.stl`) files into raw centimetre
 * meshes ready for `@openshaper/kernel`'s `reconstructFinFromMeshes`.
 *
 * Kept in its own dynamically imported module so `occt-import-js` and its WASM binary
 * are only fetched when the user chooses **Open → Import 3D fin (STEP, IGES, STL)…**.
 */
import type { ImportMesh3D } from '@openshaper/kernel';
import occtimportjs, { type OcctModule } from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';

export type CadImportFormat = 'step' | 'iges' | 'stl';

export const CAD_ACCEPT = '.step,.stp,.igs,.iges,.stl';

export class CadImportError extends Error {}

let cachedOcct: Promise<OcctModule> | null = null;

const getOcct = (): Promise<OcctModule> => {
  if (!cachedOcct) {
    cachedOcct = occtimportjs({
      locateFile: () => wasmUrl,
    });
  }
  return cachedOcct;
};

/** Detect CAD format from file name (with content sniffing fallback). */
export const detectCadFormat = (fileName: string, bytes: Uint8Array): CadImportFormat => {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.step') || lower.endsWith('.stp')) return 'step';
  if (lower.endsWith('.igs') || lower.endsWith('.iges')) return 'iges';
  if (lower.endsWith('.stl')) return 'stl';
  const head = new TextDecoder('ascii').decode(bytes.subarray(0, Math.min(256, bytes.length)));
  if (head.includes('ISO-10303-21')) return 'step';
  if (/^.{72}S\s*1\b/m.test(head)) return 'iges';
  throw new CadImportError('Unsupported 3D file. Choose a .step, .stp, .igs, .iges, or .stl file.');
};

/** Parse a binary or ASCII STL buffer (assumed millimetres → converted to cm). */
export const parseStlToCm = (bytes: Uint8Array, name: string): ImportMesh3D => {
  const mmToCm = 0.1;
  // Binary STL check: 80-byte header + uint32 triangle count + 50 bytes per triangle.
  if (bytes.byteLength >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === bytes.byteLength && triCount > 0) {
      const positions = new Float32Array(triCount * 9);
      const indices = new Uint32Array(triCount * 3);
      let off = 84;
      for (let t = 0; t < triCount; t++) {
        off += 12; // skip facet normal
        for (let v = 0; v < 3; v++) {
          const base = t * 9 + v * 3;
          positions[base] = view.getFloat32(off, true) * mmToCm;
          positions[base + 1] = view.getFloat32(off + 4, true) * mmToCm;
          positions[base + 2] = view.getFloat32(off + 8, true) * mmToCm;
          off += 12;
          indices[t * 3 + v] = t * 3 + v;
        }
        off += 2; // attribute byte count
      }
      return { name, positions, indices };
    }
  }

  // ASCII STL fallback.
  const text = new TextDecoder('utf-8').decode(bytes);
  const verts: number[] = [];
  for (const m of text.matchAll(
    /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g,
  )) {
    verts.push(Number(m[1]) * mmToCm, Number(m[2]) * mmToCm, Number(m[3]) * mmToCm);
  }
  const triCount = Math.floor(verts.length / 9);
  if (triCount === 0) {
    throw new CadImportError('Could not read any triangles from this STL file.');
  }
  const positions = new Float32Array(verts.slice(0, triCount * 9));
  const indices = new Uint32Array(triCount * 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  return { name, positions, indices };
};

/**
 * Load a STEP, IGES, or STL file into centimetre meshes ready for
 * {@link reconstructFinFromMeshes}.
 */
export async function loadCadFile(file: File): Promise<{
  readonly format: CadImportFormat;
  readonly fileName: string;
  readonly meshes: readonly ImportMesh3D[];
}> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = detectCadFormat(file.name, bytes);

  if (format === 'stl') {
    const stem = file.name.replace(/\.stl$/i, '');
    return { format, fileName: file.name, meshes: [parseStlToCm(bytes, stem || 'STL mesh')] };
  }

  const occt = await getOcct();
  const params = {
    linearUnit: 'millimeter' as const,
    linearDeflectionType: 'bounding_box_ratio' as const,
    linearDeflection: 0.001,
    angularDeflection: 0.25,
  };
  const res =
    format === 'step' ? occt.ReadStepFile(bytes, params) : occt.ReadIgesFile(bytes, params);

  if (!res.success || res.meshes.length === 0) {
    throw new CadImportError(
      `Could not read any 3D geometry from this ${format.toUpperCase()} file. Check that it contains solid or surface bodies.`,
    );
  }

  const meshes: ImportMesh3D[] = res.meshes
    .filter((m) => m.attributes.position.array.length >= 9 && m.index.array.length >= 3)
    .map((m, idx) => {
      const srcPos = m.attributes.position.array;
      const positions = new Float32Array(srcPos.length);
      for (let i = 0; i < srcPos.length; i++) positions[i] = srcPos[i]! * 0.1; // mm -> cm
      const srcIdx = m.index.array;
      const indices = new Uint32Array(srcIdx.length);
      for (let i = 0; i < srcIdx.length; i++) indices[i] = srcIdx[i]!;
      return {
        name: m.name?.trim() || `Solid ${idx + 1}`,
        positions,
        indices,
      };
    });

  if (meshes.length === 0) {
    throw new CadImportError(`No triangulated solids found in this ${format.toUpperCase()} file.`);
  }
  return { format, fileName: file.name, meshes };
}
