// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * 3D view for OpenFinShaper's "Fit Fins" overlay.
 *
 * Displays a read-only surfboard blank (`tessellateBoard`), seated OpenFinShaper fin
 * blades (`boardFinMesh`), bottom box/plug footprints (`finBoxPatches`), extruded
 * internal box cavities (visible when the blank is translucent or sliced), and an
 * interactive analytical Slice plane (`x` cross-section or `y` longitudinal) that cuts
 * through the blank, boxes, and blades in real time.
 */
import {
  boardFinMesh,
  finBoxPatches,
  finCavities,
  getLength,
  getMaxThickness,
  getMaxWidth,
  planOutline,
  resolveFins,
  tessellateBoard,
  type BezierBoard,
  type BoardMesh,
  type FinCavity,
} from '@openshaper/kernel';
import { GizmoHelper, OrbitControls } from '@react-three/drei';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  OrthographicCamera,
  Quaternion,
  Vector3,
} from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { BoardViewcube } from './BoardViewcube';
import {
  objectCenteredRotation,
  rotateViewAboutOrigin,
  startsOrbit,
} from './object-centered-navigation';
import { orthographicZoomFor, upForViewDirection } from './view-framing';

export type BoardSliceAxis = 'x' | 'y';

export type BoardLightingPreset = 'shaping-bay' | 'raking' | 'studio' | 'bright';

export const BOARD_LIGHTING_PRESETS: readonly BoardLightingPreset[] = [
  'shaping-bay',
  'raking',
  'studio',
  'bright',
];

export const BOARD_LIGHTING_LABELS: Record<BoardLightingPreset, string> = {
  'shaping-bay': 'Shaping bay',
  raking: 'Raking',
  studio: 'Studio',
  bright: 'Bright',
};

export interface BoardSliceConfig {
  readonly on: boolean;
  readonly axis: BoardSliceAxis;
  /** Plane coordinate in board space (cm): x ∈ [0, length] or y ∈ [-halfW, +halfW]. */
  readonly at: number;
}

export interface FitBoard3DViewProps {
  board: BezierBoard;
  selectedFin: number | null;
  onSelectFin?: (index: number | null) => void;
  /** Translucent hull so internal fin boxes/cavities show through. */
  translucent?: boolean;
  /** Show bottom fin box/plug patches and internal cavity shells (default true). */
  showBoxes?: boolean;
  /** Lighting rig preset for inspecting contours, channels, and rails. */
  lighting?: BoardLightingPreset;
  /** Analytical slice plane (cuts blank, fin boxes, and fin blades). */
  slice?: BoardSliceConfig | null;
  className?: string;
}

const DEFAULT_FACE_SIZE = 1.0;
const FIN_COLOR = '#22D3EE';
const FIN_SELECTED_COLOR = '#F59E0B';
const BOX_COLOR = '#181B22';
const CAVITY_COLOR = '#FB7185';
const GIZMO_MARGIN = 56;
const FLIP_BUTTON_SIZE = 56;
const VIEWCUBE_HIT_EXTENT = 2 * GIZMO_MARGIN;
const FLIP_ABOUT_LENGTH = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI);

interface LightingRig {
  readonly boardColor: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly ambient: number;
  readonly hemi?: { readonly sky: string; readonly ground: string; readonly intensity: number };
  readonly dirs: readonly {
    readonly pos: [number, number, number];
    readonly intensity: number;
    readonly color?: string;
  }[];
}

