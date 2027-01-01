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

export type TouchAction =
  | 'DOWN'
  | 'MOVE'
  | 'UP'
  | 'CANCEL'
  | 'RIGHT_CLICK'
  | 'SCROLL'
  | 'TAP'
  | 'DOUBLE_TAP'
  | 'SWIPE';

export type MediaControlAction = 'VOL_UP' | 'VOL_DOWN' | 'MUTE' | 'PLAY_PAUSE' | 'NEXT' | 'PREV';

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
      type: 'MEDIA';
      action: MediaControlAction;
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

export interface ParsedQrPairing {
  name: string;
  ip: string;
  port: number;
  protocol: DeviceProtocol;
  format: 'streamsync' | 'json' | 'address';
  raw: string;
}

export interface ParsedHostMessage {
  kind: 'HELLO' | 'PACKET' | 'TEXT_CMD';
  name?: string;
  summary: string;
  packet?: ControlPacket;
}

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

/**
 * Generates QR pairing payload compatible with the Android StreamSync / ScreenCast app:
 * Format: StreamSync:<DeviceName>:<IP>:<Port>
 * Example: StreamSync:ScreenCast-Studio-PC:192.168.1.188:45454
 */
export function buildQrPairingPayload(
  host: string,
  port: number,
  deviceName = 'ScreenCast-Studio-PC',
  _wsUrl?: string
): string {
  const cleanHost = host.trim() || '127.0.0.1';
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 45454;
  const cleanName = deviceName.trim().replace(/[:\r\n]+/g, '-') || 'ScreenCast-Studio-PC';
  return `StreamSync:${cleanName}:${cleanHost}:${safePort}`;
}

export function buildJsonQrPairingPayload(
  host: string,
  port: number,
  deviceName: string,
  wsUrl: string
): string {
  return JSON.stringify({
    app: 'StreamSync',
    protocol: 'streamsync-tcp-v1',
    name: deviceName,
    host,
    port,
    wsUrl,
  });
}

/**
 * Parses QR payloads scanned from the Android StreamSync app or pasted manually:
 * - StreamSync:StreamSync-25100RA69G:192.168.1.95:45454
 * - streamsync://StreamSync-25100RA69G@192.168.1.95:45454
 * - JSON { host/ip, port, name/app }
 * - 192.168.1.95:45454
 */
export function parseQrPairingPayload(raw: string): ParsedQrPairing | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Native StreamSync format: StreamSync:<Name>:<IP>:<Port>
  if (/^streamsync:/i.test(trimmed) && !trimmed.toLowerCase().startsWith('streamsync://')) {
    const parts = trimmed.split(':');
    if (parts.length >= 4) {
      const port = Number(parts[parts.length - 1]);
      const ip = parts[parts.length - 2]?.trim() ?? '';
      const name = parts.slice(1, -2).join(':').trim() || `StreamSync-${ip}`;
      const addr = validateDeviceAddress(ip, port);
      if (addr.valid) {
        return {
          name,
          ip,
          port,
          protocol: 'TCP_45454',
          format: 'streamsync',
          raw: trimmed,
        };
      }
    }
  }

  // 2. URI format: streamsync://name@ip:port or streamsync://ip:port
  if (trimmed.toLowerCase().startsWith('streamsync://')) {
    try {
      const parsed = new URL(trimmed);
      const ip = parsed.hostname;
      const port = Number(parsed.port || 45454);
      const name = decodeURIComponent(parsed.username || '') || `StreamSync-${ip}`;
      const addr = validateDeviceAddress(ip, port);
      if (addr.valid) {
        return {
          name,
          ip,
          port,
          protocol: 'TCP_45454',
          format: 'streamsync',
          raw: trimmed,
        };
      }
    } catch {
      return null;
    }
  }

  // 3. JSON payload
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const ip = String(obj.host ?? obj.ip ?? '').trim();
      const port = Number(obj.port ?? 45454);
      const name = String(obj.name ?? obj.deviceName ?? obj.app ?? `Dispositivo ${ip}`).trim();
      const addr = validateDeviceAddress(ip, port);
      if (addr.valid) {
        return {
          name,
          ip,
          port,
          protocol: obj.wsUrl ? 'WEBSOCKET' : 'TCP_45454',
          format: 'json',
          raw: trimmed,
        };
      }
    } catch {
      return null;
    }
  }

  // 4. Bare ip:port or ip
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx > 0) {
    const ip = trimmed.slice(0, colonIdx).trim();
    const port = Number(trimmed.slice(colonIdx + 1).trim());
    const addr = validateDeviceAddress(ip, port);
    if (addr.valid) {
      return {
        name: `Android ${ip}`,
        ip,
        port,
        protocol: 'TCP_45454',
        format: 'address',
        raw: trimmed,
      };
    }
  } else {
    const addr = validateDeviceAddress(trimmed, 45454);
    if (addr.valid) {
      return {
        name: `Android ${trimmed}`,
        ip: trimmed,
        port: 45454,
        protocol: 'TCP_45454',
        format: 'address',
        raw: trimmed,
      };
    }
  }

  return null;
}

