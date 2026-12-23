// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { exportFinStep } from '@openshaper/export';
import { defaultFinDesign } from '@openshaper/kernel';
import { describe, expect, it } from 'vitest';
import { patchOcctImportCsp } from './occt-csp-patch';

const require = createRequire(import.meta.url);
const occtJsPath = require.resolve('occt-import-js/dist/occt-import-js.js');
const occtWasmPath = join(dirname(occtJsPath), 'occt-import-js.wasm');

describe('patchOcctImportCsp', () => {
  it('removes all dynamic Function evaluation from occt-import-js.js', () => {
    const raw = readFileSync(occtJsPath, 'utf8');
    const patched = patchOcctImportCsp(raw);
    expect(patched).not.toContain('newFunc(Function');
    expect(patched).not.toMatch(/\bnew\s+Function\s*\(/);
  });

  it('runs occt-import-js and reads a STEP file with code generation from strings disabled', async () => {
    const raw = readFileSync(occtJsPath, 'utf8');
    const patched = patchOcctImportCsp(raw);
    const wasmBytes = readFileSync(occtWasmPath);

    // Run inside a V8 context with `codeGeneration.strings = false` — the exact
    // enforcement Chrome/Firefox apply under CSP without `'unsafe-eval'`, while keeping
    // WebAssembly enabled (`'wasm-unsafe-eval'`).
    const mod: { exports: unknown } = { exports: {} };
    const ctx = vm.createContext(
      {
        module: mod,
        exports: mod.exports,
        console,
        process,
        Buffer,
        URL,
        TextDecoder,
        TextEncoder,
        WebAssembly,
        setTimeout,
        clearTimeout,
        performance,
        require,
        __dirname: dirname(occtJsPath),
        __filename: occtJsPath,
      },
      { codeGeneration: { strings: false, wasm: true } },
    );
    vm.runInContext(patched, ctx, { filename: occtJsPath });

    // Confirm the VM truly blocks `new Function` just like browser CSP.
    expect(() => vm.runInContext('new Function("return 1")()', ctx)).toThrow(/Code generation/);

    const factory = mod.exports as (opts: { wasmBinary: Uint8Array }) => Promise<{
      ReadStepFile: (
        buf: Uint8Array,
        params: unknown,
      ) => { success: boolean; meshes: { length: number } };
    }>;
    const occt = await factory({ wasmBinary: new Uint8Array(wasmBytes) });

    // Tessellate a real exported fin STEP file end-to-end through embind without `new Function`.
    const stepBytes = new TextEncoder().encode(
      exportFinStep(defaultFinDesign('side', 'left'), { timestamp: '2026-01-01T00:00:00' }),
    );
    const res = occt.ReadStepFile(stepBytes, { linearUnit: 'millimeter' });
    expect(res.success).toBe(true);
    expect(res.meshes.length).toBeGreaterThanOrEqual(2);
  });
});
