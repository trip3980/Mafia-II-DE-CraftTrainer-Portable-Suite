/**
 * Mirrors `craft-keymap`:
 * - Dotted `CraftCommandId`s
 * - `isWebSafeChord` filtering out browser-reserved chords (`Cmd/Ctrl+W/N/T/Q/R`) in web preview
 *   while allowing global `F1`–`F8` and `F12` / `END` Story Soft-Lock Panic Key.
 */

export type CraftCommandId =
  | 'trainer.attach'
  | 'trainer.panicUnfreezeAll'
  | 'trainer.backupSavesZip'
  | 'lua.stageClean'
  | 'lua.unstageClean'
  | 'lua.toggleGodMode'
  | 'lua.unlimitedAmmo'
  | 'lua.addMoney'
  | 'scanner.firstScan'
  | 'scanner.nextScan'
  | 'history.undo'
  | 'history.redo'
  | 'ui.togglePalette'
  | 'ui.toggleAdvancedDrawer';

export interface CraftCommandDescriptor {
  readonly id: CraftCommandId;
  readonly title: string;
  readonly category: 'Trainer' | 'Lua Engine' | 'RAM Scanner' | 'History' | 'Workspace';
  readonly defaultChord: string;
}

export const CRAFT_COMMAND_REGISTRY: readonly CraftCommandDescriptor[] = [
  {
    id: 'trainer.attach',
    title: 'Attach / Refresh Mafia II DE Process (x64)',
    category: 'Trainer',
    defaultChord: 'Alt+A',
  },
  {
    id: 'trainer.panicUnfreezeAll',
    title: 'Story Soft-Lock Panic: Disable God Mode & Unfreeze All Locks',
    category: 'Trainer',
    defaultChord: 'F12',
  },
  {
    id: 'trainer.backupSavesZip',
    title: 'Backup Mafia II DE Saves to Deterministic PKZIP (.zip)',
    category: 'Trainer',
    defaultChord: 'Alt+B',
  },
  {
    id: 'lua.stageClean',
    title: 'Stage trainer.lua into Mafia II DE pc/scripts/',
    category: 'Lua Engine',
    defaultChord: 'Alt+S',
  },
  {
    id: 'lua.unstageClean',
    title: 'Unstage & Clean Temporary Lua Files from pc/scripts/',
    category: 'Lua Engine',
    defaultChord: 'Alt+U',
  },
  {
    id: 'lua.toggleGodMode',
    title: 'Toggle Illusion Engine Demigod (SetDemigod)',
    category: 'Lua Engine',
    defaultChord: 'F1',
  },
  {
    id: 'lua.unlimitedAmmo',
    title: 'Toggle Illusion Engine Unlimited Ammo',
    category: 'Lua Engine',
    defaultChord: 'F2',
  },
  {
    id: 'lua.addMoney',
    title: 'Grant Vito +$5,000.00 Wallet Cash (500,000 Cents)',
    category: 'Lua Engine',
    defaultChord: 'F3',
  },
  {
    id: 'scanner.firstScan',
    title: 'Run 4-Byte Aligned First Scan',
    category: 'RAM Scanner',
    defaultChord: 'Alt+1',
  },
  {
    id: 'scanner.nextScan',
    title: 'Run Next Scan Filter',
    category: 'RAM Scanner',
    defaultChord: 'Alt+2',
  },
  {
    id: 'history.undo',
    title: 'Undo Last Cheat Table / Profile Mutation',
    category: 'History',
    defaultChord: 'Ctrl+Z',
  },
  {
    id: 'history.redo',
    title: 'Redo Cheat Table / Profile Mutation',
    category: 'History',
    defaultChord: 'Ctrl+Shift+Z',
  },
  {
    id: 'ui.togglePalette',
    title: 'Open Craft Actions Command Palette',
    category: 'Workspace',
    defaultChord: 'Ctrl+K',
  },
  {
    id: 'ui.toggleAdvancedDrawer',
    title: 'Toggle Advanced Inspector & Verification Drawer',
    category: 'Workspace',
    defaultChord: 'Alt+I',
  },
];

const BROWSER_RESERVED_MOD_KEYS = new Set(['W', 'N', 'T', 'Q', 'R']);
export const ALLOWED_TRAINER_HOTKEYS = [
  'None',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'Num0',
  'Num1',
  'Num2',
  'Num3',
  'Num4',
  'Num5',
  'Num6',
  'Num7',
  'Num8',
  'Num9',
  'F12',
  'END',
] as const;

export const BINDABLE_CHEAT_HOTKEYS = [
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'Num0',
  'Num1',
  'Num2',
  'Num3',
  'Num4',
  'Num5',
  'Num6',
  'Num7',
  'Num8',
  'Num9',
] as const;

export type TrainerHotkey = (typeof ALLOWED_TRAINER_HOTKEYS)[number];

export function isBindableCheatHotkey(chord: string): chord is TrainerHotkey {
  return (BINDABLE_CHEAT_HOTKEYS as readonly string[]).includes(chord);
}

/**
 * Verifies whether a key chord can be safely bound inside a browser preview without colliding
 * with browser-reserved tab/window management shortcuts (`Cmd/Ctrl+W/N/T/Q/R`).
 */
export function isWebSafeChord(chord: string): boolean {
  const trimmed = chord.trim();
  if (!trimmed || trimmed === 'None') {
    return true;
  }
  const tokens = trimmed.split('+').map((t) => t.trim().toUpperCase());
  const hasPrimaryMod =
    tokens.includes('CTRL') ||
    tokens.includes('CMD') ||
    tokens.includes('META') ||
    tokens.includes('MOD');
  const mainKey = tokens[tokens.length - 1] ?? '';

  if (hasPrimaryMod && BROWSER_RESERVED_MOD_KEYS.has(mainKey)) {
    return false;
  }
  return true;
}

export function normalizeKeyboardEventChord(event: {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
}): string | null {
  const keyUpper = event.key.toUpperCase();
  if (
    keyUpper === 'CONTROL' ||
    keyUpper === 'SHIFT' ||
    keyUpper === 'ALT' ||
    keyUpper === 'META'
  ) {
    return null;
  }
  const noMods = !event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.code && /^Numpad[0-9]$/.test(event.code) && noMods) {
    return `Num${event.code.slice(6)}`;
  }
  if (/^F([1-9]|1[0-2])$/.test(keyUpper) && noMods) {
    return keyUpper;
  }
  if (keyUpper === 'END' && noMods) {
    return 'END';
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(keyUpper);
  return parts.join('+');
}
