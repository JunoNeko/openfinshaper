// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Lazy-loaded wrapper for `@openshaper/export/board-fins-stl` and its Manifold WASM
 * binary, imported dynamically only when the user exports a CFD board + fins STL.
 */
import {
  exportBoardWithFinsStl,
  type BoardFinsStlOptions,
} from '@openshaper/export/board-fins-stl';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

export const exportBoardWithFins = (
  ...[board, opts]: Parameters<typeof exportBoardWithFinsStl>
): ReturnType<typeof exportBoardWithFinsStl> =>
  exportBoardWithFinsStl(board, { ...(opts as BoardFinsStlOptions), wasmUrl });
