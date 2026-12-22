// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The pure half of `FinPreview3D` (docs/design/fin-designer.md, step 13): the fin's
 * meshes as three.js geometry, and where the camera looks from. Kept apart from the
 * component so it can be tested without WebGL.
 *
 * Frame: the kernel's fin frame (blade.ts), cm. X along the tab toward the nose, Y
 * across (a left fin's outside face toward +Y), Z up the blade from the tab top. The
 * scene keeps it, with the camera's up set to +Z, so nothing is rotated or re-centred:
 * the blade and tab stay where the kernel and the STEP/STL files put them.
 */
import {
  FIN_MESH_PREVIEW,
  finMesh,
  finOutward,
  panelNormal,
  panelOutward,
  type BoardMesh,
  type FinDesign,
} from '@openshaper/kernel';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  LinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
} from 'three';

/**
 * Crease angle (deg) above which adjacent faces split their vertex normals in the 3D
 * preview: keeps smooth foil curves and cylindrical bores shaded smoothly while stopping
 * 90° caps (the flat blade root cap, blunt edges, and tab walls/holes) from pulling face
 * normals sideways and causing a dark shadow band at the base or pillow-shading on the tab.
 */
const PREVIEW_CREASE_COS = Math.cos((45 * Math.PI) / 180);

/**
 * Kernel mesh → indexed Three.js BufferGeometry with crease-angle split normals (in place,
 * no centring). Smooth faces share vertices; sharp (> 45°) edges split normals cleanly.
 */
