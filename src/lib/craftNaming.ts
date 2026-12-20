/**
 * Pure, no I/O — Mirrors `storytold/craft-libs` `craft-docpath`:
 * - `names::safe_file_name` (`craftSafeFileName`)
 * - `links::FINGERPRINT_SPEC` (`1 MiB` head+tail fingerprint, `folderMatches`, `deriveBaseDir`)
 */

export const MAX_NAME_BYTES = 200;

const BIDI_AND_CTRL_REGEX =
  /[\u0000-\u001F\u007F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const FORBIDDEN_FS_CHARS_REGEX = /[\/\\:*?"<>|]/g;
const WINDOWS_RESERVED_STEM_REGEX = /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])$/i;

function truncateUtf8Bytes(input: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(input).byteLength <= maxBytes) {
    return input;
  }
  let acc = '';
  let used = 0;
  for (const codePoint of input) {
    const byteLen = encoder.encode(codePoint).byteLength;
    if (used + byteLen > maxBytes) {
      break;
    }
    acc += codePoint;
    used += byteLen;
  }
  return acc;
}

export function craftSafeFileName(raw: string, fallback = 'untitled'): string {
  const stripped = raw
    .replace(BIDI_AND_CTRL_REGEX, '')
    .replace(FORBIDDEN_FS_CHARS_REGEX, '_')
    .trim()
    .replace(/\.+$/g, '')
    .trim();

  const baseCandidate = stripped.length > 0 && stripped !== '.' && stripped !== '..' ? stripped : fallback;

  const lastDot = baseCandidate.lastIndexOf('.');
  let stem = lastDot > 0 ? baseCandidate.slice(0, lastDot) : baseCandidate;
  const ext = lastDot > 0 ? baseCandidate.slice(lastDot) : '';

  if (WINDOWS_RESERVED_STEM_REGEX.test(stem)) {
    stem = `_${stem}`;
  }

  const encoder = new TextEncoder();
  const safeExt = truncateUtf8Bytes(ext, 48);
  const extBytes = encoder.encode(safeExt).byteLength;
  const stemBudget = Math.max(1, MAX_NAME_BYTES - extBytes);
  const safeStem = truncateUtf8Bytes(stem, stemBudget);

  const combined = `${safeStem}${safeExt}`.replace(/\.+$/g, '');
  return combined.length > 0 ? combined : fallback;
}

export function craftSafeRelativePath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/');
  const parts = normalized
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  if (parts.length === 0) {
    return 'untitled';
  }
  return parts.map((segment) => craftSafeFileName(segment)).join('/');
}

export interface FingerprintSpec {
  readonly headBytes: number;
  readonly tailBytes: number;
  readonly version: string;
}

export const FINGERPRINT_SPEC: FingerprintSpec = {
  headBytes: 1_048_576, // 1 MiB head slice
  tailBytes: 1_048_576, // 1 MiB tail slice
  version: 'craft-fp-1m-v1',
};

/**
 * Pure deterministic 64-bit Dual-Lane FNV-1a digest over `1 MiB` head + `1 MiB` tail + byte length.
 * Avoids hashing multi-GB game archives repeatedly while guaranteeing deterministic verification.
 */
export function computeHeadTailFingerprint(data: Uint8Array, totalLogicalSize?: number): string {
  const logicalLen = totalLogicalSize ?? data.byteLength;
  const headEnd = Math.min(data.byteLength, FINGERPRINT_SPEC.headBytes);
  const headSlice = data.subarray(0, headEnd);

  const tailStart =
    data.byteLength > FINGERPRINT_SPEC.headBytes
      ? Math.max(headEnd, data.byteLength - FINGERPRINT_SPEC.tailBytes)
      : headEnd;
  const tailSlice = data.subarray(tailStart, data.byteLength);

  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x84222325 >>> 0;

  const mixByte = (byte: number): void => {
    h1 ^= byte;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (byte + 0x9e) & 0xff;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  };

  for (let i = 0; i < headSlice.byteLength; i++) {
    mixByte(headSlice[i]);
  }
  for (let i = 0; i < tailSlice.byteLength; i++) {
    mixByte(tailSlice[i]);
  }

  let sizeRem = logicalLen;
  for (let i = 0; i < 8; i++) {
    mixByte(sizeRem & 0xff);
    sizeRem = Math.floor(sizeRem / 256);
  }

  const hex1 = h1.toString(16).padStart(8, '0');
  const hex2 = h2.toString(16).padStart(8, '0');
  return `${FINGERPRINT_SPEC.version}:${logicalLen}:${hex1}${hex2}`;
}

export function folderMatches(
  existingRelativeEntries: readonly string[],
  requiredMarkers: readonly string[]
): boolean {
  if (requiredMarkers.length === 0) {
    return existingRelativeEntries.length > 0;
  }
  const normalizedSet = new Set(
    existingRelativeEntries.map((item) => item.replace(/\\/g, '/').toLowerCase())
  );
  return requiredMarkers.every((marker) =>
    normalizedSet.has(marker.replace(/\\/g, '/').toLowerCase())
  );
}

/**
 * Mirrors `derive_base_dir`: relinks user-selected Mafia II DE paths (whether pointing at
 * `Mafia II Definitive Edition.exe`, `pc/scripts`, or root install folder) cleanly to `.../pc`.
 */
export function deriveBaseDir(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/[\\/]+$/g, '');
  if (!trimmed) {
    return 'Mafia II Definitive Edition/pc';
  }
  const sep = trimmed.includes('\\') ? '\\' : '/';
  const parts = trimmed.split(/[\\/]+/);
  const last = parts[parts.length - 1]?.toLowerCase() ?? '';

  if (last.endsWith('.exe')) {
    parts.pop();
    return parts.join(sep);
  }
  if (last === 'scripts') {
    parts.pop();
    return parts.join(sep);
  }
  if (last === 'pc') {
    return parts.join(sep);
  }
  return `${parts.join(sep)}${sep}pc`;
}
