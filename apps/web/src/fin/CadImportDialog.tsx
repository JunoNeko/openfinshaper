// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Dialog for importing a 3D fin file (STEP, IGES, or STL) into an editable OpenFinShaper
 * `.fin.json` design. Shows a live 2D profile + foil preview, extracted measurements,
 * surface-fit accuracy (mm), and controls for hand, target tab, solid selection, base cut,
 * and axis flips.
 */
import {
  FIN_BASES,
  FIN_BASE_LABEL,
  finReadouts,
  finTabOutline,
  reconstructFinFromMeshes,
  tabProfilePoints,
  type FinBase,
  type FinDesign,
  type FinHand,
  type FinImportOptions,
  type FinPosition,
  type ImportMesh3D,
  type Spline,
} from '@openshaper/kernel';
import { sampleSpline } from '@openshaper/render2d';
import { Button } from '@openshaper/ui';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fmtLen, fmtThick, type LengthUnit } from '../format';
import type { CadImportFormat } from './cad-import-loader';

type HandChoice = 'left' | 'right' | 'centre';

const splinePath = (s: Spline, flipX = false): string => {
  const pts = sampleSpline(s, 32);
  if (pts.length === 0) return '';
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(flipX ? -p.x : p.x).toFixed(3)} ${(-p.y).toFixed(3)}`)
    .join(' ');
};

/** Compact SVG preview of the reconstructed profile + tab and base foil cross-section. */
function ReconstructedPreview({ design }: { design: FinDesign }) {
  const outlinePts = useMemo(() => sampleSpline(design.outline, 32), [design.outline]);
  const tab = useMemo(
    () => finTabOutline(design.base, design.base === 'us-box' ? design.outline : undefined),
    [design.base, design.outline],
  );
  const tabPaths = useMemo(() => {
    const toPath = (segs: readonly Parameters<typeof tabProfilePoints>[0][number][]) => {
      const pts = tabProfilePoints(segs, 0.005);
      if (pts.length === 0) return '';
      return `${pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(3)} ${(-(p.y - tab.height)).toFixed(3)}`).join(' ')} Z`;
    };
    return tab.parts.flatMap((part) => [toPath(part.segments), ...part.holes.map(toPath)]);
  }, [tab]);

  const profileBox = useMemo(() => {
    let minX = tab.rear;
    let maxX = tab.rear + tab.length;
    let minY = -tab.height;
    let maxY = 0;
    for (const p of outlinePts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(0.8, (maxY - minY) * 0.08);
    // Flip X horizontally in SVG so nose (+X) is on the left, matching OFS Profile view?
    // OFS Profile view puts +X on the right (Wait: let's match standard x right, y up -> -y in SVG).
    return `${(minX - pad).toFixed(2)} ${(-maxY - pad).toFixed(2)} ${(maxX - minX + pad * 2).toFixed(2)} ${(maxY - minY + pad * 2).toFixed(2)}`;
  }, [outlinePts, tab]);

  const foilOut = useMemo(() => sampleSpline(design.section.outside, 32), [design.section.outside]);
  const foilIn = useMemo(
    () => (design.section.inside ? sampleSpline(design.section.inside, 32) : null),
    [design.section.inside],
  );
  const foilBox = useMemo(() => {
    let maxAbsY = 0.05;
    for (const p of foilOut) maxAbsY = Math.max(maxAbsY, Math.abs(p.y));
    if (foilIn) for (const p of foilIn) maxAbsY = Math.max(maxAbsY, Math.abs(p.y));
    const h = maxAbsY * 2.8;
    return `-0.06 ${(-h * 0.65).toFixed(3)} 1.12 ${h.toFixed(3)}`;
  }, [foilOut, foilIn]);

  const foilPathOut = useMemo(() => splinePath(design.section.outside), [design.section.outside]);
  const foilPathIn = useMemo(() => {
    if (design.section.inside) return splinePath(design.section.inside);
    // Symmetric mirror
    return foilOut
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(4)} ${p.y.toFixed(4)}`)
      .join(' ');
  }, [design.section.inside, foilOut]);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr]">
      <div className="flex flex-col rounded-md border border-border bg-[#0A1424] p-2">
        <span className="mb-1 text-[11px] font-medium text-muted-foreground">
          Profile &amp; tab
        </span>
        <svg viewBox={profileBox} className="h-44 w-full" aria-label="Reconstructed fin profile">
          <line
            x1={tab.rear - 2}
            y1={0}
            x2={tab.rear + tab.length + 2}
            y2={0}
            stroke="rgba(138,155,179,0.35)"
            strokeWidth={0.08}
            strokeDasharray="0.4 0.3"
          />
          {tabPaths.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke="#8A9BB3"
              strokeWidth={0.14}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path
            d={splinePath(design.outline)}
            fill="rgba(56,189,248,0.14)"
            stroke="#38BDF8"
            strokeWidth={1.8}
            vectorEffect="non-scaling-stroke"
          />
          {design.cutaway && (
            <path
              d={splinePath(design.cutaway)}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
      </div>
      <div className="flex flex-col rounded-md border border-border bg-[#0A1424] p-2">
        <span className="mb-1 text-[11px] font-medium text-muted-foreground">Base foil</span>
        <svg viewBox={foilBox} className="h-44 w-full" aria-label="Reconstructed base foil">
          <line
            x1={0}
            y1={0}
            x2={1}
            y2={0}
            stroke="rgba(138,155,179,0.35)"
            strokeWidth={0.005}
            strokeDasharray="0.03 0.02"
          />
          <path
            d={foilPathOut}
            fill="none"
            stroke="#38BDF8"
            strokeWidth={1.8}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={foilPathIn}
            fill="none"
            stroke={design.section.inside ? '#A78BFA' : '#38BDF8'}
            strokeWidth={1.6}
            strokeDasharray={design.section.inside ? undefined : '4 3'}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
    </div>
  );
}

export function CadImportDialog({
  fileName,
  format,
  meshes,
  units,
  onImport,
  onCancel,
}: {
  fileName: string;
  format: CadImportFormat;
  meshes: readonly ImportMesh3D[];
  units: LengthUnit;
  onImport: (design: FinDesign, stem: string) => void;
  onCancel: () => void;
}) {
  // Initial auto-reconstruction seeds the dialog controls.
  const initial = useMemo(() => {
    try {
      return { ok: true as const, res: reconstructFinFromMeshes(meshes, { fileName }) };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  }, [meshes, fileName]);

  const [solidIndex, setSolidIndex] = useState<number>(
    initial.ok ? initial.res.selectedSolidIndex : 0,
  );
  const [handChoice, setHandChoice] = useState<HandChoice>(
    initial.ok
      ? initial.res.design.position === 'centre'
        ? 'centre'
        : (initial.res.design.hand ?? 'left')
      : 'left',
  );
  const [base, setBase] = useState<FinBase>(initial.ok ? initial.res.design.base : 'futures-side');
  const [flipChord, setFlipChord] = useState(false);
  const [flipSpan, setFlipSpan] = useState(false);
  const [flipSide, setFlipSide] = useState(false);
  const [baseCutMm, setBaseCutMm] = useState<number>(
    initial.ok ? Math.round(initial.res.appliedBaseCutCm * 100) / 10 : 0,
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const current = useMemo(() => {
    const position: FinPosition = handChoice === 'centre' ? 'centre' : 'side';
    const hand: FinHand | undefined = handChoice === 'centre' ? undefined : handChoice;
    const opts: FinImportOptions = {
      fileName,
      solidIndex,
      position,
      ...(hand ? { hand } : {}),
      base,
      flipChord,
      flipSpan,
      flipSide,
      baseCutCm: baseCutMm / 10,
    };
    try {
      return { ok: true as const, res: reconstructFinFromMeshes(meshes, opts) };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  }, [meshes, fileName, solidIndex, handChoice, base, flipChord, flipSpan, flipSide, baseCutMm]);

  const stem = fileName.replace(/\.(step|stp|igs|iges|stl)$/i, '') || 'imported-fin';
  const res = current.ok ? current.res : null;
  const readouts = useMemo(() => (res ? finReadouts(res.design) : null), [res]);
  const rootThick = res?.design.taper.knots[0]?.end.y ?? 0;
  const maxCutMm = res
    ? Math.max(0, Math.floor((res.rawSpanRange[1] - res.rawSpanRange[0] - 2.5) * 10))
    : 40;

  const fitTone =
    res && res.fit.rmsMm < 0.5
      ? 'text-emerald-400'
      : res && res.fit.rmsMm < 1.5
        ? 'text-amber-400'
        : 'text-orange-400';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import 3D fin"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold">Import 3D fin</h2>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium uppercase text-muted-foreground">
              {format}
            </span>
            <span className="truncate text-xs text-muted-foreground" title={fileName}>
              {fileName}
            </span>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onCancel}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-4 overflow-y-auto p-4 text-xs">
          {res && <ReconstructedPreview design={res.design} />}

          {!current.ok && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-destructive"
            >
              {current.error}
            </div>
          )}

          {res && readouts && (
            <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-background/60 p-2.5 sm:grid-cols-4">
              <div>
                <div className="text-[11px] text-muted-foreground">Depth</div>
                <div className="font-medium tabular-nums">{fmtLen(readouts.depth, units)}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Base length</div>
                <div className="font-medium tabular-nums">{fmtLen(readouts.rootChord, units)}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Base thickness</div>
                <div className="font-medium tabular-nums">{fmtThick(rootThick, units)}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Fit accuracy (RMS)</div>
                <div className={`font-medium tabular-nums ${fitTone}`}>
                  {res.fit.rmsMm.toFixed(2)} mm
                  <span className="ml-1 text-[10px] text-muted-foreground">
                    (95% ≤ {res.fit.p95Mm.toFixed(2)})
                  </span>
                </div>
              </div>
              <div className="col-span-2 sm:col-span-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
                <span>
                  Cant: <strong className="text-foreground">{res.design.cant.toFixed(1)}°</strong>
                </span>
                {res.design.cantLines?.[0] && (
                  <span>
                    Cant line:{' '}
                    <strong className="text-foreground">
                      {res.design.cantLines[0].cant > 0 ? '+' : ''}
                      {res.design.cantLines[0].cant.toFixed(1)}° at{' '}
                      {Math.round(res.design.cantLines[0].height * 100)}%
                    </strong>
                  </span>
                )}
                <span>
                  Foil:{' '}
                  <strong className="text-foreground">
                    {res.design.section.inside === null ? 'Symmetric' : 'Asymmetric'}
                  </strong>
                </span>
                {res.detectedRaisedRear && (
                  <span className="text-foreground">Raised rear detected</span>
                )}
                {res.detectedCutaway && (
                  <span className="text-foreground">Base cutaway detected</span>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">Fin side</span>
              <div className="flex gap-1" role="group" aria-label="Fin side">
                {(['left', 'right', 'centre'] as const).map((h) => (
                  <Button
                    key={h}
                    size="sm"
                    variant={handChoice === h ? 'selected' : 'outline'}
                    className="flex-1 capitalize"
                    onClick={() => setHandChoice(h)}
                  >
                    {h}
                  </Button>
                ))}
              </div>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">Attach OpenFinShaper tab</span>
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={base}
                onChange={(e) => setBase(e.target.value as FinBase)}
              >
                {FIN_BASES.map((b) => (
                  <option key={b} value={b}>
                    {FIN_BASE_LABEL[b]}
                  </option>
                ))}
              </select>
            </label>

            {meshes.length > 1 && (
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-muted-foreground">
                  Blade solid ({meshes.length} solids in file)
                </span>
                <select
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  value={solidIndex}
                  onChange={(e) => setSolidIndex(Number(e.target.value))}
                >
                  {(res?.solids ?? (initial.ok ? initial.res.solids : [])).map((s) => (
                    <option key={s.index} value={s.index}>
                      {s.name} — {(s.size[0] * 10).toFixed(0)} × {(s.size[1] * 10).toFixed(0)} ×{' '}
                      {(s.size[2] * 10).toFixed(0)} mm ({s.triangleCount.toLocaleString()} tris)
                      {s.likelyBlade ? ' (recommended)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-muted-foreground">Orientation</span>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={flipChord ? 'selected' : 'outline'}
                  onClick={() => setFlipChord((v) => !v)}
                >
                  Flip front / back
                </Button>
                <Button
                  size="sm"
                  variant={flipSpan ? 'selected' : 'outline'}
                  onClick={() => setFlipSpan((v) => !v)}
                >
                  Flip upside down
                </Button>
                {handChoice !== 'centre' && (
                  <Button
                    size="sm"
                    variant={flipSide ? 'selected' : 'outline'}
                    onClick={() => setFlipSide((v) => !v)}
                  >
                    Flip foil side
                  </Button>
                )}
              </div>
            </div>

            {(meshes.length === 1 || baseCutMm > 0) && (
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="flex justify-between text-muted-foreground">
                  <span>Base trim height (strip attached tab)</span>
                  <span className="tabular-nums text-foreground">{baseCutMm.toFixed(1)} mm</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(30, maxCutMm)}
                  step={0.5}
                  value={baseCutMm}
                  onChange={(e) => setBaseCutMm(Number(e.target.value))}
                  className="fin-range w-full"
                />
              </label>
            )}
          </div>

          {res && res.warnings.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-200">
              <div className="font-medium">Notes after fitting:</div>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                {res.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-muted-foreground">
                You can still import and refine the curves directly in OpenFinShaper.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!res}
            onClick={() => {
              if (res) onImport(res.design, stem);
            }}
          >
            Import fin
          </Button>
        </div>
      </div>
    </div>
  );
}
