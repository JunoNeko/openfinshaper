// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Fin chooser modal for OpenFinShaper's Fit Fins overlay.
 *
 * Lets the user apply:
 * - their currently open OpenFinShaper fin design,
 * - a full library fin set (S / M / L),
 * - an individual library fin for the selected slot, or
 * - any `.fin.json` file imported from disk.
 */
import { readFinJson } from '@openshaper/io';
import {
  FIN_SIZES,
  LIBRARY_FINS,
  finGroups,
  finSetOf,
  finSetsFor,
  makeLibraryFin,
  type BezierBoard,
  type FinDesign,
  type FinSize,
} from '@openshaper/kernel';
import type { FitBoardState } from '@openshaper/store';
import { Button, Panel, PanelBody, PanelHeader, PanelTitle, cn } from '@openshaper/ui';
import { useRef, useState } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { Modal } from '../../components/modal';

/** A fin's side profile thumbnail. */
export function FinThumb({ design, className }: { design: FinDesign; className?: string }) {
  const k = design.outline.knots;
  const pts = k.flatMap((n) => [n.end, n.tangentToPrev, n.tangentToNext]);
  const maxX = Math.max(...pts.map((p) => p.x));
  const minX = Math.min(...pts.map((p) => p.x));
  const maxY = Math.max(...pts.map((p) => p.y));
  const at = (p: { x: number; y: number }) =>
    `${(maxX - p.x).toFixed(3)} ${(maxY - p.y).toFixed(3)}`;
  let d = `M${at(k[0]!.end)}`;
  for (let i = 1; i < k.length; i++) {
    d += ` C${at(k[i - 1]!.tangentToNext)} ${at(k[i]!.tangentToPrev)} ${at(k[i]!.end)}`;
  }
  return (
    <svg
      viewBox={`-0.5 -0.5 ${(maxX - minX + 1).toFixed(3)} ${(maxY + 1).toFixed(3)}`}
      className={cn('h-10 w-14', className)}
      aria-hidden="true"
    >
      <path
        d={`${d} Z`}
        className="fill-muted-foreground/60 stroke-foreground"
        strokeWidth={0.15}
      />
    </svg>
  );
}

function SizeButtons({
  current,
  onPick,
  label,
}: {
  current: FinSize | null;
  onPick: (s: FinSize) => void;
  label: string;
}) {
  return (
    <div className="flex gap-1" role="group" aria-label={`${label} size`}>
      {FIN_SIZES.map((s) => (
        <button
          key={s}
          type="button"
          aria-label={`${label} ${s}`}
          aria-pressed={current === s}
          onClick={() => onPick(s)}
          className={cn(
            'min-w-8 rounded-md border px-2 py-0.5 text-xs',
            current === s
              ? 'border-primary bg-primary/15 text-foreground'
              : 'border-border hover:bg-muted',
          )}
        >
          {s}
        </button>
      ))}
    </div>
  );
}

export function FitFinChooser({
  store,
  board,
  finIndex,
  activeFin,
  activeFinName,
  onClose,
}: {
  store: StoreApi<FitBoardState>;
  board: BezierBoard;
  /** The fin slot to change alone, or null for whole sets. */
  finIndex: number | null;
  activeFin: FinDesign | null;
  activeFinName: string;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const cfg = board.fins;
  const sets = finSetsFor(cfg.setup);
  const current = finSetOf(cfg);
  const roles = finGroups(cfg.setup);
  const spec = finIndex === null ? null : cfg.fins[finIndex];
  const role = finIndex === null ? null : roles[finIndex];
  const forThisFin = role ? LIBRARY_FINS.filter((f) => f.roles.includes(role)) : [];
  const targetSlot = finIndex ?? 0;

  const preview = (id: string) =>
    makeLibraryFin(id, 'M', spec?.side ?? -1, cfg.system, role ?? 'side');

  const handleImportFin = async (file: File) => {
    try {
      setImportError(null);
      const text = await file.text();
      const parsed = readFinJson(text);
      const cleanName = file.name.replace(/\.fin\.json$/i, '').replace(/\.json$/i, '');
      store.getState().setOwnFin(targetSlot, parsed.design, cleanName || 'Imported fin');
      onClose();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Could not read fin file.');
    }
  };

  return (
    <Modal
      name="fit-fin-chooser"
      label="Choose fins"
      onClose={onClose}
      className="grid place-items-center p-4"
    >
      <Panel
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <PanelHeader className="flex items-center justify-between">
          <PanelTitle>
            {finIndex === null ? 'Choose fin set' : `Choose fin ${finIndex + 1}`}
          </PanelTitle>
          <Button size="sm" variant="ghost" title="Close" onClick={onClose}>
            ✕
          </Button>
        </PanelHeader>
        <PanelBody className="space-y-4 text-sm">
          {/* OpenFinShaper's active fin & custom .fin.json import */}
          {cfg.fins.length > 0 && (
            <div className="space-y-2 rounded-md border border-border bg-muted/20 p-2.5">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Your fins
              </div>
              {activeFin && (
                <div className="flex items-center gap-3">
                  <FinThumb design={activeFin} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{activeFinName}</div>
                    <div className="text-xs text-muted-foreground">
                      Currently open in OpenFinShaper
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      store.getState().setOwnFin(targetSlot, activeFin, activeFinName, true);
                      onClose();
                    }}
                  >
                    Use fin
                  </Button>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-border/60 pt-2">
                <span className="text-xs text-muted-foreground">Load another `.fin.json` file</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".fin.json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFin(f);
                    e.target.value = '';
                  }}
                />
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                  Import .fin.json
                </Button>
              </div>
              {importError && <p className="text-xs text-destructive">{importError}</p>}
            </div>
          )}

          {/* Individual library fins when picking a single slot */}
          {finIndex !== null && forThisFin.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Library fins for this slot
              </div>
              <div className="space-y-1.5">
                {forThisFin.map((f) => {
                  const activeSize = spec?.library?.fin === f.id ? spec.library.size : null;
                  const thumb = preview(f.id);
                  return (
                    <div
                      key={f.id}
                      className="flex items-center gap-3 rounded-md border border-border px-2.5 py-1.5"
                    >
                      {thumb && <FinThumb design={thumb} />}
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{f.label}</div>
                      </div>
                      <SizeButtons
                        label={f.label}
                        current={activeSize}
                        onPick={(size) => {
                          store.getState().setLibraryFin(finIndex, f.id, size);
                          onClose();
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Library sets */}
          {sets.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Library sets
              </div>
              <div className="space-y-1.5">
                {sets.map((s) => {
                  const activeSize = current?.set.id === s.id ? current.size : null;
                  const firstFinId = s.fins.side ?? s.fins.centre ?? s.fins.rear ?? s.fins.canard;
                  const thumb = firstFinId ? preview(firstFinId) : null;
                  return (
                    <div
                      key={s.id}
                      className="flex items-center gap-3 rounded-md border border-border px-2.5 py-1.5"
                    >
                      {thumb && <FinThumb design={thumb} />}
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{s.label}</div>
                      </div>
                      <SizeButtons
                        label={s.label}
                        current={activeSize}
                        onPick={(size) => {
                          store.getState().setFinSet(s.id, size);
                          onClose();
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </PanelBody>
      </Panel>
    </Modal>
  );
}
