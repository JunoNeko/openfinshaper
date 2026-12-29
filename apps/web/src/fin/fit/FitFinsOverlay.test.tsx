// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  defaultCanard,
  defaultFinDesign,
  finDotX,
  nudgeFore,
  placeOnBase,
  type BezierBoard,
} from '@openshaper/kernel';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lengthUnitByKey } from '../../format';
import { FinApp } from '../FinApp';
import { finStore } from '../fin-store';
import { FitFinsOverlay, resetFitFinsStoreForTests } from './FitFinsOverlay';

vi.mock('@openshaper/render3d', () => ({
  FinPreview3D: () => <div data-testid="mock-fin-preview-3d" />,
  FitBoard3DView: ({
    board,
    slice,
    showBoxes = true,
    lighting = 'shaping-bay',
  }: {
    board: BezierBoard;
    slice?: { on: boolean; axis: string; at: number } | null;
    showBoxes?: boolean;
    lighting?: string;
  }) => (
    <div
      data-testid="mock-fit-3d-view"
      data-fin-depths={board.fins.fins.map((f) => f.depth.toFixed(2)).join(',')}
    >
      {slice?.on ? `slice:${slice.axis}:${slice.at.toFixed(1)}` : 'slice:off'}|boxes:
      {showBoxes ? 'on' : 'off'}|light:{lighting}
    </div>
  ),
}));

vi.mock('./board-fins-stl-loader', () => ({
  exportBoardWithFins: vi.fn(async () => ({
    stl: new Uint8Array(84 + 50),
    unit: 'mm' as const,
    finCount: 3,
    triangleCount: 1,
    watertight: true,
    warnings: [],
  })),
}));

const mm = lengthUnitByKey('mm');
const ftin = lengthUnitByKey('ftin');

const makeBoardFile = (fileName: string, absPath: string): File => {
  const buf = readFileSync(absPath);
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const file = new File([bytes], fileName);
  Object.defineProperty(file, 'arrayBuffer', {
    value: () => Promise.resolve(bytes.slice().buffer),
  });
  return file;
};

