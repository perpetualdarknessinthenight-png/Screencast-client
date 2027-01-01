export type DeviceProtocol = 'TCP_45454' | 'WEBSOCKET' | 'NSD_CAST' | 'WEBRTC';

export type ConnectionMode = 'transmit' | 'receiver';

export type VideoCodec = 'H264_LL' | 'H265_HEVC' | 'AV1' | 'MJPEG';

export type VideoResolution = '720p' | '1080p' | '1440p' | 'native';

export type TargetFps = 30 | 60 | 90 | 120;

export type QualityPresetId =
  | 'ultra_low_latency'
  | 'balanced_60'
  | 'cinema_4k'
  | 'battery_eco'
  | 'custom';

export interface VideoQualityConfig {
  preset: QualityPresetId;
  resolution: VideoResolution;
  fps: TargetFps;
  bitrateMbps: number;
  codec: VideoCodec;
  adaptiveBitrate: boolean;
  keyframeIntervalSec: number;
  hardwareDecoder: boolean;
}

export interface AudioSyncConfig {
  enabled: boolean;
  offsetMs: number;
  volume: number;
}

export interface RemoteControlConfig {
  trackpadSensitivity: number;
  hapticFeedback: boolean;
  showRemoteCursor: boolean;
  globalSystemControl: boolean;
  hyperIslandEnabled: boolean;
  capsulePreview: boolean;
}

export interface AndroidDevice {
  id: string;
  name: string;
  model: string;
  osLabel: string;
  ip: string;
  port: number;
  protocol: DeviceProtocol;
  channel: 'NSD' | 'AirPlay' | 'Cast OS' | 'TCP Direct';
  status: 'online' | 'streaming' | 'offline';
  latencyMs: number | null;
  batteryPct?: number;
  resolution?: string;
  favorite?: boolean;
  lastConnectedAt?: string;
  isVirtualLoopback?: boolean;
}

export type TouchAction = 'DOWN' | 'MOVE' | 'UP' | 'CANCEL' | 'RIGHT_CLICK' | 'SCROLL';

export type RemoteNavAction =
  | 'BACK'
  | 'HOME'
  | 'MENU'
  | 'RECENTS'
  | 'POWER'
  | 'VOL_UP'
  | 'VOL_DOWN'
  | 'WAKE';

export type DPadAction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'CENTER' | 'PLAY_PAUSE';

export type ControlPacket =
  | {
      type: 'TOUCH';
      action: TouchAction;
      x: number;
      y: number;
      dx?: number;
      dy?: number;
      pointerId?: number;
      timestamp: number;
    }
  | {
      type: 'KEY';
      key: string;
      modifiers?: string[];
      timestamp: number;
    }
  | {
      type: 'TEXT';
      text: string;
      timestamp: number;
    }
  | {
      type: 'NAV';
      action: RemoteNavAction;
      timestamp: number;
    }
  | {
      type: 'DPAD';
      action: DPadAction;
      timestamp: number;
    }
  | {
      type: 'QUALITY';
      video: VideoQualityConfig;
      audio: AudioSyncConfig;
      timestamp: number;
    }
  | {
      type: 'CLIPBOARD';
      content: string;
      timestamp: number;
    }
  | {
      type: 'PING';
      seq: number;
      sentAt: number;
    };

export function clampNormalized(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 10000) / 10000;
}

export function applyTrackpadDelta(
  current: { x: number; y: number },
  dx: number,
  dy: number,
  sensitivity: number,
  surfaceWidth = 320,
  surfaceHeight = 260
): { x: number; y: number } {
  const safeSens = Math.max(0.5, Math.min(2.5, Number.isFinite(sensitivity) ? sensitivity : 1.2));
  const safeW = Math.max(1, surfaceWidth);
  const safeH = Math.max(1, surfaceHeight);
  const nextX = clampNormalized(current.x + (dx * safeSens) / safeW);
  const nextY = clampNormalized(current.y + (dy * safeSens) / safeH);
  return { x: nextX, y: nextY };
}

