import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  MAX_NAME_BYTES,
  computeHeadTailFingerprint,
  craftSafeFileName,
  deriveBaseDir,
  folderMatches,
} from '../lib/craftNaming';
import {
  buildDeterministicPkzipBytes,
  crc32Ieee,
} from '../lib/pkzipDeterministic';
import {
  compileMafia2TrainerLua,
  encodeDualMoneyQuery,
  evaluateFreezeSafetyBounds,
} from '../lib/luaTrainerCompiler';
import {
  EXPECTED_PORTABLE_ZIP_PATHS,
  buildPortableTrainerZipBytes,
} from '../lib/trainerPackageZip';
import {
  parseCraftRuntimeFlags,
  validateAndLoadSettings,
} from './craftSettings';
import {
  isBindableCheatHotkey,
  isWebSafeChord,
  normalizeKeyboardEventChord,
} from './craftKeymap';
import {
  MAX_HISTORY_ENTRIES,
  createDefaultProfileDocument,
  createInitialHistoryState,
  pushHistorySnapshot,
  redoHistorySnapshot,
  undoHistorySnapshot,
} from './craftHistoryStore';
import { StudioIllusionMemorySimulator } from './craftWebBridge';

function parsePkzipEntryPaths(zipBytes: Uint8Array): string[] {
  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength
  );
  const decoder = new TextDecoder();
  const paths: string[] = [];
  let cursor = 0;
  while (cursor + 30 <= zipBytes.byteLength) {
    const sig = view.getUint32(cursor, true);
    if (sig !== 0x04034b50) break;
    const compSize = view.getUint32(cursor + 18, true);
    const nameLen = view.getUint16(cursor + 26, true);
    const extraLen = view.getUint16(cursor + 28, true);
    const nameStart = cursor + 30;
    const entryName = decoder.decode(
      zipBytes.subarray(nameStart, nameStart + nameLen)
    );
    paths.push(entryName);
    cursor = nameStart + nameLen + extraLen + compSize;
  }
  return paths;
}

test('craft-docpath: craftSafeFileName strips bidi, prefixes Windows reserved stems, preserves dotfiles, and enforces 200 UTF-8 bytes', () => {
  assert.equal(craftSafeFileName('CON.lua'), '_CON.lua');
  assert.equal(craftSafeFileName('lpt1.zip'), '_lpt1.zip');
  assert.equal(craftSafeFileName('bad\u202E:name*?.lua'), 'bad_name__.lua');
  assert.equal(craftSafeFileName('.gitignore'), '.gitignore');
  assert.equal(craftSafeFileName('.github'), '.github');

  const hugeStem = 'é'.repeat(160);
  const safe = craftSafeFileName(`${hugeStem}.json`);
  const byteLen = new TextEncoder().encode(safe).byteLength;
  assert.ok(byteLen <= MAX_NAME_BYTES);
  assert.ok(safe.endsWith('.json'));
});

test('craft-docpath: deriveBaseDir and 1 MiB head+tail fingerprint are deterministic', () => {
  assert.equal(
    deriveBaseDir('C:\\Games\\Mafia II Definitive Edition\\pc\\scripts'),
    'C:\\Games\\Mafia II Definitive Edition\\pc'
  );
  assert.equal(
    deriveBaseDir('/steamapps/common/Mafia II Definitive Edition'),
    '/steamapps/common/Mafia II Definitive Edition/pc'
  );
  assert.equal(
    folderMatches(['pc/scripts/trainer.lua', 'sds_retail'], ['pc/scripts/trainer.lua']),
    true
  );

  const payload = new TextEncoder().encode('Mafia II DE Fingerprint Test');
  assert.equal(
    computeHeadTailFingerprint(payload),
    computeHeadTailFingerprint(payload)
  );
});

test('Download Trainer (.zip) bundles ONLY the 10 verified essential files in deterministic PKZIP order', () => {
  const hello = new TextEncoder().encode('123456789');
  assert.equal(crc32Ieee(hello), 0xcbf43926);

  const root = process.cwd();
  const zipBytes = buildPortableTrainerZipBytes(
    {
      windowsBat: fs.readFileSync(path.join(root, 'Launch_Trainer_Windows.bat'), 'utf8'),
      pythonTrainer: fs.readFileSync(path.join(root, 'mafia2_trainer.py'), 'utf8'),
      linuxSh: fs.readFileSync(path.join(root, 'launch_linux.sh'), 'utf8'),
      macosCommand: fs.readFileSync(path.join(root, 'launch_macos.command'), 'utf8'),
      githubWorkflowYml: fs.readFileSync(
        path.join(root, '.github/workflows/build-portable.yml'),
        'utf8'
      ),
      readmeMd: fs.readFileSync(path.join(root, 'README.md'), 'utf8'),
      securityMd: fs.readFileSync(path.join(root, 'SECURITY.md'), 'utf8'),
      licenseTxt: fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'),
      gitignoreTxt: fs.readFileSync(path.join(root, '.gitignore'), 'utf8'),
    },
    {
      godMode: true,
      unlimitedAmmo: false,
      addMoneyDollars: 5000,
      selectedWeaponIds: [2, 13],
      panicKeyLabel: 'F12',
    }
  );

  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  const actualPaths = parsePkzipEntryPaths(zipBytes);
  assert.deepEqual(actualPaths, [...EXPECTED_PORTABLE_ZIP_PATHS]);

  const zipA = buildDeterministicPkzipBytes([
    { path: 'b.txt', data: new Uint8Array([1, 2]) },
    { path: 'a.txt', data: new Uint8Array([3, 4]) },
  ]);
  const zipB = buildDeterministicPkzipBytes([
    { path: 'a.txt', data: new Uint8Array([3, 4]) },
    { path: 'b.txt', data: new Uint8Array([1, 2]) },
  ]);
  assert.deepEqual(zipA, zipB);
});