const LIGHTING_RIGS: Record<BoardLightingPreset, LightingRig> = {
  'shaping-bay': {
    boardColor: '#D0DBE6',
    roughness: 0.36,
    metalness: 0.03,
    ambient: 0.14,
    hemi: { sky: '#CBD5E1', ground: '#334155', intensity: 0.24 },
    dirs: [
      { pos: [10, 230, -32], intensity: 0.95, color: '#F8FAFC' },
      { pos: [-25, -230, 38], intensity: 0.52, color: '#E2E8F0' },
      { pos: [-210, 30, -85], intensity: 0.34, color: '#BAE6FD' },
    ],
  },
  raking: {
    boardColor: '#C8D4E0',
    roughness: 0.24,
    metalness: 0.06,
    ambient: 0.06,
    hemi: { sky: '#94A3B8', ground: '#1E293B', intensity: 0.12 },
    dirs: [
      { pos: [40, 260, -24], intensity: 1.35, color: '#FFFFFF' },
      { pos: [-160, -180, -45], intensity: 0.22, color: '#7DD3FC' },
    ],
  },
  studio: {
    boardColor: '#DAE3EC',
    roughness: 0.42,
    metalness: 0.02,
    ambient: 0.26,
    hemi: { sky: '#E2E8F0', ground: '#475569', intensity: 0.26 },
    dirs: [
      { pos: [110, 140, -180], intensity: 0.82, color: '#FFFDF8' },
      { pos: [-120, -120, 160], intensity: 0.52, color: '#E2E8F0' },
      { pos: [0, 180, 70], intensity: 0.32, color: '#BAE6FD' },
    ],
  },
  bright: {
    boardColor: '#E4ECF4',
    roughness: 0.48,
    metalness: 0.02,
    ambient: 0.52,
    dirs: [
      { pos: [120, 140, 220], intensity: 0.85 },
      { pos: [-120, -140, -180], intensity: 0.65 },
      { pos: [0, 180, -90], intensity: 0.35 },
    ],
  },
};

/** Convert a kernel BoardMesh to Three.js BufferGeometry without centering. */
const rawGeometry = (mesh: BoardMesh): BufferGeometry => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(mesh.positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(mesh.normals), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(mesh.indices), 1));
  g.computeBoundingBox();
  return g;
};

/** Slice any BoardMesh by plane `x = at` or `y = at`, returning flat xyz segment pairs. */
const sliceMeshAxis = (mesh: BoardMesh, axis: BoardSliceAxis, at: number): number[] => {
  const k = axis === 'x' ? 0 : 1;
  const p = mesh.positions;
  const out: number[] = [];
  const hit: number[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    hit.length = 0;
    for (let e = 0; e < 3; e++) {
      const a = mesh.indices[i + e]! * 3;
      const b = mesh.indices[i + ((e + 1) % 3)]! * 3;
      const da = p[a + k]! - at;
      const db = p[b + k]! - at;
      if ((da < 0 && db >= 0) || (da >= 0 && db < 0)) {
        const t = da / (da - db);
        hit.push(
          p[a]! + (p[b]! - p[a]!) * t,
          p[a + 1]! + (p[b + 1]! - p[a + 1]!) * t,
          p[a + 2]! + (p[b + 2]! - p[a + 2]!) * t,
        );
      }
    }
    if (hit.length === 6) out.push(...hit);
  }
  return out;
};

/** Extrude each fin cavity's deepest step upward into the blank as a simple prism mesh. */
const buildCavityShellMesh = (c: FinCavity): BoardMesh => {
  const deepest = c.steps.reduce((m, s) => (s.depth > m.depth ? s : m));
  const ring = planOutline(c, deepest);
  const n = ring.length;
  const positions: number[] = [];
  const indices: number[] = [];
  const z0 = c.origin.z;
  const ax = c.axis;
  // Bottom ring (0..n-1), top/floor ring (n..2n-1)
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    positions.push(p.x, p.y, z0);
  }
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    positions.push(
      p.x + ax.x * deepest.depth,
      p.y + ax.y * deepest.depth,
      z0 + ax.z * deepest.depth,
    );
  }
  // Side walls
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, j, n + j, i, n + j, n + i);
  }
  // Top cap fan from centroid
  const cx = c.origin.x + ax.x * deepest.depth;
  const cy = c.origin.y + ax.y * deepest.depth;
  const cz = z0 + ax.z * deepest.depth;
  const cIdx = 2 * n;
  positions.push(cx, cy, cz);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(cIdx, n + i, n + j);
  }
  const normals = new Float32Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    normals,
  };
};

function OrthographicFit({ span, frameKey }: { span: number; frameKey: string }) {
  const { camera, size, invalidate } = useThree();
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!(camera instanceof OrthographicCamera) || size.width <= 0) return;
    const key = `${frameKey}|${size.width}`;
    if (applied.current === key) return;
    applied.current = key;
    camera.zoom = orthographicZoomFor(size.width, span);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, span, frameKey, invalidate]);
  return null;
}

