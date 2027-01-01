import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRtpEncodingSpec,
  computeReconnectDelayMs,
  isWebRtcSignalMessage,
  mapCodecToMimeType,
} from './webrtc';

test('computeReconnectDelayMs grows exponentially and caps at maxMs', () => {
  assert.equal(computeReconnectDelayMs(0, 750, 12000), 750);
  assert.equal(computeReconnectDelayMs(1, 750, 12000), 1500);
  assert.equal(computeReconnectDelayMs(2, 750, 12000), 3000);
  assert.equal(computeReconnectDelayMs(6, 750, 12000), 12000);
});

test('mapCodecToMimeType maps ScreenCast codecs to RTP mime types', () => {
  assert.equal(mapCodecToMimeType('H264_LL'), 'video/H264');
  assert.equal(mapCodecToMimeType('H265_HEVC'), 'video/H265');
  assert.equal(mapCodecToMimeType('AV1'), 'video/AV1');
});

test('buildRtpEncodingSpec computes bitrate bps, fps, and downscale factor', () => {
  const hd = buildRtpEncodingSpec({
    resolution: '720p',
    fps: 60,
    bitrateMbps: 8,
    codec: 'H264_LL',
  });
  assert.equal(hd.maxBitrateBps, 8_000_000);
  assert.equal(hd.maxFramerate, 60);
  assert.equal(hd.scaleResolutionDownBy, 2.0);
  assert.equal(hd.preferredMimeType, 'video/H264');
});

test('isWebRtcSignalMessage validates signaling union types', () => {
  assert.equal(
    isWebRtcSignalMessage({ type: 'WEBRTC_OFFER', sessionId: 's1', sdp: 'v=0' }),
    true
  );
  assert.equal(isWebRtcSignalMessage({ type: 'PING' }), false);
  assert.equal(isWebRtcSignalMessage(null), false);
});
