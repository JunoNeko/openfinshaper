// SPDX-License-Identifier: GPL-3.0-or-later
import { defaultFinDesign } from '@openshaper/kernel';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LENGTH_UNITS } from '../format';
import { readCoreSettings, type CoreSettings } from './CoreExportDialog';
import { DEFAULT_FIN_SETTINGS } from './fin-settings';
import { FinSettingsDialog } from './FinSettingsDialog';
import { FlexAnalysisDialog } from './FlexAnalysisDialog';
import { LaminateInfoDialog } from './LaminateIndicator';
import { finStore } from './fin-store';

const mm = LENGTH_UNITS.find((u) => u.key === 'mm')!;

describe('<FlexAnalysisDialog />', () => {
  it('renders 4-step workflow, kg / 10 mm bend* readouts, reference chart, and flex heatmap', () => {
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    render(<FlexAnalysisDialog design={fin} units={mm} onClose={() => {}} />);

    expect(screen.getByText(/Flex \/ stiffness analysis and control/)).toBeTruthy();
    expect(screen.getByText(/kg \/ 10 mm bend\*/)).toBeTruthy();
    expect(screen.getByText(/Lab bench measurement:/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /Fin flex heatmap/ })).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Directional stiffness polar plot/ })).toBeNull();

    // Open surfer weight / power reference chart.
    fireEvent.click(screen.getByRole('button', { name: /Surfer weight \/ power reference chart/ }));
    expect(screen.getByText(/Heavy \(~85–100\+ kg\)/)).toBeTruthy();
  });

  it('shows the conditional optimal weave box only when Recommend is selected and applies it', () => {
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    render(<FlexAnalysisDialog design={fin} units={mm} onClose={() => {}} />);

    expect(screen.queryByText(/Optimal weave angle for target stiffness/)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'Recommend' }));
    expect(screen.getByText(/Optimal weave angle for target stiffness/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('status').textContent).toMatch(/Saved .* G10 weave angle/);
  });

  it('switches between Current fin and Tuned preview, and applies tuned taper cleanly', () => {
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    const beforeRoot = fin.taper.knots[0]!.end.y;

    render(<FlexAnalysisDialog design={fin} units={mm} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Current fin' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Tuned preview' }));
    fireEvent.click(screen.getByRole('radio', { name: '45°' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply tuned taper' }));

    const after = finStore.getState().design!;
    expect(Math.abs(after.weaveAngle ?? 0)).toBe(45);
    expect(after.taper.knots[0]!.end.y).not.toBeCloseTo(beforeRoot, 4);
  });

  it('supports 3D-printed CF filaments (PPA-CF, PPS-CF, PET-CF) without weave-angle controls', () => {
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    render(<FlexAnalysisDialog design={fin} units={mm} onClose={() => {}} />);

    const select = screen.getByLabelText('Laminate material');
    fireEvent.change(select, { target: { value: 'ppa-cf' } });
    expect(screen.getByText(/Chopped-CF 3D-printed filament is quasi-isotropic/)).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Weave angle' })).toBeNull();
  });

  it('groups Solid and Sandwich materials and lists selectable laminate schedules for sandwich cores', () => {
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    render(<FlexAnalysisDialog design={fin} units={mm} onClose={() => {}} />);

    const select = screen.getByLabelText('Laminate material');
    const groups = Array.from(select.querySelectorAll('optgroup')).map((g) => g.label);
    expect(groups).toEqual(['Solid', 'Sandwich']);

    fireEvent.change(select, { target: { value: 'sandwich:ppa-cf' } });
    expect(screen.queryByRole('radiogroup', { name: 'Weave angle' })).toBeNull();

    const group = screen.getByRole('radiogroup', { name: 'Laminate schedule candidates' });
    const radios = Array.from(group.querySelectorAll('[role="radio"]'));
    expect(radios.length).toBeGreaterThanOrEqual(3);
    expect(radios.some((r) => r.getAttribute('aria-checked') === 'true')).toBe(true);

    // Selecting an alternate candidate updates the active radio and live heatmap.
    const other = radios.find((r) => r.getAttribute('aria-checked') === 'false')!;
    fireEvent.click(other);
    expect(other.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('img', { name: /Fin flex heatmap for / })).toBeTruthy();
    expect(screen.getByText(/laminate wraps over tab/)).toBeTruthy();

    // Selecting solid linen phenolic sandwich core shows Solid core schedules (no 30%/50% infill).
    fireEvent.change(select, { target: { value: 'sandwich:phenolic-linen' } });
    const phenoGroup = screen.getByRole('radiogroup', { name: 'Laminate schedule candidates' });
    expect(phenoGroup.textContent).toMatch(/Solid core - /);
    expect(phenoGroup.textContent).not.toMatch(/50% infill|30% infill/);
  });

  it('syncs sandwich laminate schedule to Core Export settings, reports tab reduction, and supports cancel in Settings and 3D badge dialog', () => {
    localStorage.removeItem('bs.fin.core');
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    let syncedCore: CoreSettings | null = null;

    const { unmount } = render(
      <FlexAnalysisDialog
        design={fin}
        units={mm}
        onApplyCoreSettings={(next) => {
          syncedCore = next;
        }}
        onClose={() => {}}
      />,
    );

    const select = screen.getByLabelText('Laminate material');
    fireEvent.change(select, { target: { value: 'sandwich:petg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply laminate schedule' }));

    expect(screen.getByRole('status').textContent).toMatch(
      /Tab width has been reduced by .* mm .* to accommodate laminate/,
    );
    expect(syncedCore).not.toBeNull();
    const stored = readCoreSettings();
    expect(stored.sides).toBe('both');
    expect(stored.tab).toBe(true);
    expect(stored.thickness).toBeGreaterThan(0);
    expect(stored.schedule?.coreLabel).toBe('PETG (3D print)');
    unmount();

    // Settings shows the tuned laminate note and Cancel laminate returns thickness to 0.
    const onCoreChange = vi.fn();
    const settingsRender = render(
      <FinSettingsDialog
        settings={DEFAULT_FIN_SETTINGS}
        onChange={() => {}}
        onCoreChange={onCoreChange}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('region', { name: 'Tuned laminate schedule' })).toBeTruthy();
    expect(screen.getByText(/PETG \(3D print\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel laminate' }));
    expect(readCoreSettings().thickness).toBe(0);
    expect(readCoreSettings().schedule).toBeNull();
    expect(readCoreSettings().tab).toBe(false);
    expect((screen.getByLabelText('Laminate thickness, per face') as HTMLInputElement).value).toBe(
      '0.00',
    );
    expect(screen.queryByRole('region', { name: 'Tuned laminate schedule' })).toBeNull();
    expect(onCoreChange).toHaveBeenCalled();
    settingsRender.unmount();

    // 3D view badge dialog shows the same info and cancel option.
    const onCancel = vi.fn();
    const onClose = vi.fn();
    render(
      <LaminateInfoDialog schedule={stored.schedule!} onCancel={onCancel} onClose={onClose} />,
    );
    expect(screen.getByRole('region', { name: 'Tuned laminate schedule' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel laminate' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();

    localStorage.removeItem('bs.fin.core');
  });

  it('shows core fatigue and root shear readouts only for sandwich cores and omits PLA', () => {
    const fin = defaultFinDesign('side', 'left');
    act(() => finStore.getState().load(fin));
    render(<FlexAnalysisDialog design={fin} units={mm} onClose={() => {}} />);

    // Default solid G10 does not render the sandwich core durability panel.
    expect(screen.queryByTestId('core-durability-panel')).toBeNull();

    // PLA is omitted from sandwich options; PETG renders strain, cyclic fatigue, and root shear.
    const select = screen.getByLabelText('Laminate material');
    const optionValues = Array.from(select.querySelectorAll('option')).map((o) => o.value);
    expect(optionValues).not.toContain('sandwich:pla');

    fireEvent.change(select, { target: { value: 'sandwich:petg' } });

    const panel = screen.getByTestId('core-durability-panel');
    expect(panel.textContent).toMatch(/Core strain:/);
    expect(panel.textContent).toMatch(/Cyclic fatigue:/);
    expect(panel.textContent).toMatch(/Root shear:/);
  });
});
