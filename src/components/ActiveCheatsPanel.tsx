import { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, SlidersHorizontal, X } from 'lucide-react';
import type { CheatTableRow } from '../craft/craftHistoryStore';
import type { TrainerHotkey } from '../craft/craftKeymap';
import type { MemoryValueType } from '../lib/luaTrainerCompiler';

const PLAYER_HOTKEYS: readonly TrainerHotkey[] = [
  'None',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
];

function formatLiveDisplay(val: number | null, valueType: MemoryValueType): string {
  if (val === null || !Number.isFinite(val)) {
    return 'Re-scan needed';
  }
  if (valueType === 'DualMoneyCents') {
    return `$${(Math.trunc(val) / 100).toFixed(2)}`;
  }
  if (valueType === 'Int32') {
    return `${Math.trunc(val)}`;
  }
  return val.toFixed(1);
}

interface ActiveCheatRowItemProps {
  readonly row: CheatTableRow;
  readonly isSelected: boolean;
  readonly liveValue: number | null;
  readonly onSelect: () => void;
  readonly onRename: (nextName: string) => void;
  readonly onSetTargetValue: (nextVal: string, writeNow: boolean) => void;
  readonly onToggleFreeze: () => void;
  readonly onChangeHotkey: (hotkey: TrainerHotkey) => void;
  readonly onDelete: () => void;
}

