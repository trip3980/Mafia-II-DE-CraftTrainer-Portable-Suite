import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Pin, ShieldAlert, ShieldCheck } from 'lucide-react';

export interface TrainerTopBarProps {
  readonly attached: boolean;
  readonly processName: string;
  readonly isDesktopHost: boolean;
  readonly pinOnTop: boolean;
  readonly frozenCount: number;
  readonly onSelectProcess: (procName: string, attach: boolean) => void;
  readonly onBackupSaves: () => void;
  readonly onUnfreezeAll: () => void;
  readonly onTogglePinOnTop: () => void;
  readonly onDownloadTrainerZip: () => void;
}

const KNOWN_EXECUTABLES: readonly string[] = [
  'Mafia II Definitive Edition.exe',
  'Mafia2DE.exe',
];

export function TrainerTopBar({
  attached,
  processName,
  isDesktopHost,
  pinOnTop,
  frozenCount,
  onSelectProcess,
  onBackupSaves,
  onUnfreezeAll,
  onTogglePinOnTop,
  onDownloadTrainerZip,
}: TrainerTopBarProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (
        pickerRef.current &&
        event.target instanceof Node &&
        !pickerRef.current.contains(event.target)
      ) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen]);

  return (
    <header className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/15 bg-[#121417] px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap">
          Mafia II Trainer
        </span>

        <div ref={pickerRef} className="relative">
          <button
            type="button"
            onClick={() => setPickerOpen((open) => !open)}
            aria-expanded={pickerOpen}
            aria-label="Game process connection status"
            className="inline-flex items-center gap-2 rounded-[3px] border border-white/15 bg-[#171a1f] px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 whitespace-nowrap"
          >
            <span
              aria-hidden="true"
              className={attached ? 'text-emerald-400' : 'text-zinc-400'}
            >
              {attached ? '●' : '○'}
            </span>
            <span>
              {attached ? 'Attached to Mafia II' : 'Waiting for Mafia II'}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          </button>

          {pickerOpen && (
            <div
              role="menu"
              aria-label="Select Mafia II Process"
              className="absolute left-0 top-full z-30 mt-1 w-64 rounded-[3px] border border-white/15 bg-[#171a1f] p-1.5 shadow-lg"
            >
              {KNOWN_EXECUTABLES.map((exe) => (
                <button
                  key={exe}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSelectProcess(exe, true);
                    setPickerOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-[2px] px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white/10 ${
                    attached && processName === exe ? 'text-zinc-100 font-medium' : 'text-zinc-300'
                  }`}
                >
                  <span className="truncate">{exe}</span>
                  {attached && processName === exe && (
                    <span className="text-[11px] text-emerald-400 ml-2">Active</span>
                  )}
                </button>
              ))}
              <div className="my-1 border-t border-white/10" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelectProcess(processName, !attached);
                  setPickerOpen(false);
                }}
                className="w-full rounded-[2px] px-2.5 py-1.5 text-left text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
              >
                {attached ? 'Disconnect / Wait for Relaunch' : 'Re-check Running Game'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onBackupSaves}
          className="inline-flex items-center gap-1.5 rounded-[3px] border border-white/15 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 whitespace-nowrap"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-zinc-300" aria-hidden="true" />
          <span>Backup Saves</span>
        </button>

        <button
          type="button"
          onClick={onUnfreezeAll}
          className="inline-flex items-center gap-1.5 rounded-[3px] border border-amber-500/35 bg-[#171a1f] px-3 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/15 whitespace-nowrap"
        >
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            Unfreeze All (F12){frozenCount > 0 ? ` · ${frozenCount}` : ''}
          </span>
        </button>

        {isDesktopHost ? (
          <button
            type="button"
            onClick={onTogglePinOnTop}
            aria-pressed={pinOnTop}
            className={`inline-flex items-center gap-1.5 rounded-[3px] border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              pinOnTop
                ? 'border-transparent bg-[#2d81ff] text-white'
                : 'border-white/15 bg-[#171a1f] text-zinc-200 hover:bg-white/10'
            }`}
          >
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{pinOnTop ? 'Pinned on Top' : 'Pin on Top'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onDownloadTrainerZip}
            className="inline-flex items-center gap-1.5 rounded-[3px] bg-[#2d81ff] px-3.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Trainer (.zip)</span>
          </button>
        )}
      </div>
    </header>
  );
}