describe('FitFinsOverlay', () => {
  beforeEach(() => {
    resetFitFinsStoreForTests();
  });

  it('pre-populates the active fin on the sample board, switches views, toggles 3D slice, and closes', async () => {
    const onClose = vi.fn();
    const myFin = defaultFinDesign('side', 'left');

    render(
      <FitFinsOverlay
        activeFin={myFin}
        activeFinName="my-custom-side"
        initialUnits={mm}
        onClose={onClose}
      />,
    );

    // Outline view is active by default with rollerskate.board loaded
    expect(screen.getByRole('dialog', { name: 'Fit Fins' })).toBeTruthy();
    expect(screen.getByText('rollerskate.board')).toBeTruthy();
    expect(screen.getByText('SPECS')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Outline' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    // The open active fin is auto-loaded, pre-selected (P3 in amber on twinzer),
    // and marked "Live in editor" in the Fin panel immediately on load.
    const p3Btn = screen.getByRole('button', { name: 'P3' });
    expect(p3Btn.className).toContain('bg-[#F59E0B]');
    expect(screen.getByText(/my-custom-side/)).toBeTruthy();
    expect(screen.getByText('Live in editor')).toBeTruthy();

    // Units control at view frame top switches cleanly
    const unitsSelect = screen.getByLabelText('Units') as HTMLSelectElement;
    expect(unitsSelect.value).toBe('mm');
    fireEvent.change(unitsSelect, { target: { value: 'ftin' } });
    expect(unitsSelect.value).toBe('ftin');

    // Switch to Profile view
    fireEvent.click(screen.getByRole('button', { name: 'Profile' }));
    expect(screen.getByRole('button', { name: 'Profile' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('img', { name: /Board side profile/ })).toBeTruthy();

    // Switch to 3D view, toggle boxes, and enable the analytical cross-section Slice tool
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-fit-3d-view')).toBeTruthy();
    });
    expect(screen.getByTestId('mock-fit-3d-view').textContent).toBe(
      'slice:off|boxes:on|light:shaping-bay',
    );

    const lightSelect = screen.getByLabelText('3D lighting') as HTMLSelectElement;
    expect(lightSelect.value).toBe('shaping-bay');
    fireEvent.change(lightSelect, { target: { value: 'raking' } });
    expect(screen.getByTestId('mock-fit-3d-view').textContent).toBe(
      'slice:off|boxes:on|light:raking',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Hide boxes' }));
    expect(screen.getByTestId('mock-fit-3d-view').textContent).toBe(
      'slice:off|boxes:off|light:raking',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show boxes' }));
    expect(screen.getByTestId('mock-fit-3d-view').textContent).toBe(
      'slice:off|boxes:on|light:raking',
    );

    fireEvent.click(screen.getByRole('button', { name: /Slice/i }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-fit-3d-view').textContent).toMatch(
        /^slice:x:.*\|boxes:on\|light:raking$/,
      );
    });
    expect(screen.getByLabelText('Slice X position')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Longitudinal/i })).toBeNull();

    // Close via top-right X button
    fireEvent.click(screen.getByRole('button', { name: 'Close Fit Fins' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('re-syncs the default board when reopened with a different currently viewed canard fin', () => {
    const { unmount } = render(
      <FitFinsOverlay
        activeFin={defaultFinDesign('side', 'left')}
        activeFinName="first-side"
        initialUnits={mm}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText(/first-side/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'P3' }).className).toContain('bg-[#F59E0B]');
    unmount();

    // Reopen while viewing a Futures Twinzer canard -> default board loads & selects the canard (P1)
    const myCanard = placeOnBase(defaultCanard('left'), 'futures-canard');
    render(
      <FitFinsOverlay
        activeFin={myCanard}
        activeFinName="active-futures-canard"
        initialUnits={mm}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'P1' }).className).toContain('bg-[#F59E0B]');
    expect(screen.getByText(/active-futures-canard/)).toBeTruthy();
    expect(screen.getByText('Live in editor')).toBeTruthy();
  });

  it('opens a real Shape3D twinzer (.s3dx) with swallow tail, channels, and 4 fin slots, and supports undo/redo', async () => {
    const onClose = vi.fn();
    const myFin = defaultFinDesign('side', 'left');
    const twinzerPath = resolve(
      __dirname,
      '../../../../../docs/specs/board files/twinzer - 6.s3dx',
    );

    render(
      <FitFinsOverlay
        activeFin={myFin}
        activeFinName="side-left"
        initialUnits={ftin}
        onClose={onClose}
      />,
    );

    const input = screen.getByLabelText('Open board file') as HTMLInputElement;
    const file = makeBoardFile('twinzer - 6.s3dx', twinzerPath);
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('twinzer - 6.s3dx')).toBeTruthy();
    });

    // Twinzer setup has 4 fin selector buttons: P1, S2, P3, S4
    const setupSelect = screen.getByLabelText('Fin setup') as HTMLSelectElement;
    expect(setupSelect.value).toBe('twinzer');
    expect(screen.getByRole('button', { name: 'P1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'S2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'P3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'S4' })).toBeTruthy();

    // Change setup to thruster, then undo back to twinzer, then redo to thruster
    fireEvent.change(setupSelect, { target: { value: 'thruster' } });
    expect(setupSelect.value).toBe('thruster');

    fireEvent.click(screen.getByRole('button', { name: 'Undo fin edit' }));
    expect(setupSelect.value).toBe('twinzer');

    fireEvent.click(screen.getByRole('button', { name: 'Redo fin edit' }));
    expect(setupSelect.value).toBe('thruster');

    // Open Export menu and verify original-format (.s3dx), CFD STL, and diagram actions exist
    fireEvent.click(screen.getByRole('menuitem', { name: /Export/i }));
    expect(screen.getByRole('menuitem', { name: 'Save updated .s3dx' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Save as OpenShaper (.board)' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Board + fins (.stl)' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Fin position diagram (SVG)' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Print / Save PDF diagram' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: '1:1 tail template (SVG)' })).toBeTruthy();

    // Trigger CFD STL export and verify notice reports watertight mm STL with no plugs
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-stl');
    URL.revokeObjectURL = vi.fn();
    try {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Board + fins (.stl)' }));
      await waitFor(() => {
        expect(
          screen.getByText(
            /Saved twinzer - 6-board-fins\.stl \(mm, watertight manifold, 3 fins, no plugs\)/,
          ),
        ).toBeTruthy();
      });
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('launches from the 3D view Fin Fit trigger button in FinApp and closes back cleanly', async () => {
    render(<FinApp />);

    const trigger = screen.getByRole('button', { name: 'Fit fins on a board' });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Fit Fins' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close Fit Fins' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Fit Fins' })).toBeNull();
    });
  });

  it('floats at half size on Live Edit, resizes/maximizes, syncs editor changes, and prompts Save/Discard when switching to a library fin', async () => {
    const onLoadFinIntoEditor = vi.fn();
    const onRequestSaveThenLoad = vi.fn((onSaved: () => void) => onSaved());
    const initialFin = defaultFinDesign('side', 'left');

    const { rerender } = render(
      <FitFinsOverlay
        activeFin={initialFin}
        activeFinName="editor-side-fin"
        initialUnits={mm}
        onLoadFinIntoEditor={onLoadFinIntoEditor}
        onRequestSaveThenLoad={onRequestSaveThenLoad}
        onClose={() => {}}
      />,
    );

    // Switch to 3D tab: Live Edit button is present at top-right of 3D view
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-fit-3d-view')).toBeTruthy();
    });
    const dialog = screen.getByRole('dialog', { name: 'Fit Fins' });
    expect(dialog.getAttribute('data-floating')).toBe('false');
    expect(dialog.getAttribute('data-modal')).toBe('fit-fins');

    // Click Live Edit on the currently live fin -> floats over the app at half size with
    // sidebar collapsed by default and grouped Maximize & Close controls in the top bar
    fireEvent.click(screen.getByRole('button', { name: /Live edit fin/i }));
    expect(dialog.getAttribute('data-floating')).toBe('true');
    expect(dialog.getAttribute('aria-modal')).toBe('false');
    expect(dialog.getAttribute('data-modal')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show fin panel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Maximize Fit Fins' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close Fit Fins' })).toBeTruthy();

    // Drag SE resize handle to resize floating window
    const beforeW = parseFloat(dialog.style.width);
    const seHandle = dialog.querySelector('[data-resize-handle="se"]') as HTMLElement;
    expect(seHandle).toBeTruthy();
    fireEvent.pointerDown(seHandle, { button: 0, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(window, { clientX: 560, clientY: 540 });
    fireEvent.pointerUp(window);
    expect(parseFloat(dialog.style.width)).toBeGreaterThan(beforeW);

    // Live edit propagation: updating activeFin depth updates the 3D view immediately
    const initialDepths = screen.getByTestId('mock-fit-3d-view').getAttribute('data-fin-depths');
    const tallerFin = {
      ...initialFin,
      outline: {
        ...initialFin.outline,
        knots: initialFin.outline.knots.map((k) => ({
          ...k,
          end: { x: k.end.x, y: k.end.y * 1.15 },
          tangentToPrev: { x: k.tangentToPrev.x, y: k.tangentToPrev.y * 1.15 },
          tangentToNext: { x: k.tangentToNext.x, y: k.tangentToNext.y * 1.15 },
        })),
      },
    };
    rerender(
      <FitFinsOverlay
        activeFin={tallerFin}
        activeFinName="editor-side-fin"
        initialUnits={mm}
        onLoadFinIntoEditor={onLoadFinIntoEditor}
        onRequestSaveThenLoad={onRequestSaveThenLoad}
        onClose={() => {}}
      />,
    );
    expect(screen.getByTestId('mock-fit-3d-view').getAttribute('data-fin-depths')).not.toBe(
      initialDepths,
    );

    // Maximize restores full-screen overlay
    fireEvent.click(screen.getByRole('button', { name: 'Maximize Fit Fins' }));
    expect(dialog.getAttribute('data-floating')).toBe('false');
    expect(dialog.getAttribute('data-modal')).toBe('fit-fins');

    // Load a library fin into the selected slot (P3) -> no longer marked "Live in editor"
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: /Keel M/i }));
    expect(screen.queryByText('Live in editor')).toBeNull();

    // Clicking Live Edit on the library fin opens the Save / Discard confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: /Live edit Keel M/i }));
    expect(screen.getByRole('dialog', { name: 'Load fin into editor' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Save current & load/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Discard & load/i })).toBeTruthy();

    // Discard & load replaces the editor fin, links it live, and floats Fit Fins
    fireEvent.click(screen.getByRole('button', { name: /Discard & load/i }));
    expect(screen.queryByRole('dialog', { name: 'Load fin into editor' })).toBeNull();
    expect(onLoadFinIntoEditor).toHaveBeenCalledTimes(1);
    expect(dialog.getAttribute('data-floating')).toBe('true');

    // Re-open sidebar while floating -> confirms "Live in editor", select canard P1,
    // and test "Save current & load"
    fireEvent.click(screen.getByRole('button', { name: 'Show fin panel' }));
    expect(screen.getByText('Live in editor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'P1' }));
    expect(screen.queryByText('Live in editor')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Live edit .* — load into editor/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save current & load/i }));
    expect(onRequestSaveThenLoad).toHaveBeenCalledTimes(1);
    expect(onLoadFinIntoEditor).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Live in editor')).toBeTruthy();
  });

  it('skips the Save/Discard dialog when activeFinDirty is false, triggers Live Edit from FinInspector, and shows FCS cant cue', () => {
    const onLoadFinIntoEditor = vi.fn();
    render(
      <FitFinsOverlay
        activeFin={defaultFinDesign('side', 'left')}
        activeFinName="Side fin (left)"
        activeFinDirty={false}
        initialUnits={mm}
        onLoadFinIntoEditor={onLoadFinIntoEditor}
        onClose={() => {}}
      />,
    );

    // Switch Twin box to FCS II -> inspector notes FCS plug cant control for live fin
    fireEvent.change(screen.getByLabelText('Twin fin box'), { target: { value: 'fcs-ii' } });
    expect(screen.getByText(/Cant is controlled by the board’s FCS plug/i)).toBeTruthy();

    // Pick non-live canard P1 on Outline tab and click Live edit directly from FinInspector
    fireEvent.click(screen.getByRole('button', { name: 'P1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Live edit' }));

    // Because activeFinDirty is false, no confirmation dialog blocks the switch
    expect(screen.queryByRole('dialog', { name: 'Load fin into editor' })).toBeNull();
    expect(onLoadFinIntoEditor).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Fit Fins' }).getAttribute('data-floating')).toBe(
      'true',
    );
  });

  it('syncs live finStore edits directly into Fit Fins and isolates Cmd+Z while maximized', async () => {
    render(<FinApp />);
    // Make an edit in finStore first so finStore has an undo entry
    finStore.getState().setDepth(12.2);
    const depthBeforeFit = finStore.getState().design!.outline.knots[1]!.end.y;

    fireEvent.click(screen.getByRole('button', { name: 'Fit fins on a board' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Fit Fins' })).toBeTruthy();
    });
    expect(screen.getByText('Live in editor')).toBeTruthy();
    expect(screen.getByText('Side fin (left)')).toBeTruthy();

    // Change board setup while maximized, then press Cmd+Z: must undo Fit Fins, NOT finStore!
    const setupSelect = screen.getByLabelText('Fin setup') as HTMLSelectElement;
    fireEvent.change(setupSelect, { target: { value: 'thruster' } });
    expect(setupSelect.value).toBe('thruster');
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(setupSelect.value).toBe('twinzer');
    expect(finStore.getState().design!.outline.knots[1]!.end.y).toBeCloseTo(depthBeforeFit, 5);

    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-fit-3d-view')).toBeTruthy();
    });
    const beforeDepths = screen.getByTestId('mock-fit-3d-view').getAttribute('data-fin-depths');

    // Enter floating Live Edit mode and edit depth in finStore
    fireEvent.click(screen.getByRole('button', { name: /Live edit fin/i }));
    expect(screen.getByRole('dialog', { name: 'Fit Fins' }).getAttribute('data-floating')).toBe(
      'true',
    );
    finStore.getState().setDepth(14.5);

    await waitFor(() => {
      expect(screen.getByTestId('mock-fit-3d-view').getAttribute('data-fin-depths')).not.toBe(
        beforeDepths,
      );
    });
  });

  it('toggles Lock Box Position, disables placement fields while locked, and moves the fin dot when nudged on tab', () => {
    const initialFin = defaultFinDesign('side', 'left');
    const { rerender } = render(
      <FitFinsOverlay
        activeFin={initialFin}
        activeFinName="Side fin"
        initialUnits={mm}
        onClose={() => {}}
      />,
    );

    expect(
      screen.getByText('Lock Box Position if you want to reposition fins on tab'),
    ).toBeTruthy();

    const lockBtn = screen.getByRole('button', { name: 'Lock Box Position' });
    expect(lockBtn.getAttribute('aria-pressed')).toBe('false');

    const tailField = screen.getByLabelText(/Fin dot from tail/) as HTMLInputElement;
    const beforeTailMm = Number.parseFloat(tailField.value);
    expect(tailField.disabled).toBe(false);

    // Lock box position -> placement inputs lock
    fireEvent.click(lockBtn);
    const lockedBtn = screen.getByRole('button', { name: 'Box Position Locked' });
    expect(lockedBtn.getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByLabelText(/Fin dot from tail/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/Fin dot from rail/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/Toe-in/) as HTMLInputElement).disabled).toBe(true);

    // Nudge active fin forward on its tab -> fin dot moves forward by the tab shift
    const nudged = nudgeFore(initialFin, 0.8);
    const shiftMm = (finDotX(nudged) - finDotX(initialFin)) * 10;
    expect(shiftMm).toBeGreaterThan(2);
    rerender(
      <FitFinsOverlay
        activeFin={nudged}
        activeFinName="Side fin"
        initialUnits={mm}
        onClose={() => {}}
      />,
    );
    const afterTailMm = Number.parseFloat(
      (screen.getByLabelText(/Fin dot from tail/) as HTMLInputElement).value,
    );
    expect(afterTailMm - beforeTailMm).toBeCloseTo(shiftMm, 0);

    // Unlock -> inputs become editable again
    fireEvent.click(lockedBtn);
    expect(
      screen.getByRole('button', { name: 'Lock Box Position' }).getAttribute('aria-pressed'),
    ).toBe('false');
    expect((screen.getByLabelText(/Fin dot from tail/) as HTMLInputElement).disabled).toBe(false);
  });
});
