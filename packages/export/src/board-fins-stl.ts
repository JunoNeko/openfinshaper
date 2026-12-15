// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Watertight binary STL export of a surfboard blank with all mounted fin blades
 * unioned into one single-shell solid for CFD modelling and 3D analysis.
 *
 * - **No plug, box, tab, or cavity geometry**: exports only the hydrodynamic outer hull
 *   (`tessellateBoard`, channels included) unioned with the blade portion of every
 *   mounted fin (`resolveFins`).
 * - **Zero fin-root gaps**: each fin blade's root cross-section is extended cleanly into
 *   the hull across local rocker, concave, vee, and channels (strictly clamped below the
 *   deck) and Boolean-unioned with Manifold (`manifold-3d`, Apache-2.0) so the seam
 *   conforms seamlessly to the curved bottom with outward-pointing normals and no
 *   internal faces.
 * - **Units**: millimetres (`mm`, 10× kernel cm) by default — matching OpenFinShaper's
 *   fin STL and standard CAD/CFD import conventions.
 *
 * Separate entry point (`@openshaper/export/board-fins-stl`) so `manifold-3d` WASM is
 * only loaded when the user exports a board + fins STL.
 */
import Module, { type Manifold, type ManifoldToplevel, type Mat4 } from 'manifold-3d';
import {
  boardChannels,
  boardFinMesh,
  bottomZAt,
  channelDepthAt,
  deckZAt,
  DEG_TO_RAD,
  FIN_MIN_THICKNESS,
  finDotX,
  finMesh,
  finOutward,
  NO_LAMINATE,
  resolveFins,
  tabCentreY,
  tessellateBoard,
  tessellationSteps,
  type BezierBoard,
  type BoardMesh,
  type FinDesign,
  type ResolvedFin,
} from '@openshaper/kernel';
import { FIN_BRAND } from './brand';
import { SHEET_UNIT, type SheetUnit } from './construction/units';
import { encodeBinaryStl, writeMesh } from './stl';

let loading: Promise<ManifoldToplevel> | null = null;

/**
 * Load the Manifold WebAssembly solid modeller once. In a browser pass Vite's resolved
 * `manifold.wasm?url`; in Node/Vitest leave omitted so Emscripten locates it on disk.
 */
export const loadManifold = (wasmUrl?: string): Promise<ManifoldToplevel> => {
  loading ??= Module(wasmUrl ? { locateFile: () => wasmUrl } : undefined).then((m) => {
    m.setup();
    return m;
  });
  return loading;
};

export interface BoardFinsStlOptions {
  /** Coordinate unit written into the binary STL. Default `'mm'` (10× kernel cm). */
  unit?: SheetUnit;
  /** Target triangle edge size (cm) for the hull mesh. Default `0.5` (5 mm). */
  targetFaceSize?: number;
  /** Name written into the 80-byte STL header. Default `'board-fins'`. */
  name?: string;
  /** Where `manifold.wasm` is served in a browser build. */
  wasmUrl?: string;
}

export interface BoardFinsStlResult {
  /** Binary STL bytes (84-byte header + 50 bytes per triangle). */
  readonly stl: Uint8Array;
  /** Output coordinate unit (`'mm'` or `'in'`). */
  readonly unit: SheetUnit;
  /** Number of mounted fin blades included in the export. */
  readonly finCount: number;
  /** Total triangle count written into the STL. */
  readonly triangleCount: number;
  /** True when hull and fin blades were Boolean-unioned into a single watertight manifold. */
  readonly watertight: boolean;
  /** Non-fatal export notices (e.g. if a non-manifold imported hull fell back to multi-shell). */
  readonly warnings: readonly string[];
}

/** Fine default matching OpenShaper's board STL (5 mm target faces on rails/nose/tail). */
const DEFAULT_FACE_SIZE = 0.5;

/** Crisp CFD-grade blade mesh resolution: smooth leading edges without huge file bloat. */
const CFD_FIN_MESH = {
  rows: 100,
  stations: 72,
  tipGap: 0.01,
  arcTolerance: 0.001,
  laminate: NO_LAMINATE,
  minThickness: FIN_MIN_THICKNESS,
} as const;

/** Minimum root extension into the hull (cm) so rocker/concave never leave a root slit. */
const MIN_ROOT_EMBED_CM = 0.45;
/** Extra margin above the maximum local bottom rise along the fin base (cm). */
const ROOT_EMBED_MARGIN_CM = 0.35;
/** Overlap into the blade root (cm) so the root collar unions cleanly with zero coplanar seam. */
const ROOT_COLLAR_OVERLAP_CM = 0.06;
/** Height above z = 0 where the blade root cross-section is sliced (cm). */
const ROOT_SLICE_Z_CM = 0.03;