export const finMeshGeometry = (
  mesh: BoardMesh,
  extra?: { readonly thickMm: Float32Array; readonly offsetMm: Float32Array },
): BufferGeometry => {
  const srcPos = mesh.positions;
  const srcIdx = mesh.indices;
  const nVerts = srcPos.length / 3;
  const nTris = srcIdx.length / 3;

  // Raw (area-weighted) and unit face normals for every triangle.
  const fnx = new Float32Array(nTris);
  const fny = new Float32Array(nTris);
  const fnz = new Float32Array(nTris);
  const unx = new Float32Array(nTris);
  const uny = new Float32Array(nTris);
  const unz = new Float32Array(nTris);
  const adj: number[][] = Array.from({ length: nVerts }, () => []);

  for (let t = 0; t < nTris; t++) {
    const a = srcIdx[t * 3]!;
    const b = srcIdx[t * 3 + 1]!;
    const c = srcIdx[t * 3 + 2]!;
    adj[a]!.push(t);
    adj[b]!.push(t);
    adj[c]!.push(t);
    const ax = srcPos[a * 3]!;
    const ay = srcPos[a * 3 + 1]!;
    const az = srcPos[a * 3 + 2]!;
    const ux = srcPos[b * 3]! - ax;
    const uy = srcPos[b * 3 + 1]! - ay;
    const uz = srcPos[b * 3 + 2]! - az;
    const vx = srcPos[c * 3]! - ax;
    const vy = srcPos[c * 3 + 1]! - ay;
    const vz = srcPos[c * 3 + 2]! - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    fnx[t] = nx;
    fny[t] = ny;
    fnz[t] = nz;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      unx[t] = nx / len;
      uny[t] = ny / len;
      unz[t] = nz / len;
    }
  }

  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outThick: number[] = [];
  const outOffset: number[] = [];
  const outIdx = new Uint32Array(srcIdx.length);

  // Per original vertex, list of already-emitted split vertex indices and their unit normals.
  const emitted: { id: number; nx: number; ny: number; nz: number }[][] = Array.from(
    { length: nVerts },
    () => [],
  );

  for (let t = 0; t < nTris; t++) {
    const ux = unx[t]!;
    const uy = uny[t]!;
    const uz = unz[t]!;
    for (let corner = 0; corner < 3; corner++) {
      const k = t * 3 + corner;
      const v = srcIdx[k]!;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const t2 of adj[v]!) {
        const d = ux * unx[t2]! + uy * uny[t2]! + uz * unz[t2]!;
        if (d >= PREVIEW_CREASE_COS) {
          sx += fnx[t2]!;
          sy += fny[t2]!;
          sz += fnz[t2]!;
        }
      }
      const slen = Math.hypot(sx, sy, sz);
      const nx = slen > 1e-12 ? sx / slen : ux;
      const ny = slen > 1e-12 ? sy / slen : uy;
      const nz = slen > 1e-12 ? sz / slen : uz;

      const list = emitted[v]!;
      let found = -1;
      for (const e of list) {
        if (e.nx * nx + e.ny * ny + e.nz * nz > 0.9999) {
          found = e.id;
          break;
        }
      }
      if (found < 0) {
        found = outPos.length / 3;
        outPos.push(srcPos[v * 3]!, srcPos[v * 3 + 1]!, srcPos[v * 3 + 2]!);
        outNorm.push(nx, ny, nz);
        if (extra) {
          outThick.push(extra.thickMm[v]!);
          outOffset.push(extra.offsetMm[v]!);
        }
        list.push({ id: found, nx, ny, nz });
      }
      outIdx[k] = found;
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(outPos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(outNorm), 3));
  if (extra) {
    g.setAttribute('aThick', new BufferAttribute(new Float32Array(outThick), 1));
    g.setAttribute('aBladeY', new BufferAttribute(new Float32Array(outOffset), 1));
  }
  g.setIndex(new BufferAttribute(outIdx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
};

/** Default number of laminated plies shown in G10 3D display mode. */
export const DEFAULT_G10_LAYERS = 24;

/** Allowed range for the G10 3D layer count control. */
export const G10_LAYER_LIMITS = { min: 2, max: 80 } as const;

/**
 * Flat laminated G10 panel geometry for simulating a CNC-milled G10 fin in 3D:
 * plies are flat parallel 3D planes perpendicular to `normal`, so a cant line or
 * tilted panel cuts diagonally across the laminate exactly as a milled sheet does.
 */
export interface FinG10Sheet {
  /** Unit normal perpendicular to the flat G10 plies (fin world frame). */
  readonly normal: readonly [number, number, number];
  /** Orthonormal basis vectors in the sheet plane, aligned with `weaveAngle`. */
  readonly tangentU: readonly [number, number, number];
  readonly tangentV: readonly [number, number, number];
  /** Blade span along `normal` (mm). */
  readonly minMm: number;
  readonly maxMm: number;
  /** Sheet thickness (mm) that `g10Layers` divides across (`design.panel.thickness` when set, else blade span). */
  readonly thicknessMm: number;
  /** True when oriented to the design's configured CNC panel pose (`design.panel`). */
  readonly fromPanel: boolean;
}

/**
 * Compute the flat G10 sheet orientation and thickness span for a fin blade.
 *
 * When a CNC panel pose (`design.panel`) is set, plies align with that exact panel's
 * normal and thickness; otherwise they align with the blade's base cant/toe plane so a
 * single-cant fin mills flat-side-down and any cant line or twist slices cleanly across
 * flat planar plies.
 */
export const finG10Sheet = (d: FinDesign, bladePositions: Float32Array): FinG10Sheet => {
  const outward = finOutward(d.hand);
  const fromPanel = Boolean(d.panel);
  const raw = d.panel
    ? panelNormal({ angle: d.panel.angle, tilt: d.panel.tilt ?? 0 }, panelOutward(d))
    : panelNormal({ angle: -outward * (d.toe ?? 0), tilt: d.cant }, outward);
  // Orient normal outboard (+normal moves from inside face toward outside face), so
  // left and right fins mirror identically in G10 mode whether Panel fit is set or not.
  const n = new Vector3(raw.x * outward, raw.y * outward, raw.z * outward).normalize();

  const ref = Math.abs(n.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const u0 = new Vector3().crossVectors(ref, n).normalize();
  const v0 = new Vector3().crossVectors(n, u0).normalize();
  const weaveRad = ((d.weaveAngle ?? 0) * Math.PI) / 180;
  const cw = Math.cos(weaveRad);
  const sw = Math.sin(weaveRad);
  const u = new Vector3().addScaledVector(u0, cw).addScaledVector(v0, sw).normalize();
  const v = new Vector3().addScaledVector(u0, -sw).addScaledVector(v0, cw).normalize();

  let minMm = Infinity;
  let maxMm = -Infinity;
  for (let i = 0; i < bladePositions.length; i += 3) {
    const mm =
      (bladePositions[i]! * n.x + bladePositions[i + 1]! * n.y + bladePositions[i + 2]! * n.z) * 10;
    if (mm < minMm) minMm = mm;
    if (mm > maxMm) maxMm = mm;
  }
  if (!Number.isFinite(minMm)) {
    minMm = 0;
    maxMm = 8;
  }
  const bladeSpanMm = Math.max(0.5, maxMm - minMm);
  const thicknessMm = d.panel ? Math.max(0.5, d.panel.thickness * 10) : bladeSpanMm;
  return {
    normal: [n.x, n.y, n.z],
    tangentU: [u.x, u.y, u.z],
    tangentV: [v.x, v.y, v.z],
    minMm,
    maxMm,
    thicknessMm,
    fromPanel,
  };
};

export interface FinScene {
  readonly blade: BufferGeometry;
  readonly tab: BufferGeometry;
  /** Minimum and maximum local blade thickness across the mesh (mm), for Viridis/G10 shading. */
  readonly minThicknessMm: number;
  readonly maxThicknessMm: number;
  /** Flat CNC-milled G10 sheet plane and span for the G10 3D display mode. */
  readonly g10Sheet: FinG10Sheet;
  /** Centre and radius of everything, for framing (cm). */
  readonly center: [number, number, number];
  readonly radius: number;
  /** Everything's bounds (cm): what a section plane is sized to. */
  readonly min: [number, number, number];
  readonly max: [number, number, number];
  /**
   * The tab's centre line on the tab top, run on past both ends: the box's direction,
   * to judge a toe correction against (start and end, cm).
   */
  readonly tabAxis: [[number, number, number], [number, number, number]];
}

/**
 * Finer than the preview, for the zebra stripes: on the preview's mesh, the stripes wobble
 * with its facets on a face that is smooth.
 */
export const FIN_MESH_ZEBRA = { ...FIN_MESH_PREVIEW, rows: 120, stations: 64 };

/**
 * The fin's preview meshes (preview quality: a few ms, rebuilt per settled edit), or
 * finer ones for the zebra stripes.
 */
export const finScene = (d: FinDesign, fine = false): FinScene => {
  const m = finMesh(d, fine ? FIN_MESH_ZEBRA : FIN_MESH_PREVIEW);
  const nVerts = m.bladeThickness.length;
  const thickMm = new Float32Array(nVerts);
  const offsetMm = new Float32Array(nVerts);
  let minThicknessMm = Infinity;
  let maxThicknessMm = -Infinity;
  for (let i = 0; i < nVerts; i++) {
    const t = m.bladeThickness[i]! * 10;
    thickMm[i] = t;
    offsetMm[i] = m.bladeOffset[i]! * 10;
    if (t < minThicknessMm) minThicknessMm = t;
    if (t > maxThicknessMm) maxThicknessMm = t;
  }
  if (!Number.isFinite(minThicknessMm)) {
    minThicknessMm = 0.8;
    maxThicknessMm = 8.0;
  }
  const blade = finMeshGeometry(m.blade, { thickMm, offsetMm });
  const tab = finMeshGeometry(m.tab);
  const g10Sheet = finG10Sheet(d, m.blade.positions);
  const box = new Box3().copy(blade.boundingBox!).union(tab.boundingBox!);
  const c = box.getCenter(new Vector3());
  const t = tab.boundingBox!;
  const yc = (t.min.y + t.max.y) / 2;
  const reach = (t.max.x - t.min.x) * 0.25;
  return {
    blade,
    tab,
    minThicknessMm,
    maxThicknessMm,
    g10Sheet,
    center: [c.x, c.y, c.z],
    radius: box.getSize(new Vector3()).length() / 2,
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
    tabAxis: [
      [t.min.x - reach, yc, 0.001],
      [t.max.x + reach, yc, 0.001],
    ],
  };
};

/**
 * A section plane for the analysis view: `z` horizontal at a height, `x` upright at a
 * point along the base (cm, fin frame), and where it cuts the fin, as segment endpoints
 * from the kernel's `sliceMesh`.
 */
export interface FinSectionPlane {
  readonly axis: 'x' | 'z';
  readonly at: number;
  readonly cut: readonly number[];
}

/** How far a section plane runs past the fin on each side (cm). */
const PLANE_MARGIN = 1.5;

/**
 * The four corners of a section plane, sized to the scene with a margin: a horizontal
 * plane across x and y at its height, an upright one across y and z at its x.
 */
export const sectionPlaneCorners = (
  scene: Pick<FinScene, 'min' | 'max'>,
  plane: Pick<FinSectionPlane, 'axis' | 'at'>,
): [number, number, number][] => {
  const m = PLANE_MARGIN;
  const [x0, y0, z0] = scene.min.map((v) => v - m) as [number, number, number];
  const [x1, y1, z1] = scene.max.map((v) => v + m) as [number, number, number];
  const a = plane.at;
  return plane.axis === 'z'
    ? [
        [x0, y0, a],
        [x1, y0, a],
        [x1, y1, a],
        [x0, y1, a],
      ]
    : [
        [a, y0, z0],
        [a, y1, z0],
        [a, y1, z1],
        [a, y0, z1],
      ];
};

/** 3D blade display mode chosen in View options. */
export type FinDisplayMode = 'g10' | 'translucent' | 'shaded';

/** Resin tint in Translucent display mode. */
export type FinTranslucentTint = 'g10' | 'red' | 'amber';

/**
 * Where the preview looks from: beside the fin, from above (down the blade from the
 * tip), or the panel fit (from behind, along the panel the fin is cut from).
 */
export type FinPreviewView = 'side' | 'above' | 'panel';

/** Vertical field of view of the preview camera (deg). */
export const FIN_PREVIEW_FOV = 35;

/**
 * The panel fit view's field of view (deg): so narrow, from so far back, that it is all
 * but flat, and the fin's leading and trailing edges line up with the panel drawn
 * across it, as on a drawing.
 */
export const FIN_PANEL_VIEW_FOV = 1;

/** The panel's outline in the panel fit view, and how it sits. */
export interface FinPanelOutline {
  /** The fin turned in the panel, seen from above (deg): the view looks along the panel. */
  readonly angle: number;
  /** The panel's cross-section round the fin, four corners (cm, fin frame). */
  readonly corners: readonly (readonly [number, number, number])[];
  /** Whether the fin fits: green if so, orange if not. */
  readonly fits: boolean;
}

/**
 * Where the camera sits to frame the whole fin: looking at the outside face (so a right
 * fin is seen from −Y), a little from behind and above, far enough back that a sphere
 * of `radius` fills the view with some margin.
 */
export const finCameraPosition = (
  center: readonly [number, number, number],
  radius: number,
  outward: 1 | -1,
  aspect = 1,
  view: FinPreviewView = 'side',
  panelAngle = 0,
): [number, number, number] => {
  // From above: straight down the blade from past its tip, the tab's axis across the
  // view, so a toe correction shows as the blade turned against it. The panel fit:
  // from behind the fin, level, along the panel (turned with the fin's angle in it).
  const a = (panelAngle * Math.PI) / 180;
  const dir =
    view === 'above'
      ? new Vector3(0, 0, 1)
      : view === 'panel'
        ? new Vector3(-Math.cos(a), -Math.sin(a), 0)
        : new Vector3(-0.35, outward, 0.4).normalize();
  const fov = view === 'panel' ? FIN_PANEL_VIEW_FOV : FIN_PREVIEW_FOV;
  const half = ((fov / 2) * Math.PI) / 180;
  // Fit the narrower of the vertical and horizontal fields.
  const fit = Math.min(half, Math.atan(Math.tan(half) * aspect));
  const dist = (radius / Math.sin(fit)) * 1.1;
  return [center[0] + dir.x * dist, center[1] + dir.y * dist, center[2] + dir.z * dist];
};

/** Stripes across the zebra texture: many, as a fin's faces point within a narrow range of directions. */
export const ZEBRA_STRIPES = 48;

/**
 * The zebra stripes (owner request, 2026-11: the surface's smoothness, seen): a matcap
 * texture of upright black and white stripes. A matcap colours each point by which way
 * its face points, as seen from the camera, so each stripe follows the points facing one
 * band of directions. Over a smooth face the stripes run on unbroken and bend gently; at a
 * crease they break, and where the face's curvature jumps they kink. Soft-edged (a pixel
 * or two), so a stripe's edge doesn't shimmer.
 */
export const zebraTexture = (size = 1024, stripes = ZEBRA_STRIPES): DataTexture => {
  const data = new Uint8Array(size * size * 4);
  for (let x = 0; x < size; x++) {
    // Distance into the stripe from its nearer edge, in pixels: a smooth step over ~1.5 px.
    const f = ((x + 0.5) / size) * stripes;
    const into = (0.5 - Math.abs((f % 1) - 0.5)) * (size / stripes);
    const light = Math.floor(f) % 2 === 0;
    const w = Math.min(1, into / 1.5);
    const v = Math.round(255 * (light ? 0.5 + 0.5 * w : 0.5 - 0.5 * w) * 0.92 + 10);
    for (let y = 0; y < size; y++) {
      const k = (y * size + x) * 4;
      data[k] = v;
      data[k + 1] = v;
      data[k + 2] = v;
      data[k + 3] = 255;
    }
  }
  const t = new DataTexture(data, size, size, RGBAFormat);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
};
