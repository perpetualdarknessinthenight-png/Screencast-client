import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { SDK_BUNDLE_FILES } from './src/lib/kotlinSnippets';
import {
  ControlPacket,
  DEFAULT_DEVICES,
  buildJsonQrPairingPayload,
  buildQrPairingPayload,
  parseIncomingHostMessage,
  parseKotlinPacket,
  serializeKotlinPacket,
  toStreamSyncWireJson,
  validateDeviceAddress,
} from './src/lib/protocol';
import {
  STREAMSYNC_FRAME_AUDIO_PCM,
  STREAMSYNC_FRAME_FILE,
  STREAMSYNC_FRAME_VIDEO_JPEG,
  StreamSyncStreamDemuxer,
  parseStreamSyncFilePayload,
} from './src/lib/streamSyncFraming';
import { isWebRtcSignalMessage } from './src/lib/webrtc';
import { buildZipArchive } from './src/lib/zipBuilder';

const execFileAsync = promisify(execFile);

function resolveServerDir(): string {
  if (process.env.SCREENCAST_APP_ROOT) {
    return process.env.SCREENCAST_APP_ROOT;
  }
  try {
    if (typeof __dirname !== 'undefined') {
      return __dirname;
    }
  } catch {
    // ESM runtime without global __dirname
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

function resolveDistPath(): string {
  if (
    process.env.SCREENCAST_DIST_PATH &&
    fs.existsSync(path.join(process.env.SCREENCAST_DIST_PATH, 'index.html'))
  ) {
    return process.env.SCREENCAST_DIST_PATH;
  }
  const serverDir = resolveServerDir();
  const candidates = [
    path.resolve(serverDir, 'dist'),
    path.resolve(serverDir, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  return candidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) ?? candidates[0];
}

const PORT = Number(process.env.PORT || 3000);
const TCP_CONTROL_PORT = Number(process.env.TCP_CONTROL_PORT || 45454);

interface TcpPeerRecord {
  id: string;
  ip: string;
  port: number;
  name: string;
  connectedAt: number;
  socket: net.Socket;
}

function getLocalLanIps(): string[] {
  const ifaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && info.address) {
        ips.push(info.address);
      }
    }
  }
  return ips.sort((a, b) => {
    const score = (ip: string) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return score(a) - score(b);
  });
}

function normalizeRemoteIp(addr?: string): string {
  if (!addr) return '127.0.0.1';
  if (addr.startsWith('::ffff:')) return addr.slice(7);
  if (addr === '::1') return '127.0.0.1';
  return addr;
}

async function listAdbDevices(): Promise<{ available: boolean; serials: string[]; error?: string }> {
  try {
    const { stdout } = await execFileAsync('adb', ['devices'], { timeout: 2500 });
    const serials = stdout
      .split('\n')
      .slice(1)
      .map((line) => line.trim())
      .filter((line) => line.endsWith('\tdevice') || line.includes(' device'))
      .map((line) => line.split(/\s+/)[0])
      .filter(Boolean);
    return { available: true, serials };
  } catch (err) {
    return {
      available: false,
      serials: [],
      error: err instanceof Error ? err.message : 'adb no disponible',
    };
  }
}