/** Signed volume of a closed triangle mesh; negative indicates inward winding. */
const signedVolume = ({ positions: p, indices: ix }: BoardMesh): number => {
  let v = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t]! * 3;
    const b = ix[t + 1]! * 3;
    const c = ix[t + 2]! * 3;
    v +=
      p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) -
      p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) +
      p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v / 6;
};

/** Convert a closed kernel `BoardMesh` into a `Manifold`, ensuring outward winding. */
const meshToManifold = (m: ManifoldToplevel, mesh: BoardMesh): Manifold => {
  const indices = new Uint32Array(mesh.indices.length);
  if (signedVolume(mesh) < 0) {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      indices[i] = mesh.indices[i]!;
      indices[i + 1] = mesh.indices[i + 2]!;
      indices[i + 2] = mesh.indices[i + 1]!;
    }
  } else {
    indices.set(mesh.indices);
  }
  const shape = new m.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(mesh.positions),
    triVerts: indices,
  });
  // Weld coincident seam/cap vertices into shared topology for Manifold.
  shape.merge();
  return new m.Manifold(shape);
};

/**
 * Compute how far (cm) a fin's root collar should extend upward into the hull so the
 * Boolean union seals seamlessly against local rocker, concave, vee, and channels without
 * ever poking through the deck.
 */
const computeRootEmbedCm = (b: BezierBoard, fin: ResolvedFin, surface: number, pitch: number): number => {
  const channels = boardChannels(b);
  const root = fin.baseLine.aft;
  const fx = fin.baseLine.fore.x - root.x;
  const fy = fin.baseLine.fore.y - root.y;
  const baseLen = Math.hypot(fx, fy) || fin.spec.base;
  const half = baseLen / 2;
  const ps = Math.sin(pitch);

  let maxGap = 0;
  let minDeckClear = Infinity;
  const samples = 9;
  for (let i = 0; i <= samples; i++) {
    const frac = i / samples;
    const x = root.x + fx * frac;
    const y = Math.abs(root.y + fy * frac);
    const sAlong = frac * baseLen - half;
    const rootPlaneZ = surface + sAlong * ps;
    const bz = bottomZAt(b, x, y);
    const dz = deckZAt(b, x, y);
    const ch = channels.length > 0 ? channelDepthAt(channels, x, y) : 0;
    if (Number.isFinite(bz)) {
      const actualBottomZ = bz + ch;
      if (actualBottomZ - rootPlaneZ > maxGap) maxGap = actualBottomZ - rootPlaneZ;
    }
    if (Number.isFinite(dz)) {
      const deckClear = dz - rootPlaneZ;
      if (deckClear < minDeckClear) minDeckClear = deckClear;
    }
  }

  const desired = Math.max(MIN_ROOT_EMBED_CM, maxGap + ROOT_EMBED_MARGIN_CM);
  const deckCap = Number.isFinite(minDeckClear) && minDeckClear > 0.4 ? minDeckClear * 0.55 : 1.2;
  return Math.max(0.2, Math.min(desired, deckCap));
};

/**
 * Rigid placement parameters for a fin on a board — matches `boardFinMesh` in
 * `@openshaper/kernel` (`fin-board.ts`) exactly.
 */
