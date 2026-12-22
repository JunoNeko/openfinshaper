// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A 3D preview of a fin design: the foiled blade and its tab, orbitable
 * (docs/design/fin-designer.md, step 13). Presentational: the app passes the design to
 * show, and passes the *settled* one (not every move of a drag), so the mesh is
 * rebuilt per edit rather than per pointer move.
 *
 * Renders on demand (`frameloop="demand"`). The camera frames the fin on first show and
 * whenever `frameKey` changes (a new fin), never on an edit, so a view the user has
 * orbited to stays put while they work, like the 2D panes.
 *
 * Display modes (View options):
 * - **G10** (default): jade-mint fiberglass with soft planar lamination ply rings and weave.
 * - **Translucent**: backlit Beer-Lambert optical thickness absorption (thick = deep/opaque, thin = bright).
 * - **Shaded**: light-grey matte studio clay for foil curvature and section-cut clarity.
 *
 * Analysis overlays:
 * - **Sections** (`sections`): loads the see-through Shaded view (unless Zebra/Viridis is on)
 *   and draws each cut as a crisp contrasting screen-space outline without an obstructing plane quad.
 * - **Zebra** (`zebra`): high-resolution matcap stripes to inspect surface fairness.
 * - **Viridis** (`viridis`): perceptually uniform local thickness heatmap across the 3D blade.
 *
 * Orientation cube (`FinViewcube`): bottom-left gizmo to snap to any face, edge, or corner
 * (clicking TOP replaces the old "View from above" button).
 */