test('Pure trainer logic: Lua compiler, Dual Money encoder, and Anti-Crash Heap Guard', () => {
  const artifact = compileMafia2TrainerLua({
    godMode: true,
    unlimitedAmmo: true,
    addMoneyDollars: 142.5,
    selectedWeaponIds: [2, 13],
    panicKeyLabel: 'F12',
  });
  assert.ok(artifact.luaSource.includes('game.game:GetActivePlayer()'));
  assert.ok(artifact.luaSource.includes('player:SetDemigod(true)'));
  assert.ok(artifact.luaSource.includes('player:InventoryAddMoney(14250)'));

  const money = encodeDualMoneyQuery('$142.50');
  assert.equal(money.centsInt32, 14250);
  assert.ok(Math.abs(money.dollarsFloat32 - 142.5) < 0.001);

  assert.equal(evaluateFreezeSafetyBounds('health', 720.0).safe, true);
  assert.equal(evaluateFreezeSafetyBounds('health', Number.NaN).safe, false);
  assert.equal(evaluateFreezeSafetyBounds('health', -12.0).safe, false);
  assert.equal(evaluateFreezeSafetyBounds('health', 250_000.0).safe, false);
});

test('Settings repair, keymap chord guard, and 40-entry Undo/Redo journal', () => {
  const corruptRaw = {
    schemaVersion: 1,
    general_ui: {
      defaultTab: 'SCANNER',
      engineSwitch: 'scanner',
      alwaysOnTopPin: true,
      dx11BorderlessHintDismissed: false,
    },
    lua_scripthook: { broken: true },
    ram_scanner: {
      aligned4ByteOnly: true,
      writableCommitOnly: true,
      floatTolerance: 0.25,
      freezeIntervalMs: 50,
    },
    safety_guards: {
      antiCrashHeapGuard: true,
      maxHealthSanityFloat: 100_000,
      panicKey: 'END',
      autoBackupBeforeLuaStage: false,
    },
  };
  const { settings, report } = validateAndLoadSettings(corruptRaw);
  assert.deepEqual(report.repairedSections, ['lua_scripthook']);
  assert.equal(settings.safety_guards.panicKey, 'END');
  assert.equal(settings.general_ui.audioFeedbackEnabled, true);

  assert.equal(isWebSafeChord('F1'), true);
  assert.equal(isWebSafeChord('Num1'), true);
  assert.equal(isWebSafeChord('F12'), true);
  assert.equal(isWebSafeChord('Ctrl+W'), false);
  assert.equal(
    normalizeKeyboardEventChord({ key: '1', code: 'Numpad1' }),
    'Num1'
  );
  assert.equal(isBindableCheatHotkey('Num1'), true);
  assert.equal(isBindableCheatHotkey('F4'), true);
  assert.equal(isBindableCheatHotkey('F12'), false);

  const flags = parseCraftRuntimeFlags('?portable=1&chrome=notitlebar');
  assert.equal(flags.portable, true);
  assert.equal(flags.chrome, 'notitlebar');

  let hist = createInitialHistoryState();
  for (let i = 0; i < 55; i++) {
    const base = createDefaultProfileDocument();
    hist = pushHistorySnapshot(hist, {
      ...base,
      updatedAtIso: `2026-01-01T00:00:${String(i).padStart(2, '0')}Z`,
    });
  }
  assert.equal(hist.past.length, MAX_HISTORY_ENTRIES);
  const undone = undoHistorySnapshot(hist);
  assert.equal(undone.past.length, MAX_HISTORY_ENTRIES - 1);
  const redone = redoHistorySnapshot(undone);
  assert.equal(redone.past.length, MAX_HISTORY_ENTRIES);
});

test('3-Preset Simulator Flows (Money, Ammo, Health) & Rust Zero-Unwrap Audit', () => {
  const sim = new StudioIllusionMemorySimulator();

  // 1. Money flow ($142.50 -> Spend $2.50 -> $140.00)
  const moneyHits = sim.firstScan('DualMoneyCents', 'Exact', '142.50', '142.50', 0.25);
  assert.ok(moneyHits.length >= 2);
  sim.applyInGameAction('spend_diner');
  const moneyNarrow = sim.nextScan('DualMoneyCents', 'Exact', '140.00', '140.00', 0.25);
  assert.equal(moneyNarrow.length, 1);

  // 2. Ammo flow (7 -> Fire 1 Shot -> 6)
  const ammoHits = sim.firstScan('Int32', 'Exact', '7', '7', 0.25);
  assert.ok(ammoHits.length >= 2);
  sim.applyInGameAction('fire_shot');
  const ammoNarrow = sim.nextScan('Int32', 'Exact', '6', '6', 0.25);
  assert.equal(ammoNarrow.length, 1);

  // 3. Health flow (50..1000 -> Take Damage -> Decreased)
  const hpHits = sim.firstScan('Float', 'Between', '50', '1000', 0.25, true);
  const unalignedHpHits = sim.firstScan('Float', 'Between', '50', '1000', 0.25, false);
  assert.ok(unalignedHpHits.length >= hpHits.length);
  sim.firstScan('Float', 'Between', '50', '1000', 0.25, true);
  assert.ok(hpHits.length >= 2);
  sim.applyInGameAction('take_damage');
  const hpNarrow = sim.nextScan('Float', 'Decreased', '0', '0', 0.25);
  assert.equal(hpNarrow.length, 1);

  for (const rel of ['desktop/src/main.rs', 'desktop/src/memory.rs']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const codeOnly = src
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n');
    assert.equal(codeOnly.includes('.unwrap('), false);
    assert.equal(codeOnly.includes('.expect('), false);
  }
});