async function executeAdbPacket(
  packet: ControlPacket,
  serial?: string,
  screenWidth = 1080,
  screenHeight = 2400
): Promise<{ executed: boolean; command: string; error?: string }> {
  const baseArgs = serial ? ['-s', serial, 'shell'] : ['shell'];
  let shellArgs: string[] | null = null;

  if (packet.type === 'TOUCH') {
    const px = Math.round(packet.x * screenWidth);
    const py = Math.round(packet.y * screenHeight);
    if (packet.action === 'DOWN' || packet.action === 'UP') {
      shellArgs = ['input', 'tap', String(px), String(py)];
    } else if (packet.action === 'RIGHT_CLICK') {
      shellArgs = ['input', 'swipe', String(px), String(py), String(px), String(py), '600'];
    } else if (packet.action === 'SCROLL') {
      const dy = Math.round((packet.dy ?? 120) * 1.6);
      const targetY = Math.max(20, Math.min(screenHeight - 20, py - dy));
      shellArgs = ['input', 'swipe', String(px), String(py), String(px), String(targetY), '200'];
    }
  } else if (packet.type === 'NAV') {
    const keyMap: Record<string, string> = {
      BACK: 'KEYCODE_BACK',
      HOME: 'KEYCODE_HOME',
      MENU: 'KEYCODE_APP_SWITCH',
      RECENTS: 'KEYCODE_APP_SWITCH',
      POWER: 'KEYCODE_POWER',
      VOL_UP: 'KEYCODE_VOLUME_UP',
      VOL_DOWN: 'KEYCODE_VOLUME_DOWN',
      WAKE: 'KEYCODE_WAKEUP',
    };
    const keycode = keyMap[packet.action];
    if (keycode) shellArgs = ['input', 'keyevent', keycode];
  } else if (packet.type === 'DPAD') {
    const keyMap: Record<string, string> = {
      UP: 'KEYCODE_DPAD_UP',
      DOWN: 'KEYCODE_DPAD_DOWN',
      LEFT: 'KEYCODE_DPAD_LEFT',
      RIGHT: 'KEYCODE_DPAD_RIGHT',
      CENTER: 'KEYCODE_DPAD_CENTER',
      PLAY_PAUSE: 'KEYCODE_MEDIA_PLAY_PAUSE',
    };
    const keycode = keyMap[packet.action];
    if (keycode) shellArgs = ['input', 'keyevent', keycode];
  } else if (packet.type === 'KEY') {
    const keyMap: Record<string, string> = {
      BACKSPACE: 'KEYCODE_DEL',
      ENTER: 'KEYCODE_ENTER',
      ESPACIO: 'KEYCODE_SPACE',
      SPACE: 'KEYCODE_SPACE',
      TAB: 'KEYCODE_TAB',
      ESC: 'KEYCODE_ESCAPE',
    };
    const keycode = keyMap[packet.key.toUpperCase()];
    if (keycode) shellArgs = ['input', 'keyevent', keycode];
  } else if (packet.type === 'TEXT') {
    const sanitized = packet.text.replace(/\s+/g, '%s');
    if (sanitized) shellArgs = ['input', 'text', sanitized];
  }

  if (!shellArgs) {
    return { executed: false, command: 'noop' };
  }

  try {
    await execFileAsync('adb', [...baseArgs, ...shellArgs], { timeout: 3000 });
    return { executed: true, command: shellArgs.join(' ') };
  } catch (err) {
    return {
      executed: false,
      command: shellArgs.join(' '),
      error: err instanceof Error ? err.message : 'Error ADB',
    };
  }
}

