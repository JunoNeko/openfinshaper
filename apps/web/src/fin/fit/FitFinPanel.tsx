// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Right-hand Fins panel for Fit Fins (ported from OpenShaper Print Version's `FinPanel`).
 *
 * Includes setup & fin system selectors, FCS plug cants, Choose fins, Symmetrical mirror
 * toggle, P1/S2/P3/S4... fin slot chips, per-fin placement inspector (fin dot from tail,
 * fin dot from rail, toe-in, between fin dots), and live deck-breakthrough / rail-gap /
 * channel-straddle clearance warnings (`cavityProblems`).
 */
import {
  CANARD_BOXES,
  CANARD_BOX_LABELS,
  DEFAULT_CANARD_PLUG_CANT,
  FIN_SETUPS,
  FIN_SETUP_LABELS,
  FIN_SYSTEMS,
  FIN_SYSTEM_LABELS,
  MIN_FUTURES_CANARD_CANT,
  canardBoxAvailable,
  cavityProblems,
  finCavities,
  finGroups,
  finLabel,
  finSetOf,
  mirrorFinIndex,
  resolveFins,
  type CanardBox,
  type FinDesign,
  type FinGroup,
  type FinSpec,
  type PlugCant,
  type PlugCantGroup,
} from '@openshaper/kernel';
import { designFinRole, isLiveFinSlot, type FitBoardState } from '@openshaper/store';
import { Button, Checkbox, Panel, PanelBody, PanelHeader, PanelTitle } from '@openshaper/ui';
import { Lock, LockOpen } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { DegField, LenField } from '../../components/fields';
import { cmToUnitNumber, unitDecimals, unitSuffix, type LengthUnit } from '../../format';
import { FinThumb, FitFinChooser } from './FitFinChooser';

const sideLabel = (side: -1 | 0 | 1): string =>
  side === 0 ? 'Center' : side < 0 ? 'Port' : 'Starboard';

const finName = (side: -1 | 0 | 1, group: FinGroup | undefined): string =>
  `${sideLabel(side)} ${group === 'canard' ? 'canard' : 'fin'}`;

const CANARD_OPTIONS = CANARD_BOXES.map((b) => ({
  value: b,
  label: canardBoxAvailable(b) ? CANARD_BOX_LABELS[b] : `${CANARD_BOX_LABELS[b]} (coming soon)`,
  disabled: !canardBoxAvailable(b),
}));

const PLUG_CANTS: { value: string; label: string }[] = [
  { value: '5', label: '5°' },
  { value: '9', label: '9°' },
];

