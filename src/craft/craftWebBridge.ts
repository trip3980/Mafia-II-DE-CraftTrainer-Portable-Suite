/**
 * Mirrors `craft-web-api` + `craft-web-host` + ArtCraft 3-Tier `MediaSourceAdapter`:
 * 1. Tier 1: Native Rust Portable Desktop Host (`window.__CRAFT_PORTABLE_IPC__`)
 * 2. Tier 2: Browser `FileSystemDirectoryHandle` (`showDirectoryPicker` for zero-install staging/backup)
 * 3. Tier 3: Double-Buffered IndexedDB Fallback + Deterministic 64-Bit Illusion Engine Simulator
 *
 * Exposes `window.flowcraft = { request, execute, commands, docInspect, uiInspect }`
 * with `0` unconditional startup `fetch()` calls (zero `404` errors in Google AI Studio).
 */

import { computeHeadTailFingerprint, craftSafeFileName } from '../lib/craftNaming';
import {
  ILLUSION_HEALTH_PRESET,
  compileMafia2TrainerLua,
  parseTypedScanValue,
  type LuaTrainerSpec,
  type MemoryValueType,
} from '../lib/luaTrainerCompiler';
import { buildDeterministicPkzipBytes, type PkzipInputEntry } from '../lib/pkzipDeterministic';
import type {
  CraftCommandDescriptor,
  CraftCommandId,
} from './craftKeymap';
import type { TrainerProfileDocument } from './craftHistoryStore';

export type HostAdapterTier = 'native-rust' | 'fs-access' | 'indexeddb-studio';
export type RuntimeHeaderBadge = '○ Web Studio Mode' | '◐ Proton/Wine' | '★ Attached x64';
export type ScanFilterMode =
  | 'Exact'
  | 'Between'
  | 'Decreased'
  | 'Increased'
  | 'Unchanged';

export interface ScanCandidateHit {
  readonly addressHex: string;
  readonly regionLabel: string;
  readonly value: number;
  readonly isModuleRelative: boolean;
}

export interface SimulatedIllusionTelemetry {
  readonly pid: number;
  readonly moduleBaseHex: string;
  readonly heapBaseHex: string;
  readonly vitoHealthFloat: number;
  readonly walletCents: number;
  readonly coltMagAmmo: number;
  readonly coltReserveAmmo: number;
  readonly chapterReloadGeneration: number;
}

// Minimal Web File System Access API typings (`0` `any`)
export interface BrowserWritableFileStream {
  write(data: Uint8Array | string): Promise<void>;
  close(): Promise<void>;
}

export interface BrowserFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<BrowserWritableFileStream>;
}

export interface BrowserDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<BrowserDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<BrowserFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterable<BrowserFileHandle | BrowserDirectoryHandle>;
}

export interface NativePortableIpcBridge {
  readonly platform: 'windows' | 'linux-proton' | 'macos';
  invoke(method: string, payload?: Record<string, unknown>): Promise<unknown>;
}

export interface FlowcraftGlobalApi {
  request: (endpoint: string, payload?: Record<string, unknown>) => Promise<unknown>;
  execute: (commandId: CraftCommandId) => Promise<boolean>;
  commands: () => readonly CraftCommandDescriptor[];
  docInspect: () => TrainerProfileDocument;
  uiInspect: () => {
    readonly tier: HostAdapterTier;
    readonly runtimeBadge: RuntimeHeaderBadge;
    readonly luaStaged: boolean;
    readonly activeTab: string;
    readonly candidateCount: number;
  };
}

declare global {
  interface Window {
    __CRAFT_PORTABLE_IPC__?: NativePortableIpcBridge;
    flowcraft?: FlowcraftGlobalApi;
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<BrowserDirectoryHandle>;
  }
}

function toHex64(addr: bigint): string {
  return `0x${addr.toString(16).toUpperCase().padStart(16, '0')}`;
}

