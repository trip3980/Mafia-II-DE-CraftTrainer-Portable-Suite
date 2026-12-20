import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { MemoryValueType } from '../lib/luaTrainerCompiler';

export type ManualDataTypeOption = 'auto' | MemoryValueType;

export interface AdvancedOptionsDrawerProps {
  readonly open: boolean;
  readonly floatTolerance: number;
  readonly aligned4ByteOnly: boolean;
  readonly manualDataType: ManualDataTypeOption;
  readonly alwaysOnTopPin: boolean;
  readonly luaPreview: string;
  readonly onClose: () => void;
  readonly onUpdateFloatTolerance: (nextTol: number) => void;
  readonly onUpdateAligned4Byte: (aligned: boolean) => void;
  readonly onUpdateManualDataType: (override: ManualDataTypeOption) => void;
  readonly onUpdateAlwaysOnTopPin: (pinned: boolean) => void;
  readonly onDownloadLuaScript: () => void;
}

export function AdvancedOptionsDrawer({
  open,
  floatTolerance,
  aligned4ByteOnly,
  manualDataType,
  alwaysOnTopPin,
  luaPreview,
  onClose,
  onUpdateFloatTolerance,
  onUpdateAligned4Byte,
  onUpdateManualDataType,
  onUpdateAlwaysOnTopPin,
  onDownloadLuaScript,
}: AdvancedOptionsDrawerProps) {
  const [tolDraft, setTolDraft] = useState(String(floatTolerance));

  useEffect(() => {
    setTolDraft(String(floatTolerance));
  }, [floatTolerance]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Advanced Options"
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-black/70"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-md overflow-y-auto border-l border-white/15 bg-[#121417] p-5 space-y-5"
      >
        <div className="flex items-center justify-between border-b border-white/15 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Advanced Options
            </h3>
            <p className="text-xs text-zinc-400">
              Scan overrides and optional Lua script export (press Esc to close)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-[3px] border border-white/15 bg-[#171a1f] p-1.5 text-zinc-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-[3px] border border-white/15 bg-[#171a1f] p-3.5 space-y-3 text-xs">
          <div className="font-medium text-zinc-100">Scanner Settings</div>

          <div>
            <label
              htmlFor="adv-manual-dtype"
              className="block text-zinc-300 mb-1"
            >
              Manual Data-Type Override
            </label>
            <select
              id="adv-manual-dtype"
              value={manualDataType}
              onChange={(e) =>
                onUpdateManualDataType(e.target.value as ManualDataTypeOption)
              }
              className="w-full rounded-[3px] border border-white/15 bg-[#0b0c0e] px-2.5 py-1.5 text-xs text-zinc-100"
            >
              <option value="auto">Automatic (from Money / Ammo / Health preset)</option>
              <option value="DualMoneyCents">Dollars &amp; Cents (x100)</option>
              <option value="Int32">Whole Number (Ammo / Items)</option>
              <option value="Float">Decimal Number (Health / Timers)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label htmlFor="adv-float-tolerance" className="text-zinc-300">
              Decimal Match Tolerance
            </label>
            <input
              id="adv-float-tolerance"
              type="text"
              value={tolDraft}
              onChange={(e) => setTolDraft(e.target.value)}
              onBlur={() => {
                const parsed = Number(tolDraft);
                if (Number.isFinite(parsed) && parsed > 0 && parsed <= 100) {
                  onUpdateFloatTolerance(parsed);
                } else {
                  setTolDraft(String(floatTolerance));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parsed = Number(tolDraft);
                  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 100) {
                    onUpdateFloatTolerance(parsed);
                  }
                }
              }}
              className="w-24 rounded-[3px] border border-white/15 bg-[#0b0c0e] px-2.5 py-1 text-right font-mono text-xs text-zinc-100 tabular-nums"
            />
          </div>

          <label className="flex items-center justify-between gap-3 text-zinc-300">
            <span>Fast 4-byte aligned scan</span>
            <input
              type="checkbox"
              checked={aligned4ByteOnly}
              onChange={(e) => onUpdateAligned4Byte(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-zinc-300">
            <span>Keep desktop trainer window pinned on top</span>
            <input
              type="checkbox"
              checked={alwaysOnTopPin}
              onChange={(e) => onUpdateAlwaysOnTopPin(e.target.checked)}
            />
          </label>
        </div>

        <div className="rounded-[3px] border border-white/15 bg-[#171a1f] p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-zinc-100">
              Optional Lua Hotkey Script (scripts/trainer.lua)
            </span>
            <button
              type="button"
              onClick={onDownloadLuaScript}
              className="rounded-[3px] border border-white/20 bg-[#121417] px-2.5 py-1 text-xs font-medium text-zinc-100 hover:bg-white/10 whitespace-nowrap"
            >
              Export trainer.lua
            </button>
          </div>
          <p className="text-zinc-400 leading-relaxed">
            For players using a Mafia II Lua loader (or playing via macOS CrossOver/Whisky), place this plain-text script inside your game&apos;s pc/scripts/ folder.
          </p>
          <pre className="max-h-48 overflow-auto rounded-[3px] border border-white/10 bg-[#0b0c0e] p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
            {luaPreview}
          </pre>
        </div>
      </div>
    </div>
  );
}
