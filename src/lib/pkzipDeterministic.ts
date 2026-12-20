/**
 * Pure, no I/O — Deterministic PKZIP writer (`STORE` method `0`, UTF-8 flag `0x0800`, IEEE 802.3 CRC-32).
 * Zero `node:*` imports, zero `Buffer`, zero nondeterministic wall-clock timestamps.
 */

import { craftSafeRelativePath } from './craftNaming';

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Ieee(bytes: Uint8Array): number {
  let crc = 0xffffffff >>> 0;
  for (let i = 0; i < bytes.byteLength; i++) {
    const idx = (crc ^ bytes[i]) & 0xff;
    crc = (CRC32_TABLE[idx] ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface PkzipInputEntry {
  readonly path: string;
  readonly data: Uint8Array;
}

// Fixed DOS epoch 1980-01-01 00:00:00 so identical inputs produce bit-identical `.zip` archives
const DETERMINISTIC_DOS_TIME = 0x0000;
const DETERMINISTIC_DOS_DATE = 0x0021;
const UTF8_LANGUAGE_FLAG = 0x0800;
const STORE_METHOD = 0;

export function buildDeterministicPkzipBytes(entries: readonly PkzipInputEntry[]): Uint8Array {
  const encoder = new TextEncoder();

  const normalized = entries
    .map((entry) => {
      const safePath = craftSafeRelativePath(entry.path);
      const nameBytes = encoder.encode(safePath);
      const crc = crc32Ieee(entry.data);
      return {
        safePath,
        nameBytes,
        data: entry.data,
        crc,
      };
    })
    .sort((a, b) => (a.safePath < b.safePath ? -1 : a.safePath > b.safePath ? 1 : 0));

  let localTotalBytes = 0;
  let centralTotalBytes = 0;
  for (const item of normalized) {
    localTotalBytes += 30 + item.nameBytes.byteLength + item.data.byteLength;
    centralTotalBytes += 46 + item.nameBytes.byteLength;
  }
  const eocdBytes = 22;
  const output = new Uint8Array(localTotalBytes + centralTotalBytes + eocdBytes);
  const view = new DataView(output.buffer);

  const localOffsets: number[] = [];
  let cursor = 0;

  // 1. Local File Headers + Stored Payloads
  for (const item of normalized) {
    localOffsets.push(cursor);
    view.setUint32(cursor, 0x04034b50, true); // Local file header signature
    view.setUint16(cursor + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(cursor + 6, UTF8_LANGUAGE_FLAG, true);
    view.setUint16(cursor + 8, STORE_METHOD, true);
    view.setUint16(cursor + 10, DETERMINISTIC_DOS_TIME, true);
    view.setUint16(cursor + 12, DETERMINISTIC_DOS_DATE, true);
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.data.byteLength, true);
    view.setUint32(cursor + 22, item.data.byteLength, true);
    view.setUint16(cursor + 26, item.nameBytes.byteLength, true);
    view.setUint16(cursor + 28, 0, true); // Extra field length
    cursor += 30;

    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.byteLength;

    output.set(item.data, cursor);
    cursor += item.data.byteLength;
  }

  const centralDirStart = cursor;

  // 2. Central Directory Headers
  for (let i = 0; i < normalized.length; i++) {
    const item = normalized[i];
    view.setUint32(cursor, 0x02014b50, true); // Central directory file header signature
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed
    view.setUint16(cursor + 8, UTF8_LANGUAGE_FLAG, true);
    view.setUint16(cursor + 10, STORE_METHOD, true);
    view.setUint16(cursor + 12, DETERMINISTIC_DOS_TIME, true);
    view.setUint16(cursor + 14, DETERMINISTIC_DOS_DATE, true);
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.data.byteLength, true);
    view.setUint32(cursor + 24, item.data.byteLength, true);
    view.setUint16(cursor + 28, item.nameBytes.byteLength, true);
    view.setUint16(cursor + 30, 0, true); // Extra length
    view.setUint16(cursor + 32, 0, true); // Comment length
    view.setUint16(cursor + 34, 0, true); // Disk number start
    view.setUint16(cursor + 36, 0, true); // Internal attrs
    view.setUint32(cursor + 38, 0, true); // External attrs
    view.setUint32(cursor + 42, localOffsets[i], true);
    cursor += 46;

    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.byteLength;
  }

  const centralDirSize = cursor - centralDirStart;

  // 3. End of Central Directory Record (EOCD)
  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, normalized.length, true);
  view.setUint16(cursor + 10, normalized.length, true);
  view.setUint32(cursor + 12, centralDirSize, true);
  view.setUint32(cursor + 16, centralDirStart, true);
  view.setUint16(cursor + 20, 0, true);

  return output;
}
