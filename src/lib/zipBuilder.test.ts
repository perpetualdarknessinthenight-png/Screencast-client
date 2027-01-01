import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipArchive, crc32 } from './zipBuilder';

test('crc32 computes standard IEEE 802.3 checksum', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('buildZipArchive generates valid ZIP headers and EOCD record', () => {
  const zip = buildZipArchive([
    { path: 'sdk/README.txt', content: 'StreamSync Android SDK' },
    { path: 'sdk/Test.kt', content: 'package com.aistudio.screencast\n' },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // First 4 bytes must be Local File Header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // Last 22 bytes must start with EOCD signature PK\x05\x06
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  // Entry count in EOCD = 2
  assert.equal(view.getUint16(zip.length - 12, true), 2);
});