function Navigation({ flipSeq }: { flipSeq: number }) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, gl, invalidate } = useThree();

  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let prevX = 0;
    let prevY = 0;

    const onDown = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const inCube =
        rect.right - e.clientX < VIEWCUBE_HIT_EXTENT &&
        rect.bottom - e.clientY < VIEWCUBE_HIT_EXTENT;
      if (inCube || !startsOrbit(e)) return;
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
      el.setPointerCapture(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const controls = controlsRef.current;
      if (!controls) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      const denom = Math.max(1, Math.min(el.clientWidth, el.clientHeight));
      const eye = camera.position.clone().sub(controls.target);
      const q = objectCenteredRotation(eye, camera.up, -dx / denom, dy / denom);
      rotateViewAboutOrigin(camera, controls.target, q);
      controls.update();
      invalidate();
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };

    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
  }, [camera, gl, invalidate]);

  const appliedFlip = useRef(flipSeq);
  useEffect(() => {
    if (flipSeq === appliedFlip.current) return;
    appliedFlip.current = flipSeq;
    const controls = controlsRef.current;
    if (!controls) return;
    rotateViewAboutOrigin(camera, controls.target, FLIP_ABOUT_LENGTH);
    controls.update();
    invalidate();
  }, [flipSeq, camera, invalidate]);

  const snapToView = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const controls = controlsRef.current;
    if (!controls) return null;
    const target = controls.target;
    const radius = camera.position.distanceTo(target) || 300;
    const direction = event.object.position.lengthSq()
      ? event.object.position.clone()
      : event.face?.normal.clone();
    if (!direction?.lengthSq()) return null;
    direction.normalize();
    camera.position.copy(target).addScaledVector(direction, radius);
    camera.up.set(...upForViewDirection(direction));
    camera.lookAt(target);
    controls.update();
    invalidate();
    return null;
  };

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableRotate={false}
        enableDamping={false}
        screenSpacePanning
      />
      <GizmoHelper alignment="bottom-right" margin={[GIZMO_MARGIN, GIZMO_MARGIN]}>
        <BoardViewcube
          onClick={snapToView}
          color="#0F172A"
          hoverColor="#1E293B"
          textColor="#22D3EE"
          strokeColor="#22D3EE"
        />
      </GizmoHelper>
    </>
  );
}

const SLICE_LINE_WIDTH = 2.25;

const LineOverlay = memo(function LineOverlay({
  segments,
  color,
  lineWidth = SLICE_LINE_WIDTH,
  renderOrder = 2,
}: {
  segments: number[];
  color: string;
  lineWidth?: number;
  renderOrder?: number;
}) {
  const { size, invalidate } = useThree();
  const material = useMemo(() => {
    const m = new LineMaterial({
      color,
      linewidth: lineWidth,
      depthTest: false,
      depthWrite: false,
      worldUnits: false,
    });
    m.resolution.set(Math.max(1, size.width), Math.max(1, size.height));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolution synced in effect below
  }, [color, lineWidth]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    material.resolution.set(Math.max(1, size.width), Math.max(1, size.height));
    invalidate();
  }, [material, size.width, size.height, invalidate]);

  const geometry = useMemo(() => {
    if (segments.length < 6) return null;
    const g = new LineSegmentsGeometry();
    g.setPositions(segments);
    return g;
  }, [segments]);
  useEffect(() => () => geometry?.dispose(), [geometry]);

  const line = useMemo(() => {
    if (!geometry) return null;
    const l = new LineSegments2(geometry, material);
    l.renderOrder = renderOrder;
    return l;
  }, [geometry, material, renderOrder]);

  if (!line) return null;
  return <primitive object={line} />;
});

