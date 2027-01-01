import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTrackpadDelta,
  buildJsonQrPairingPayload,
  buildQrPairingPayload,
  clampNormalized,
  getPresetConfig,
  parseIncomingHostMessage,
  parseKotlinPacket,
  parseQrPairingPayload,
  serializeKotlinPacket,
  validateDeviceAddress,
} from './protocol';

test('clampNormalized constrains values to [0, 1]', () => {
  assert.equal(clampNormalized(-0.4), 0);
  assert.equal(clampNormalized(1.8), 1);
  assert.equal(clampNormalized(0.512345), 0.5123);
  assert.equal(clampNormalized(Number.NaN), 0.5);
});

test('applyTrackpadDelta scales movement by sensitivity and clamps', () => {
  const next = applyTrackpadDelta({ x: 0.5, y: 0.5 }, 32, -26, 1.5, 320, 260);
  assert.equal(next.x, 0.65);
  assert.equal(next.y, 0.35);

  const edge = applyTrackpadDelta({ x: 0.95, y: 0.05 }, 100, -100, 2.0, 320, 260);
  assert.equal(edge.x, 1);
  assert.equal(edge.y, 0);
});

test('validateDeviceAddress accepts valid LAN IPs and rejects invalid addresses', () => {
  assert.deepEqual(validateDeviceAddress('192.168.1.170', 45454), { valid: true });
  assert.deepEqual(validateDeviceAddress('android-phone.local', 45454), { valid: true });
  assert.equal(validateDeviceAddress('', 45454).valid, false);
  assert.equal(validateDeviceAddress('999.999.1.1', 45454).valid, false);
  assert.equal(validateDeviceAddress('192.168.1.10', 70000).valid, false);
});

test('getPresetConfig returns expected video specs', () => {
  const balanced = getPresetConfig('balanced_60');
  assert.equal(balanced.fps, 60);
  assert.equal(balanced.bitrateMbps, 10);

  const ultra = getPresetConfig('ultra_low_latency');
  assert.equal(ultra.fps, 120);
  assert.equal(ultra.codec, 'H264_LL');
});

test('serializeKotlinPacket and parseKotlinPacket round-trip cleanly', () => {
  const serialized = serializeKotlinPacket({
    type: 'TOUCH',
    action: 'DOWN',
    x: 0.42,
    y: 0.78,
    timestamp: 123456,
  });
  assert.equal(serialized.endsWith('\n'), true);
  const parsed = parseKotlinPacket(serialized);
  assert.deepEqual(parsed, {
    type: 'TOUCH',
    action: 'DOWN',
    x: 0.42,
    y: 0.78,
    timestamp: 123456,
  });
  assert.equal(parseKotlinPacket('{bad json'), null);
});

test('buildQrPairingPayload generates StreamSync-compatible payload and parseQrPairingPayload decodes all variants', () => {
  const streamSyncStr = buildQrPairingPayload('192.168.1.188', 45454, 'Mi-PC-Studio');
  assert.equal(streamSyncStr, 'StreamSync:Mi-PC-Studio:192.168.1.188:45454');

  const decodedMobile = parseQrPairingPayload('StreamSync:StreamSync-25100RA69G:192.168.1.95:45454');
  assert.deepEqual(decodedMobile, {
    name: 'StreamSync-25100RA69G',
    ip: '192.168.1.95',
    port: 45454,
    protocol: 'TCP_45454',
    format: 'streamsync',
    raw: 'StreamSync:StreamSync-25100RA69G:192.168.1.95:45454',
  });

  const decodedUri = parseQrPairingPayload('streamsync://PixelPhone@192.168.1.77:45454');
  assert.equal(decodedUri?.ip, '192.168.1.77');
  assert.equal(decodedUri?.name, 'PixelPhone');

  const jsonPayload = buildJsonQrPairingPayload('192.168.1.50', 45454, 'Studio', 'ws://192.168.1.50:3000/ws');
  const decodedJson = parseQrPairingPayload(jsonPayload);
  assert.equal(decodedJson?.ip, '192.168.1.50');
  assert.equal(decodedJson?.name, 'Studio');

  assert.equal(parseQrPairingPayload('not-valid-:::99999'), null);
});

test('parseIncomingHostMessage handles StreamSync JSON and plain-text lines', () => {
  const navJson = parseIncomingHostMessage('{"type":"NAV","action":"MENU","timestamp":1}');
  assert.equal(navJson.kind, 'PACKET');
  assert.equal(navJson.summary, 'NAV MENU');

  const dpadText = parseIncomingHostMessage('TX NAV DPAD_DOWN');
  assert.equal(dpadText.kind, 'TEXT_CMD');
  assert.equal(dpadText.packet?.type, 'DPAD');

  const scrollText = parseIncomingHostMessage('TX SCROLL ↑ 92');
  assert.equal(scrollText.packet?.type, 'TOUCH');

  const hello = parseIncomingHostMessage('HELLO StreamSync-25100RA69G');
  assert.equal(hello.kind, 'HELLO');
  assert.equal(hello.name, 'StreamSync-25100RA69G');
});
