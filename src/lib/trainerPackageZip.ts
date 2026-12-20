/**
 * Pure, no I/O — Deterministic portable `.zip` package builder for `Download Trainer (.zip)`.
 * Bundles ONLY the essential runnable trainer files organized cleanly at the top level.
 */

import { compileMafia2TrainerLua, type LuaTrainerSpec } from './luaTrainerCompiler';
import { buildDeterministicPkzipBytes, type PkzipInputEntry } from './pkzipDeterministic';

export interface PortableTrainerZipSources {
  readonly windowsBat: string;
  readonly pythonTrainer: string;
  readonly linuxSh: string;
  readonly macosCommand: string;
  readonly githubWorkflowYml: string;
  readonly readmeMd: string;
  readonly securityMd: string;
  readonly licenseTxt: string;
  readonly gitignoreTxt: string;
}

export const EXPECTED_PORTABLE_ZIP_PATHS: readonly string[] = [
  '.github/workflows/build-portable.yml',
  '.gitignore',
  'LICENSE',
  'Launch_Trainer_Windows.bat',
  'README.md',
  'SECURITY.md',
  'launch_linux.sh',
  'launch_macos.command',
  'mafia2_trainer.py',
  'scripts/trainer.lua',
];

export function buildPortableTrainerZipBytes(
  sources: PortableTrainerZipSources,
  luaSpec: LuaTrainerSpec
): Uint8Array {
  const encoder = new TextEncoder();
  const compiledLua = compileMafia2TrainerLua(luaSpec);

  // Normalize Windows .bat line endings to CRLF so cmd.exe executes cleanly on all Windows builds
  const crlfBat = sources.windowsBat.replace(/\r?\n/g, '\r\n');

  const entries: readonly PkzipInputEntry[] = [
    { path: 'Launch_Trainer_Windows.bat', data: encoder.encode(crlfBat) },
    { path: 'mafia2_trainer.py', data: encoder.encode(sources.pythonTrainer) },
    { path: 'launch_linux.sh', data: encoder.encode(sources.linuxSh) },
    { path: 'launch_macos.command', data: encoder.encode(sources.macosCommand) },
    { path: 'scripts/trainer.lua', data: compiledLua.utf8Bytes },
    {
      path: '.github/workflows/build-portable.yml',
      data: encoder.encode(sources.githubWorkflowYml),
    },
    { path: 'README.md', data: encoder.encode(sources.readmeMd) },
    { path: 'SECURITY.md', data: encoder.encode(sources.securityMd) },
    { path: 'LICENSE', data: encoder.encode(sources.licenseTxt) },
    { path: '.gitignore', data: encoder.encode(sources.gitignoreTxt) },
  ];

  return buildDeterministicPkzipBytes(entries);
}