const finPlacementFrame = (b: BezierBoard, fin: ResolvedFin, d: FinDesign) => {
  const te = finDotX(d);
  const yc = tabCentreY(d);
  const out = finOutward(d.hand);
  const fx = fin.baseLine.fore.x - fin.baseLine.aft.x;
  const fy = fin.baseLine.fore.y - fin.baseLine.aft.y;
  const len = Math.hypot(fx, fy) || 1;
  const ax = fx / len;
  const ay = fy / len;
  const side = fin.side === 0 ? -1 : fin.side;
  const ox = -ay * side;
  const oy = ax * side;
  const plug = fin.plugCant * DEG_TO_RAD;
  const cos = Math.cos(plug);
  const sin = Math.sin(plug);
  const root = fin.baseLine.aft;
  const z0 = bottomZAt(b, fin.center.x, Math.abs(fin.center.y));
  const surface = Number.isFinite(z0) ? z0 : fin.surfaceZ;
  const half = fin.spec.base / 2;
  const dx = Math.min(0.5, half / 2) || 0.5;
  const zAt = (x: number) => bottomZAt(b, x, Math.abs(fin.center.y));
  const slope = (zAt(fin.center.x + dx) - zAt(fin.center.x - dx)) / (2 * dx);
  const pitch = Number.isFinite(slope) ? Math.atan(slope) : fin.pitch;
  const pc = Math.cos(pitch);
  const ps = Math.sin(pitch);

  const a0 = -out * cos * yc;
  const h0 = out * sin * yc;
  const sAlong0 = -(te + half);
  const along0 = half + sAlong0 * pc + h0 * ps;

  // Column-major 4×4 matching `boardFinMesh` vertex transform exactly.
  const mat: Mat4 = [
    ax * pc,
    ay * pc,
    ps,
    0,
    ax * (-out * sin * ps) + ox * (out * cos),
    ay * (-out * sin * ps) + oy * (out * cos),
    out * sin * pc,
    0,
    ax * (cos * ps) + ox * sin,
    ay * (cos * ps) + oy * sin,
    -cos * pc,
    0,
    root.x + ax * along0 + ox * a0,
    root.y + ay * along0 + oy * a0,
    surface + sAlong0 * ps - h0 * pc,
    1,
  ];
  return { mat, surface, pitch };
};

/**
 * Build a watertight, root-embedded Manifold solid for an OpenFinShaper `FinDesign`
 * blade (blade only — no fin tab) in board coordinates (cm).
 */
const designedBladeSolid = (
  m: ManifoldToplevel,
  b: BezierBoard,
  fin: ResolvedFin,
  d: FinDesign,
): Manifold | null => {
  const bladeMesh = finMesh(d, CFD_FIN_MESH).blade;
  const localBlade = meshToManifold(m, bladeMesh);
  if (localBlade.status() !== 'NoError' || localBlade.isEmpty()) {
    localBlade.delete();
    return null;
  }

  const { mat, surface, pitch } = finPlacementFrame(b, fin, d);
  const embedCm = computeRootEmbedCm(b, fin, surface, pitch);

  // Extrude the exact airfoil root cross-section upward into the hull (local -Z) so the
  // subsequent union with the board seals flush along curved rocker, concave, and channels.
  let withRoot = localBlade;
  const rootSection = localBlade.slice(ROOT_SLICE_Z_CM);
  if (!rootSection.isEmpty()) {
    const collar = rootSection
      .extrude(embedCm + ROOT_COLLAR_OVERLAP_CM)
      .translate([0, 0, -embedCm]);
    const combined = localBlade.add(collar);
    collar.delete();
    if (combined.status() === 'NoError' && !combined.isEmpty()) {
      localBlade.delete();
      withRoot = combined;
    } else {
      combined.delete();
    }
  }
  rootSection.delete();

  const placed = withRoot.transform(mat);
  withRoot.delete();
  if (placed.status() !== 'NoError' || placed.isEmpty()) {
    placed.delete();
    return null;
  }
  return placed;
};

/** Foil lateral offsets for generic (non-FinDesign) blades, matching `fins.ts`. */
const genericFoilOffsets = (foil: ResolvedFin['foil']): [number, number] => {
  switch (foil) {
    case 'flat':
      return [0, 1];
    case '80/20':
      return [-0.2, 0.8];
    case '50/50':
    default:
      return [-0.5, 0.5];
  }
};

/** Min/max along-base x where a generic silhouette polygon crosses depth `v`. */
const genericChordAtDepth = (
  template: readonly { readonly x: number; readonly y: number }[],
  v: number,
): [number, number] | null => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < template.length; i++) {
    const a = template[i]!;
    const b = template[(i + 1) % template.length]!;
    if (a.y === b.y) continue;
    const t = (v - a.y) / (b.y - a.y);
    if (t < 0 || t > 1) continue;
    const x = a.x + (b.x - a.x) * t;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return Number.isFinite(lo) && hi > lo ? [lo, hi] : null;
};

/**
 * Build a strictly watertight, root-embedded Manifold solid for a generic template fin
 * (when `fin.design` is undefined). Uses closed non-degenerate rings with a small finite
 * leading/trailing thickness (0.2 mm) so Manifold accepts it cleanly without zero-area
 * seam triangles.
 */
