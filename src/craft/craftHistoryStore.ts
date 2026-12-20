/**
 * Mirrors `craft-atomic` + `craft-history` + `craft-quit`:
 * - `MAX_HISTORY_ENTRIES = 40` rolling Undo/Redo journal (`pushHistorySnapshot`)
 * - Double-buffered IndexedDB persistence (`trainer_profile.json` primary + `.bak` backup;
 *   NEVER dumps profile blobs into `localStorage`)
 * - Deterministic `craft-quit` teardown halting all 50ms freeze loops and unstaging Lua scripts.
 */

import type { CheatSemanticKind, MemoryValueType } from '../lib/luaTrainerCompiler';
import type { TrainerHotkey } from './craftKeymap';
import {
  DEFAULT_CRAFT_SETTINGS,
  validateAndLoadSettings,
  type CraftSettings,
  type LoadReport,
} from './craftSettings';

export const MAX_HISTORY_ENTRIES = 40;

export interface CheatTableRow {
  readonly id: string;
  readonly label: string;
  readonly kind: CheatSemanticKind;
  readonly valueType: MemoryValueType;
  readonly addressHex: string;
  readonly isModuleRelative: boolean;
  readonly moduleOffsetHex: string | null;
  readonly targetValue: string;
  readonly minBound: number;
  readonly maxBound: number;
  readonly frozen: boolean;
  readonly hotkey: TrainerHotkey;
  readonly luaAction?: 'god_mode' | 'unlimited_ammo' | 'add_money';
  readonly needsRescan: boolean;
}

export interface TrainerProfileDocument {
  readonly profileVersion: 1;
  readonly steamAppId: 1030830;
  readonly executableName: string;
  readonly updatedAtIso: string;
  readonly cheats: readonly CheatTableRow[];
  readonly selectedWeaponIds: readonly number[];
  readonly settings: CraftSettings;
}

export interface CraftHistoryState {
  readonly past: readonly TrainerProfileDocument[];
  readonly present: TrainerProfileDocument;
  readonly future: readonly TrainerProfileDocument[];
}

export const INITIAL_CHEAT_ROWS: readonly CheatTableRow[] = [
  {
    id: 'vito-demigod',
    label: 'Infinite Health',
    kind: 'health',
    valueType: 'Float',
    addressHex: '0x000001F4A8200914',
    isModuleRelative: false,
    moduleOffsetHex: null,
    targetValue: '720.0',
    minBound: 0.0,
    maxBound: 100_000.0,
    frozen: false,
    hotkey: 'F1',
    luaAction: 'god_mode',
    needsRescan: false,
  },
  {
    id: 'vito-unlimited-ammo',
    label: 'Infinite Ammo',
    kind: 'ammo',
    valueType: 'Int32',
    addressHex: '0x000001F4A8200908',
    isModuleRelative: false,
    moduleOffsetHex: null,
    targetValue: '7',
    minBound: 0,
    maxBound: 99_999,
    frozen: false,
    hotkey: 'F2',
    luaAction: 'unlimited_ammo',
    needsRescan: false,
  },
  {
    id: 'vito-wallet-cents',
    label: 'Wallet Money',
    kind: 'money_cents',
    valueType: 'DualMoneyCents',
    addressHex: '0x000001F4A8200900',
    isModuleRelative: false,
    moduleOffsetHex: null,
    targetValue: '5000.00',
    minBound: 0,
    maxBound: 2_000_000_000,
    frozen: false,
    hotkey: 'F3',
    luaAction: 'add_money',
    needsRescan: false,
  },
];

export function createDefaultProfileDocument(): TrainerProfileDocument {
  return {
    profileVersion: 1,
    steamAppId: 1030830,
    executableName: 'Mafia II Definitive Edition.exe',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    cheats: INITIAL_CHEAT_ROWS,
    selectedWeaponIds: [2, 13], // Colt 1911 + Thompson 1928
    settings: DEFAULT_CRAFT_SETTINGS,
  };
}

export function createInitialHistoryState(doc?: TrainerProfileDocument): CraftHistoryState {
  return {
    past: [],
    present: doc ?? createDefaultProfileDocument(),
    future: [],
  };
}

/**
 * Pure 40-entry rolling Undo/Redo transition (`pushHistorySnapshot`).
 */
export function pushHistorySnapshot(
  state: CraftHistoryState,
  nextDoc: TrainerProfileDocument
): CraftHistoryState {
  const appendedPast = [...state.past, state.present];
  const boundedPast =
    appendedPast.length > MAX_HISTORY_ENTRIES
      ? appendedPast.slice(appendedPast.length - MAX_HISTORY_ENTRIES)
      : appendedPast;

  return {
    past: boundedPast,
    present: nextDoc,
    future: [],
  };
}