/**
 * Translates an internal ControlPacket into the exact newline-delimited JSON
 * command(s) expected by the official Android screencast-apk `RemoteCommand.fromJson()`.
 * Reference: https://github.com/perpetualdarknessinthenight-png/screencast-apk
 */
export function toStreamSyncWireJson(packet: ControlPacket): string[] {
  switch (packet.type) {
    case 'TOUCH': {
      const nx = clampNormalized(packet.x);
      const ny = clampNormalized(packet.y);
      if (packet.action === 'MOVE') {
        return [
          JSON.stringify({
            type: 'TOUCH_MOVE',
            dx: packet.dx ?? 0,
            dy: packet.dy ?? 0,
            nx,
            ny,
          }) + '\n',
        ];
      }
      if (packet.action === 'TAP') {
        return [JSON.stringify({ type: 'TAP', nx, ny }) + '\n'];
      }
      if (packet.action === 'DOUBLE_TAP') {
        return [JSON.stringify({ type: 'DOUBLE_TAP', nx, ny }) + '\n'];
      }
      if (packet.action === 'RIGHT_CLICK') {
        return [JSON.stringify({ type: 'RIGHT_CLICK', nx, ny }) + '\n'];
      }
      if (packet.action === 'SCROLL') {
        const clampedDy = Math.max(-500, Math.min(500, Math.round(packet.dy ?? 0)));
        return [JSON.stringify({ type: 'SCROLL', dy: clampedDy }) + '\n'];
      }
      // DOWN / UP are handled by the UI/viewport emitting a single TAP on click
      // (prevents duplicate taps on Android).
      return [];
    }
    case 'NAV': {
      if (packet.action === 'VOL_UP' || packet.action === 'VOL_DOWN') {
        return [JSON.stringify({ type: 'MEDIA', action: packet.action }) + '\n'];
      }
      if (packet.action === 'RECENTS' || packet.action === 'MENU') {
        return [JSON.stringify({ type: 'NAV', action: 'MENU' }) + '\n'];
      }
      if (packet.action === 'BACK' || packet.action === 'HOME') {
        return [JSON.stringify({ type: 'NAV', action: packet.action }) + '\n'];
      }
      return [JSON.stringify({ type: 'NAV', action: packet.action }) + '\n'];
    }
    case 'DPAD': {
      if (packet.action === 'PLAY_PAUSE') {
        return [JSON.stringify({ type: 'MEDIA', action: 'PLAY_PAUSE' }) + '\n'];
      }
      const mappedAction =
        packet.action === 'CENTER' ? 'DPAD_OK' : `DPAD_${packet.action}`;
      return [JSON.stringify({ type: 'NAV', action: mappedAction }) + '\n'];
    }
    case 'MEDIA': {
      return [JSON.stringify({ type: 'MEDIA', action: packet.action }) + '\n'];
    }
    case 'KEY': {
      const upper = packet.key.toUpperCase();
      const key =
        upper === 'ESPACIO'
          ? 'SPACE'
          : upper === 'BORRAR'
            ? 'BACKSPACE'
            : upper;
      return [JSON.stringify({ type: 'KEY', key: key.slice(0, 32) }) + '\n'];
    }
    case 'TEXT': {
      return [JSON.stringify({ type: 'TEXT', text: packet.text.slice(0, 500) }) + '\n'];
    }
    case 'CLIPBOARD': {
      // APK handles TEXT injection directly on focused inputs
      return [JSON.stringify({ type: 'TEXT', text: packet.content.slice(0, 500) }) + '\n'];
    }
    case 'PING': {
      return [JSON.stringify({ type: 'PING', ts: packet.sentAt || Date.now() }) + '\n'];
    }
    case 'QUALITY':
    default:
      return [];
  }
}

/**
 * Parses incoming TCP 45454 lines from the Android StreamSync app (both JSON & plain text).
 */
