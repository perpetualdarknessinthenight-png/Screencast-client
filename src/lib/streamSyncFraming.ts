/**
 * Wire-level binary/text demuxer & encoder for the official Android StreamSync APK
 * (https://github.com/perpetualdarknessinthenight-png/screencast-apk).
 *
 * Frame layout on TCP 45454:
 *   - Binary frames: [4-byte UInt32BE type][4-byte UInt32BE length][payload bytes]
 *       type = 1 -> PCM 16-bit 44.1kHz mono audio chunk
 *       type = 2 -> JPEG screen capture frame (ScreenStreamer.kt)
 *       type = 3 -> File transfer ([4-byte nameLen][utf8 name][file bytes])
 *   - Text frames: UTF-8 JSON commands delimited by '\n' (RemoteControlTransport.kt)
 */

export const STREAMSYNC_FRAME_AUDIO_PCM = 1;
export const STREAMSYNC_FRAME_VIDEO_JPEG = 2;
export const STREAMSYNC_FRAME_FILE = 3;
export const STREAMSYNC_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;

export type StreamSyncBinaryFrame =
  | { kind: 'binary'; dataType: 1 | 2 | 3; payload: Buffer }
  | { kind: 'line'; text: string };

export interface ParsedFilePayload {
  fileName: string;
  data: Buffer;
}

export function encodeStreamSyncBinaryFrame(
  dataType: 1 | 2 | 3,
  payload: Uint8Array
): Buffer {
  const frame = Buffer.allocUnsafe(8 + payload.byteLength);
  frame.writeUInt32BE(dataType, 0);
  frame.writeUInt32BE(payload.byteLength, 4);
  Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength).copy(frame, 8);
  return frame;
}

export function parseStreamSyncFilePayload(payload: Buffer): ParsedFilePayload | null {
  if (payload.length < 4) return null;
  const nameLen = payload.readUInt32BE(0);
  if (nameLen <= 0 || nameLen > 512 || 4 + nameLen > payload.length) return null;
  const rawName = payload.subarray(4, 4 + nameLen).toString('utf8');
  const safeName = rawName.replace(/[\\/:"*?<>|\u0000-\u001f]+/g, '_').trim() || 'StreamSync_File.bin';
  return {
    fileName: safeName,
    data: payload.subarray(4 + nameLen),
  };
}

/**
 * Stateful TCP stream demuxer that safely separates interleaved binary frames
 * (JPEG video, PCM audio, file transfers) from newline-delimited JSON lines.
 */
export class StreamSyncStreamDemuxer {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): StreamSyncBinaryFrame[] {
    if (chunk.length === 0) return [];
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);

    const out: StreamSyncBinaryFrame[] = [];

    while (this.buffer.length > 0) {
      // Binary frame detection: first 3 bytes are 0x00, 4th byte is 1, 2, or 3
      const looksBinaryHeader =
        this.buffer[0] === 0 &&
        this.buffer[1] === 0 &&
        this.buffer[2] === 0 &&
        (this.buffer[3] === STREAMSYNC_FRAME_AUDIO_PCM ||
          this.buffer[3] === STREAMSYNC_FRAME_VIDEO_JPEG ||
          this.buffer[3] === STREAMSYNC_FRAME_FILE);

      if (looksBinaryHeader) {
        if (this.buffer.length < 8) break;
        const dataType = this.buffer[3] as 1 | 2 | 3;
        const dataLen = this.buffer.readUInt32BE(4);
        if (dataLen <= 0 || dataLen > STREAMSYNC_MAX_PAYLOAD_BYTES) {
          // Invalid length: advance by 1 byte to re-sync cleanly
          this.buffer = this.buffer.subarray(1);
          continue;
        }
        const totalSize = 8 + dataLen;
        if (this.buffer.length < totalSize) break;
        const payload = Buffer.from(this.buffer.subarray(8, totalSize));
        this.buffer = this.buffer.subarray(totalSize);
        out.push({ kind: 'binary', dataType, payload });
        continue;
      }

      // Text line handling (UTF-8 JSON delimited by '\n')
      const nlIdx = this.buffer.indexOf(0x0a); // '\n'
      if (nlIdx !== -1) {
        const line = this.buffer.subarray(0, nlIdx).toString('utf8').trim();
        this.buffer = this.buffer.subarray(nlIdx + 1);
        if (line.length > 0) {
          out.push({ kind: 'line', text: line });
        }
        continue;
      }

      // Prevent unbounded memory growth if a peer sends garbage without '\n'
      if (this.buffer.length > 64 * 1024) {
        this.buffer = Buffer.alloc(0);
      }
      break;
    }

    return out;
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }
}