/**
 * Deterministic 64-bit Mafia II DE Illusion Engine memory simulator for Web Studio Mode (`?portable=1` preview).
 * Accurately models Vito's ~720.0 float health scale, $142.50 (`14250` cents) wallet, 7/35 Colt 1911 ammo,
 * 4-byte aligned committed RW pages, and Chapter Reload heap-pointer invalidation.
 */
export class StudioIllusionMemorySimulator {
  public pid = 10308;
  public moduleBase = 0x00007ff6b2100000n;
  public heapBase = 0x000001f4a8200000n;
  public chapterGeneration = 1;

  private modBuf = new ArrayBuffer(2048);
  private modView = new DataView(this.modBuf);
  private heapBuf = new ArrayBuffer(4096);
  private heapView = new DataView(this.heapBuf);

  public walletOffset = 0x900;
  public ammoMagOffset = 0x908;
  public ammoResOffset = 0x90c;
  public healthOffset = 0x914;

  private scanCandidates: ScanCandidateHit[] = [];

  constructor() {
    this.seedMemory(1);
  }

  private seedMemory(generation: number): void {
    this.chapterGeneration = generation;
    for (let off = 0; off < this.modBuf.byteLength; off += 4) {
      this.modView.setInt32(off, ((off * 31 + generation * 17) & 0x7fff), true);
    }
    for (let off = 0; off < this.heapBuf.byteLength; off += 4) {
      this.heapView.setInt32(off, ((off * 13 + generation * 29) & 0x7fff), true);
    }

    // Plant realistic decoys so First Scan -> in-game action -> Next Scan works authentically
    this.heapView.setInt32(0x120, 14250, true);
    this.heapView.setInt32(0x260, 14250, true);
    this.heapView.setInt32(0x340, 7, true);
    this.heapView.setFloat32(0x480, ILLUSION_HEALTH_PRESET.vitoFullHealthFloat, true);
    this.heapView.setFloat32(0x520, 650.0, true);

    // True player struct offsets
    this.heapView.setInt32(this.walletOffset, 14250, true); // $142.50
    this.heapView.setInt32(this.ammoMagOffset, 7, true);
    this.heapView.setInt32(this.ammoResOffset, 35, true);
    this.heapView.setFloat32(this.healthOffset, ILLUSION_HEALTH_PRESET.vitoFullHealthFloat, true); // 720.0 HP
  }

  public getTelemetry(): SimulatedIllusionTelemetry {
    return {
      pid: this.pid,
      moduleBaseHex: toHex64(this.moduleBase),
      heapBaseHex: toHex64(this.heapBase),
      vitoHealthFloat: this.heapView.getFloat32(this.healthOffset, true),
      walletCents: this.heapView.getInt32(this.walletOffset, true),
      coltMagAmmo: this.heapView.getInt32(this.ammoMagOffset, true),
      coltReserveAmmo: this.heapView.getInt32(this.ammoResOffset, true),
      chapterReloadGeneration: this.chapterGeneration,
    };
  }

  /**
   * Simulates a Mafia II DE Chapter transition / checkpoint reload:
   * Old player heap struct becomes garbage (`NaN` / `999_999.0` float) and player moves to a new heap offset,
   * triggering the 50ms Anti-Crash Heap Reallocation Guard automatically!
   */
  public simulateChapterReloadHeapShift(): void {
    const oldHealthOff = this.healthOffset;
    const oldWalletOff = this.walletOffset;
    const oldAmmoOff = this.ammoMagOffset;

    // Poison old heap slots with out-of-bounds / NaN engine mesh coordinates so anti-crash guard trips cleanly
    this.heapView.setFloat32(oldHealthOff, Number.NaN, true);
    this.heapView.setInt32(oldWalletOff, -99_999_999, true);
    this.heapView.setInt32(oldAmmoOff, 850_000, true);

    const slide = ((this.chapterGeneration * 0x80) % 0x400) + 0x980;
    this.walletOffset = slide;
    this.ammoMagOffset = slide + 0x08;
    this.ammoResOffset = slide + 0x0c;
    this.healthOffset = slide + 0x14;
    this.chapterGeneration += 1;

    this.heapView.setInt32(this.walletOffset, 14250, true);
    this.heapView.setInt32(this.ammoMagOffset, 7, true);
    this.heapView.setInt32(this.ammoResOffset, 35, true);
    this.heapView.setFloat32(this.healthOffset, ILLUSION_HEALTH_PRESET.vitoFullHealthFloat, true);
  }

