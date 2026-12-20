import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveCheatsPanel,
} from './components/ActiveCheatsPanel';
import {
  AdvancedOptionsDrawer,
  type ManualDataTypeOption,
} from './components/AdvancedOptionsDrawer';
import {
  CheatFinderPanel,
  type FinderPresetId,
} from './components/CheatFinderPanel';
import { TrainerTopBar } from './components/TrainerTopBar';
import {
  createInitialHistoryState,
  executeCraftQuitTeardown,
  loadAtomicProfileIdb,
  parseAndRepairProfileJson,
  pushHistorySnapshot,
  redoHistorySnapshot,
  saveAtomicProfileIdb,
  undoHistorySnapshot,
  type CheatTableRow,
  type CraftHistoryState,
  type TrainerProfileDocument,
} from './craft/craftHistoryStore';
import {
  BINDABLE_CHEAT_HOTKEYS,
  CRAFT_COMMAND_REGISTRY,
  isWebSafeChord,
  normalizeKeyboardEventChord,
  type CraftCommandId,
  type TrainerHotkey,
} from './craft/craftKeymap';
import { parseCraftRuntimeFlags } from './craft/craftSettings';
import {
  StudioIllusionMemorySimulator,
  buildSaveBackupZipFromAdapter,
  detectHostAdapterTier,
  installWindowFlowcraftBridge,
  resolveRuntimeHeaderBadge,
  type ScanCandidateHit,
} from './craft/craftWebBridge';
import { LIVE_PORTABLE_ZIP_SOURCES } from './craft/portableBundleAssets';
import { craftSafeFileName } from './lib/craftNaming';
import {
  ILLUSION_HEALTH_PRESET,
  compileMafia2TrainerLua,
  evaluateFreezeSafetyBounds,
  type CheatSemanticKind,
  type MemoryValueType,
} from './lib/luaTrainerCompiler';
import { playTrainerAudioCue } from './lib/trainerAudioCue';
import { buildPortableTrainerZipBytes } from './lib/trainerPackageZip';

interface StatusToast {
  readonly id: number;
  readonly message: string;
}

