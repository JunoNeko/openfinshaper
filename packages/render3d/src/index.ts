// SPDX-License-Identifier: GPL-3.0-or-later
/** @openshaper/render3d — Three.js 3D fin preview. */
export {
  BOARD_LIGHTING_LABELS,
  BOARD_LIGHTING_PRESETS,
  FitBoard3DView,
  type BoardLightingPreset,
  type BoardSliceAxis,
  type BoardSliceConfig,
  type FitBoard3DViewProps,
} from './FitBoard3DView';
export { FinPreview3D, type FinPreview3DProps } from './FinPreview3D';
export type {
  FinDisplayMode,
  FinG10Sheet,
  FinPanelOutline,
  FinPreviewView,
  FinSectionPlane,
  FinTranslucentTint,
} from './fin-preview';
export { sectionCutColor } from './fin-shader';
export {
  DEFAULT_G10_LAYERS,
  FIN_PREVIEW_FOV,
  G10_LAYER_LIMITS,
  finCameraPosition,
  finG10Sheet,
  finMeshGeometry,
  finScene,
  type FinScene,
} from './fin-preview';