  public applyInGameAction(action: 'take_damage' | 'fire_shot' | 'spend_diner' | 'add_money_5k'): void {
    if (action === 'take_damage') {
      const cur = this.heapView.getFloat32(this.healthOffset, true);
      const safeCur = Number.isFinite(cur) ? cur : ILLUSION_HEALTH_PRESET.vitoFullHealthFloat;
      this.heapView.setFloat32(this.healthOffset, Math.max(45.0, safeCur - 95.0), true);
    } else if (action === 'fire_shot') {
      const cur = this.heapView.getInt32(this.ammoMagOffset, true);
      if (cur > 0 && cur < 99_999) {
        this.heapView.setInt32(this.ammoMagOffset, cur - 1, true);
      }
    } else if (action === 'spend_diner') {
      const cur = this.heapView.getInt32(this.walletOffset, true);
      this.heapView.setInt32(this.walletOffset, Math.max(0, cur - 250), true); // -$2.50
    } else if (action === 'add_money_5k') {
      const cur = this.heapView.getInt32(this.walletOffset, true);
      this.heapView.setInt32(this.walletOffset, cur + 500_000, true); // +$5,000.00
    }
  }

  public readAddress(addressHex: string, valueType: MemoryValueType): number | null {
    try {
      const addr = BigInt(addressHex);
      if (addr >= this.moduleBase && addr + 4n <= this.moduleBase + BigInt(this.modBuf.byteLength)) {
        const off = Number(addr - this.moduleBase);
        return valueType === 'Float'
          ? this.modView.getFloat32(off, true)
          : this.modView.getInt32(off, true);
      }
      if (addr >= this.heapBase && addr + 4n <= this.heapBase + BigInt(this.heapBuf.byteLength)) {
        const off = Number(addr - this.heapBase);
        return valueType === 'Float'
          ? this.heapView.getFloat32(off, true)
          : this.heapView.getInt32(off, true);
      }
      return null;
    } catch {
      return null;
    }
  }

