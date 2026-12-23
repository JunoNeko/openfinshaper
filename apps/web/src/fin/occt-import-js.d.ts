// SPDX-License-Identifier: GPL-3.0-or-later
declare module 'occt-import-js' {
  export interface OcctImportParams {
    linearUnit?: 'millimeter' | 'centimeter' | 'meter' | 'inch' | 'foot';
    linearDeflectionType?: 'bounding_box_ratio' | 'absolute_value';
    linearDeflection?: number;
    angularDeflection?: number;
  }

  export interface OcctMesh {
    readonly name?: string;
    readonly attributes: {
      readonly position: { readonly array: ArrayLike<number> };
      readonly normal?: { readonly array: ArrayLike<number> };
    };
    readonly index: { readonly array: ArrayLike<number> };
  }

  export interface OcctImportResult {
    readonly success: boolean;
    readonly meshes: readonly OcctMesh[];
  }

  export interface OcctModule {
    ReadStepFile(content: Uint8Array, params?: OcctImportParams | null): OcctImportResult;
    ReadIgesFile(content: Uint8Array, params?: OcctImportParams | null): OcctImportResult;
    ReadBrepFile(content: Uint8Array, params?: OcctImportParams | null): OcctImportResult;
  }

  export default function occtimportjs(opts?: {
    locateFile?: (path: string, prefix?: string) => string;
  }): Promise<OcctModule>;
}