import { finOutward, type FinDesign, type FinHand } from '@openshaper/kernel';
import { GizmoHelper, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { BufferGeometry, DoubleSide, FrontSide, PerspectiveCamera, Vector3 } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import {
  DEFAULT_G10_LAYERS,
  FIN_PANEL_VIEW_FOV,
  FIN_PREVIEW_FOV,
  G10_LAYER_LIMITS,
  finCameraPosition,
  finScene,
  type FinDisplayMode,
  type FinPanelOutline,
  type FinPreviewView,
  type FinScene,
  type FinSectionPlane,
  type FinTranslucentTint,
  zebraTexture,
} from './fin-preview';
import { createFinBladeMaterial, DISPLAY_MODE_ID, sectionCutColor, TINT_ID } from './fin-shader';
import { FinViewcube, upForFinViewDirection } from './FinViewcube';

export interface FinPreview3DProps {
  design: FinDesign | null;
  /** Change it to re-frame the camera (a new fin). */
  frameKey?: string | number;
  /**
   * Beside the fin (default), from above, or the panel fit; changing it re-frames the
   * camera. The panel fit needs `panel`: without one it is seen from beside.
   */
  view?: FinPreviewView;
  /** Surface display mode from View options (default `'shaded'`). */
  displayMode?: FinDisplayMode;
  /** Resin tint when `displayMode` is `'translucent'` (default `'g10'`). */
  translucentTint?: FinTranslucentTint;
  /** Number of laminated plies across the milled G10 sheet in G10 mode (default 24). */
  g10Layers?: number;
  /** When true (default), studio lighting follows the camera so both sides of the fin stay lit. */
  lightFollow?: boolean;
  /** The panel's outline, drawn in the panel fit view. */
  panel?: FinPanelOutline | null;
  /**
   * Section analysis: the blade switches to translucent Shaded view (unless Zebra/Viridis is on)
   * and each cut is drawn as a crisp contrasting outline. Null or absent when off.
   */
  sections?: readonly FinSectionPlane[] | null;
  /** Zebra stripes on the blade, to see how smooth it is (fin-preview.ts, zebraTexture). */
  zebra?: boolean;
  /** Viridis thickness heatmap on the 3D blade. */
  viridis?: boolean;
  /** Called when the user clicks the orientation cube while in Panel fit view. */
  onExitPanel?: () => void;
  /** Reports the active blade mesh's min and max thickness (mm) for legends. */
  onThicknessRange?: (minMm: number, maxMm: number) => void;
  background?: string;
  bladeColor?: string;
  tabColor?: string;
}

// Camera-relative light directions (when lightFollow = true)
const CAM_STUDIO_KEY = new Vector3(0.42, 0.52, 0.75).normalize();
const CAM_STUDIO_FILL = new Vector3(-0.62, -0.25, 0.74).normalize();
const CAM_CLAY_KEY = new Vector3(0.55, 0.45, 0.7).normalize();
const CAM_CLAY_FILL = new Vector3(-0.6, -0.3, 0.55).normalize();

// Fixed world-space light directions (when lightFollow = false)
const WORLD_STUDIO_KEY = new Vector3(0.45, 0.72, 0.55).normalize();
const WORLD_STUDIO_FILL = new Vector3(-0.55, -0.45, 0.35).normalize();
const WORLD_CLAY_KEY = new Vector3(0.55, 0.68, 0.48).normalize();
const WORLD_CLAY_FILL = new Vector3(-0.55, -0.45, -0.25).normalize();

/** Puts the camera on the fin whenever `frameKey` or `view` changes. */
function Framer({
  scene,
  frameKey,
  outward,
  view,
  panelAngle,
}: {
  scene: FinScene;
  frameKey: unknown;
  outward: 1 | -1;
  view: FinPreviewView;
  panelAngle: number;
}) {
  const { camera, controls, size, invalidate } = useThree();
  const framed = useRef<unknown>(Symbol('never'));
  useEffect(() => {
    const orbit = controls as ComponentRef<typeof OrbitControls> | null;
    const key = `${String(frameKey)}|${view}|${view === 'panel' ? panelAngle : ''}`;
    if (!orbit || framed.current === key || size.width === 0) return;
    framed.current = key;
    const [x, y, z] = finCameraPosition(
      scene.center,
      scene.radius,
      outward,
      size.width / size.height,
      view,
      panelAngle,
    );
    if (camera instanceof PerspectiveCamera) {
      camera.fov = view === 'panel' ? FIN_PANEL_VIEW_FOV : FIN_PREVIEW_FOV;
      camera.near = view === 'panel' ? 1 : 0.1;
      camera.far = view === 'panel' ? 10000 : 2000;
      camera.updateProjectionMatrix();
    }
    if (view === 'above') camera.up.set(1, 0, 0);
    else camera.up.set(0, 0, 1);
    camera.position.set(x, y, z);
    orbit.target.set(...scene.center);
    orbit.update();
    invalidate();
  }, [
    frameKey,
    view,
    panelAngle,
    scene,
    outward,
    camera,
    controls,
    size.width,
    size.height,
    invalidate,
  ]);
  return null;
}

/** Custom shader blade mesh: handles G10, Translucent, Shaded, and Viridis cleanly. */
function ShaderBlade({
  scene,
  mode,
  tint,
  g10Layers,
  lightFollow,
  translucentForSections,
}: {
  scene: FinScene;
  mode: FinDisplayMode | 'viridis';
  tint: FinTranslucentTint;
  g10Layers: number;
  lightFollow: boolean;
  translucentForSections: boolean;
}) {
  const { invalidate } = useThree();
  const material = useMemo(() => createFinBladeMaterial(), []);
  const tmpRight = useMemo(() => new Vector3(), []);
  const tmpUp = useMemo(() => new Vector3(), []);
  const tmpFwd = useMemo(() => new Vector3(), []);
  const tmpOut = useMemo(() => new Vector3(), []);

  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const layers = Math.max(
      G10_LAYER_LIMITS.min,
      Math.min(G10_LAYER_LIMITS.max, Math.round(g10Layers)),
    );
    const { normal, tangentU, tangentV, minMm, thicknessMm } = scene.g10Sheet;
    const plyPitchMm = thicknessMm / layers;
    // Shift origin by half a ply so a flat inside face sits cleanly in the middle of ply 0
    // rather than flickering on an integer ply seam.
    const sheetOriginMm = minMm - 0.5 * plyPitchMm;

    material.uniforms.uMode!.value = DISPLAY_MODE_ID[mode];
    material.uniforms.uTint!.value = TINT_ID[tint];
    (material.uniforms.uSheetNormal!.value as Vector3).set(normal[0], normal[1], normal[2]);
    (material.uniforms.uSheetU!.value as Vector3).set(tangentU[0], tangentU[1], tangentU[2]);
    (material.uniforms.uSheetV!.value as Vector3).set(tangentV[0], tangentV[1], tangentV[2]);
    material.uniforms.uSheetOriginMm!.value = sheetOriginMm;
    material.uniforms.uPlyPitch!.value = plyPitchMm;
    material.uniforms.uMinThick!.value = scene.minThicknessMm;
    material.uniforms.uMaxThick!.value = scene.maxThicknessMm;
    material.uniforms.uAlpha!.value = translucentForSections ? 0.35 : 1.0;
    material.side = translucentForSections ? FrontSide : DoubleSide;
    material.transparent = translucentForSections;
    material.depthWrite = !translucentForSections;
    material.needsUpdate = true;
    invalidate();
  }, [
    material,
    mode,
    tint,
    g10Layers,
    scene.g10Sheet,
    scene.minThicknessMm,
    scene.maxThicknessMm,
    translucentForSections,
    invalidate,
  ]);

  useFrame(({ camera }) => {
    const uStudioKey = material.uniforms.uStudioKey!.value as Vector3;
    const uStudioFill = material.uniforms.uStudioFill!.value as Vector3;
    const uKeyDir = material.uniforms.uKeyDir!.value as Vector3;
    const uFillDir = material.uniforms.uFillDir!.value as Vector3;
    if (lightFollow) {
      camera.matrixWorld.extractBasis(tmpRight, tmpUp, tmpFwd);
      const fromCam = (local: Vector3, dst: Vector3) => {
        tmpOut
          .set(0, 0, 0)
          .addScaledVector(tmpRight, local.x)
          .addScaledVector(tmpUp, local.y)
          .addScaledVector(tmpFwd, local.z)
          .normalize();
        dst.copy(tmpOut);
      };
      fromCam(CAM_STUDIO_KEY, uStudioKey);
      fromCam(CAM_STUDIO_FILL, uStudioFill);
      fromCam(CAM_CLAY_KEY, uKeyDir);
      fromCam(CAM_CLAY_FILL, uFillDir);
    } else {
      uStudioKey.copy(WORLD_STUDIO_KEY);
      uStudioFill.copy(WORLD_STUDIO_FILL);
      uKeyDir.copy(WORLD_CLAY_KEY);
      uFillDir.copy(WORLD_CLAY_FILL);
    }
  });

  return (
    <>
      {translucentForSections && (
        // Depth-only front-face prepass prevents alpha-blending order stripes across mesh rings.
        <mesh geometry={scene.blade} renderOrder={0}>
          <meshBasicMaterial
            colorWrite={false}
            depthWrite
            side={FrontSide}
            polygonOffset
            polygonOffsetFactor={1}
            polygonOffsetUnits={1}
          />
        </mesh>
      )}
      <mesh
        geometry={scene.blade}
        material={material}
        renderOrder={translucentForSections ? 1 : 0}
      />
    </>
  );
}

