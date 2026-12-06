// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Shared woven-laminate icon and tuned laminate schedule note used in:
 * - File settings (`FinSettingsDialog.tsx`)
 * - The 3D view laminated-core indicator button and dialog (`FinApp.tsx`)
 */
import { Button, Panel, PanelBody, PanelHeader, PanelTitle } from '@openshaper/ui';
import { useId } from 'react';
import { Modal } from '../components/modal';
import type { ActiveLaminateSchedule } from './CoreExportDialog';

/**
 * Woven cloth icon matching the fin designer's dark cyan palette: alternating over/under
 * warp & weft strands inside a rounded square.
 */
export function LaminateWeaveIcon({ className = 'h-7 w-7' }: { className?: string }) {
  const clipId = useId();
  // 4 vertical strands (x = 7.5, 13.17, 18.83, 24.5) and 4 horizontal strands (y = 7.5..24.5).
  // Draw alternating over-segments on top with dark gap halos so the over/under weave reads cleanly.
  const coords = [7.5, 13.17, 18.83, 24.5] as const;
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="7.5"
        fill="#08131f"
        stroke="#2f4a63"
        strokeWidth="1.5"
      />
      <defs>
        <clipPath id={clipId}>
          <rect x="4" y="4" width="24" height="24" rx="5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {/* Base vertical warp strands */}
        {coords.map((x) => (
          <line
            key={`v-${x}`}
            x1={x}
            y1="4"
            x2={x}
            y2="28"
            stroke="#158fa8"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ))}
        {/* Base horizontal weft strands */}
        {coords.map((y) => (
          <line
            key={`h-${y}`}
            x1="4"
            y1={y}
            x2="28"
            y2={y}
            stroke="#1ba5c0"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ))}
        {/* Alternating over-under crossings for authentic plain-weave depth */}
        {coords.map((y, r) =>
          coords.map((x, c) =>
            (r + c) % 2 === 0 ? (
              <g key={`o-${r}-${c}`}>
                <line
                  x1={x}
                  y1={y - 2.3}
                  x2={x}
                  y2={y + 2.3}
                  stroke="#08131f"
                  strokeWidth="4.0"
                />
                <line
                  x1={x}
                  y1={y - 2.6}
                  x2={x}
                  y2={y + 2.6}
                  stroke="#22b8cf"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </g>
            ) : (
              <g key={`o-${r}-${c}`}>
                <line
                  x1={x - 2.3}
                  y1={y}
                  x2={x + 2.3}
                  y2={y}
                  stroke="#08131f"
                  strokeWidth="4.0"
                />
                <line
                  x1={x - 2.6}
                  y1={y}
                  x2={x + 2.6}
                  y2={y}
                  stroke="#22b8cf"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </g>
            ),
          ),
        )}
      </g>
    </svg>
  );
}

/** Shared summary card showing the active tuned laminate schedule + Cancel laminate button. */
export function TunedLaminateNote({
  schedule,
  onCancel,
}: {
  schedule: ActiveLaminateSchedule;
  onCancel: () => void;
}) {
  const totalTabReductionMm = schedule.skinThicknessMm * 2;
  return (
    <div
      role="region"
      aria-label="Tuned laminate schedule"
      className="space-y-2 rounded-lg border border-sky-400/40 bg-sky-500/10 p-3 text-xs"
    >
      <div className="flex items-start gap-2.5">
        <LaminateWeaveIcon className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-foreground">Tuned laminate schedule</div>
          <div className="text-foreground/90">
            <span className="font-medium">{schedule.coreLabel}</span> · {schedule.scheduleLabel}
          </div>
          <div className="text-[11px] tabular-nums text-muted-foreground">
            {schedule.skinThicknessMm.toFixed(2)} mm per face (both sides, includes tab) ·{' '}
            {schedule.stiffnessKgPer10Mm.toFixed(1)} kg / 10 mm*
          </div>
          <div className="text-[11px] text-sky-300">
            Tab width reduced by {totalTabReductionMm.toFixed(2)} mm to accommodate laminate (in
            core exports).
          </div>
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel laminate
        </Button>
      </div>
    </div>
  );
}

/** Modal opened when clicking the laminated weave badge in the 3D view. */
export function LaminateInfoDialog({
  schedule,
  onCancel,
  onClose,
}: {
  schedule: ActiveLaminateSchedule;
  onCancel: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      name="fin-laminate-info"
      label="Active laminate schedule"
      onClose={onClose}
      className="grid place-items-center p-4"
    >
      <Panel className="flex w-full max-w-md flex-col" onClick={(e) => e.stopPropagation()}>
        <PanelHeader className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LaminateWeaveIcon className="h-5 w-5" />
            <PanelTitle>Laminated core active</PanelTitle>
          </div>
          <Button size="sm" variant="ghost" title="Close" onClick={onClose}>
            ✕
          </Button>
        </PanelHeader>
        <PanelBody className="space-y-4 text-sm">
          <TunedLaminateNote
            schedule={schedule}
            onCancel={() => {
              onCancel();
              onClose();
            }}
          />
          <p className="text-xs text-muted-foreground">
            Export via <strong>Export ▾ → Core to laminate over…</strong> to generate the thinned
            core and tab files with these settings, or cancel laminate to return laminate thickness
            to 0.
          </p>
          <div className="flex justify-end">
            <Button size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </PanelBody>
      </Panel>
    </Modal>
  );
}
