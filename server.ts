import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DEFAULT_DEVICES,
  buildQrPairingPayload,
  parseKotlinPacket,
  serializeKotlinPacket,
  validateDeviceAddress,
} from './src/lib/protocol';
import { isWebRtcSignalMessage } from './src/lib/webrtc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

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

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'screencast-studio-bridge',
      tcpDefaultPort: 45454,
      wsPath: '/ws',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/devices', (_req, res) => {
    res.json({ devices: DEFAULT_DEVICES });
  });

  app.post('/api/devices/probe', async (req, res) => {
    const ip = String(req.body?.ip ?? '').trim();
    const port = Number(req.body?.port ?? 45454);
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
    const host = String(req.body?.host ?? '192.168.1.100').trim();
    const port = Number(req.body?.port ?? 45454);
    const token = String(req.body?.token ?? 'sc-studio-45454').trim();
    const wsUrl = String(req.body?.wsUrl ?? `ws://${host}:3000/ws`).trim();

    const payload = buildQrPairingPayload(host, port, token, wsUrl);
    try {
      const dataUrl = await QRCode.toDataURL(payload, {
        width: 240,
        margin: 2,
        color: {
          dark: '#38BDF8',
          light: '#0B111E',
        },
      });
      res.json({ dataUrl, payload });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'No se pudo generar el QR',
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const androidHosts = new Map<string, WebSocket>();
  const viewerClients = new Set<WebSocket>();

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const role = url.searchParams.get('role') || 'client';
    const hostId = url.searchParams.get('deviceId') || 'android-host';

    if (role === 'android-host') {
      androidHosts.set(hostId, ws);
      for (const client of viewerClients) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(
            JSON.stringify({
              type: 'HOST_PRESENCE',
              deviceId: hostId,
              connected: true,
              timestamp: Date.now(),
            })
          );
        }
      }

      ws.on('message', (data, isBinary) => {
        for (const client of viewerClients) {
          if (client.readyState === WebSocket.OPEN) {
            client.send(data, { binary: isBinary });
          }
        }
      });

      ws.on('close', () => {
        androidHosts.delete(hostId);
        for (const client of viewerClients) {
          if (client.readyState === WebSocket.OPEN) {
            client.send(
              JSON.stringify({
                type: 'HOST_PRESENCE',
                deviceId: hostId,
                connected: false,
                timestamp: Date.now(),
              })
            );
          }
        }
      });
      return;
    }

    viewerClients.add(ws);
    let tcpBridge: net.Socket | null = null;
    let activeTargetIp = '127.0.0.1';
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
        connectedHosts: Array.from(androidHosts.keys()),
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
        const port = Number(msg.port || 45454);
        const protocol = String(msg.protocol || 'WEBSOCKET');
        activeTargetIp = ip;
        isLoopback = Boolean(msg.isVirtualLoopback) || ip === '127.0.0.1';

        if (isLoopback) {
          ws.send(
            JSON.stringify({
              type: 'TARGET_CONNECTED',
              mode: 'loopback',
              ip,
              port,
              protocol,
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
              protocol,
              timestamp: Date.now(),
            })
          );
          return;
        }

        // Attempt direct TCP 45454 connection to Android Kotlin host
        const socket = new net.Socket();
        tcpBridge = socket;
        let tcpBuffer = '';

        socket.setTimeout(2200);
        socket.on('connect', () => {
          socket.setTimeout(0);
          ws.send(
            JSON.stringify({
              type: 'TARGET_CONNECTED',
              mode: 'tcp-direct',
              ip,
              port,
              protocol,
              timestamp: Date.now(),
            })
          );
        });

        socket.on('data', (chunk) => {
          tcpBuffer += chunk.toString('utf8');
          const lines = tcpBuffer.split('\n');
          tcpBuffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            ws.send(
              JSON.stringify({
                type: 'HOST_EVENT',
                raw: line,
                timestamp: Date.now(),
              })
            );
          }
        });

        socket.on('timeout', () => {
          socket.destroy();
          ws.send(
            JSON.stringify({
              type: 'TARGET_FALLBACK',
              ip,
              port,
              reason:
                'No se alcanzó el socket TCP LAN desde el entorno actual; sesión activa en modo espejo local.',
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
              reason: `TCP ${port}: ${err.message}. Operando en modo vista previa interactiva.`,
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

      // Forward ControlPacket to TCP host, WS Android host, or acknowledge in loopback
      const packet = parseKotlinPacket(text);
      if (!packet) return;

      if (tcpBridge && !tcpBridge.destroyed) {
        tcpBridge.write(serializeKotlinPacket(packet));
      }

      for (const hostWs of androidHosts.values()) {
        if (hostWs.readyState === WebSocket.OPEN) {
          hostWs.send(serializeKotlinPacket(packet));
        }
      }

      if (isLoopback || (!tcpBridge && androidHosts.size === 0)) {
        ws.send(
          JSON.stringify({
            type: 'PACKET_ACK',
            packetType: packet.type,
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ScreenCast Studio Bridge escuchando en http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar servidor:', err);
  process.exit(1);
});
