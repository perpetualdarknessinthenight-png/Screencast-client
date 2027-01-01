import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTrackpadDelta,
  buildQrPairingPayload,
  clampNormalized,
  getPresetConfig,
  parseKotlinPacket,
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

test('buildQrPairingPayload encodes pairing metadata', () => {
  const payload = JSON.parse(
    buildQrPairingPayload('192.168.1.50', 45454, 'tok-99', 'ws://192.168.1.50:3000/ws')
  );
  assert.equal(payload.app, 'ScreenCast');
  assert.equal(payload.port, 45454);
  assert.equal(payload.token, 'tok-99');
});