export function parseIncomingHostMessage(raw: string): ParsedHostMessage {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'TEXT_CMD', summary: '' };
  }

  // Check JSON packet first (including native screencast-apk wire types)
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj && typeof obj === 'object' && typeof obj.type === 'string') {
      const type = obj.type;
      const now = Date.now();
      if (type === 'TOUCH_MOVE') {
        const nx = clampNormalized(Number(obj.nx ?? 0.5));
        const ny = clampNormalized(Number(obj.ny ?? 0.5));
        return {
          kind: 'PACKET',
          summary: `MOVE (${nx.toFixed(2)}, ${ny.toFixed(2)})`,
          packet: {
            type: 'TOUCH',
            action: 'MOVE',
            x: nx,
            y: ny,
            dx: Number(obj.dx ?? 0),
            dy: Number(obj.dy ?? 0),
            timestamp: now,
          },
        };
      }
      if (type === 'TAP' || type === 'DOUBLE_TAP' || type === 'RIGHT_CLICK') {
        const nx = clampNormalized(Number(obj.nx ?? 0.5));
        const ny = clampNormalized(Number(obj.ny ?? 0.5));
        return {
          kind: 'PACKET',
          summary: `${type} (${nx.toFixed(2)}, ${ny.toFixed(2)})`,
          packet: {
            type: 'TOUCH',
            action: type,
            x: nx,
            y: ny,
            timestamp: now,
          },
        };
      }
      if (type === 'SCROLL') {
        const dy = Number(obj.dy ?? 0);
        return {
          kind: 'PACKET',
          summary: dy >= 0 ? `SCROLL ↓ ${Math.round(dy)}` : `SCROLL ↑ ${Math.round(-dy)}`,
          packet: { type: 'TOUCH', action: 'SCROLL', x: 0.5, y: 0.5, dx: 0, dy, timestamp: now },
        };
      }
      if (type === 'MEDIA') {
        const action = String(obj.action ?? 'PLAY_PAUSE').toUpperCase() as MediaControlAction;
        return {
          kind: 'PACKET',
          summary: `MEDIA ${action}`,
          packet: { type: 'MEDIA', action, timestamp: now },
        };
      }
      if (type === 'PING' || type === 'PONG') {
        return {
          kind: 'PACKET',
          summary: type,
          packet: { type: 'PING', seq: 0, sentAt: Number(obj.ts ?? now) },
        };
      }
    }
  } catch {
    // Not JSON; fall through to text parsing
  }

  const packet = parseKotlinPacket(trimmed);
  if (packet) {
    if (packet.type === 'NAV') {
      return { kind: 'PACKET', summary: `NAV ${packet.action}`, packet };
    }
    if (packet.type === 'DPAD') {
      return { kind: 'PACKET', summary: `DPAD ${packet.action}`, packet };
    }
    if (packet.type === 'TOUCH') {
      return {
        kind: 'PACKET',
        summary: `TOUCH ${packet.action} (${packet.x.toFixed(2)}, ${packet.y.toFixed(2)})`,
        packet,
      };
    }
    if (packet.type === 'TEXT') {
      return { kind: 'PACKET', summary: `TEXT "${packet.text}"`, packet };
    }
    return { kind: 'PACKET', summary: packet.type, packet };
  }

  // Check HELLO / StreamSync handshake line
  if (/^(HELLO|DEVICE|NAME|STREAMSYNC)[:\s]/i.test(trimmed)) {
    const nameMatch = trimmed.match(/^(?:HELLO|DEVICE|NAME|STREAMSYNC)[:\s]+(.+)$/i);
    const extracted = nameMatch?.[1]?.split(':')[0]?.trim() || trimmed;
    return {
      kind: 'HELLO',
      name: extracted,
      summary: `Identidad recibida: ${extracted}`,
    };
  }

  // Parse StreamSync text lines like "NAV DPAD_DOWN", "TX NAV DPAD_DOWN", "SCROLL ↑ 92"
  const clean = trimmed.replace(/^(?:TX|RX)\s+/i, '');
  const now = Date.now();
  if (/^NAV[:\s]+(BACK|HOME|MENU|RECENTS|POWER|VOL_UP|VOL_DOWN|WAKE)/i.test(clean)) {
    const action = clean.split(/[:\s]+/)[1].toUpperCase() as RemoteNavAction;
    return {
      kind: 'TEXT_CMD',
      summary: clean,
      packet: { type: 'NAV', action, timestamp: now },
    };
  }
  if (/^(?:NAV\s+)?DPAD_(UP|DOWN|LEFT|RIGHT|CENTER)/i.test(clean)) {
    const match = clean.match(/DPAD_(UP|DOWN|LEFT|RIGHT|CENTER)/i);
    const action = (match?.[1]?.toUpperCase() || 'CENTER') as DPadAction;
    return {
      kind: 'TEXT_CMD',
      summary: clean,
      packet: { type: 'DPAD', action, timestamp: now },
    };
  }
  if (/^SCROLL/i.test(clean)) {
    const numMatch = clean.match(/-?\d+/);
    const mag = numMatch ? Number(numMatch[0]) : 120;
    const isUp = clean.includes('↑') || clean.toUpperCase().includes('UP');
    return {
      kind: 'TEXT_CMD',
      summary: clean,
      packet: {
        type: 'TOUCH',
        action: 'SCROLL',
        x: 0.5,
        y: 0.5,
        dx: 0,
        dy: isUp ? -Math.abs(mag) : Math.abs(mag),
        timestamp: now,
      },
    };
  }

  return { kind: 'TEXT_CMD', summary: clean };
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
    id: 'streamsync-phone-95',
    name: 'StreamSync-25100RA69G',
    model: 'Android StreamSync · TCP 45454',
    osLabel: 'HyperOS · Receptor TV / Host',
    ip: '192.168.1.95',
    port: 45454,
    protocol: 'TCP_45454',
    channel: 'TCP Direct',
    status: 'online',
    latencyMs: 12,
    batteryPct: 53,
    resolution: '1080x2400',
    favorite: true,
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
    favorite: false,
  },
];