export function undoHistorySnapshot(state: CraftHistoryState): CraftHistoryState {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  const remainingPast = state.past.slice(0, state.past.length - 1);
  const nextFuture = [state.present, ...state.future].slice(0, MAX_HISTORY_ENTRIES);
  return {
    past: remainingPast,
    present: previous,
    future: nextFuture,
  };
}

export function redoHistorySnapshot(state: CraftHistoryState): CraftHistoryState {
  if (state.future.length === 0) {
    return state;
  }
  const [nextPresent, ...remainingFuture] = state.future;
  const nextPast = [...state.past, state.present].slice(-MAX_HISTORY_ENTRIES);
  return {
    past: nextPast,
    present: nextPresent,
    future: remainingFuture,
  };
}

// ---------------------------------------------------------------------------
// Double-Buffered IndexedDB Atomic Store (`trainer_profile.json` + `.bak`)
// ---------------------------------------------------------------------------

const IDB_DB_NAME = 'craft_mafia2de_portable_db';
const IDB_STORE_NAME = 'atomic_documents';
const PRIMARY_KEY = 'trainer_profile.json';
const BACKUP_KEY = 'trainer_profile.json.bak';
const TMP_KEY = 'trainer_profile.json.tmp';

function openCraftIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGetRaw(db: IDBDatabase, key: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(key);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbAtomicSwapWrite(db: IDBDatabase, serializedJson: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      // Step 1: Write `.tmp`, rotate existing primary to `.bak`, promote `.tmp` -> primary
      const getCurrent = store.get(PRIMARY_KEY);
      getCurrent.onsuccess = () => {
        store.put(serializedJson, TMP_KEY);
        if (typeof getCurrent.result === 'string') {
          store.put(getCurrent.result, BACKUP_KEY);
        }
        store.put(serializedJson, PRIMARY_KEY);
        store.delete(TMP_KEY);
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function parseAndRepairProfileJson(rawJson: string): {
  doc: TrainerProfileDocument;
  report: LoadReport;
} | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const rec = parsed as Record<string, unknown>;
    const { settings, report } = validateAndLoadSettings(rec.settings);
    const cheats = Array.isArray(rec.cheats)
      ? (rec.cheats as CheatTableRow[])
      : INITIAL_CHEAT_ROWS;
    const selectedWeaponIds = Array.isArray(rec.selectedWeaponIds)
      ? (rec.selectedWeaponIds.filter((n) => typeof n === 'number') as number[])
      : [2, 13];

    return {
      doc: {
        profileVersion: 1,
        steamAppId: 1030830,
        executableName:
          typeof rec.executableName === 'string'
            ? rec.executableName
            : 'Mafia II Definitive Edition.exe',
        updatedAtIso:
          typeof rec.updatedAtIso === 'string'
            ? rec.updatedAtIso
            : new Date().toISOString(),
        cheats,
        selectedWeaponIds,
        settings,
      },
      report,
    };
  } catch {
    return null;
  }
}

export async function saveAtomicProfileIdb(doc: TrainerProfileDocument): Promise<boolean> {
  const db = await openCraftIdb();
  if (!db) return false;
  const serialized = JSON.stringify(doc, null, 2);
  const ok = await idbAtomicSwapWrite(db, serialized);
  db.close();
  return ok;
}

export async function loadAtomicProfileIdb(): Promise<{
  doc: TrainerProfileDocument;
  report: LoadReport;
  recoveredFromBak: boolean;
}> {
  const db = await openCraftIdb();
  if (!db) {
    return {
      doc: createDefaultProfileDocument(),
      report: { repairedSections: [], schemaUpgraded: false },
      recoveredFromBak: false,
    };
  }

  const primaryRaw = await idbGetRaw(db, PRIMARY_KEY);
  if (primaryRaw) {
    const primaryParsed = parseAndRepairProfileJson(primaryRaw);
    if (primaryParsed) {
      db.close();
      return { ...primaryParsed, recoveredFromBak: false };
    }
  }

  const backupRaw = await idbGetRaw(db, BACKUP_KEY);
  db.close();
  if (backupRaw) {
    const backupParsed = parseAndRepairProfileJson(backupRaw);
    if (backupParsed) {
      return { ...backupParsed, recoveredFromBak: true };
    }
  }

  return {
    doc: createDefaultProfileDocument(),
    report: { repairedSections: [], schemaUpgraded: false },
    recoveredFromBak: false,
  };
}

export interface CraftQuitTeardownCallbacks {
  readonly stopAllFreezeTimers: () => void;
  readonly unstageTemporaryLua: () => Promise<void>;
  readonly closeHostProcessHandle: () => Promise<void>;
}

export async function executeCraftQuitTeardown(
  callbacks: CraftQuitTeardownCallbacks
): Promise<void> {
  callbacks.stopAllFreezeTimers();
  await callbacks.unstageTemporaryLua();
  await callbacks.closeHostProcessHandle();
}
