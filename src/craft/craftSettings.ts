/**
 * Mirrors `craft-settings` & `craft-flags`:
 * - Versioned section-isolated schema validation (`general_ui`, `lua_scripthook`, `ram_scanner`, `safety_guards`)
 * - Corrupt keys repair ONLY that section in `LoadReport.repairedSections` without wiping saved cheats.
 * - URL flag parser honoring `?portable=1` and `?chrome=none|notitlebar`.
 */

export const CRAFT_SETTINGS_SCHEMA_VERSION = 1;

export type SettingsSectionName =
  | 'general_ui'
  | 'lua_scripthook'
  | 'ram_scanner'
  | 'safety_guards';

export type ToolRailTab = 'CHEATS' | 'SCANNER' | 'LUA_HOOK' | 'SAVES_BACKUP' | 'EXPORT';
export type EngineModeSwitch = 'lua' | 'scanner';
export type ChromeMode = 'full' | 'notitlebar' | 'none';

export interface GeneralUiSettings {
  readonly defaultTab: ToolRailTab;
  readonly engineSwitch: EngineModeSwitch;
  readonly alwaysOnTopPin: boolean;
  readonly dx11BorderlessHintDismissed: boolean;
  readonly audioFeedbackEnabled: boolean;
}

export interface LuaScriptHookSettings {
  readonly gamePcPath: string;
  readonly autoUnstageOnQuit: boolean;
  readonly defaultMoneyGrantDollars: number;
  readonly verifyFingerprintBeforeStage: boolean;
}

export interface RamScannerSettings {
  readonly aligned4ByteOnly: boolean;
  readonly writableCommitOnly: boolean;
  readonly floatTolerance: number;
  readonly freezeIntervalMs: number;
}

export interface SafetyGuardsSettings {
  readonly antiCrashHeapGuard: boolean;
  readonly maxHealthSanityFloat: number;
  readonly panicKey: 'F12' | 'END';
  readonly autoBackupBeforeLuaStage: boolean;
}

export interface CraftSettings {
  readonly schemaVersion: number;
  readonly general_ui: GeneralUiSettings;
  readonly lua_scripthook: LuaScriptHookSettings;
  readonly ram_scanner: RamScannerSettings;
  readonly safety_guards: SafetyGuardsSettings;
}

export interface LoadReport {
  readonly repairedSections: readonly SettingsSectionName[];
  readonly schemaUpgraded: boolean;
}

export const DEFAULT_CRAFT_SETTINGS: CraftSettings = {
  schemaVersion: CRAFT_SETTINGS_SCHEMA_VERSION,
  general_ui: {
    defaultTab: 'CHEATS',
    engineSwitch: 'lua',
    alwaysOnTopPin: false,
    dx11BorderlessHintDismissed: false,
    audioFeedbackEnabled: true,
  },
  lua_scripthook: {
    gamePcPath: 'Mafia II Definitive Edition/pc',
    autoUnstageOnQuit: true,
    defaultMoneyGrantDollars: 5000,
    verifyFingerprintBeforeStage: true,
  },
  ram_scanner: {
    aligned4ByteOnly: true,
    writableCommitOnly: true,
    floatTolerance: 0.25,
    freezeIntervalMs: 50,
  },
  safety_guards: {
    antiCrashHeapGuard: true,
    maxHealthSanityFloat: 100_000.0,
    panicKey: 'F12',
    autoBackupBeforeLuaStage: false,
  },
};

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

const VALID_TABS: ReadonlySet<string> = new Set([
  'CHEATS',
  'SCANNER',
  'LUA_HOOK',
  'SAVES_BACKUP',
  'EXPORT',
]);

function validateGeneralUi(raw: unknown): GeneralUiSettings | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.defaultTab !== 'string' || !VALID_TABS.has(raw.defaultTab)) return null;
  if (raw.engineSwitch !== 'lua' && raw.engineSwitch !== 'scanner') return null;
  if (typeof raw.alwaysOnTopPin !== 'boolean') return null;
  if (typeof raw.dx11BorderlessHintDismissed !== 'boolean') return null;
  if (
    raw.audioFeedbackEnabled !== undefined &&
    typeof raw.audioFeedbackEnabled !== 'boolean'
  ) {
    return null;
  }
  return {
    defaultTab: raw.defaultTab as ToolRailTab,
    engineSwitch: raw.engineSwitch,
    alwaysOnTopPin: raw.alwaysOnTopPin,
    dx11BorderlessHintDismissed: raw.dx11BorderlessHintDismissed,
    audioFeedbackEnabled:
      typeof raw.audioFeedbackEnabled === 'boolean'
        ? raw.audioFeedbackEnabled
        : true,
  };
}

