import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Pin,
  Play,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';

export interface TrainerTopBarProps {
  readonly attached: boolean;
  readonly processName: string;
  readonly isDesktopHost: boolean;
  readonly pinOnTop: boolean;
  readonly soundEnabled: boolean;
  readonly frozenCount: number;
  readonly onSelectProcess: (procName: string, attach: boolean) => void;
  readonly onLaunchSteamGame: () => void;
  readonly onBackupSaves: () => void;
  readonly onUnfreezeAll: () => void;
  readonly onTogglePinOnTop: () => void;
  readonly onToggleSound: () => void;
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
  soundEnabled,
  frozenCount,
  onSelectProcess,
  onLaunchSteamGame,
  onBackupSaves,
  onUnfreezeAll,
  onTogglePinOnTop,
  onToggleSound,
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

  const statusDotClass = isDesktopHost
    ? attached
      ? 'text-emerald-400'
      : 'text-zinc-400'
    : attached
      ? 'text-amber-300'
      : 'text-zinc-400';

  const statusSymbol = isDesktopHost
    ? attached
      ? '●'
      : '○'
    : attached
      ? '◐'
      : '○';

  const statusText = isDesktopHost
    ? attached
      ? 'Attached to Mafia II'
      : 'Waiting for Mafia II'
    : attached
      ? 'Browser Demo (No Local Game)'
      : 'Waiting for Mafia II (Preview)';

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
            <span aria-hidden="true" className={statusDotClass}>
              {statusSymbol}
            </span>
            <span>{statusText}</span>
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          </button>

          {pickerOpen && (
            <div
              role="menu"
              aria-label="Select Mafia II Process"
              className="absolute left-0 top-full z-30 mt-1 w-76 rounded-[3px] border border-white/15 bg-[#171a1f] p-2 shadow-lg"
            >
              {isDesktopHost ? (
                <>
                  {!attached && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onLaunchSteamGame();
                          setPickerOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-[2px] px-2.5 py-1.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/10"
                      >
                        <Play className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        <span>Launch Mafia II via Steam</span>
                      </button>
                      <p className="px-2.5 py-1 text-[11px] leading-relaxed text-zinc-400">
                        Tip: Wait until the Mafia II Main Menu loads before turning Freeze ON.
                      </p>
                      <div className="my-1 border-t border-white/10" />
                    </>
                  )}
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
                        attached && processName === exe
                          ? 'text-zinc-100 font-medium'
                          : 'text-zinc-300'
                      }`}
                    >
                      <span className="truncate">{exe}</span>
                      {attached && processName === exe && (
                        <span className="text-[11px] text-emerald-400 ml-2">
                          Active
                        </span>
                      )}
                    </button>
                  ))}
                  <div className="my-1 border-t border-white/10" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectProcess(processName, true);
                      setPickerOpen(false);
                    }}
                    className="w-full rounded-[2px] px-2.5 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/10 hover:text-zinc-100"
                  >
                    Re-check Running Game
                  </button>
                </>
              ) : (
                <>
                  <p className="px-2 py-1 text-[11px] leading-relaxed text-zinc-400">
                    Web browsers cannot scan your PC&apos;s running apps. Download the trainer (.zip) to launch via Steam &amp; auto-attach on your PC.
                  </p>
                  <div className="my-1 border-t border-white/10" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectProcess(processName, true);
                      setPickerOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-[2px] px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white/10 ${
                      attached ? 'text-zinc-100 font-medium' : 'text-zinc-300'
                    }`}
                  >
                    <span>Browser Demo Simulator</span>
                    {attached && (
                      <span className="text-[11px] text-amber-300 ml-2">On</span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectProcess(processName, false);
                      setPickerOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-[2px] px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white/10 ${
                      !attached ? 'text-zinc-100 font-medium' : 'text-zinc-400'
                    }`}
                  >
                    <span>Preview &ldquo;Waiting for Game&rdquo; State</span>
                    {!attached && (
                      <span className="text-[11px] text-zinc-300 ml-2">On</span>
                    )}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleSound}
          aria-pressed={soundEnabled}
          aria-label="Toggle cheat audio cues"
          className="inline-flex items-center gap-1.5 rounded-[3px] border border-white/15 bg-[#171a1f] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 whitespace-nowrap"
        >
          {soundEnabled ? (
            <Volume2 className="h-3.5 w-3.5 text-zinc-200" aria-hidden="true" />
          ) : (
            <VolumeX className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
          )}
          <span>{soundEnabled ? 'Sound' : 'Muted'}</span>
        </button>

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