const genericBladeSolid = (
  m: ManifoldToplevel,
  b: BezierBoard,
  fin: ResolvedFin,
): Manifold | null => {
  const { template, cant, side, surfaceZ, maxThickness, foil } = fin;
  let maxD = 0;
  for (const p of template) if (p.y > maxD) maxD = p.y;
  if (maxD <= 1e-4) return null;

  const fx = fin.baseLine.fore.x - fin.baseLine.aft.x;
  const fy = fin.baseLine.fore.y - fin.baseLine.aft.y;
  const baseLen = Math.hypot(fx, fy) || 1;
  const bx = fx / baseLen;
  const by = fy / baseLen;
  const outwardY = side === 0 ? 1 : side;
  const cantRad = cant * DEG_TO_RAD;
  const downY = Math.sin(cantRad) * (side === 0 ? 0 : side);
  const downZ = -Math.cos(cantRad);
  const root = fin.baseLine.aft;
  const half = baseLen / 2;
  const pc = Math.cos(fin.pitch);
  const ps = Math.sin(fin.pitch);
  const [innerFrac, outerFrac] = genericFoilOffsets(foil);
  const embedCm = computeRootEmbedCm(b, fin, surfaceZ, fin.pitch);

  const place = (along: number, depth: number, lateral: number): [number, number, number] => {
    const s = along - half;
    const down = -downZ * depth;
    const a = half + s * pc + down * ps;
    return [
      root.x + bx * a,
      root.y + by * a + downY * depth + outwardY * lateral,
      surfaceZ + s * ps - down * pc,
    ];
  };

  const depthLevels = 24;
  const chordSamples = 18; // interior foil stations along each face
  const minEdge = 0.02; // 0.2 mm minimum edge thickness for clean manifold topology

  // Depth rows: embedded root (-embedCm), root (0), then up to 99.2% of tip depth.
  const depths: number[] = [-embedCm];
  for (let j = 0; j < depthLevels; j++) {
    const f = j / (depthLevels - 1);
    depths.push(f * maxD * 0.992);
  }

  const positions: number[] = [];
  const rings: number[][] = [];
  const baseChord = genericChordAtDepth(template, 0) ?? [0, baseLen];

  for (let r = 0; r < depths.length; r++) {
    const v = depths[r]!;
    const f = Math.max(0, v) / maxD;
    const chord = v <= 0 ? baseChord : (genericChordAtDepth(template, v) ?? baseChord);
    const [uTrail, uLead] = chord;
    const taper = Math.max(0.08, 1 - 0.82 * f * f);
    const ring: number[] = [];

    // Outer face: leading (p = 0) -> trailing (p = 1)
    for (let k = 0; k < chordSamples; k++) {
      const p = k / (chordSamples - 1);
      const along = uLead + (uTrail - uLead) * p;
      const th = Math.max(minEdge, maxThickness * taper * Math.sin(Math.PI * Math.pow(p, 0.7)));
      const [px, py, pz] = place(along, v, outerFrac * th);
      ring.push(positions.length / 3);
      positions.push(px, py, pz);
    }
    // Inner face: trailing (p = 1) -> leading (p = 0), strictly distinct from outer vertices
    for (let k = chordSamples - 1; k >= 0; k--) {
      const p = k / (chordSamples - 1);
      const along = uLead + (uTrail - uLead) * p;
      const th = Math.max(minEdge, maxThickness * taper * Math.sin(Math.PI * Math.pow(p, 0.7)));
      const lat = innerFrac === 0 ? -minEdge * 0.5 : innerFrac * th;
      const [px, py, pz] = place(along, v, lat);
      ring.push(positions.length / 3);
      positions.push(px, py, pz);
    }
    rings.push(ring);
  }

  const n = rings[0]!.length;
  const indices: number[] = [];
  // Side strips between consecutive rings
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r]!;
    const r1 = rings[r + 1]!;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      indices.push(r0[j]!, r0[j1]!, r1[j1]!);
      indices.push(r0[j]!, r1[j1]!, r1[j]!);
    }
  }
  // Cap embedded root (r = 0) and tip (r = last) as face-to-face strips across the foil.
  const capStrip = (ring: readonly number[], reverse: boolean) => {
    for (let k = 0; k < chordSamples - 1; k++) {
      const o0 = ring[k]!;
      const o1 = ring[k + 1]!;
      const i0 = ring[n - 1 - k]!;
      const i1 = ring[n - 2 - k]!;
      if (reverse) {
        indices.push(o0, i0, i1, o0, i1, o1);
      } else {
        indices.push(o0, i1, i0, o0, o1, i1);
      }
    }
  };
  capStrip(rings[0]!, true);
  capStrip(rings[rings.length - 1]!, false);

  const mesh: BoardMesh = {
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    indices: new Uint32Array(indices),
  };
  const solid = meshToManifold(m, mesh);
  if (solid.status() !== 'NoError' || solid.isEmpty()) {
    solid.delete();
    return null;
  }
  return solid;
};

