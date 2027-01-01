import { TargetFps, VideoCodec, VideoResolution } from './protocol';

export type WebRtcSignalMessage =
  | {
      type: 'WEBRTC_OFFER';
      sessionId: string;
      sdp: string;
      codec: VideoCodec;
      resolution: VideoResolution;
    }
  | {
      type: 'WEBRTC_ANSWER';
      sessionId: string;
      sdp: string;
    }
  | {
      type: 'WEBRTC_ICE';
      sessionId: string;
      candidate: string;
      sdpMid: string | null;
      sdpMLineIndex: number | null;
    }
  | {
      type: 'WEBRTC_RECONFIG';
      sessionId: string;
      resolution: VideoResolution;
      codec: VideoCodec;
      fps: TargetFps;
      bitrateMbps: number;
    };

export interface RtpEncodingSpec {
  maxBitrateBps: number;
  maxFramerate: number;
  scaleResolutionDownBy: number;
  preferredMimeType: string;
}

export function computeReconnectDelayMs(
  attempt: number,
  baseMs = 750,
  maxMs = 12000
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const delay = baseMs * Math.pow(2, safeAttempt);
  return Math.min(maxMs, Math.round(delay));
}

export function mapCodecToMimeType(codec: VideoCodec): string {
  switch (codec) {
    case 'H265_HEVC':
      return 'video/H265';
    case 'AV1':
      return 'video/AV1';
    case 'MJPEG':
      return 'video/VP8';
    case 'H264_LL':
    default:
      return 'video/H264';
  }
}

export function buildRtpEncodingSpec(params: {
  resolution: VideoResolution;
  fps: TargetFps;
  bitrateMbps: number;
  codec: VideoCodec;
}): RtpEncodingSpec {
  const clampedMbps = Math.max(1, Math.min(50, params.bitrateMbps));
  const scaleResolutionDownBy =
    params.resolution === '720p' ? 2.0 : params.resolution === '1080p' ? 1.0 : 1.0;

  return {
    maxBitrateBps: Math.round(clampedMbps * 1_000_000),
    maxFramerate: params.fps,
    scaleResolutionDownBy,
    preferredMimeType: mapCodecToMimeType(params.codec),
  };
}

export function isWebRtcSignalMessage(raw: unknown): raw is WebRtcSignalMessage {
  if (!raw || typeof raw !== 'object') return false;
  const type = (raw as { type?: unknown }).type;
  return (
    type === 'WEBRTC_OFFER' ||
    type === 'WEBRTC_ANSWER' ||
    type === 'WEBRTC_ICE' ||
    type === 'WEBRTC_RECONFIG'
  );
}