/** Crisp screen-space section-cut outline (no solid obstructing plane quad). */
function SectionCutLine({
  plane,
  color,
  lineWidth = 2,
}: {
  plane: FinSectionPlane;
  color: string;
  lineWidth?: number;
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
    if (plane.cut.length < 6) return null;
    const g = new LineSegmentsGeometry();
    g.setPositions(plane.cut as number[]);
    return g;
  }, [plane.cut]);
  useEffect(() => () => geometry?.dispose(), [geometry]);

  const line = useMemo(() => {
    if (!geometry) return null;
    const l = new LineSegments2(geometry, material);
    l.renderOrder = 2;
    return l;
  }, [geometry, material]);

  if (!line) return null;
  return <primitive object={line} />;
}

/** Bottom-left orientation cube that snaps the OrbitControls camera to any face, edge, or corner. */
function ViewcubeRig({
  scene,
  hand,
  view,
  onExitPanel,
}: {
  scene: FinScene;
  hand: FinHand | null;
  view: FinPreviewView;
  onExitPanel?: () => void;
}) {
  const { camera, controls, size, invalidate } = useThree();
  const compact = size.width < 320 || size.height < 240;
  if (size.width < 150 || size.height < 130) return null;

  const snapToView = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const orbit = controls as ComponentRef<typeof OrbitControls> | null;
    if (!orbit) return null;
    const direction = event.object.position.lengthSq()
      ? event.object.position.clone()
      : event.face?.normal.clone();
    if (!direction?.lengthSq()) return null;
    direction.normalize();

    const target = orbit.target;
    let dist = camera.position.distanceTo(target);
    if (view === 'panel' || !(dist > 0.1)) {
      if (camera instanceof PerspectiveCamera) {
        camera.fov = FIN_PREVIEW_FOV;
        camera.near = 0.1;
        camera.far = 2000;
        camera.updateProjectionMatrix();
      }
      const half = ((FIN_PREVIEW_FOV / 2) * Math.PI) / 180;
      const fit = Math.min(
        half,
        Math.atan(Math.tan(half) * (size.width / Math.max(1, size.height))),
      );
      dist = (scene.radius / Math.sin(fit)) * 1.1;
      target.set(...scene.center);
      onExitPanel?.();
    }
    camera.position.copy(target).addScaledVector(direction, dist);
    camera.up.set(...upForFinViewDirection(direction));
    camera.lookAt(target);
    orbit.update();
    invalidate();
    return null;
  };

  const margin = compact ? 44 : 56;
  return (
    <GizmoHelper alignment="bottom-right" margin={[margin, margin]}>
      <FinViewcube onClick={snapToView} hand={hand} scale={compact ? 42 : 60} />
    </GizmoHelper>
  );
}