/** Extract scaled STL facets (normal + 3 vertices) from a Manifold solid. */
const facetsOfManifold = (solid: Manifold, scale: number): number[] => {
  const mesh = solid.getMesh();
  const v = mesh.vertProperties;
  const np = mesh.numProp;
  const t = mesh.triVerts;
  const out: number[] = [];
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i]! * np;
    const b = t[i + 1]! * np;
    const c = t[i + 2]! * np;
    const ax = v[a]! * scale;
    const ay = v[a + 1]! * scale;
    const az = v[a + 2]! * scale;
    const bx = v[b]! * scale;
    const by = v[b + 1]! * scale;
    const bz = v[b + 2]! * scale;
    const cx = v[c]! * scale;
    const cy = v[c + 1]! * scale;
    const cz = v[c + 2]! * scale;
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const wx = cx - ax;
    const wy = cy - ay;
    const wz = cz - az;
    const nx = uy * wz - uz * wy;
    const ny = uz * wx - ux * wz;
    const nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz);
    if (l <= 0) continue;
    out.push(nx / l, ny / l, nz / l, ax, ay, az, bx, by, bz, cx, cy, cz);
  }
  return out;
};

/**
 * Export the surfboard blank + all mounted fin blades (no plugs, boxes, or cavities) as
 * a single binary STL suitable for CFD meshing and hydrodynamic analysis.
 */
export const exportBoardWithFinsStl = async (
  board: BezierBoard,
  opts: BoardFinsStlOptions = {},
): Promise<BoardFinsStlResult> => {
  const unit: SheetUnit = opts.unit ?? 'mm';
  const scale = SHEET_UNIT[unit].factor;
  const faceSize = opts.targetFaceSize ?? DEFAULT_FACE_SIZE;
  const name = opts.name ?? 'board-fins';
  const warnings: string[] = [];

  const steps = tessellationSteps(board, faceSize);
  const hullMesh = tessellateBoard(board, steps);
  const fins = resolveFins(board);

  const m = await loadManifold(opts.wasmUrl);
  const hull = meshToManifold(m, hullMesh);

  if (hull.status() === 'NoError' && !hull.isEmpty()) {
    const finSolids: Manifold[] = [];
    const fallbackFins: BoardMesh[] = [];
    for (let i = 0; i < fins.length; i++) {
      const fin = fins[i]!;
      const solid = fin.design
        ? designedBladeSolid(m, board, fin, fin.design)
        : genericBladeSolid(m, board, fin);
      if (solid) {
        finSolids.push(solid);
      } else {
        fallbackFins.push(boardFinMesh(board, fin));
        const label = fin.spec.name ?? `Fin #${i + 1}`;
        warnings.push(
          `${label} could not be Boolean-unioned cleanly and was appended as a separate shell.`,
        );
      }
    }

    let combined = hull;
    if (finSolids.length > 0) {
      const all = [hull, ...finSolids];
      const unioned = m.Manifold.union(all);
      for (const s of finSolids) s.delete();
      if (unioned.status() === 'NoError' && !unioned.isEmpty()) {
        hull.delete();
        combined = unioned;
      } else {
        unioned.delete();
        warnings.push(
          'Boolean union failed on this hull/fin combination; exported as multi-shell STL instead.',
        );
        for (const fin of fins) fallbackFins.push(boardFinMesh(board, fin));
      }
    }

    const facets = facetsOfManifold(combined, scale);
    combined.delete();
    for (const fb of fallbackFins) writeMesh(facets, fb, scale);

    const headerName = `${name} (${unit})`;
    return {
      stl: encodeBinaryStl(facets, headerName, FIN_BRAND.product),
      unit,
      finCount: fins.length,
      triangleCount: facets.length / 12,
      watertight: fallbackFins.length === 0,
      warnings,
    };
  }

  // Fallback for non-manifold imported boards: emit outward-wound hull + blade shells.
  const status = hull.status();
  hull.delete();
  warnings.push(
    `Board mesh was not a closed manifold (${status}); exported hull and fin blades as separate shells (no plugs/boxes).`,
  );
  const facets: number[] = [];
  writeMesh(facets, hullMesh, scale);
  for (const fin of fins) writeMesh(facets, boardFinMesh(board, fin), scale);

  const headerName = `${name} (${unit})`;
  return {
    stl: encodeBinaryStl(facets, headerName, FIN_BRAND.product),
    unit,
    finCount: fins.length,
    triangleCount: facets.length / 12,
    watertight: false,
    warnings,
  };
};