function triggerFileDownload(
  bytes: Uint8Array,
  rawName: string,
  mimeType: string
): void {
  const safeName = craftSafeFileName(rawName);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const runtimeFlags = useMemo(
    () =>
      parseCraftRuntimeFlags(
        typeof window !== 'undefined' ? window.location.search : ''
      ),
    []
  );

  const simulatorRef = useRef<StudioIllusionMemorySimulator>(
    new StudioIllusionMemorySimulator()
  );

  const hostTier = detectHostAdapterTier(false);
  const isDesktopHost = hostTier === 'native-rust';

  const [history, setHistory] = useState<CraftHistoryState>(() =>
    createInitialHistoryState()
  );
  // Desktop starts disconnected (`Waiting for Mafia II`) until real OS process check succeeds;
  // Web browser starts in honest `Browser Demo (No Local Game)` simulator mode.
  const [attached, setAttached] = useState(() => !isDesktopHost);
  const [activePreset, setActivePreset] = useState<FinderPresetId>('money');
  const [manualDataType, setManualDataType] =
    useState<ManualDataTypeOption>('auto');
  const [scanInput, setScanInput] = useState('142.50');
  const [hasActiveScan, setHasActiveScan] = useState(false);
  const [scanCandidates, setScanCandidates] = useState<
    readonly ScanCandidateHit[]
  >([]);
  const [selectedCheatId, setSelectedCheatId] = useState<string | null>(
    'vito-wallet-cents'
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [toast, setToast] = useState<StatusToast | null>(null);
  const [tickCounter, setTickCounter] = useState(0);

  const presentDoc = history.present;
  const presentRef = useRef<TrainerProfileDocument>(presentDoc);
  presentRef.current = presentDoc;

  const showStatus = useCallback((message: string) => {
    const id = Date.now();
    setToast({ id, message });
    window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3000);
  }, []);

  const commitDoc = useCallback((nextDoc: TrainerProfileDocument) => {
    const stamped: TrainerProfileDocument = {
      ...nextDoc,
      updatedAtIso: new Date().toISOString(),
    };
    setHistory((prev) => pushHistorySnapshot(prev, stamped));
    void saveAtomicProfileIdb(stamped);
  }, []);

  const probeDesktopProcess = useCallback(
    async (exeName: string, announceFailure: boolean): Promise<boolean> => {
      if (!window.__CRAFT_PORTABLE_IPC__) {
        return false;
      }
      try {
        const raw = await window.__CRAFT_PORTABLE_IPC__.invoke('attach', {
          executableName: exeName,
        });
        const isOk =
          typeof raw === 'object' &&
          raw !== null &&
          'ok' in raw &&
          Boolean((raw as { ok?: unknown }).ok);
        setAttached(isOk);
        if (isOk) {
          showStatus(`Attached to ${exeName}`);
        } else if (announceFailure) {
          showStatus('Mafia II is not running yet — waiting for game');
        }
        return isOk;
      } catch {
        setAttached(false);
        if (announceFailure) {
          showStatus('Waiting for Mafia II to launch');
        }
        return false;
      }
    },
    [showStatus]
  );

  // On real Desktop Host, probe OS process table on startup and poll every 3s while waiting
  useEffect(() => {
    if (!isDesktopHost) return;
    void probeDesktopProcess(presentRef.current.executableName, false);
    const poll = window.setInterval(() => {
      if (!attached) {
        void probeDesktopProcess(presentRef.current.executableName, false);
      }
    }, 3000);
    return () => window.clearInterval(poll);
  }, [isDesktopHost, attached, probeDesktopProcess]);

  // Silent double-buffered IndexedDB load (`trainer_profile.json` + `.bak`)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loaded = await loadAtomicProfileIdb();
      if (cancelled) return;
      setHistory(createInitialHistoryState(loaded.doc));
      if (loaded.recoveredFromBak) {
        showStatus('Restored saved cheats from backup');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showStatus]);

  const effectiveValueType: MemoryValueType = useMemo(() => {
    if (manualDataType !== 'auto') return manualDataType;
    if (activePreset === 'money') return 'DualMoneyCents';
    if (activePreset === 'ammo') return 'Int32';
    return 'Float';
  }, [activePreset, manualDataType]);

  // Silent 50ms Freeze Loop with Pre-Write Loading-Screen Crash Guard
  useEffect(() => {
    const intervalMs = presentDoc.settings.ram_scanner.freezeIntervalMs;
    const timer = window.setInterval(() => {
      if (!attached) return;
      const doc = presentRef.current;
      const sim = simulatorRef.current;
      const trippedIds: string[] = [];

      for (const row of doc.cheats) {
        if (!row.frozen) continue;
        const liveVal = sim.readAddress(row.addressHex, row.valueType);
        const verdict = evaluateFreezeSafetyBounds(row.kind, liveVal);
        if (!verdict.safe) {
          trippedIds.push(row.id);
          continue;
        }
        sim.writeAddress(row.addressHex, row.targetValue, row.valueType);
      }

      if (trippedIds.length > 0) {
        const nextCheats = doc.cheats.map((c) =>
          trippedIds.includes(c.id)
            ? { ...c, frozen: false, needsRescan: true }
            : c
        );
        commitDoc({ ...doc, cheats: nextCheats });
        showStatus('Loading screen detected — paused frozen cheat safely');
      }

      setTickCounter((n) => (n + 1) % 1_000_000);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    attached,
    presentDoc.settings.ram_scanner.freezeIntervalMs,
    commitDoc,
    showStatus,
  ]);

  const liveReadouts = useMemo(() => {
    void tickCounter;
    if (!attached) return {};
    const sim = simulatorRef.current;
    const out: Record<string, number | null> = {};
    for (const row of presentDoc.cheats) {
      out[row.id] = sim.readAddress(row.addressHex, row.valueType);
    }
    return out;
  }, [attached, presentDoc.cheats, tickCounter]);

  const practiceStats = useMemo(() => {
    void tickCounter;
    const t = simulatorRef.current.getTelemetry();
    const pct = Number.isFinite(t.vitoHealthFloat)
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              (t.vitoHealthFloat / ILLUSION_HEALTH_PRESET.vitoFullHealthFloat) *
                100
            )
          )
        )
      : 0;
    return {
      cashDollars: `$${(t.walletCents / 100).toFixed(2)}`,
      ammoClip: t.coltMagAmmo,
      healthPercent: pct,
    };
  }, [tickCounter]);

  const luaSpec = useMemo(() => {
    const god = presentDoc.cheats.some(
      (c) => c.kind === 'health' && c.frozen
    );
    const ammo = presentDoc.cheats.some((c) => c.kind === 'ammo' && c.frozen);
    const moneyRow = presentDoc.cheats.find((c) => c.kind === 'money_cents');
    const dollars = moneyRow ? Number(moneyRow.targetValue) || 5000 : 5000;
    return {
      godMode: god,
      unlimitedAmmo: ammo,
      addMoneyDollars: dollars,
      selectedWeaponIds: presentDoc.selectedWeaponIds,
      panicKeyLabel: presentDoc.settings.safety_guards.panicKey,
    } as const;
  }, [
    presentDoc.cheats,
    presentDoc.selectedWeaponIds,
    presentDoc.settings.safety_guards.panicKey,
  ]);

  const compiledLua = useMemo(
    () => compileMafia2TrainerLua(luaSpec),
    [luaSpec]
  );

  // Handlers
  const handleSelectPreset = useCallback((preset: FinderPresetId) => {
    setActivePreset(preset);
    setManualDataType('auto');
    simulatorRef.current.resetScan();
    setScanCandidates([]);
    setHasActiveScan(false);

    const t = simulatorRef.current.getTelemetry();
    if (preset === 'money') {
      setScanInput((t.walletCents / 100).toFixed(2));
    } else if (preset === 'ammo') {
      setScanInput(String(t.coltMagAmmo));
    } else {
      setScanInput('');
    }
  }, []);

  const handleFirstScan = useCallback(() => {
    if (!attached) {
      showStatus('Waiting for Mafia II process');
      return;
    }
    try {
      const tol = presentDoc.settings.ram_scanner.floatTolerance;
      const aligned = presentDoc.settings.ram_scanner.aligned4ByteOnly;
      const isHealthRange =
        activePreset === 'health' &&
        effectiveValueType === 'Float' &&
        !scanInput.trim();
      const hits = isHealthRange
        ? simulatorRef.current.firstScan(
            'Float',
            'Between',
            String(ILLUSION_HEALTH_PRESET.minFloat),
            String(ILLUSION_HEALTH_PRESET.maxFloat),
            tol,
            aligned
          )
        : simulatorRef.current.firstScan(
            effectiveValueType,
            'Exact',
            scanInput,
            scanInput,
            tol,
            aligned
          );
      setScanCandidates(hits);
      setHasActiveScan(true);
      showStatus(
        `Found ${hits.length} matching ${hits.length === 1 ? 'value' : 'values'}`
      );
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Enter a valid number');
    }
  }, [
    attached,
    activePreset,
    effectiveValueType,
    scanInput,
    presentDoc.settings.ram_scanner.floatTolerance,
    presentDoc.settings.ram_scanner.aligned4ByteOnly,
    showStatus,
  ]);

  const handleNextScan = useCallback(() => {
    if (!hasActiveScan) {
      handleFirstScan();
      return;
    }
    try {
      const tol = presentDoc.settings.ram_scanner.floatTolerance;
      const hits = simulatorRef.current.nextScan(
        effectiveValueType,
        'Exact',
        scanInput,
        scanInput,
        tol
      );
      setScanCandidates(hits);
      showStatus(
        `Narrowed to ${hits.length} ${hits.length === 1 ? 'result' : 'results'}`
      );
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Enter a valid number');
    }
  }, [
    hasActiveScan,
    handleFirstScan,
    effectiveValueType,
    scanInput,
    presentDoc.settings.ram_scanner.floatTolerance,
    showStatus,
  ]);

  const handleHealthTookDamage = useCallback(() => {
    const tol = presentDoc.settings.ram_scanner.floatTolerance;
    const hits = simulatorRef.current.nextScan(
      'Float',
      'Decreased',
      '0',
      '0',
      tol
    );
    setScanCandidates(hits);
    showStatus(
      `Narrowed to ${hits.length} health ${hits.length === 1 ? 'match' : 'matches'}`
    );
  }, [presentDoc.settings.ram_scanner.floatTolerance, showStatus]);

  const handleResetScan = useCallback(() => {
    simulatorRef.current.resetScan();
    setScanCandidates([]);
    setHasActiveScan(false);
    showStatus('Scan reset');
  }, [showStatus]);

  const handleAddCandidate = useCallback(
    (hit: ScanCandidateHit) => {
      const existingByAddr = presentDoc.cheats.find(
        (c) => c.addressHex === hit.addressHex
      );
      if (existingByAddr) {
        const refreshed = presentDoc.cheats.map((c) =>
          c.id === existingByAddr.id ? { ...c, needsRescan: false } : c
        );
        commitDoc({ ...presentDoc, cheats: refreshed });
        setSelectedCheatId(existingByAddr.id);
        showStatus(`${existingByAddr.label} updated in Active Cheats`);
        return;
      }

      const kind: CheatSemanticKind =
        effectiveValueType === 'DualMoneyCents'
          ? 'money_cents'
          : activePreset === 'ammo' && effectiveValueType === 'Int32'
            ? 'ammo'
            : activePreset === 'health' && effectiveValueType === 'Float'
              ? 'health'
              : 'generic';

      // If there's a paused row of the same kind waiting for re-scan, relink it seamlessly
      const pausedRow = presentDoc.cheats.find(
        (c) => c.kind === kind && c.needsRescan
      );
      if (pausedRow) {
        const relinked = presentDoc.cheats.map((c) =>
          c.id === pausedRow.id
            ? { ...c, addressHex: hit.addressHex, needsRescan: false }
            : c
        );
        commitDoc({ ...presentDoc, cheats: relinked });
        setSelectedCheatId(pausedRow.id);
        showStatus(`Re-linked ${pausedRow.label}`);
        return;
      }

      const usedHotkeys = new Set(presentDoc.cheats.map((c) => c.hotkey));
      const freeHotkey =
        BINDABLE_CHEAT_HOTKEYS.find((k) => !usedHotkeys.has(k)) ?? 'None';

      const defaultName =
        kind === 'money_cents'
          ? 'Wallet Money'
          : kind === 'ammo'
            ? 'Infinite Ammo'
            : kind === 'health'
              ? 'Infinite Health'
              : 'Custom Cheat';

      const defaultTarget =
        kind === 'money_cents'
          ? '5000.00'
          : kind === 'ammo'
            ? String(Math.max(7, Math.trunc(hit.value)))
            : kind === 'health'
              ? '720.0'
              : effectiveValueType === 'Float'
                ? hit.value.toFixed(1)
                : String(Math.trunc(hit.value));

      const newId = `cheat-${hit.addressHex.slice(-6).toLowerCase()}-${presentDoc.cheats.length + 1}`;
      const newRow: CheatTableRow = {
        id: newId,
        label: defaultName,
        kind,
        valueType: effectiveValueType,
        addressHex: hit.addressHex,
        isModuleRelative: hit.isModuleRelative,
        moduleOffsetHex: null,
        targetValue: defaultTarget,
        minBound: 0,
        maxBound: kind === 'money_cents' ? 2_000_000_000 : 100_000,
        frozen: false,
        hotkey: freeHotkey,
        needsRescan: false,
      };

      commitDoc({
        ...presentDoc,
        cheats: [...presentDoc.cheats, newRow],
      });
      setSelectedCheatId(newId);
      showStatus(`Added ${newRow.label}`);
    },
    [presentDoc, effectiveValueType, activePreset, commitDoc, showStatus]
  );

  const handleSetCheatTarget = useCallback(
    (cheatId: string, nextVal: string, writeNow: boolean) => {
      const cleaned = nextVal.trim().replace(/^\$/, '');
      if (!cleaned) return;
      const target = presentDoc.cheats.find((c) => c.id === cheatId);
      if (!target) return;

      if (writeNow) {
        const live = simulatorRef.current.readAddress(
          target.addressHex,
          target.valueType
        );
        const verdict = evaluateFreezeSafetyBounds(target.kind, live);
        if (!verdict.safe) {
          showStatus('Re-scan this cheat on the left first');
          return;
        }
        const ok = simulatorRef.current.writeAddress(
          target.addressHex,
          cleaned,
          target.valueType
        );
        if (!ok) {
          showStatus('Enter a valid number');
          return;
        }
        setTickCounter((n) => n + 1);
      }

      const nextCheats = presentDoc.cheats.map((c) =>
        c.id === cheatId ? { ...c, targetValue: cleaned } : c
      );
      commitDoc({ ...presentDoc, cheats: nextCheats });
      if (writeNow) {
        showStatus(
          `Set ${target.label} to ${target.valueType === 'DualMoneyCents' ? `$${cleaned}` : cleaned}`
        );
      }
    },
    [presentDoc, commitDoc, showStatus]
  );

  const handleQuickBoostCheat = useCallback(
    (cheatId: string) => {
      const target = presentDoc.cheats.find((c) => c.id === cheatId);
      if (!target) return;

      const live = simulatorRef.current.readAddress(
        target.addressHex,
        target.valueType
      );
      const verdict = evaluateFreezeSafetyBounds(target.kind, live);
      if (!verdict.safe || live === null) {
        showStatus('Re-scan this cheat on the left first');
        return;
      }

      let nextFormatted = target.targetValue;
      if (target.valueType === 'DualMoneyCents') {
        const curDollars = live / 100;
        nextFormatted = Math.min(20_000_000, curDollars + 1000).toFixed(2);
      } else if (target.valueType === 'Int32') {
        const step = target.kind === 'ammo' ? 30 : 100;
        nextFormatted = String(Math.min(99_999, Math.trunc(live) + step));
      } else {
        nextFormatted = Math.min(99_999, live + 100).toFixed(1);
      }

      handleSetCheatTarget(cheatId, nextFormatted, true);
      playTrainerAudioCue(
        'activate',
        presentDoc.settings.general_ui.audioFeedbackEnabled
      );
    },
    [presentDoc, handleSetCheatTarget, showStatus]
  );

  const handleToggleFreeze = useCallback(
    (cheatId: string) => {
      const target = presentDoc.cheats.find((c) => c.id === cheatId);
      if (!target) return;

      if (!target.frozen) {
        const live = simulatorRef.current.readAddress(
          target.addressHex,
          target.valueType
        );
        const verdict = evaluateFreezeSafetyBounds(target.kind, live);
        if (!verdict.safe) {
          showStatus('Re-scan this cheat on the left before freezing');
          return;
        }
        simulatorRef.current.writeAddress(
          target.addressHex,
          target.targetValue,
          target.valueType
        );
      }

      const nextFrozen = !target.frozen;
      const nextCheats = presentDoc.cheats.map((c) =>
        c.id === cheatId
          ? { ...c, frozen: nextFrozen, needsRescan: false }
          : c
      );
      commitDoc({ ...presentDoc, cheats: nextCheats });
      setTickCounter((n) => n + 1);
      playTrainerAudioCue(
        nextFrozen ? 'activate' : 'deactivate',
        presentDoc.settings.general_ui.audioFeedbackEnabled
      );
      showStatus(`${target.label}: ${nextFrozen ? 'Freeze ON' : 'Freeze OFF'}`);
    },
    [presentDoc, commitDoc, showStatus]
  );

  const handleUnfreezeAll = useCallback(() => {
    const anyFrozen = presentDoc.cheats.some((c) => c.frozen);
    if (anyFrozen) {
      const nextCheats = presentDoc.cheats.map((c) => ({
        ...c,
        frozen: false,
      }));
      commitDoc({ ...presentDoc, cheats: nextCheats });
    }
    playTrainerAudioCue(
      'deactivate',
      presentDoc.settings.general_ui.audioFeedbackEnabled
    );
    showStatus('Unfroze all active cheats (F12)');
  }, [presentDoc, commitDoc, showStatus]);

  const handleDeleteCheat = useCallback(
    (cheatId: string) => {
      const target = presentDoc.cheats.find((c) => c.id === cheatId);
      if (!target) return;
      const remaining = presentDoc.cheats.filter((c) => c.id !== cheatId);
      commitDoc({ ...presentDoc, cheats: remaining });
      if (selectedCheatId === cheatId) {
        setSelectedCheatId(remaining[0]?.id ?? null);
      }
      showStatus(`Removed ${target.label}`);
    },
    [presentDoc, selectedCheatId, commitDoc, showStatus]
  );

  const handleBackupSaves = useCallback(async () => {
    const backup = await buildSaveBackupZipFromAdapter(null, presentDoc);
    triggerFileDownload(
      backup.zipBytes,
      'Mafia2-Saves-Backup.zip',
      'application/zip'
    );
    showStatus('Downloaded Mafia2-Saves-Backup.zip');
  }, [presentDoc, showStatus]);

  const handleDownloadTrainerZip = useCallback(() => {
    const zipBytes = buildPortableTrainerZipBytes(
      LIVE_PORTABLE_ZIP_SOURCES,
      luaSpec
    );
    triggerFileDownload(
      zipBytes,
      'Mafia2-Trainer-Portable.zip',
      'application/zip'
    );
    showStatus('Downloaded Mafia2-Trainer-Portable.zip');
  }, [luaSpec, showStatus]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const next = undoHistorySnapshot(prev);
      void saveAtomicProfileIdb(next.present);
      return next;
    });
    showStatus('Undid last change');
  }, [showStatus]);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = redoHistorySnapshot(prev);
      void saveAtomicProfileIdb(next.present);
      return next;
    });
    showStatus('Redid change');
  }, [showStatus]);

  const executeCommand = useCallback(
    async (cmd: CraftCommandId): Promise<boolean> => {
      switch (cmd) {
        case 'trainer.attach':
          if (isDesktopHost) {
            return probeDesktopProcess(presentRef.current.executableName, true);
          }
          setAttached(true);
          showStatus('Browser Demo Simulator enabled');
          return true;
        case 'trainer.panicUnfreezeAll':
          handleUnfreezeAll();
          return true;
        case 'trainer.backupSavesZip':
          await handleBackupSaves();
          return true;
        case 'lua.stageClean':
        case 'lua.unstageClean':
          return true;
        case 'lua.toggleGodMode':
          handleToggleFreeze('vito-demigod');
          return true;
        case 'lua.unlimitedAmmo':
          handleToggleFreeze('vito-unlimited-ammo');
          return true;
        case 'lua.addMoney':
          simulatorRef.current.applyInGameAction('add_money_5k');
          setTickCounter((n) => n + 1);
          return true;
        case 'scanner.firstScan':
          handleFirstScan();
          return true;
        case 'scanner.nextScan':
          handleNextScan();
          return true;
        case 'history.undo':
          handleUndo();
          return true;
        case 'history.redo':
          handleRedo();
          return true;
        case 'ui.togglePalette':
        case 'ui.toggleAdvancedDrawer':
          setAdvancedOpen((v) => !v);
          return true;
      }
    },
    [
      isDesktopHost,
      probeDesktopProcess,
      handleUnfreezeAll,
      handleBackupSaves,
      handleToggleFreeze,
      handleFirstScan,
      handleNextScan,
      handleUndo,
      handleRedo,
      showStatus,
    ]
  );

  // Expose `window.flowcraft` automation hook silently under the hood (`0` startup `404` fetches)
  useEffect(() => {
    installWindowFlowcraftBridge({
      request: async (endpoint, payload) => {
        if (window.__CRAFT_PORTABLE_IPC__) {
          return window.__CRAFT_PORTABLE_IPC__.invoke(endpoint, payload);
        }
        return { ok: true, endpoint, portable: runtimeFlags.portable };
      },
      execute: executeCommand,
      commands: () => CRAFT_COMMAND_REGISTRY,
      docInspect: () => presentRef.current,
      uiInspect: () => ({
        tier: hostTier,
        runtimeBadge: resolveRuntimeHeaderBadge(hostTier),
        luaStaged: false,
        activeTab: activePreset,
        candidateCount: scanCandidates.length,
      }),
    });
  }, [
    executeCommand,
    hostTier,
    activePreset,
    scanCandidates.length,
    runtimeFlags.portable,
  ]);

  // Global Keyboard Shortcuts: F1-F8, F12/END Panic, Ctrl+Z/Ctrl+Y Undo/Redo, Delete Row
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const tag = (event.target as HTMLElement | null)?.tagName ?? '';
      const isEditingField =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      const chord = normalizeKeyboardEventChord(event);
      if (!chord) return;

      if (chord === 'F12' || (!isEditingField && chord === 'END')) {
        event.preventDefault();
        handleUnfreezeAll();
        return;
      }

      if (isEditingField) return;

      if (event.key === 'Delete' && selectedCheatId) {
        event.preventDefault();
        handleDeleteCheat(selectedCheatId);
        return;
      }

      if (chord === 'Ctrl+Z') {
        event.preventDefault();
        handleUndo();
        return;
      }
      if (chord === 'Ctrl+Y' || chord === 'Ctrl+Shift+Z') {
        event.preventDefault();
        handleRedo();
        return;
      }

      if (!isWebSafeChord(chord)) return;

      const matched = presentRef.current.cheats.find((c) => c.hotkey === chord);
      if (matched) {
        event.preventDefault();
        handleToggleFreeze(matched.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedCheatId,
    handleUnfreezeAll,
    handleDeleteCheat,
    handleUndo,
    handleRedo,
    handleToggleFreeze,
  ]);

  // Clean teardown on window close (`craft-quit`)
  useEffect(() => {
    const onUnload = (): void => {
      void executeCraftQuitTeardown({
        stopAllFreezeTimers: () => undefined,
        unstageTemporaryLua: async () => undefined,
        closeHostProcessHandle: async () => {
          if (window.__CRAFT_PORTABLE_IPC__) {
            await window.__CRAFT_PORTABLE_IPC__.invoke('craft_quit_teardown');
          }
        },
      });
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  const frozenCount = presentDoc.cheats.filter((c) => c.frozen).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#0b0c0e] text-zinc-100">
      {runtimeFlags.chrome !== 'none' && (
        <TrainerTopBar
          attached={attached}
          processName={presentDoc.executableName}
          isDesktopHost={isDesktopHost}
          pinOnTop={presentDoc.settings.general_ui.alwaysOnTopPin}
          soundEnabled={presentDoc.settings.general_ui.audioFeedbackEnabled}
          frozenCount={frozenCount}
          onSelectProcess={(exe, nextAttached) => {
            commitDoc({ ...presentDoc, executableName: exe });
            if (isDesktopHost) {
              if (nextAttached) {
                void probeDesktopProcess(exe, true);
              } else {
                setAttached(false);
                showStatus('Waiting for Mafia II to launch');
              }
              return;
            }
            setAttached(nextAttached);
            showStatus(
              nextAttached
                ? 'Browser Demo Simulator active (no local game required)'
                : 'Previewing disconnected "Waiting for Mafia II" state'
            );
          }}
          onLaunchSteamGame={() => {
            if (window.__CRAFT_PORTABLE_IPC__) {
              void window.__CRAFT_PORTABLE_IPC__.invoke('launch_steam');
              showStatus(
                'Launching Mafia II via Steam — wait for Main Menu before freezing cheats'
              );
              return;
            }
            showStatus(
              'Download the desktop trainer (.zip) to launch Mafia II via Steam locally'
            );
          }}
          onBackupSaves={() => void handleBackupSaves()}
          onUnfreezeAll={handleUnfreezeAll}
          onTogglePinOnTop={() => {
            const nextPin = !presentDoc.settings.general_ui.alwaysOnTopPin;
            commitDoc({
              ...presentDoc,
              settings: {
                ...presentDoc.settings,
                general_ui: {
                  ...presentDoc.settings.general_ui,
                  alwaysOnTopPin: nextPin,
                },
              },
            });
            if (window.__CRAFT_PORTABLE_IPC__) {
              void window.__CRAFT_PORTABLE_IPC__.invoke('set_always_on_top', {
                pinned: nextPin,
              });
            }
            showStatus(nextPin ? 'Pinned window on top' : 'Unpinned window');
          }}
          onToggleSound={() => {
            const nextSound =
              !presentDoc.settings.general_ui.audioFeedbackEnabled;
            commitDoc({
              ...presentDoc,
              settings: {
                ...presentDoc.settings,
                general_ui: {
                  ...presentDoc.settings.general_ui,
                  audioFeedbackEnabled: nextSound,
                },
              },
            });
            if (nextSound) {
              playTrainerAudioCue('activate', true);
            }
            showStatus(
              nextSound ? 'Cheat audio cues enabled' : 'Cheat audio cues muted'
            );
          }}
          onDownloadTrainerZip={handleDownloadTrainerZip}
        />
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 flex flex-col lg:flex-row gap-4 p-4 sm:p-5">
        <CheatFinderPanel
          attached={attached}
          activePreset={activePreset}
          effectiveValueType={effectiveValueType}
          scanInput={scanInput}
          hasActiveScan={hasActiveScan}
          candidates={scanCandidates}
          practiceStats={practiceStats}
          isWebPreview={!isDesktopHost}
          onSelectPreset={handleSelectPreset}
          onChangeScanInput={setScanInput}
          onFirstScan={handleFirstScan}
          onNextScan={handleNextScan}
          onHealthTookDamage={handleHealthTookDamage}
          onResetScan={handleResetScan}
          onAddCandidate={handleAddCandidate}
          onPracticeEvent={(action) => {
            if (action === 'chapter_reload') {
              simulatorRef.current.simulateChapterReloadHeapShift();
              setTickCounter((n) => n + 1);
              if (!presentRef.current.cheats.some((c) => c.frozen)) {
                showStatus('Simulated loading screen — memory moved');
              }
            } else {
              simulatorRef.current.applyInGameAction(action);
              setTickCounter((n) => n + 1);
              const t = simulatorRef.current.getTelemetry();
              if (action === 'spend_diner' && activePreset === 'money') {
                setScanInput((t.walletCents / 100).toFixed(2));
              } else if (action === 'fire_shot' && activePreset === 'ammo') {
                setScanInput(String(t.coltMagAmmo));
              }
            }
          }}
        />

        <ActiveCheatsPanel
          cheats={presentDoc.cheats}
          selectedCheatId={selectedCheatId}
          liveReadouts={liveReadouts}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          advancedOpen={advancedOpen}
          onSelectCheat={setSelectedCheatId}
          onRenameCheat={(cheatId, nextName) => {
            const nextCheats = presentDoc.cheats.map((c) =>
              c.id === cheatId ? { ...c, label: nextName } : c
            );
            commitDoc({ ...presentDoc, cheats: nextCheats });
            showStatus(`Renamed to ${nextName}`);
          }}
          onSetCheatTarget={handleSetCheatTarget}
          onQuickBoostCheat={handleQuickBoostCheat}
          onToggleFreeze={handleToggleFreeze}
          onChangeHotkey={(cheatId, hotkey: TrainerHotkey) => {
            const nextCheats = presentDoc.cheats.map((c) => {
              if (c.id === cheatId) return { ...c, hotkey };
              if (hotkey !== 'None' && c.hotkey === hotkey) {
                return { ...c, hotkey: 'None' as const };
              }
              return c;
            });
            commitDoc({ ...presentDoc, cheats: nextCheats });
            showStatus(
              hotkey === 'None' ? 'Cleared hotkey' : `Assigned ${hotkey}`
            );
          }}
          onDeleteCheat={handleDeleteCheat}
          onSaveCheatsFile={() => {
            const jsonBytes = new TextEncoder().encode(
              JSON.stringify(presentDoc, null, 2)
            );
            triggerFileDownload(
              jsonBytes,
              'mafia2_cheats.json',
              'application/json;charset=utf-8'
            );
            showStatus('Saved mafia2_cheats.json');
          }}
          onLoadCheatsFileText={(rawText) => {
            const parsed = parseAndRepairProfileJson(rawText);
            if (!parsed) {
              showStatus('Could not read cheats file');
              return;
            }
            const safeCheats = parsed.doc.cheats.map((c) => ({
              ...c,
              frozen: false,
            }));
            commitDoc({ ...parsed.doc, cheats: safeCheats });
            showStatus(`Loaded ${safeCheats.length} saved cheat(s)`);
          }}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenAdvanced={() => setAdvancedOpen(true)}
        />
      </main>

      <AdvancedOptionsDrawer
        open={advancedOpen}
        floatTolerance={presentDoc.settings.ram_scanner.floatTolerance}
        aligned4ByteOnly={presentDoc.settings.ram_scanner.aligned4ByteOnly}
        manualDataType={manualDataType}
        alwaysOnTopPin={presentDoc.settings.general_ui.alwaysOnTopPin}
        luaPreview={compiledLua.luaSource}
        onClose={() => setAdvancedOpen(false)}
        onUpdateFloatTolerance={(nextTol) => {
          commitDoc({
            ...presentDoc,
            settings: {
              ...presentDoc.settings,
              ram_scanner: {
                ...presentDoc.settings.ram_scanner,
                floatTolerance: nextTol,
              },
            },
          });
          showStatus(`Decimal tolerance set to ${nextTol}`);
        }}
        onUpdateAligned4Byte={(aligned) => {
          commitDoc({
            ...presentDoc,
            settings: {
              ...presentDoc.settings,
              ram_scanner: {
                ...presentDoc.settings.ram_scanner,
                aligned4ByteOnly: aligned,
              },
            },
          });
          showStatus(
            aligned
              ? 'Fast 4-byte aligned scan enabled'
              : 'Byte-by-byte unaligned scan enabled'
          );
        }}
        onUpdateManualDataType={(override) => {
          setManualDataType(override);
          showStatus(
            override === 'auto'
              ? 'Using automatic preset data type'
              : `Data type override: ${override}`
          );
        }}
        onUpdateAlwaysOnTopPin={(pinned) => {
          commitDoc({
            ...presentDoc,
            settings: {
              ...presentDoc.settings,
              general_ui: {
                ...presentDoc.settings.general_ui,
                alwaysOnTopPin: pinned,
              },
            },
          });
          if (window.__CRAFT_PORTABLE_IPC__) {
            void window.__CRAFT_PORTABLE_IPC__.invoke('set_always_on_top', {
              pinned,
            });
          }
          showStatus(pinned ? 'Pinned window on top' : 'Unpinned window');
        }}
        onDownloadLuaScript={() => {
          triggerFileDownload(
            compiledLua.utf8Bytes,
            'trainer.lua',
            'text/x-lua;charset=utf-8'
          );
          showStatus('Exported trainer.lua');
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 rounded-[3px] border border-white/20 bg-[#171a1f] px-3.5 py-2 text-xs text-zinc-100"
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