export function validateDeviceAddress(
  ip: string,
  port: number
): { valid: boolean; error?: string } {
  const trimmed = ip.trim();
  if (!trimmed) {
    return { valid: false, error: 'Ingresa una dirección IP o nombre de host.' };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, error: 'El puerto debe estar entre 1 y 65535.' };
  }

  const ipv4Regex =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const numericDotted = /^[\d.]+$/;
  const hostnameRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9-]+)*$/;

  if (numericDotted.test(trimmed)) {
    if (ipv4Regex.test(trimmed)) {
      return { valid: true };
    }
    return { valid: false, error: 'Dirección IPv4 fuera de rango (ej. 192.168.1.140).' };
  }

  if (trimmed === 'localhost' || hostnameRegex.test(trimmed)) {
    return { valid: true };
  }

  return { valid: false, error: 'Formato de IP o host inválido (ej. 192.168.1.140).' };
}

export function getPresetConfig(preset: QualityPresetId): VideoQualityConfig {
  switch (preset) {
    case 'ultra_low_latency':
      return {
        preset: 'ultra_low_latency',
        resolution: '1080p',
        fps: 120,
        bitrateMbps: 18,
        codec: 'H264_LL',
        adaptiveBitrate: true,
        keyframeIntervalSec: 1,
        hardwareDecoder: true,
      };
    case 'cinema_4k':
      return {
        preset: 'cinema_4k',
        resolution: '1440p',
        fps: 60,
        bitrateMbps: 32,
        codec: 'H265_HEVC',
        adaptiveBitrate: false,
        keyframeIntervalSec: 2,
        hardwareDecoder: true,
      };
    case 'battery_eco':
      return {
        preset: 'battery_eco',
        resolution: '720p',
        fps: 30,
        bitrateMbps: 5,
        codec: 'H264_LL',
        adaptiveBitrate: true,
        keyframeIntervalSec: 3,
        hardwareDecoder: true,
      };
    case 'balanced_60':
    default:
      return {
        preset: 'balanced_60',
        resolution: '1080p',
        fps: 60,
        bitrateMbps: 10,
        codec: 'H264_LL',
        adaptiveBitrate: true,
        keyframeIntervalSec: 2,
        hardwareDecoder: true,
      };
  }
}

export function serializeKotlinPacket(packet: ControlPacket): string {
  return JSON.stringify(packet) + '\n';
}

export function parseKotlinPacket(raw: string): ControlPacket | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as ControlPacket;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildQrPairingPayload(
  host: string,
  port: number,
  token: string,
  wsUrl: string
): string {
  return JSON.stringify({
    app: 'ScreenCast',
    protocol: 'screencast-tcp-v1',
    host,
    port,
    wsUrl,
    token,
  });
}

export const DEFAULT_DEVICES: AndroidDevice[] = [
  {
    id: 'virtual-hyperos-lab',
    name: 'Xiaomi 14 Pro (Loopback Demo)',
    model: '23116PN5BC · HyperOS 4.0',
    osLabel: 'Android 16 · HyperIsland',
    ip: '127.0.0.1',
    port: 45454,
    protocol: 'WEBSOCKET',
    channel: 'NSD',
    status: 'online',
    latencyMs: 6,
    batteryPct: 84,
    resolution: '1440x3200',
    favorite: true,
    isVirtualLoopback: true,
  },
  {
    id: 'roku-premiere-170',
    name: 'Roku Premiere',
    model: 'Roku OS 13 · Cast Receptor',
    osLabel: 'AirPlay · Cast OS',
    ip: '192.168.1.170',
    port: 45454,
    protocol: 'NSD_CAST',
    channel: 'AirPlay',
    status: 'online',
    latencyMs: 14,
    resolution: '1920x1080',
    favorite: false,
  },
  {
    id: 'tcl-roku-tv-115',
    name: '49in TCL Roku TV Alexandra',
    model: 'TCL 49S405 · Smart TV',
    osLabel: 'AirPlay · Receptor TV',
    ip: '192.168.1.115',
    port: 45454,
    protocol: 'NSD_CAST',
    channel: 'AirPlay',
    status: 'online',
    latencyMs: 18,
    resolution: '3840x2160',
    favorite: true,
  },
  {
    id: 'pixel-studio-tablet',
    name: 'Pixel Tablet Studio',
    model: 'Android 15 · TCP Host',
    osLabel: 'TCP 45454 · NSD',
    ip: '192.168.1.142',
    port: 45454,
    protocol: 'TCP_45454',
    channel: 'TCP Direct',
    status: 'offline',
    latencyMs: null,
    batteryPct: 62,
    resolution: '2560x1600',
    favorite: false,
  },
];