async function probeTcpHost(
  ip: string,
  port: number,
  timeoutMs = 1500
): Promise<{ reachable: boolean; latencyMs: number | null; reason?: string }> {
  if (ip === '127.0.0.1' || ip === 'localhost') {
    return { reachable: true, latencyMs: 4 };
  }

  return new Promise((resolve) => {
    const start = performance.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (reachable: boolean, reason?: string) => {
      if (settled) return;
      settled = true;
      const elapsed = Math.round((performance.now() - start) * 10) / 10;
      socket.destroy();
      resolve({
        reachable,
        latencyMs: reachable ? elapsed : null,
        reason,
      });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false, 'Tiempo de espera agotado'));
    socket.on('error', (err) => finish(false, err.message));

    try {
      socket.connect(port, ip);
    } catch (err) {
      finish(false, err instanceof Error ? err.message : 'Error de socket');
    }
  });
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const stationName = `ScreenCast-${os.hostname().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'Studio'}`;
  const androidHosts = new Map<string, WebSocket>();
  const viewerClients = new Set<WebSocket>();
  const tcpPeers = new Map<string, TcpPeerRecord>();
  let tcpServerListening = false;

  const receivedFilesDir = path.join(os.tmpdir(), 'screencast-received-files');
  const ensureReceivedDir = () => {
    if (!fs.existsSync(receivedFilesDir)) {
      fs.mkdirSync(receivedFilesDir, { recursive: true });
    }
  };

  const broadcastToViewers = (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload);
    for (const client of viewerClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  // Prefixes binary frames with a 1-byte tag: 0x01 = PCM audio, 0x02 = JPEG screen frame
  const broadcastBinaryToViewers = (tag: 1 | 2, payload: Buffer) => {
    if (viewerClients.size === 0) return;
    const tagged = Buffer.allocUnsafe(1 + payload.length);
    tagged[0] = tag;
    payload.copy(tagged, 1);
    for (const client of viewerClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(tagged, { binary: true });
      }
    }
  };

  const getPublicPeers = () =>
    Array.from(tcpPeers.values()).map((p) => ({
      id: p.id,
      ip: p.ip,
      port: p.port,
      name: p.name,
      connectedAt: p.connectedAt,
    }));

  const handleBinaryFrame = (
    peerIp: string,
    peerPort: number,
    peerName: string,
    dataType: 1 | 2 | 3,
    payload: Buffer
  ) => {
    if (dataType === STREAMSYNC_FRAME_VIDEO_JPEG) {
      broadcastBinaryToViewers(2, payload);
      return;
    }
    if (dataType === STREAMSYNC_FRAME_AUDIO_PCM) {
      broadcastBinaryToViewers(1, payload);
      return;
    }
    if (dataType === STREAMSYNC_FRAME_FILE) {
      const parsedFile = parseStreamSyncFilePayload(payload);
      if (!parsedFile) return;
      try {
        ensureReceivedDir();
        const storedName = `${Date.now()}-${parsedFile.fileName}`;
        fs.writeFileSync(path.join(receivedFilesDir, storedName), parsedFile.data);
        broadcastToViewers({
          type: 'FILE_RECEIVED',
          peerIp,
          peerPort,
          peerName,
          fileName: parsedFile.fileName,
          storedName,
          sizeBytes: parsedFile.data.length,
          downloadUrl: `/api/received-files/${encodeURIComponent(storedName)}`,
          timestamp: Date.now(),
        });
      } catch (err) {
        console.warn('No se pudo guardar archivo recibido:', err);
      }
    }
  };

  const handleIncomingJsonLine = (
    socket: net.Socket,
    peerIp: string,
    peerPort: number,
    peerName: string,
    line: string,
    onNameUpdate?: (newName: string) => void
  ) => {
    // Auto-reply to screencast-apk 2.5s heartbeat PING with exact PONG {"type":"PONG","ts":...}
    try {
      const rawObj = JSON.parse(line) as Record<string, unknown>;
      if (rawObj && rawObj.type === 'PING' && !socket.destroyed) {
        socket.write(`${JSON.stringify({ type: 'PONG', ts: rawObj.ts ?? Date.now() })}\n`);
        return;
      }
      if (rawObj && rawObj.type === 'PONG') {
        const ts = Number(rawObj.ts ?? 0);
        if (ts > 0) {
          broadcastToViewers({
            type: 'HOST_PONG',
            peerIp,
            peerPort,
            peerName,
            rttMs: Math.max(1, Date.now() - ts),
            timestamp: Date.now(),
          });
        }
        return;
      }
    } catch {
      // Not JSON; fall through to text parser
    }

    const parsed = parseIncomingHostMessage(line);
    if (parsed.kind === 'HELLO' && parsed.name && onNameUpdate) {
      onNameUpdate(parsed.name);
    }
    broadcastToViewers({
      type: 'HOST_EVENT',
      peerIp,
      peerPort,
      peerName,
      raw: line,
      parsed,
      timestamp: Date.now(),
    });
  };

  app.get('/api/received-files/:name', (req, res) => {
    const safeBase = path.basename(String(req.params.name || ''));
    const fullPath = path.join(receivedFilesDir, safeBase);
    if (!safeBase || !fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Archivo no encontrado' });
      return;
    }
    res.download(fullPath, safeBase);
  });

  // Real TCP 45454 Host Listener so Android phones scanning the PC QR code can connect directly!
  const tcpControlServer = net.createServer((socket) => {
    socket.setNoDelay(true);
    const ip = normalizeRemoteIp(socket.remoteAddress);
    const port = socket.remotePort || TCP_CONTROL_PORT;
    const peerId = `peer-${ip}-${port}`;
    const peer: TcpPeerRecord = {
      id: peerId,
      ip,
      port,
      name: `StreamSync-${ip}`,
      connectedAt: Date.now(),
      socket,
    };
    tcpPeers.set(peerId, peer);

    // Send initial StreamSync PING handshake (apk ignores non-JSON lines)
    socket.write(`${JSON.stringify({ type: 'PING', ts: Date.now() })}\n`);
    broadcastToViewers({
      type: 'PEER_CONNECTED',
      peer: { id: peer.id, ip: peer.ip, port: peer.port, name: peer.name, connectedAt: peer.connectedAt },
      peers: getPublicPeers(),
      timestamp: Date.now(),
    });

    const demuxer = new StreamSyncStreamDemuxer();
    socket.on('data', (chunk) => {
      const items = demuxer.push(chunk);
      for (const item of items) {
        if (item.kind === 'binary') {
          handleBinaryFrame(peer.ip, peer.port, peer.name, item.dataType, item.payload);
        } else {
          handleIncomingJsonLine(socket, peer.ip, peer.port, peer.name, item.text, (newName) => {
            peer.name = newName;
            broadcastToViewers({
              type: 'PEER_UPDATED',
              peer: { id: peer.id, ip: peer.ip, port: peer.port, name: peer.name, connectedAt: peer.connectedAt },
              peers: getPublicPeers(),
              timestamp: Date.now(),
            });
          });
        }
      }
    });

    const cleanup = () => {
      demuxer.reset();
      if (tcpPeers.delete(peerId)) {
        broadcastToViewers({
          type: 'PEER_DISCONNECTED',
          peerId,
          ip: peer.ip,
          port: peer.port,
          name: peer.name,
          peers: getPublicPeers(),
          timestamp: Date.now(),
        });
      }
    };

    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  tcpControlServer.on('error', (err) => {
    console.warn(`Aviso TCP ${TCP_CONTROL_PORT}:`, err.message);
    tcpServerListening = false;
  });

  tcpControlServer.listen(TCP_CONTROL_PORT, '0.0.0.0', () => {
    tcpServerListening = true;
    console.log(`Receptor StreamSync TCP escuchando en 0.0.0.0:${TCP_CONTROL_PORT}`);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'screencast-studio-bridge',
      tcpDefaultPort: TCP_CONTROL_PORT,
      tcpServerListening,
      stationName,
      lanIps: getLocalLanIps(),
      wsPath: '/ws',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/network/info', (_req, res) => {
    res.json({
      stationName,
      hostname: os.hostname(),
      lanIps: getLocalLanIps(),
      tcpPort: TCP_CONTROL_PORT,
      tcpServerListening,
      wsPort: PORT,
      peers: getPublicPeers(),
    });
  });

  app.get('/api/devices', (_req, res) => {
    res.json({ devices: DEFAULT_DEVICES });
  });

  app.post('/api/devices/probe', async (req, res) => {
    const ip = String(req.body?.ip ?? '').trim();
    const port = Number(req.body?.port ?? TCP_CONTROL_PORT);
    const check = validateDeviceAddress(ip, port);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const result = await probeTcpHost(ip, port, 1400);
    res.json({
      ip,
      port,
      ...result,
      checkedAt: Date.now(),
    });
  });

  app.post('/api/qr', async (req, res) => {
    const detectedIps = getLocalLanIps();
    const fallbackHost = detectedIps[0] || '192.168.1.100';
    const requestedHost = String(req.body?.host ?? '').trim();
    const host =
      !requestedHost || requestedHost === 'localhost' || requestedHost === '127.0.0.1'
        ? fallbackHost
        : requestedHost;
    const port = Number(req.body?.port ?? TCP_CONTROL_PORT);
    const name = String(req.body?.name ?? stationName).trim() || stationName;
    const format = req.body?.format === 'json' ? 'json' : 'streamsync';
    const wsUrl = String(req.body?.wsUrl ?? `ws://${host}:${PORT}/ws`).trim();

    const payload =
      format === 'json'
        ? buildJsonQrPairingPayload(host, port, name, wsUrl)
        : buildQrPairingPayload(host, port, name, wsUrl);

    try {
      // High-contrast dark-on-white QR code for fast autofocus on mobile cameras
      const dataUrl = await QRCode.toDataURL(payload, {
        width: 260,
        margin: 2,
        color: {
          dark: '#090E1A',
          light: '#FFFFFF',
        },
      });
      res.json({ dataUrl, payload, host, port, name, format, lanIps: detectedIps });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'No se pudo generar el QR',
      });
    }
  });

  // ADB Wi-Fi / USB status & direct Android OS execution fallback
  app.get('/api/adb/status', async (_req, res) => {
    const status = await listAdbDevices();
    res.json(status);
  });

  app.post('/api/adb/connect', async (req, res) => {
    const ip = String(req.body?.ip ?? '').trim();
    const port = Number(req.body?.port ?? 5555);
    const check = validateDeviceAddress(ip, port);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    try {
      const { stdout, stderr } = await execFileAsync('adb', ['connect', `${ip}:${port}`], {
        timeout: 4000,
      });
      const status = await listAdbDevices();
      res.json({ ok: true, output: (stdout || stderr).trim(), ...status });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudo conectar vía ADB',
      });
    }
  });

  app.post('/api/adb/exec', async (req, res) => {
    const packet = req.body?.packet as ControlPacket | undefined;
    const serial = typeof req.body?.serial === 'string' ? req.body.serial : undefined;
    const width = Number(req.body?.screenWidth || 1080);
    const height = Number(req.body?.screenHeight || 2400);
    if (!packet || typeof packet.type !== 'string') {
      res.status(400).json({ executed: false, error: 'Paquete inválido' });
      return;
    }
    const result = await executeAdbPacket(packet, serial, width, height);
    res.json(result);
  });

  // Downloadable Android Kotlin SDK APIs
  app.get('/api/sdk/manifest', (_req, res) => {
    res.json({
      packageName: 'com.aistudio.screencast.client',
      files: SDK_BUNDLE_FILES.map(({ id, label, filename, zipPath, description }) => ({
        id,
        label,
        filename,
        zipPath,
        description,
      })),
    });
  });

  app.get('/api/sdk/file/:id', (req, res) => {
    const entry = SDK_BUNDLE_FILES.find(
      (f) => f.id === req.params.id || f.filename === req.params.id
    );
    if (!entry) {
      res.status(404).json({ error: 'Archivo SDK no encontrado' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${entry.filename}"`);
    res.send(entry.content);
  });

  app.get('/api/sdk/download.zip', (_req, res) => {
    const readme = [
      '# ScreenCast / StreamSync Android Kotlin SDK',
      '',
      'Incluye:',
      '- StreamSyncAccessibilityService.kt (ejecuta toques, scroll, D-Pad, navegación y teclado real en Android)',
      '- TcpControlServer.kt (servidor TCP 45454 compatible con PC/Electron)',
      '- StreamSyncQrHelper.kt (formato StreamSync:<Nombre>:<IP>:<Puerto>)',
      '- WebRtcStreamClient.kt & WebRtcSignalingClient.kt (video/audio baja latencia)',
      '- StreamMetricsScreen.kt (UI Jetpack Compose con FPS, bitrate y RTT)',
      '- AndroidManifest_StreamSync.xml & build.gradle.kts',
      '',
      'Pasos rápidos:',
      '1. Copia los archivos dentro de tu módulo app/.',
      '2. Registra StreamSyncAccessibilityService en AndroidManifest.xml.',
      '3. Activa el servicio en Ajustes -> Accesibilidad -> ScreenCast (en HyperOS habilita ajustes restringidos o usa adb-setup.sh).',
    ].join('\n');

    const zipBytes = buildZipArchive([
      { path: 'screencast-sdk/README.md', content: readme },
      ...SDK_BUNDLE_FILES.map((f) => ({ path: f.zipPath, content: f.content })),
    ]);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="screencast-android-sdk.zip"');
    res.send(Buffer.from(zipBytes));
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const role = url.searchParams.get('role') || 'client';
    const hostId = url.searchParams.get('deviceId') || 'android-host';

    if (role === 'android-host') {
      androidHosts.set(hostId, ws);
      broadcastToViewers({
        type: 'HOST_PRESENCE',
        deviceId: hostId,
        connected: true,
        timestamp: Date.now(),
      });

      ws.on('message', (data, isBinary) => {
        for (const client of viewerClients) {
          if (client.readyState === WebSocket.OPEN) {
            client.send(data, { binary: isBinary });
          }
        }
      });

      ws.on('close', () => {
        androidHosts.delete(hostId);
        broadcastToViewers({
          type: 'HOST_PRESENCE',
          deviceId: hostId,
          connected: false,
          timestamp: Date.now(),
        });
      });
      return;
    }

    viewerClients.add(ws);
    let tcpBridge: net.Socket | null = null;
    let activeTargetIp = '127.0.0.1';
    let activeTargetPort = TCP_CONTROL_PORT;
    let activeTargetName = 'Loopback Studio';
    let isLoopback = true;

    const closeTcpBridge = () => {
      if (tcpBridge) {
        tcpBridge.destroy();
        tcpBridge = null;
      }
    };

    ws.send(
      JSON.stringify({
        type: 'BRIDGE_READY',
        stationName,
        lanIps: getLocalLanIps(),
        tcpPort: TCP_CONTROL_PORT,
        tcpServerListening,
        connectedHosts: Array.from(androidHosts.keys()),
        peers: getPublicPeers(),
        timestamp: Date.now(),
      })
    );

    ws.on('message', (raw) => {
      const text = raw.toString();
      let msg: Record<string, unknown> | null = null;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'PING') {
        ws.send(
          JSON.stringify({
            type: 'PONG',
            seq: msg.seq ?? 0,
            sentAt: msg.sentAt ?? Date.now(),
            serverAt: Date.now(),
          })
        );
        return;
      }

      if (msg.type === 'CONNECT_TARGET') {
        closeTcpBridge();
        const ip = String(msg.ip || '127.0.0.1');
        const port = Number(msg.port || TCP_CONTROL_PORT);
        const name = String(msg.name || `Android ${ip}`);
        const protocol = String(msg.protocol || 'WEBSOCKET');
        activeTargetIp = ip;
        activeTargetPort = port;
        activeTargetName = name;
        isLoopback = Boolean(msg.isVirtualLoopback) || ip === '127.0.0.1';

        if (isLoopback) {
          ws.send(
            JSON.stringify({
              type: 'TARGET_CONNECTED',
              mode: 'loopback',
              ip,
              port,
              name,
              protocol,
              timestamp: Date.now(),
            })
          );
          return;
        }

        // Reuse incoming TCP peer if Android already paired by scanning our QR!
        const matchingPeer = Array.from(tcpPeers.values()).find((p) => p.ip === ip);
        if (matchingPeer && !matchingPeer.socket.destroyed) {
          ws.send(
            JSON.stringify({
              type: 'TARGET_CONNECTED',
              mode: 'tcp-incoming',
              ip: matchingPeer.ip,
              port: matchingPeer.port,
              name: matchingPeer.name || name,
              protocol: 'TCP_45454',
              timestamp: Date.now(),
            })
          );
          return;
        }

        if (androidHosts.has(String(msg.deviceId || ''))) {
          ws.send(
            JSON.stringify({
              type: 'TARGET_CONNECTED',
              mode: 'ws-relay',
              ip,
              port,
              name,
              protocol,
              timestamp: Date.now(),
            })
          );
          return;
        }

        // Attempt direct TCP 45454 connection to Android screencast-apk host
        const socket = new net.Socket();
        socket.setNoDelay(true);
        tcpBridge = socket;
        const outDemuxer = new StreamSyncStreamDemuxer();

        socket.setTimeout(2200);
        socket.on('connect', () => {
          socket.setTimeout(0);
          // Send native StreamSync PING handshake
          socket.write(`${JSON.stringify({ type: 'PING', ts: Date.now() })}\n`);
          ws.send(
            JSON.stringify({
              type: 'TARGET_CONNECTED',
              mode: 'tcp-direct',
              ip,
              port,
              name,
              protocol,
              timestamp: Date.now(),
            })
          );
        });

        socket.on('data', (chunk) => {
          const items = outDemuxer.push(chunk);
          for (const item of items) {
            if (item.kind === 'binary') {
              handleBinaryFrame(ip, port, activeTargetName, item.dataType, item.payload);
            } else {
              handleIncomingJsonLine(socket, ip, port, activeTargetName, item.text, (newName) => {
                activeTargetName = newName;
              });
            }
          }
        });

        socket.on('timeout', () => {
          socket.destroy();
          ws.send(
            JSON.stringify({
              type: 'TARGET_FALLBACK',
              ip,
              port,
              name,
              reason:
                `No se alcanzó ${ip}:${port} desde este entorno; sesión activa en modo vista previa local.`,
              timestamp: Date.now(),
            })
          );
        });

        socket.on('error', (err) => {
          ws.send(
            JSON.stringify({
              type: 'TARGET_FALLBACK',
              ip,
              port,
              name,
              reason: `TCP ${ip}:${port} (${err.message}). Operando en vista previa interactiva.`,
              timestamp: Date.now(),
            })
          );
        });

        socket.connect(port, ip);
        return;
      }

      if (msg.type === 'DISCONNECT_TARGET') {
        closeTcpBridge();
        ws.send(
          JSON.stringify({
            type: 'TARGET_DISCONNECTED',
            ip: activeTargetIp,
            port: activeTargetPort,
            name: activeTargetName,
            timestamp: Date.now(),
          })
        );
        return;
      }

      if (isWebRtcSignalMessage(msg)) {
        for (const hostWs of androidHosts.values()) {
          if (hostWs.readyState === WebSocket.OPEN) {
            hostWs.send(text);
          }
        }
        if (androidHosts.size === 0) {
          ws.send(
            JSON.stringify({
              type: 'PACKET_ACK',
              packetType: msg.type,
              serverAt: Date.now(),
            })
          );
        }
        return;
      }

      // Forward ControlPacket translated to exact screencast-apk JSON wire format
      const packet = parseKotlinPacket(text);
      if (!packet) return;

      const apkWireLines = toStreamSyncWireJson(packet);
      const wsSerialized = serializeKotlinPacket(packet);
      let forwarded = 0;

      if (apkWireLines.length > 0) {
        if (tcpBridge && !tcpBridge.destroyed) {
          for (const wire of apkWireLines) {
            tcpBridge.write(wire);
          }
          forwarded += 1;
        }

        for (const peer of tcpPeers.values()) {
          if (!peer.socket.destroyed) {
            for (const wire of apkWireLines) {
              peer.socket.write(wire);
            }
            forwarded += 1;
          }
        }
      }

      for (const hostWs of androidHosts.values()) {
        if (hostWs.readyState === WebSocket.OPEN) {
          hostWs.send(wsSerialized);
          forwarded += 1;
        }
      }

      if (isLoopback || forwarded === 0) {
        ws.send(
          JSON.stringify({
            type: 'PACKET_ACK',
            packetType: packet.type,
            forwarded,
            serverAt: Date.now(),
          })
        );
      }
    });

    ws.on('close', () => {
      viewerClients.delete(ws);
      closeTcpBridge();
    });
  });

  const isProdMode =
    process.env.NODE_ENV === 'production' || process.env.ELECTRON_PACKAGED === '1';

  if (!isProdMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = resolveDistPath();
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`Error al escuchar en puerto ${PORT}:`, err.message);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ScreenCast Studio Bridge escuchando en http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar servidor:', err);
  process.exit(1);
});
