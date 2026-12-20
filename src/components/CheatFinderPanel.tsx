import type { MemoryValueType } from '../lib/luaTrainerCompiler';
import type { ScanCandidateHit } from '../craft/craftWebBridge';

export type FinderPresetId = 'money' | 'ammo' | 'health';

export interface CheatFinderPanelProps {
  readonly attached: boolean;
  readonly activePreset: FinderPresetId;
  readonly effectiveValueType: MemoryValueType;
  readonly scanInput: string;
  readonly hasActiveScan: boolean;
  readonly candidates: readonly ScanCandidateHit[];
  readonly practiceStats: {
    readonly cashDollars: string;
    readonly ammoClip: number;
    readonly healthPercent: number;
  };
  readonly isWebPreview: boolean;
  readonly onSelectPreset: (preset: FinderPresetId) => void;
  readonly onChangeScanInput: (value: string) => void;
  readonly onFirstScan: () => void;
  readonly onNextScan: () => void;
  readonly onHealthTookDamage: () => void;
  readonly onResetScan: () => void;
  readonly onAddCandidate: (hit: ScanCandidateHit) => void;
  readonly onPracticeEvent: (
    action: 'spend_diner' | 'fire_shot' | 'take_damage' | 'chapter_reload'
  ) => void;
}

const PRESET_CONFIG: Readonly<
  Record<
    FinderPresetId,
    {
      readonly buttonLabel: string;
      readonly instruction: string;
      readonly placeholder: string;
    }
  >
> = {
  money: {
    buttonLabel: '💰 Money',
    instruction:
      'Enter your exact dollars & cents (like 142.50) and click First Scan. (Tip: open the Map in-game to refresh HUD cash.)',
    placeholder: 'e.g. 142.50',
  },
  ammo: {
    buttonLabel: '🔫 Ammo',
    instruction:
      'Enter your current magazine rounds (like 7) and click First Scan.',
    placeholder: 'e.g. 7',
  },
  health: {
    buttonLabel: '❤️ Health',
    instruction:
      'Click Start Health Scan, take damage once in-game, then click Took Damage.',
    placeholder: 'Optional exact health (leave blank for full bar scan)',
  },
};

function formatCandidateValue(val: number, valueType: MemoryValueType): string {
  if (!Number.isFinite(val)) return '--';
  if (valueType === 'DualMoneyCents') {
    return `$${(Math.trunc(val) / 100).toFixed(2)}`;
  }
  if (valueType === 'Int32') {
    return `${Math.trunc(val)}`;
  }
  return val.toFixed(1);
}