const FitBoardScene = memo(function FitBoardScene({
  board,
  selectedFin,
  onSelectFin,
  translucent,
  showBoxes,
  lighting,
  slice,
  flipSeq,
}: {
  board: BezierBoard;
  selectedFin: number | null;
  onSelectFin?: (index: number | null) => void;
  translucent: boolean;
  showBoxes: boolean;
  lighting: BoardLightingPreset;
  slice: BoardSliceConfig | null;
  flipSeq: number;
}) {
  // Board geometry is read-only inside Fit Fins: tessellate once per board hull identity.
  const hullMesh = useMemo(
    () => tessellateBoard(board, { targetFaceSize: DEFAULT_FACE_SIZE }),
    [board.outline, board.bottom, board.deck, board.crossSections, board.channels, board.swallow],
  );

  const { hullGeo, offset, bounds } = useMemo(() => {
    const g = rawGeometry(hullMesh);
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const cx = (bb.min.x + bb.max.x) / 2;
    const cy = (bb.min.y + bb.max.y) / 2;
    const cz = (bb.min.z + bb.max.z) / 2;
    return {
      hullGeo: g,
      offset: [-cx, -cy, -cz] as [number, number, number],
      bounds: {
        minX: bb.min.x,
        maxX: bb.max.x,
        minY: bb.min.y,
        maxY: bb.max.y,
        minZ: bb.min.z,
        maxZ: bb.max.z,
      },
    };
  }, [hullMesh]);
  useEffect(() => () => hullGeo.dispose(), [hullGeo]);

  // Fin blades & box patches (recomputed cheaply when fins change).
  const finMeshes = useMemo(
    () => resolveFins(board).map((fin) => boardFinMesh(board, fin)),
    [board],
  );
  const finGeos = useMemo(() => finMeshes.map(rawGeometry), [finMeshes]);
  useEffect(() => () => finGeos.forEach((g) => g.dispose()), [finGeos]);

  const boxGeos = useMemo(() => finBoxPatches(board).map(rawGeometry), [board]);
  useEffect(() => () => boxGeos.forEach((g) => g.dispose()), [boxGeos]);

  const cavityMeshes = useMemo(
    () => finCavities(board).map(buildCavityShellMesh),
    [board],
  );
  const cavityGeos = useMemo(() => cavityMeshes.map(rawGeometry), [cavityMeshes]);
  useEffect(() => () => cavityGeos.forEach((g) => g.dispose()), [cavityGeos]);

  // Slice plane cut curves (hull + fins + cavities).
  const sliceCuts = useMemo(() => {
    if (!slice?.on) return null;
    const hullSegs = sliceMeshAxis(hullMesh, slice.axis, slice.at);
    const finSegs: number[] = [];
    for (const m of finMeshes) finSegs.push(...sliceMeshAxis(m, slice.axis, slice.at));
    const cavitySegs: number[] = [];
    if (showBoxes) {
      for (const m of cavityMeshes) cavitySegs.push(...sliceMeshAxis(m, slice.axis, slice.at));
    }
    return { hullSegs, finSegs, cavitySegs };
  }, [slice, hullMesh, finMeshes, cavityMeshes, showBoxes]);

  const seeThrough = translucent || Boolean(slice?.on);
  const span = Math.max(getLength(board), getMaxWidth(board), getMaxThickness(board)) * 1.15;
  const frameKey = `${getLength(board).toFixed(1)}-${getMaxWidth(board).toFixed(1)}`;

  const padY = Math.max(8, (bounds.maxY - bounds.minY) * 0.15);
  const padZ = Math.max(14, (bounds.maxZ - bounds.minZ) * 0.6);
  const planeW = bounds.maxY - bounds.minY + 2 * padY;
  const planeH = bounds.maxZ - bounds.minZ + 2 * padZ;
  const planeL = bounds.maxX - bounds.minX + 16;
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midY = (bounds.minY + bounds.maxY) / 2;
  const midZ = (bounds.minZ + bounds.maxZ) / 2 - 4;

  const handleFinClick = (index: number) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelectFin?.(index);
  };

  const rig = LIGHTING_RIGS[lighting];

  return (
    <>
      <OrthographicFit span={span} frameKey={frameKey} />
      <Navigation flipSeq={flipSeq} />
      <ambientLight intensity={rig.ambient} />
      {rig.hemi && (
        <hemisphereLight args={[rig.hemi.sky, rig.hemi.ground, rig.hemi.intensity]} />
      )}
      {rig.dirs.map((d, i) => (
        <directionalLight
          key={`dir-${lighting}-${i}`}
          position={d.pos}
          intensity={d.intensity}
          color={d.color ?? '#FFFFFF'}
        />
      ))}

      <group position={offset}>
        {/* Read-only board hull */}
        <mesh geometry={hullGeo}>
          <meshStandardMaterial
            color={rig.boardColor}
            roughness={rig.roughness}
            metalness={rig.metalness}
            side={DoubleSide}
            transparent={seeThrough}
            opacity={seeThrough ? 0.34 : 1}
            depthWrite={!seeThrough}
          />
        </mesh>

        {/* Seated OpenFinShaper fin blades */}
        {finGeos.map((g, i) => (
          <mesh key={`fin-${i}`} geometry={g} onClick={handleFinClick(i)}>
            <meshStandardMaterial
              color={selectedFin === i ? FIN_SELECTED_COLOR : FIN_COLOR}
              roughness={0.32}
              metalness={0.04}
              side={DoubleSide}
            />
          </mesh>
        ))}

        {/* Bottom fin box/plug surface patches */}
        {showBoxes &&
          boxGeos.map((g, i) => (
            <mesh key={`box-${i}`} geometry={g} renderOrder={1}>
              <meshStandardMaterial
                color={BOX_COLOR}
                roughness={0.6}
                side={DoubleSide}
                polygonOffset
                polygonOffsetFactor={-2}
                polygonOffsetUnits={-2}
              />
            </mesh>
          ))}

        {/* Internal box depth cavities (visible when blank is translucent or sliced) */}
        {showBoxes &&
          seeThrough &&
          cavityGeos.map((g, i) => (
            <mesh key={`cav-${i}`} geometry={g}>
              <meshStandardMaterial
                color={CAVITY_COLOR}
                transparent
                opacity={0.42}
                roughness={0.5}
                side={DoubleSide}
                depthWrite={false}
              />
            </mesh>
          ))}

        {/* Analytical Slice plane & intersection curves */}
        {slice?.on && sliceCuts && (
          <group>
            {slice.axis === 'x' ? (
              <mesh position={[slice.at, midY, midZ]} rotation={[0, Math.PI / 2, 0]}>
                <planeGeometry args={[planeH, planeW]} />
                <meshBasicMaterial
                  color="#38BDF8"
                  transparent
                  opacity={0.12}
                  side={DoubleSide}
                  depthWrite={false}
                />
              </mesh>
            ) : (
              <mesh position={[midX, slice.at, midZ]} rotation={[Math.PI / 2, 0, 0]}>
                <planeGeometry args={[planeL, planeH]} />
                <meshBasicMaterial
                  color="#38BDF8"
                  transparent
                  opacity={0.12}
                  side={DoubleSide}
                  depthWrite={false}
                />
              </mesh>
            )}
            <LineOverlay segments={sliceCuts.hullSegs} color="#38BDF8" renderOrder={3} />
            <LineOverlay segments={sliceCuts.cavitySegs} color="#FB7185" renderOrder={4} />
            <LineOverlay segments={sliceCuts.finSegs} color="#FBBF24" renderOrder={5} />
          </group>
        )}
      </group>
    </>
  );
});