  public writeAddress(addressHex: string, rawInput: string, valueType: MemoryValueType): boolean {
    try {
      const parsed = parseTypedScanValue(rawInput, valueType);
      const addr = BigInt(addressHex);
      if (addr >= this.moduleBase && addr + 4n <= this.moduleBase + BigInt(this.modBuf.byteLength)) {
        const off = Number(addr - this.moduleBase);
        if (valueType === 'Float') this.modView.setFloat32(off, parsed, true);
        else this.modView.setInt32(off, Math.trunc(parsed), true);
        return true;
      }
      if (addr >= this.heapBase && addr + 4n <= this.heapBase + BigInt(this.heapBuf.byteLength)) {
        const off = Number(addr - this.heapBase);
        if (valueType === 'Float') this.heapView.setFloat32(off, parsed, true);
        else this.heapView.setInt32(off, Math.trunc(parsed), true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  public firstScan(
    valueType: MemoryValueType,
    mode: 'Exact' | 'Between',
    valAInput: string,
    valBInput: string,
    floatTolerance: number,
    aligned4ByteOnly = true
  ): ScanCandidateHit[] {
    const isFloat = valueType === 'Float';
    const step = aligned4ByteOnly ? 4 : 1;
    const a = parseTypedScanValue(valAInput, valueType);
    const b = mode === 'Between' ? parseTypedScanValue(valBInput, valueType) : a;
    const low = mode === 'Between' ? Math.min(a, b) : isFloat ? a - floatTolerance : a;
    const high = mode === 'Between' ? Math.max(a, b) : isFloat ? a + floatTolerance : a;

    const hits: ScanCandidateHit[] = [];
    const scanRegion = (
      base: bigint,
      view: DataView,
      len: number,
      label: string,
      isMod: boolean
    ): void => {
      for (let off = 0; off <= len - 4; off += step) {
        const v = isFloat ? view.getFloat32(off, true) : view.getInt32(off, true);
        if (!Number.isFinite(v)) continue;
        const matched =
          isFloat || mode === 'Between'
            ? v >= low && v <= high
            : Math.trunc(v) === Math.trunc(a);
        if (matched) {
          hits.push({
            addressHex: toHex64(base + BigInt(off)),
            regionLabel: label,
            value: v,
            isModuleRelative: isMod,
          });
        }
      }
    };

    scanRegion(this.moduleBase, this.modView, this.modBuf.byteLength, 'MafiaII.exe+RW', true);
    scanRegion(this.heapBase, this.heapView, this.heapBuf.byteLength, 'Committed Heap RW', false);
    this.scanCandidates = hits;
    return hits;
  }

  public nextScan(
    valueType: MemoryValueType,
    mode: ScanFilterMode,
    valAInput: string,
    valBInput: string,
    floatTolerance: number
  ): ScanCandidateHit[] {
    const isFloat = valueType === 'Float';
    let low = 0;
    let high = 0;
    let exactInt = 0;

    if (mode === 'Exact') {
      const a = parseTypedScanValue(valAInput, valueType);
      exactInt = Math.trunc(a);
      low = a - floatTolerance;
      high = a + floatTolerance;
    } else if (mode === 'Between') {
      const a = parseTypedScanValue(valAInput, valueType);
      const b = parseTypedScanValue(valBInput, valueType);
      low = Math.min(a, b);
      high = Math.max(a, b);
    }

    const filtered: ScanCandidateHit[] = [];
    for (const prev of this.scanCandidates) {
      const cur = this.readAddress(prev.addressHex, valueType);
      if (cur === null || !Number.isFinite(cur)) continue;
      let keep = false;
      if (mode === 'Exact') {
        keep = isFloat ? cur >= low && cur <= high : Math.trunc(cur) === exactInt;
      } else if (mode === 'Between') {
        keep = cur >= low && cur <= high;
      } else if (mode === 'Decreased') {
        keep = isFloat ? cur < prev.value - 1e-4 : Math.trunc(cur) < Math.trunc(prev.value);
      } else if (mode === 'Increased') {
        keep = isFloat ? cur > prev.value + 1e-4 : Math.trunc(cur) > Math.trunc(prev.value);
      } else if (mode === 'Unchanged') {
        keep = isFloat
          ? Math.abs(cur - prev.value) <= floatTolerance * 0.2
          : Math.trunc(cur) === Math.trunc(prev.value);
      }
      if (keep) {
        filtered.push({ ...prev, value: cur });
      }
    }
    this.scanCandidates = filtered;
    return filtered;
  }

  public resetScan(): void {
    this.scanCandidates = [];
  }
}

// ---------------------------------------------------------------------------
// 3-Tier MediaSourceAdapter Controller (Rust Host -> FileSystemHandle -> Studio IDB)
// ---------------------------------------------------------------------------

export function detectHostAdapterTier(hasDirectoryHandle: boolean): HostAdapterTier {
  if (typeof window !== 'undefined' && window.__CRAFT_PORTABLE_IPC__) {
    return 'native-rust';
  }
  if (hasDirectoryHandle) {
    return 'fs-access';
  }
  return 'indexeddb-studio';
}

export function resolveRuntimeHeaderBadge(tier: HostAdapterTier): RuntimeHeaderBadge {
  if (tier === 'native-rust' && typeof window !== 'undefined' && window.__CRAFT_PORTABLE_IPC__) {
    return window.__CRAFT_PORTABLE_IPC__.platform === 'linux-proton'
      ? '◐ Proton/Wine'
      : '★ Attached x64';
  }
  return '○ Web Studio Mode';
}

export async function stageLuaViaBrowserDirectory(
  pcDirHandle: BrowserDirectoryHandle,
  spec: LuaTrainerSpec
): Promise<{ stagedPath: string; fingerprint: string }> {
  const compiled = compileMafia2TrainerLua(spec);
  const scriptsDir = await pcDirHandle.getDirectoryHandle('scripts', { create: true });
  const fileHandle = await scriptsDir.getFileHandle('trainer.lua', { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(compiled.utf8Bytes);
  await writable.close();
  return {
    stagedPath: `${pcDirHandle.name}/scripts/trainer.lua`,
    fingerprint: compiled.fingerprint,
  };
}

export async function unstageLuaViaBrowserDirectory(
  pcDirHandle: BrowserDirectoryHandle | null
): Promise<boolean> {
  if (!pcDirHandle) return false;
  try {
    const scriptsDir = await pcDirHandle.getDirectoryHandle('scripts', { create: false });
    await scriptsDir.removeEntry('trainer.lua');
    return true;
  } catch {
    return false;
  }
}

async function collectDirectoryFilesRecursive(
  dirHandle: BrowserDirectoryHandle,
  prefix = ''
): Promise<PkzipInputEntry[]> {
  const entries: PkzipInputEntry[] = [];
  for await (const handle of dirHandle.values()) {
    const rel = prefix ? `${prefix}/${craftSafeFileName(handle.name)}` : craftSafeFileName(handle.name);
    if (handle.kind === 'file') {
      const file = await handle.getFile();
      const buf = new Uint8Array(await file.arrayBuffer());
      entries.push({ path: rel, data: buf });
    } else if (handle.kind === 'directory') {
      const nested = await collectDirectoryFilesRecursive(handle, rel);
      entries.push(...nested);
    }
  }
  return entries;
}

export async function buildSaveBackupZipFromAdapter(
  savesDirHandle: BrowserDirectoryHandle | null,
  profileDoc: TrainerProfileDocument
): Promise<{ zipBytes: Uint8Array; fileCount: number; fingerprint: string }> {
  let entries: PkzipInputEntry[] = [];
  if (savesDirHandle) {
    entries = await collectDirectoryFilesRecursive(savesDirHandle, 'Saves');
  }
  if (entries.length === 0) {
    // Include deterministic profile + save slot manifest in Web Studio fallback mode
    const manifestJson = JSON.stringify(
      {
        steamAppId: 1030830,
        note: 'Web Studio deterministic save snapshot + trainer profile backup',
        defaultWindowsSavePath: '%LOCALAPPDATA%\\2K Games\\Mafia II Definitive Edition\\Saves',
        defaultProtonSavePath:
          '~/.steam/steam/steamapps/compatdata/1030830/pfx/drive_c/users/steamuser/AppData/Local/2K Games/Mafia II Definitive Edition/Saves',
        profile: profileDoc,
      },
      null,
      2
    );
    entries = [
      {
        path: 'Saves/SAVE_BACKUP_MANIFEST.json',
        data: new TextEncoder().encode(manifestJson),
      },
    ];
  }
  const zipBytes = buildDeterministicPkzipBytes(entries);
  return {
    zipBytes,
    fileCount: entries.length,
    fingerprint: computeHeadTailFingerprint(zipBytes),
  };
}

export function installWindowFlowcraftBridge(api: FlowcraftGlobalApi): void {
  if (typeof window !== 'undefined') {
    window.flowcraft = api;
  }
}