export function CheatFinderPanel({
  attached,
  activePreset,
  effectiveValueType,
  scanInput,
  hasActiveScan,
  candidates,
  practiceStats,
  isWebPreview,
  onSelectPreset,
  onChangeScanInput,
  onFirstScan,
  onNextScan,
  onHealthTookDamage,
  onResetScan,
  onAddCandidate,
  onPracticeEvent,
}: CheatFinderPanelProps) {
  const presetMeta = PRESET_CONFIG[activePreset];
  const isHealthRangeMode =
    activePreset === 'health' && effectiveValueType === 'Float';

  return (
    <section
      aria-label="Cheat Finder"
      className="w-full lg:w-[380px] xl:w-[410px] shrink-0 rounded-[3px] border border-white/15 bg-[#121417] p-4 flex flex-col justify-between gap-4"
    >
      <div className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-100">
            1. Find a Cheat
          </h2>
          {hasActiveScan && (
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              {candidates.length} {candidates.length === 1 ? 'match' : 'matches'}
            </span>
          )}
        </div>

        {/* 3 Obvious Preset Buttons */}
        <div
          role="group"
          aria-label="Cheat Presets"
          className="grid grid-cols-3 gap-2"
        >
          {(['money', 'ammo', 'health'] as const).map((preset) => {
            const active = activePreset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onSelectPreset(preset)}
                aria-pressed={active}
                className={`rounded-[3px] border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-white/35 bg-[#171a1f] text-zinc-100'
                    : 'border-white/10 bg-[#0b0c0e] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                }`}
              >
                {PRESET_CONFIG[preset].buttonLabel}
              </button>
            );
          })}
        </div>

        {/* ONE plain-English sentence telling the player what to do next */}
        <p className="rounded-[3px] border border-white/10 bg-[#171a1f] px-3 py-2.5 text-xs leading-relaxed text-zinc-200">
          {presetMeta.instruction}
        </p>

        {/* Value Input + Scan Buttons */}
        <div className="space-y-2.5">
          <div>
            <label htmlFor="cheat-finder-value" className="sr-only">
              Current In-Game Value
            </label>
            <input
              id="cheat-finder-value"
              type="text"
              disabled={!attached}
              value={scanInput}
              onChange={(e) => onChangeScanInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (!hasActiveScan) {
                    onFirstScan();
                  } else if (isHealthRangeMode && !scanInput.trim()) {
                    onHealthTookDamage();
                  } else {
                    onNextScan();
                  }
                }
              }}
              placeholder={presetMeta.placeholder}
              className="w-full rounded-[3px] border border-white/15 bg-[#0b0c0e] px-3 py-2 font-mono text-xs text-zinc-100 tabular-nums placeholder:font-sans placeholder:text-zinc-500 focus:border-white/40 focus:outline-none disabled:opacity-40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!attached}
              onClick={onFirstScan}
              className="rounded-[3px] border border-white/25 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
            >
              {isHealthRangeMode ? 'Start Health Scan' : 'First Scan'}
            </button>

            {isHealthRangeMode ? (
              <button
                type="button"
                disabled={!attached || !hasActiveScan}
                onClick={onHealthTookDamage}
                className="rounded-[3px] border border-white/20 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
              >
                Took Damage
              </button>
            ) : (
              <button
                type="button"
                disabled={!attached || !hasActiveScan}
                onClick={onNextScan}
                className="rounded-[3px] border border-white/20 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
              >
                Next Scan
              </button>
            )}

            <button
              type="button"
              disabled={!hasActiveScan && candidates.length === 0}
              onClick={onResetScan}
              className="ml-auto rounded-[3px] border border-white/15 bg-[#0b0c0e] px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-200 disabled:opacity-40 whitespace-nowrap"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Compact Scan Results List (Double-Click, Enter, or + Add) */}
        <div className="rounded-[3px] border border-white/15 bg-[#0b0c0e]">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#171a1f] px-3 py-1.5 text-[11px] text-zinc-400">
            <span>Found Values (double-click or click + Add)</span>
            <span className="font-mono tabular-nums">{candidates.length}</span>
          </div>

          <div
            role="listbox"
            aria-label="Scan Results"
            className="max-h-56 overflow-y-auto divide-y divide-white/10"
          >
            {candidates.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-zinc-500">
                {!attached
                  ? 'Launch Mafia II first to scan values.'
                  : hasActiveScan
                    ? 'No matches left. Click Reset and try again.'
                    : 'Scan results will appear here.'}
              </div>
            ) : (
              candidates.slice(0, 60).map((hit, idx) => (
                <div
                  key={hit.addressHex}
                  role="option"
                  aria-selected={idx === 0}
                  tabIndex={0}
                  onDoubleClick={() => onAddCandidate(hit)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onAddCandidate(hit);
                    }
                  }}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors hover:bg-[#171a1f] focus:bg-[#171a1f] focus:outline-none cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-medium text-zinc-100 tabular-nums">
                      {formatCandidateValue(hit.value, effectiveValueType)}
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500 tabular-nums truncate">
                      {hit.addressHex}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddCandidate(hit);
                    }}
                    aria-label={`Add ${formatCandidateValue(hit.value, effectiveValueType)} (${hit.addressHex}) to Active Cheats`}
                    className="rounded-[3px] border border-white/15 bg-[#121417] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap shrink-0"
                  >
                    + Add
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Simple In-Browser Practice Controls (Web Preview Only — Zero Jargon) */}
      {isWebPreview && (
        <div className="rounded-[3px] border border-white/10 bg-[#171a1f] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <span className="font-medium text-zinc-300">Practice In-Game Actions</span>
            <span className="font-mono text-zinc-400 tabular-nums">
              {practiceStats.cashDollars} · {practiceStats.ammoClip} rds ·{' '}
              {practiceStats.healthPercent}% HP
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onPracticeEvent('spend_diner')}
              className="rounded-[3px] border border-white/15 bg-[#121417] px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-white/10 whitespace-nowrap"
            >
              Spend $2.50
            </button>
            <button
              type="button"
              onClick={() => onPracticeEvent('fire_shot')}
              className="rounded-[3px] border border-white/15 bg-[#121417] px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-white/10 whitespace-nowrap"
            >
              Fire 1 Shot
            </button>
            <button
              type="button"
              onClick={() => onPracticeEvent('take_damage')}
              className="rounded-[3px] border border-white/15 bg-[#121417] px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-white/10 whitespace-nowrap"
            >
              Take Damage
            </button>
            <button
              type="button"
              onClick={() => onPracticeEvent('chapter_reload')}
              className="rounded-[3px] border border-white/15 bg-[#121417] px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-white/10 whitespace-nowrap"
            >
              Loading Screen
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