function ActiveCheatRowItem({
  row,
  isSelected,
  liveValue,
  onSelect,
  onRename,
  onSetTargetValue,
  onToggleFreeze,
  onChangeHotkey,
  onDelete,
}: ActiveCheatRowItemProps) {
  const [draftName, setDraftName] = useState(row.label);
  const [draftValue, setDraftValue] = useState(row.targetValue);

  useEffect(() => {
    setDraftName(row.label);
  }, [row.label]);

  useEffect(() => {
    setDraftValue(row.targetValue);
  }, [row.targetValue]);

  return (
    <div
      onClick={onSelect}
      className={`grid grid-cols-1 xl:grid-cols-[minmax(140px,1.2fr)_90px_156px_auto] items-center gap-3 rounded-[3px] border p-3 transition-colors ${
        isSelected
          ? 'border-white/30 bg-[#171a1f]'
          : 'border-white/15 bg-[#171a1f]/75 hover:border-white/25'
      }`}
    >
      {/* 1. Name (Editable Inline) */}
      <div className="min-w-0">
        <label htmlFor={`cheat-name-${row.id}`} className="sr-only">
          Cheat Name
        </label>
        <input
          id={`cheat-name-${row.id}`}
          type="text"
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onBlur={() => {
            if (draftName.trim() && draftName.trim() !== row.label) {
              onRename(draftName.trim());
            } else {
              setDraftName(row.label);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (draftName.trim() && draftName.trim() !== row.label) {
                onRename(draftName.trim());
              }
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="w-full rounded-[3px] border border-transparent bg-transparent px-2 py-1 text-xs font-medium text-zinc-100 hover:border-white/15 focus:border-white/35 focus:bg-[#0b0c0e] focus:outline-none"
        />
        {row.needsRescan && (
          <div className="px-2 text-[11px] text-amber-300">
            Paused after loading screen — re-scan on left
          </div>
        )}
      </div>

      {/* 2. Live Value */}
      <div className="flex items-center justify-between xl:block px-2 xl:px-0">
        <span className="text-[11px] text-zinc-400 xl:block">Current</span>
        <span className="font-mono text-xs font-semibold text-zinc-100 tabular-nums whitespace-nowrap">
          {formatLiveDisplay(liveValue, row.valueType)}
        </span>
      </div>

      {/* 3. Set Value Box + Set Button */}
      <div className="flex items-center gap-1.5">
        <label htmlFor={`cheat-val-${row.id}`} className="sr-only">
          Set Value for {row.label}
        </label>
        <input
          id={`cheat-val-${row.id}`}
          type="text"
          value={draftValue}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={() => {
            if (draftValue.trim() && draftValue.trim() !== row.targetValue) {
              onSetTargetValue(draftValue.trim(), false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onSetTargetValue(draftValue.trim() || row.targetValue, true);
            }
          }}
          className="w-24 min-w-0 flex-1 xl:flex-none rounded-[3px] border border-white/15 bg-[#0b0c0e] px-2.5 py-1.5 font-mono text-xs text-zinc-100 tabular-nums focus:border-white/40 focus:outline-none"
        />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSetTargetValue(draftValue.trim() || row.targetValue, true);
          }}
          aria-label={`Set value for ${row.label}`}
          className="rounded-[3px] border border-white/15 bg-[#121417] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap shrink-0"
        >
          Set
        </button>
      </div>

      {/* 4. Freeze ON/OFF Switch + 5. Hotkey (F1-F8) + 6. Remove (✕) */}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFreeze();
          }}
          aria-pressed={row.frozen}
          aria-label={`Toggle Freeze for ${row.label}`}
          className={`rounded-[3px] border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            row.frozen
              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
              : 'border-white/15 bg-[#121417] text-zinc-300 hover:bg-white/10'
          }`}
        >
          {row.frozen ? 'Freeze ON' : 'Freeze OFF'}
        </button>

        <label htmlFor={`cheat-hk-${row.id}`} className="sr-only">
          Hotkey for {row.label}
        </label>
        <select
          id={`cheat-hk-${row.id}`}
          value={PLAYER_HOTKEYS.includes(row.hotkey) ? row.hotkey : 'None'}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onChangeHotkey(e.target.value as TrainerHotkey)}
          className="rounded-[3px] border border-white/15 bg-[#0b0c0e] px-1.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-white/40 focus:outline-none"
        >
          {PLAYER_HOTKEYS.map((hk) => (
            <option key={hk} value={hk}>
              {hk === 'None' ? 'Key' : hk}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label={`Remove ${row.label}`}
          className="rounded-[3px] border border-white/10 bg-[#121417] p-1.5 text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-100 shrink-0"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export interface ActiveCheatsPanelProps {
  readonly cheats: readonly CheatTableRow[];
  readonly selectedCheatId: string | null;
  readonly liveReadouts: Readonly<Record<string, number | null>>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly advancedOpen: boolean;
  readonly onSelectCheat: (cheatId: string) => void;
  readonly onRenameCheat: (cheatId: string, nextName: string) => void;
  readonly onSetCheatTarget: (
    cheatId: string,
    nextVal: string,
    writeNow: boolean
  ) => void;
  readonly onToggleFreeze: (cheatId: string) => void;
  readonly onChangeHotkey: (cheatId: string, hotkey: TrainerHotkey) => void;
  readonly onDeleteCheat: (cheatId: string) => void;
  readonly onSaveCheatsFile: () => void;
  readonly onLoadCheatsFileText: (jsonText: string) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onOpenAdvanced: () => void;
}

export function ActiveCheatsPanel({
  cheats,
  selectedCheatId,
  liveReadouts,
  canUndo,
  canRedo,
  advancedOpen,
  onSelectCheat,
  onRenameCheat,
  onSetCheatTarget,
  onToggleFreeze,
  onChangeHotkey,
  onDeleteCheat,
  onSaveCheatsFile,
  onLoadCheatsFileText,
  onUndo,
  onRedo,
  onOpenAdvanced,
}: ActiveCheatsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section
      aria-label="Active Cheats"
      className="min-w-0 flex-1 rounded-[3px] border border-white/15 bg-[#121417] p-4 flex flex-col justify-between gap-4"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              2. Active Cheats
            </h2>
            <p className="text-xs text-zinc-400">
              Click any name to rename, press Enter to set a value, or assign F1–F8 to toggle in-game.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              aria-label="Undo (Ctrl+Z)"
              className="inline-flex items-center gap-1 rounded-[3px] border border-white/15 bg-[#171a1f] px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-35"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              aria-label="Redo (Ctrl+Y)"
              className="inline-flex items-center gap-1 rounded-[3px] border border-white/15 bg-[#171a1f] px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-35"
            >
              <RotateCw className="h-3 w-3" aria-hidden="true" />
              <span>Redo</span>
            </button>
          </div>
        </div>

        {cheats.length === 0 ? (
          <div className="rounded-[3px] border border-white/10 bg-[#0b0c0e] px-4 py-12 text-center text-xs text-zinc-400">
            No active cheats yet. Find Money, Ammo, or Health on the left and double-click a result to add it here.
          </div>
        ) : (
          <div className="space-y-2">
            {cheats.map((row) => (
              <ActiveCheatRowItem
                key={row.id}
                row={row}
                isSelected={row.id === selectedCheatId}
                liveValue={liveReadouts[row.id] ?? null}
                onSelect={() => onSelectCheat(row.id)}
                onRename={(nextName) => onRenameCheat(row.id, nextName)}
                onSetTargetValue={(nextVal, writeNow) =>
                  onSetCheatTarget(row.id, nextVal, writeNow)
                }
                onToggleFreeze={() => onToggleFreeze(row.id)}
                onChangeHotkey={(hk) => onChangeHotkey(row.id, hk)}
                onDelete={() => onDeleteCheat(row.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Simple Bottom Footer: Save Cheats / Load Cheats + Quiet Advanced Options Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSaveCheatsFile}
            className="rounded-[3px] border border-white/15 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
          >
            Save Cheats
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-[3px] border border-white/15 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
          >
            Load Cheats
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then((text) => {
                onLoadCheatsFileText(text);
              });
              e.target.value = '';
            }}
          />
        </div>

        <button
          type="button"
          onClick={onOpenAdvanced}
          aria-expanded={advancedOpen}
          className="inline-flex items-center gap-1.5 rounded-[3px] border border-white/15 bg-[#171a1f] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10 whitespace-nowrap"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Advanced Options</span>
        </button>
      </div>
    </section>
  );
}
