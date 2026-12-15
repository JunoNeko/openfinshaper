// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defaultCanard, defaultFinDesign, placeOnBase } from '@openshaper/kernel';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lengthUnitByKey } from '../../format';
import { FinApp } from '../FinApp';
import { FitFinsOverlay, resetFitFinsStoreForTests } from './FitFinsOverlay';

vi.mock('@openshaper/render3d', () => ({
  FinPreview3D: () => <div data-testid="mock-fin-preview-3d" />,
  FitBoard3DView: ({
    slice,
    showBoxes = true,
    lighting = 'shaping-bay',
  }: {
    slice?: { on: boolean; axis: string; at: number } | null;
    showBoxes?: boolean;
    lighting?: string;
  }) => (
    <div data-testid="mock-fit-3d-view">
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
    // No fin is highlighted on load; rollerskate.board is a twinzer so the active side fin
    // pre-populates the main side slots (P3/S4), lighting up P3 in matching amber when selected
    expect(screen.queryByText(/my-custom-side/)).toBeNull();
    const p3Btn = screen.getByRole('button', { name: 'P3' });
    fireEvent.click(p3Btn);
    expect(p3Btn.className).toContain('bg-[#F59E0B]');
    expect(screen.getByText(/my-custom-side/)).toBeTruthy();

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
    fireEvent.click(screen.getByRole('button', { name: 'P3' }));
    expect(screen.getByText(/first-side/)).toBeTruthy();
    unmount();

    // Reopen while viewing a Futures Twinzer canard -> default board loads the canard into P1/S2
    const myCanard = placeOnBase(defaultCanard('left'), 'futures-canard');
    render(
      <FitFinsOverlay
        activeFin={myCanard}
        activeFinName="active-futures-canard"
        initialUnits={mm}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'P1' }));
    expect(screen.getByText(/active-futures-canard/)).toBeTruthy();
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
});
