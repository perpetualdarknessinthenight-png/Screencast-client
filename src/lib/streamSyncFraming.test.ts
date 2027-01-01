import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STREAMSYNC_FRAME_AUDIO_PCM,
  STREAMSYNC_FRAME_FILE,
  STREAMSYNC_FRAME_VIDEO_JPEG,
  StreamSyncStreamDemuxer,
  encodeStreamSyncBinaryFrame,
  parseStreamSyncFilePayload,
} from './streamSyncFraming';

test('StreamSyncStreamDemuxer separates interleaved JSON lines and split binary frames', () => {
  const demuxer = new StreamSyncStreamDemuxer();
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const videoFrame = encodeStreamSyncBinaryFrame(STREAMSYNC_FRAME_VIDEO_JPEG, jpegBytes);
  const audioFrame = encodeStreamSyncBinaryFrame(
    STREAMSYNC_FRAME_AUDIO_PCM,
    Buffer.from([1, 2, 3, 4])
  );
  const jsonLine = Buffer.from('{"type":"PING","ts":12345}\n', 'utf8');

  const combined = Buffer.concat([jsonLine, videoFrame, audioFrame, Buffer.from('{"type":"NAV","action":"HOME"}\n')]);

  // Feed in tiny arbitrary chunks to verify reassembly across TCP boundaries
  const collected = [
    ...demuxer.push(combined.subarray(0, 10)),
    ...demuxer.push(combined.subarray(10, 31)),
    ...demuxer.push(combined.subarray(31)),
  ];

  assert.equal(collected.length, 4);
  assert.deepEqual(collected[0], { kind: 'line', text: '{"type":"PING","ts":12345}' });
  assert.equal(collected[1].kind, 'binary');
  if (collected[1].kind === 'binary') {
    assert.equal(collected[1].dataType, STREAMSYNC_FRAME_VIDEO_JPEG);
    assert.deepEqual(collected[1].payload, jpegBytes);
  }
  assert.equal(collected[2].kind, 'binary');
  if (collected[2].kind === 'binary') {
    assert.equal(collected[2].dataType, STREAMSYNC_FRAME_AUDIO_PCM);
    assert.deepEqual(collected[2].payload, Buffer.from([1, 2, 3, 4]));
  }
  assert.deepEqual(collected[3], { kind: 'line', text: '{"type":"NAV","action":"HOME"}' });
});

test('parseStreamSyncFilePayload extracts sanitized filename and raw bytes', () => {
  const name = Buffer.from('demo/../../foto:1.jpg', 'utf8');
  const data = Buffer.from('hello-file-bytes', 'utf8');
  const payload = Buffer.allocUnsafe(4 + name.length + data.length);
  payload.writeUInt32BE(name.length, 0);
  name.copy(payload, 4);
  data.copy(payload, 4 + name.length);

  const frame = encodeStreamSyncBinaryFrame(STREAMSYNC_FRAME_FILE, payload);
  const demuxer = new StreamSyncStreamDemuxer();
  const parsed = demuxer.push(frame);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kind, 'binary');
  if (parsed[0].kind === 'binary') {
    const file = parseStreamSyncFilePayload(parsed[0].payload);
    assert.ok(file);
    assert.equal(file.fileName.includes('/'), false);
    assert.equal(file.fileName.includes(':'), false);
    assert.deepEqual(file.data, data);
  }
});