export function FitBoard3DView({
  board,
  selectedFin,
  onSelectFin,
  translucent = false,
  showBoxes = true,
  lighting = 'shaping-bay',
  slice = null,
  className = 'h-full w-full',
}: FitBoard3DViewProps) {
  const [flipSeq, setFlipSeq] = useState(0);
  // Start looking at the bottom of the board from an angled tail-3/4 vantage so the
  // fins, boxes, and channels are immediately clear on launch.
  return (
    <div className={`relative ${className}`}>
      <Canvas
        orthographic
        frameloop="demand"
        camera={{ position: [-180, -140, -160], near: -2000, far: 4000, up: [0, 0, -1] }}
        dpr={[1, 2]}
        className="h-full w-full"
        onPointerMissed={() => onSelectFin?.(null)}
      >
        <color attach="background" args={['#07101C']} />
        <FitBoardScene
          board={board}
          selectedFin={selectedFin}
          onSelectFin={onSelectFin}
          translucent={translucent}
          showBoxes={showBoxes}
          lighting={lighting}
          slice={slice}
          flipSeq={flipSeq}
        />
      </Canvas>
      <button
        type="button"
        title="Flip deck / bottom (180°)"
        aria-label="Flip deck or bottom view"
        onClick={() => setFlipSeq((s) => s + 1)}
        style={{
          right: GIZMO_MARGIN - FLIP_BUTTON_SIZE / 2,
          bottom: GIZMO_MARGIN + 46,
          width: FLIP_BUTTON_SIZE,
        }}
        className="absolute z-10 rounded border border-border bg-card/85 px-2 py-1 text-[11px] font-medium text-foreground backdrop-blur hover:bg-muted"
      >
        Flip
      </button>
    </div>
  );
}