/** The panel's outline, over everything, so the fin can't hide it. */
function PanelOutline({ panel }: { panel: FinPanelOutline }) {
  const geometry = useMemo(
    () =>
      new BufferGeometry().setFromPoints(
        panel.corners.flatMap((p, i) => [
          new Vector3(...p),
          new Vector3(...panel.corners[(i + 1) % panel.corners.length]!),
        ]),
      ),
    [panel.corners],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry} renderOrder={3}>
      <lineBasicMaterial color={panel.fits ? PANEL_FIT : PANEL_OVER} depthTest={false} />
    </lineSegments>
  );
}

const PANEL_FIT = '#8A9BB3';
const PANEL_OVER = '#F97316';

/** A faint line along the tab's centre: the box's direction. */
function TabAxis({
  from,
  to,
}: {
  from: readonly [number, number, number];
  to: readonly [number, number, number];
}) {
  const geometry = useMemo(
    () => new BufferGeometry().setFromPoints([new Vector3(...from), new Vector3(...to)]),
    [from, to],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#8A9BB3" transparent opacity={0.8} />
    </lineSegments>
  );
}

export function FinPreview3D({
  design,
  frameKey,
  view: wanted = 'side',
  displayMode = 'shaded',
  translucentTint = 'g10',
  g10Layers = DEFAULT_G10_LAYERS,
  lightFollow = true,
  panel = null,
  sections = null,
  zebra = false,
  viridis = false,
  onExitPanel,
  onThicknessRange,
  background = '#0A1424',
  tabColor,
}: FinPreview3DProps) {
  const fineMesh = zebra || viridis;
  const scene = useMemo(() => (design ? finScene(design, fineMesh) : null), [design, fineMesh]);
  const stripes = useMemo(() => (zebra ? zebraTexture() : null), [zebra]);
  useEffect(() => () => stripes?.dispose(), [stripes]);
  useEffect(
    () => () => {
      scene?.blade.dispose();
      scene?.tab.dispose();
    },
    [scene],
  );
  useEffect(() => {
    if (scene && onThicknessRange) {
      onThicknessRange(scene.minThicknessMm, scene.maxThicknessMm);
    }
  }, [scene, onThicknessRange]);

  const outward = finOutward(design?.hand ?? null);
  const view = wanted === 'panel' && !panel ? 'side' : wanted;
  const hasSections = Boolean(sections && sections.length > 0);

  // Per spec: Section function in Analysis always loads the Shaded view (unless Zebra/Viridis is on).
  const effectiveShaderMode: FinDisplayMode | 'viridis' = viridis
    ? 'viridis'
    : hasSections
      ? 'shaded'
      : displayMode;

  const cutColor = sectionCutColor({
    mode: displayMode,
    tint: translucentTint,
    zebra,
    viridis,
    hasSections,
  });

  const resolvedTabColor =
    tabColor ??
    (effectiveShaderMode === 'g10'
      ? '#B4C1BC'
      : effectiveShaderMode === 'translucent'
        ? '#CBD2CE'
        : '#A8B1BC');

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ fov: FIN_PREVIEW_FOV, near: 0.1, far: 2000, up: [0, 0, 1], position: [0, 40, 20] }}
      aria-label="Fin 3D preview"
    >
      <color attach="background" args={[background]} />
      <ambientLight intensity={0.5} />
      {/* Key lights on both sides for the tab and Zebra/standard meshes. */}
      <directionalLight position={[60, 80, 120]} intensity={0.95} />
      <directionalLight position={[60, -80, 120]} intensity={0.95} />
      <directionalLight position={[-80, 0, -40]} intensity={0.35} />
      {scene && (
        <>
          {stripes ? (
            <>
              {hasSections && (
                <mesh geometry={scene.blade} renderOrder={0}>
                  <meshBasicMaterial
                    colorWrite={false}
                    depthWrite
                    side={FrontSide}
                    polygonOffset
                    polygonOffsetFactor={1}
                    polygonOffsetUnits={1}
                  />
                </mesh>
              )}
              <mesh geometry={scene.blade} renderOrder={hasSections ? 1 : 0}>
                <meshMatcapMaterial
                  key={hasSections ? 'zebra-clear' : 'zebra'}
                  matcap={stripes}
                  side={hasSections ? FrontSide : DoubleSide}
                  transparent={hasSections}
                  opacity={hasSections ? 0.5 : 1}
                  depthWrite={!hasSections}
                />
              </mesh>
            </>
          ) : (
            <ShaderBlade
              scene={scene}
              mode={effectiveShaderMode}
              tint={translucentTint}
              g10Layers={g10Layers}
              lightFollow={lightFollow}
              translucentForSections={hasSections}
            />
          )}
          {hasSections && (
            <mesh geometry={scene.tab} renderOrder={0}>
              <meshBasicMaterial
                colorWrite={false}
                depthWrite
                side={FrontSide}
                polygonOffset
                polygonOffsetFactor={1}
                polygonOffsetUnits={1}
              />
            </mesh>
          )}
          <mesh geometry={scene.tab} renderOrder={hasSections ? 1 : 0}>
            <meshStandardMaterial
              key={hasSections ? 'clear' : 'solid'}
              color={resolvedTabColor}
              roughness={0.55}
              side={FrontSide}
              transparent={hasSections}
              opacity={hasSections ? 0.35 : 1}
              depthWrite={!hasSections}
            />
          </mesh>
          {view !== 'panel' && <TabAxis from={scene.tabAxis[0]} to={scene.tabAxis[1]} />}
          {view === 'panel' && panel && <PanelOutline panel={panel} />}
          {sections?.map((p) => (
            <SectionCutLine key={p.axis} plane={p} color={cutColor} />
          ))}
          <Framer
            scene={scene}
            frameKey={frameKey}
            outward={outward}
            view={view}
            panelAngle={panel?.angle ?? 0}
          />
          <ViewcubeRig
            scene={scene}
            hand={design?.hand ?? null}
            view={view}
            onExitPanel={onExitPanel}
          />
        </>
      )}
      <OrbitControls makeDefault enableDamping={false} />
    </Canvas>
  );
}