function SelectBox<T extends string>({
  value,
  onChange,
  options,
  title,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  title: string;
}) {
  return (
    <select
      aria-label={title}
      title={title}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function FinInspector({
  store,
  units,
  index,
  spec,
  group,
  isLive,
  boxLocked,
  floating,
  fcsPlugCant,
  pairDistanceCm,
  onChange,
  onLiveEdit,
}: {
  store: StoreApi<FitBoardState>;
  units: LengthUnit;
  index: number;
  spec: FinSpec;
  group: FinGroup | undefined;
  isLive: boolean;
  boxLocked: boolean;
  floating: boolean;
  fcsPlugCant: number | null;
  pairDistanceCm: number | null;
  onChange: () => void;
  onLiveEdit?: () => void;
}) {
  const patch = (p: Partial<FinSpec>) => store.getState().updateFin(index, p);
  return (
    <div className="space-y-1.5 rounded-md border border-border px-2.5 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-muted-foreground">{finName(spec.side, group)}</span>
        {isLive && (
          <span
            title="Edits in OpenFinShaper update this fin live"
            className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Live in editor
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {spec.design && <FinThumb design={spec.design} className="h-8 w-10 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{finLabel(spec)}</span>
        {spec.design && onLiveEdit && (
          <Button
            size="sm"
            variant={isLive && floating ? 'selected' : 'outline'}
            onClick={onLiveEdit}
            title={
              isLive
                ? floating
                  ? 'Maximize Fit Fins'
                  : 'Float Fit Fins to live-edit this fin'
                : 'Load this fin into OpenFinShaper for live editing'
            }
            className="px-2"
          >
            {isLive && floating ? 'Maximize' : 'Live edit'}
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onChange}>
          Change
        </Button>
      </div>
      {isLive && fcsPlugCant !== null && (
        <p className="rounded bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground">
          Cant is controlled by the board’s FCS plug ({fcsPlugCant}°).
        </p>
      )}
      <LenField
        label="Fin dot from tail"
        valueCm={spec.trailingFromTail}
        units={units}
        disabled={boxLocked}
        onCommit={(v) => patch({ trailingFromTail: Math.max(0, v) })}
      />
      {spec.side !== 0 && (
        <>
          <LenField
            label="Fin dot from rail"
            valueCm={spec.insetFromRail}
            units={units}
            disabled={boxLocked}
            onCommit={(v) => patch({ insetFromRail: Math.max(0, v) })}
          />
          <DegField
            label="Toe-in"
            value={spec.toe}
            disabled={boxLocked}
            onCommit={(v) => patch({ toe: v })}
          />
        </>
      )}
      <div className="space-y-1 pt-1">
        <Button
          size="sm"
          variant={boxLocked ? 'selected' : 'secondary'}
          aria-pressed={boxLocked}
          onClick={() => store.getState().toggleLockBox(index)}
          className="gap-1.5"
        >
          {boxLocked ? (
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {boxLocked ? 'Box Position Locked' : 'Lock Box Position'}
        </Button>
        <p className="text-[11px] leading-snug text-muted-foreground">
          Lock Box Position if you want to reposition fins on tab
        </p>
      </div>
      {pairDistanceCm !== null && (
        <div className="flex items-center gap-2 border-t border-border/60 pt-1.5">
          <span className="flex-1 text-muted-foreground">Between fin dots</span>
          <output aria-label="Between fin dots" className="w-20 px-2 tabular-nums text-foreground">
            {cmToUnitNumber(pairDistanceCm, units).toFixed(unitDecimals(units))}
          </output>
          <span className="w-6 text-xs text-muted-foreground">{unitSuffix(units)}</span>
        </div>
      )}
    </div>
  );
}

function PlugCants({ store }: { store: StoreApi<FitBoardState> }) {
  const cfg = useSyncExternalStore(store.subscribe, () => store.getState().board?.fins);
  if (!cfg) return null;
  const groups = finGroups(cfg.setup);
  const fcs = cfg.system === 'fcs-ii' || cfg.system === 'fcs-x2';
  const hasCanards = groups.includes('canard');
  const futuresCanards = (cfg.canardBox ?? 'fcs-single') === 'futures-canard';
  if (!fcs && !hasCanards) return null;
  const defaultCanardCant = futuresCanards ? MIN_FUTURES_CANARD_CANT : DEFAULT_CANARD_PLUG_CANT;
  const row = (which: PlugCantGroup, label: string) => (
    <label className="flex items-center gap-2 text-xs">
      <span className="flex-1 text-muted-foreground">{label}</span>
      <SelectBox
        value={String(cfg.plugCant?.[which] ?? (which === 'canard' ? defaultCanardCant : 5))}
        onChange={(v) => store.getState().setPlugCant(which, Number(v) as PlugCant)}
        options={PLUG_CANTS}
        title={label}
      />
    </label>
  );
  return (
    <div className="space-y-1">
      {hasCanards && row('canard', futuresCanards ? 'Canard cant' : 'Canard plugs')}
      {fcs &&
        groups.includes('side') &&
        row(
          'front',
          groups.includes('rear')
            ? 'Front plugs'
            : groups.includes('canard')
              ? 'Twin plugs'
              : 'Side plugs',
        )}
      {fcs && groups.includes('rear') && row('rear', 'Rear plugs')}
      {fcs && groups.includes('centre') && (
        <p className="text-xs text-muted-foreground">Centre plug 0°.</p>
      )}
    </div>
  );
}

export function FitFinPanel({
  store,
  units,
  activeFin,
  activeFinName,
  floating = false,
  onLiveEdit,
}: {
  store: StoreApi<FitBoardState>;
  units: LengthUnit;
  activeFin: FinDesign | null;
  activeFinName: string;
  floating?: boolean;
  onLiveEdit?: (slotIndex: number) => void;
}) {
  const board = useSyncExternalStore(store.subscribe, () => store.getState().board);
  const selectedFin = useSyncExternalStore(store.subscribe, () => store.getState().selectedFin);
  const liveFinIndex = useSyncExternalStore(store.subscribe, () => store.getState().liveFinIndex);
  const lockedBoxes = useSyncExternalStore(store.subscribe, () => store.getState().lockedBoxes);
  const [choosing, setChoosing] = useState<null | 'set' | 'fin'>(null);

  const problems = useMemo(() => (board ? cavityProblems(board, finCavities(board)) : []), [board]);
  const resolved = useMemo(() => (board ? resolveFins(board) : []), [board]);

  if (!board) return null;
  const cfg = board.fins;
  const pairDistanceCm = (() => {
    if (selectedFin == null) return null;
    const partner = mirrorFinIndex(cfg.fins, selectedFin);
    if (partner === null) return null;
    const a = resolved[selectedFin]?.dot;
    const b = resolved[partner]?.dot;
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null;
  })();
  const set = finSetOf(cfg);
  const groups = finGroups(cfg.setup);
  const twinzer = groups.includes('canard');
  const activeRoleMissing = Boolean(
    activeFin &&
    liveFinIndex === null &&
    cfg.setup !== 'none' &&
    !groups.includes(designFinRole(activeFin)),
  );
  const selectedFcsPlugCant = (() => {
    if (selectedFin == null) return null;
    const spec = cfg.fins[selectedFin];
    const group = groups[selectedFin];
    if (!spec || spec.side === 0) return null;
    const isFcs = cfg.system === 'fcs-ii' || cfg.system === 'fcs-x2';
    if (group === 'canard') {
      if ((cfg.canardBox ?? 'fcs-single') !== 'fcs-single') return null;
      return cfg.plugCant?.canard ?? DEFAULT_CANARD_PLUG_CANT;
    }
    if (!isFcs) return null;
    if (group === 'rear') return cfg.plugCant?.rear ?? 5;
    if (group === 'side') return cfg.plugCant?.front ?? 5;
    return null;
  })();

  const systemSel = (
    <SelectBox
      value={cfg.system}
      onChange={(s) => store.getState().setFinSystem(s)}
      options={FIN_SYSTEMS.map((s) => ({ value: s, label: FIN_SYSTEM_LABELS[s] }))}
      title={twinzer ? 'Twin fin box' : 'Fin system'}
    />
  );

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Fins</PanelTitle>
      </PanelHeader>
      <PanelBody className="space-y-2.5 text-sm">
        <div className="flex items-center gap-2">
          <SelectBox
            value={cfg.setup}
            onChange={(s) => store.getState().setFinSetup(s)}
            options={FIN_SETUPS.map((s) => ({ value: s, label: FIN_SETUP_LABELS[s] }))}
            title="Fin setup"
          />
          {cfg.setup !== 'none' && !twinzer && systemSel}
        </div>

        {cfg.setup !== 'none' && (
          <>
            {twinzer && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs">
                  <span className="flex-1 text-muted-foreground">Twin box</span>
                  {systemSel}
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <span className="flex-1 text-muted-foreground">Canard box</span>
                  <SelectBox
                    value={cfg.canardBox ?? 'fcs-single'}
                    onChange={(b: CanardBox) => store.getState().setCanardBox(b)}
                    options={CANARD_OPTIONS}
                    title="Canard box"
                  />
                </label>
              </div>
            )}
            <PlugCants store={store} />
            <div className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate">
                <span className="text-muted-foreground">Fins: </span>
                <span className="font-medium">
                  {set ? `${set.set.label} ${set.size}` : 'Mixed'}
                </span>
              </span>
              <Button size="sm" variant="secondary" onClick={() => setChoosing('set')}>
                Choose fins
              </Button>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={cfg.symmetrical}
                onChange={(e) => store.getState().setFinSymmetrical(e.target.checked)}
              />
              Symmetrical (mirror port/starboard edits)
            </label>
            {activeRoleMissing && (
              <p className="rounded-md border border-border/80 bg-muted/30 px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
                <strong className="text-foreground">{activeFinName}</strong> wasn’t auto-mounted
                because this {FIN_SETUP_LABELS[cfg.setup].toLowerCase()} board has no matching slot.
                Switch setup or pick a slot to edit.
              </p>
            )}
            <div className="flex flex-wrap gap-1">
              {cfg.fins.map((f, i) => {
                const live = isLiveFinSlot(cfg, liveFinIndex, i);
                const locked = Boolean(lockedBoxes[i]);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => store.getState().selectFin(selectedFin === i ? null : i)}
                    className={`flex min-w-8 items-center justify-center gap-1 rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                      selectedFin === i
                        ? 'bg-[#F59E0B] text-[#07101C]'
                        : 'border border-border text-muted-foreground hover:text-foreground'
                    }`}
                    title={`${finName(f.side, groups[i])}: ${finLabel(f)}${live ? ' (Live in editor)' : ''}${locked ? ' (Box locked)' : ''}`}
                  >
                    {live && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          selectedFin === i ? 'bg-[#07101C]' : 'bg-emerald-400'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    {sideLabel(f.side)[0]}
                    {i + 1}
                    {locked && <Lock className="h-2.5 w-2.5" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            {selectedFin != null && cfg.fins[selectedFin] && (
              <FinInspector
                store={store}
                units={units}
                index={selectedFin}
                spec={cfg.fins[selectedFin]!}
                group={groups[selectedFin]}
                isLive={isLiveFinSlot(cfg, liveFinIndex, selectedFin)}
                boxLocked={Boolean(lockedBoxes[selectedFin])}
                floating={floating}
                fcsPlugCant={selectedFcsPlugCant}
                pairDistanceCm={pairDistanceCm}
                onChange={() => setChoosing('fin')}
                onLiveEdit={onLiveEdit ? () => onLiveEdit(selectedFin) : undefined}
              />
            )}
            {problems.length > 0 && (
              <ul
                role="alert"
                className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive"
              >
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Fins are placed by the fin dot, the root of the trailing edge: drag it on the outline,
              or type its distances. Choosing another fin moves the box, not the dot — unless Box
              Position is locked. Fins follow the rail and rocker, and are saved with the board.
            </p>
          </>
        )}
      </PanelBody>
      {choosing && (
        <FitFinChooser
          store={store}
          board={board}
          finIndex={choosing === 'fin' ? selectedFin : null}
          activeFin={activeFin}
          activeFinName={activeFinName}
          onClose={() => setChoosing(null)}
        />
      )}
    </Panel>
  );
}