function validateLuaScriptHook(raw: unknown): LuaScriptHookSettings | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.gamePcPath !== 'string' || raw.gamePcPath.length > 512) return null;
  if (typeof raw.autoUnstageOnQuit !== 'boolean') return null;
  if (
    typeof raw.defaultMoneyGrantDollars !== 'number' ||
    !Number.isFinite(raw.defaultMoneyGrantDollars) ||
    raw.defaultMoneyGrantDollars < 0 ||
    raw.defaultMoneyGrantDollars > 10_000_000
  ) {
    return null;
  }
  if (typeof raw.verifyFingerprintBeforeStage !== 'boolean') return null;
  return {
    gamePcPath: raw.gamePcPath,
    autoUnstageOnQuit: raw.autoUnstageOnQuit,
    defaultMoneyGrantDollars: raw.defaultMoneyGrantDollars,
    verifyFingerprintBeforeStage: raw.verifyFingerprintBeforeStage,
  };
}

function validateRamScanner(raw: unknown): RamScannerSettings | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.aligned4ByteOnly !== 'boolean') return null;
  if (typeof raw.writableCommitOnly !== 'boolean') return null;
  if (
    typeof raw.floatTolerance !== 'number' ||
    !Number.isFinite(raw.floatTolerance) ||
    raw.floatTolerance <= 0 ||
    raw.floatTolerance > 100
  ) {
    return null;
  }
  if (
    typeof raw.freezeIntervalMs !== 'number' ||
    !Number.isInteger(raw.freezeIntervalMs) ||
    raw.freezeIntervalMs < 25 ||
    raw.freezeIntervalMs > 2000
  ) {
    return null;
  }
  return {
    aligned4ByteOnly: raw.aligned4ByteOnly,
    writableCommitOnly: raw.writableCommitOnly,
    floatTolerance: raw.floatTolerance,
    freezeIntervalMs: raw.freezeIntervalMs,
  };
}

function validateSafetyGuards(raw: unknown): SafetyGuardsSettings | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.antiCrashHeapGuard !== 'boolean') return null;
  if (
    typeof raw.maxHealthSanityFloat !== 'number' ||
    !Number.isFinite(raw.maxHealthSanityFloat) ||
    raw.maxHealthSanityFloat < 1000 ||
    raw.maxHealthSanityFloat > 1_000_000
  ) {
    return null;
  }
  if (raw.panicKey !== 'F12' && raw.panicKey !== 'END') return null;
  if (typeof raw.autoBackupBeforeLuaStage !== 'boolean') return null;
  return {
    antiCrashHeapGuard: raw.antiCrashHeapGuard,
    maxHealthSanityFloat: raw.maxHealthSanityFloat,
    panicKey: raw.panicKey,
    autoBackupBeforeLuaStage: raw.autoBackupBeforeLuaStage,
  };
}

export function validateAndLoadSettings(rawUnknown: unknown): {
  settings: CraftSettings;
  report: LoadReport;
} {
  if (!isRecord(rawUnknown)) {
    return {
      settings: DEFAULT_CRAFT_SETTINGS,
      report: {
        repairedSections: ['general_ui', 'lua_scripthook', 'ram_scanner', 'safety_guards'],
        schemaUpgraded: true,
      },
    };
  }

  const repaired: SettingsSectionName[] = [];
  const schemaUpgraded = rawUnknown.schemaVersion !== CRAFT_SETTINGS_SCHEMA_VERSION;

  const general = validateGeneralUi(rawUnknown.general_ui);
  if (!general) repaired.push('general_ui');

  const lua = validateLuaScriptHook(rawUnknown.lua_scripthook);
  if (!lua) repaired.push('lua_scripthook');

  const scanner = validateRamScanner(rawUnknown.ram_scanner);
  if (!scanner) repaired.push('ram_scanner');

  const safety = validateSafetyGuards(rawUnknown.safety_guards);
  if (!safety) repaired.push('safety_guards');

  return {
    settings: {
      schemaVersion: CRAFT_SETTINGS_SCHEMA_VERSION,
      general_ui: general ?? DEFAULT_CRAFT_SETTINGS.general_ui,
      lua_scripthook: lua ?? DEFAULT_CRAFT_SETTINGS.lua_scripthook,
      ram_scanner: scanner ?? DEFAULT_CRAFT_SETTINGS.ram_scanner,
      safety_guards: safety ?? DEFAULT_CRAFT_SETTINGS.safety_guards,
    },
    report: {
      repairedSections: repaired,
      schemaUpgraded,
    },
  };
}

export interface CraftRuntimeFlags {
  readonly portable: boolean;
  readonly chrome: ChromeMode;
  readonly autostart: boolean;
}

export function parseCraftRuntimeFlags(locationSearch: string): CraftRuntimeFlags {
  const params = new URLSearchParams(locationSearch);
  const portableParam = params.get('portable');
  const chromeParam = (params.get('chrome') ?? '').toLowerCase();
  const autostartParam = params.get('autostart');

  let chrome: ChromeMode = 'full';
  if (chromeParam === 'none') {
    chrome = 'none';
  } else if (chromeParam === 'notitlebar') {
    chrome = 'notitlebar';
  }

  return {
    portable: portableParam === '1' || portableParam === 'true',
    chrome,
    autostart: autostartParam === '1' || autostartParam === 'true',
  };
}
