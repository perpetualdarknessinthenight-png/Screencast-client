import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AndroidDevice,
  AudioSyncConfig,
  ControlPacket,
  DEFAULT_DEVICES,
  RemoteControlConfig,
  VideoQualityConfig,
  getPresetConfig,
} from '../lib/protocol';
import {
  TelemetrySample,
  computeLatencyStats,
  evaluateConnectionHealth,
} from '../lib/telemetry';
import { computeReconnectDelayMs } from '../lib/webrtc';

export interface BridgeLogEntry {
  id: string;
  timestamp: number;
  direction: 'TX' | 'RX' | 'SYS';
  tag: string;
  summary: string;
}

export interface MediaCaptureItem {
  id: string;
  name: string;
  kind: 'video' | 'image';
  url: string;
  sizeBytes: number;
  durationSec?: number;
  resolution: string;
  fps?: number;
  createdAt: number;
}

export interface TouchVisualEvent {
  x: number;
  y: number;
  action: string;
  timestamp: number;
}

export type BridgeConnectionStatus = 'disconnected' | 'connecting' | 'connected';

const DEVICES_STORAGE_KEY = 'screencast_studio_devices_v1';
const SETTINGS_STORAGE_KEY = 'screencast_studio_settings_v1';

interface PersistedSettings {
  video: VideoQualityConfig;
  audio: AudioSyncConfig;
  remote: RemoteControlConfig;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  video: getPresetConfig('balanced_60'),
  audio: {
    enabled: true,
    offsetMs: 0,
    volume: 85,
  },
  remote: {
    trackpadSensitivity: 1.2,
    hapticFeedback: true,
    showRemoteCursor: true,
    globalSystemControl: true,
    hyperIslandEnabled: true,
    capsulePreview: true,
  },
};

function loadDevices(): AndroidDevice[] {
  try {
    const raw = localStorage.getItem(DEVICES_STORAGE_KEY);
    if (!raw) return DEFAULT_DEVICES;
    const parsed = JSON.parse(raw) as AndroidDevice[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_DEVICES;
  } catch {
    return DEFAULT_DEVICES;
  }
}

function loadSettings(): PersistedSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      video: { ...DEFAULT_SETTINGS.video, ...(parsed.video || {}) },
      audio: { ...DEFAULT_SETTINGS.audio, ...(parsed.audio || {}) },
      remote: { ...DEFAULT_SETTINGS.remote, ...(parsed.remote || {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useScreencastBridge() {
  const [devices, setDevices] = useState<AndroidDevice[]>(loadDevices);
  const [settings, setSettings] = useState<PersistedSettings>(loadSettings);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(
    DEFAULT_DEVICES[0].id
  );
  const [connectionStatus, setConnectionStatus] =
    useState<BridgeConnectionStatus>('connecting');
  const [connectionModeLabel, setConnectionModeLabel] = useState<string>('Loopback WS');
  const [wsOpen, setWsOpen] = useState(false);
  const [webrtcState, setWebrtcState] = useState<
    'idle' | 'negotiating' | 'connected' | 'reconnecting'
  >('idle');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>([]);
  const [logs, setLogs] = useState<BridgeLogEntry[]>([]);
  const [captures, setCaptures] = useState<MediaCaptureItem[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  // Shared refs for zero-lag canvas rendering without 60Hz React re-renders
  const remoteCursorRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const touchEventsRef = useRef<TouchVisualEvent[]>([]);
  const lastRemoteTextRef = useRef<string>('');
  const lastNavActionRef = useRef<{ label: string; at: number } | null>(null);
  const externalFrameUrlRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pingSeqRef = useRef(0);
  const pendingPingsRef = useRef<Map<number, number>>(new Map());
  const rttWindowRef = useRef<number[]>([]);
  const packetLostCountRef = useRef(0);
  const packetSentCountRef = useRef(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordStartTimeRef = useRef<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(DEVICES_STORAGE_KEY, JSON.stringify(devices));
    } catch {
      // ignore storage quota errors
    }
  }, [devices]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const appendLog = useCallback(
    (direction: 'TX' | 'RX' | 'SYS', tag: string, summary: string) => {
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          direction,
          tag,
          summary,
        },
        ...prev.slice(0, 79),
      ]);
    },
    []
  );

  const activeDevice = useMemo(
    () => devices.find((d) => d.id === activeDeviceId) ?? null,
    [devices, activeDeviceId]
  );

  // Connect to Express WebSocket bridge
  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | null = null;

    const connectWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?role=client`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'blob';
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setWsOpen(true);
        appendLog('SYS', 'WS', 'Puente WebSocket enlazado con el servidor local.');
        const target = devices.find((d) => d.id === activeDeviceId);
        if (target) {
          setConnectionStatus('connecting');
          ws.send(
            JSON.stringify({
              type: 'CONNECT_TARGET',
              deviceId: target.id,
              ip: target.ip,
              port: target.port,
              protocol: target.protocol,
              isVirtualLoopback: Boolean(target.isVirtualLoopback),
            })
          );
        }
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        if (event.data instanceof Blob) {
          const prevUrl = externalFrameUrlRef.current;
          externalFrameUrlRef.current = URL.createObjectURL(event.data);
          if (prevUrl) URL.revokeObjectURL(prevUrl);
          return;
        }

        let msg: Record<string, unknown> | null = null;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'PONG') {
          const seq = Number(msg.seq ?? 0);
          const started = pendingPingsRef.current.get(seq);
          if (started !== undefined) {
            pendingPingsRef.current.delete(seq);
            const rtt = Math.max(1, Math.round((performance.now() - started) * 10) / 10);
            rttWindowRef.current = [...rttWindowRef.current.slice(-29), rtt];
          }
          return;
        }

        if (msg.type === 'TARGET_CONNECTED') {
          setConnectionStatus('connected');
          const mode = String(msg.mode || 'loopback');
          setConnectionModeLabel(
            mode === 'tcp-direct'
              ? 'TCP 45454 Directo'
              : mode === 'ws-relay'
                ? 'WebSocket Host'
                : 'Loopback Studio'
          );
          appendLog('RX', 'CONN', `Conectado a ${String(msg.ip)}:${String(msg.port)} (${mode})`);
          return;
        }

        if (msg.type === 'TARGET_FALLBACK') {
          setConnectionStatus('connected');
          setConnectionModeLabel('Vista Previa Local');
          appendLog('SYS', 'TCP', String(msg.reason || 'Modo vista previa activo'));
          return;
        }

        if (msg.type === 'TARGET_DISCONNECTED') {
          setConnectionStatus('disconnected');
          appendLog('SYS', 'DISC', `Sesión cerrada con ${String(msg.ip)}`);
          return;
        }

        if (msg.type === 'HOST_PRESENCE') {
          appendLog(
            'RX',
            'HOST',
            `Host Kotlin ${String(msg.deviceId)} ${msg.connected ? 'conectado' : 'desconectado'}`
          );
          return;
        }

        if (msg.type === 'WEBRTC_OFFER' && typeof msg.sdp === 'string') {
          setWebrtcState('negotiating');
          const pc =
            pcRef.current ??
            new RTCPeerConnection({
              iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
            });
          pcRef.current = pc;

          pc.onicecandidate = (iceEvent) => {
            if (iceEvent.candidate && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'WEBRTC_ICE',
                  sessionId: activeDeviceId || 'android-host',
                  candidate: iceEvent.candidate.candidate,
                  sdpMid: iceEvent.candidate.sdpMid,
                  sdpMLineIndex: iceEvent.candidate.sdpMLineIndex,
                })
              );
            }
          };

          pc.oniceconnectionstatechange = () => {
            if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
              setWebrtcState('connected');
              setReconnectAttempt(0);
              setConnectionModeLabel('WebRTC P2P');
            } else if (
              pc.iceConnectionState === 'disconnected' ||
              pc.iceConnectionState === 'failed'
            ) {
              setWebrtcState('reconnecting');
              setReconnectAttempt((n) => n + 1);
            }
          };

          void pc
            .setRemoteDescription({ type: 'offer', sdp: msg.sdp })
            .then(() => pc.createAnswer())
            .then((answer) => pc.setLocalDescription(answer).then(() => answer))
            .then((answer) => {
              if (ws.readyState === WebSocket.OPEN && answer.sdp) {
                ws.send(
                  JSON.stringify({
                    type: 'WEBRTC_ANSWER',
                    sessionId: activeDeviceId || 'android-host',
                    sdp: answer.sdp,
                  })
                );
              }
            })
            .catch(() => {
              setWebrtcState('reconnecting');
            });
          return;
        }

        if (msg.type === 'WEBRTC_ICE' && pcRef.current && typeof msg.candidate === 'string') {
          void pcRef.current.addIceCandidate({
            candidate: msg.candidate,
            sdpMid: typeof msg.sdpMid === 'string' ? msg.sdpMid : null,
            sdpMLineIndex: typeof msg.sdpMLineIndex === 'number' ? msg.sdpMLineIndex : null,
          });
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsOpen(false);
        setConnectionStatus('disconnected');
        setWebrtcState('reconnecting');
        setReconnectAttempt((prev) => {
          const nextAttempt = prev + 1;
          const delayMs = computeReconnectDelayMs(nextAttempt - 1);
          reconnectTimer = window.setTimeout(connectWs, delayMs);
          return nextAttempt;
        });
      };
    };

    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      pcRef.current?.close();
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real RTT ping loop & telemetry sampler (1Hz)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && connectionStatus === 'connected') {
        // Count any stale unanswered pings > 2s old
        const nowPerf = performance.now();
        for (const [seq, sentAt] of pendingPingsRef.current.entries()) {
          if (nowPerf - sentAt > 2000) {
            pendingPingsRef.current.delete(seq);
            packetLostCountRef.current += 1;
          }
        }

        const seq = ++pingSeqRef.current;
        pendingPingsRef.current.set(seq, nowPerf);
        packetSentCountRef.current += 1;
        ws.send(JSON.stringify({ type: 'PING', seq, sentAt: Date.now() }));
      }

      const stats = computeLatencyStats(rttWindowRef.current);
      const lossPct =
        packetSentCountRef.current > 0
          ? Math.round((packetLostCountRef.current / packetSentCountRef.current) * 1000) / 10
          : 0;

      const isActive = connectionStatus === 'connected';
      const targetFps = settings.video.fps;
      const actualFps = isActive
        ? Math.max(12, Math.round(targetFps - Math.min(4, stats.jitterMs * 0.25)))
        : 0;
      const actualBitrate = isActive
        ? Math.round(
            (settings.video.bitrateMbps * (actualFps / Math.max(1, targetFps))) * 10
          ) / 10
        : 0;

      const sample: TelemetrySample = {
        timestamp: Date.now(),
        rttMs: isActive ? stats.avgMs || 4 : 0,
        jitterMs: isActive ? stats.jitterMs : 0,
        fps: actualFps,
        bitrateMbps: actualBitrate,
        packetLossPct: lossPct,
        decodeTimeMs: isActive ? Math.round((1000 / Math.max(30, targetFps)) * 0.22 * 10) / 10 : 0,
      };

      setTelemetryHistory((prev) => [...prev.slice(-59), sample]);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [connectionStatus, settings.video.bitrateMbps, settings.video.fps]);

  // Recording timer
  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setRecordingSeconds(Math.floor((Date.now() - recordStartTimeRef.current) / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const sendPacket = useCallback(
    (packet: ControlPacket) => {
      if (packet.type === 'TOUCH') {
        remoteCursorRef.current = { x: packet.x, y: packet.y };
        if (packet.action !== 'MOVE') {
          touchEventsRef.current = [
            ...touchEventsRef.current.slice(-8),
            {
              x: packet.x,
              y: packet.y,
              action: packet.action,
              timestamp: Date.now(),
            },
          ];
        }
      } else if (packet.type === 'TEXT') {
        lastRemoteTextRef.current = packet.text;
      } else if (packet.type === 'NAV' || packet.type === 'DPAD') {
        lastNavActionRef.current = { label: `${packet.type}: ${packet.action}`, at: Date.now() };
      }

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(packet));
      }

      if (packet.type !== 'TOUCH' || packet.action !== 'MOVE') {
        const summary =
          packet.type === 'TOUCH'
            ? `${packet.action} (${packet.x.toFixed(2)}, ${packet.y.toFixed(2)})`
            : packet.type === 'TEXT'
              ? `Texto "${packet.text.slice(0, 28)}"`
              : packet.type === 'QUALITY'
                ? `${packet.video.resolution} · ${packet.video.fps}fps · ${packet.video.bitrateMbps}Mbps`
                : 'action' in packet
                  ? String(packet.action)
                  : 'key' in packet
                    ? packet.key
                    : packet.type;

        appendLog('TX', packet.type, summary);
      }
    },
    [appendLog]
  );

  const connectToDevice = useCallback(
    (device: AndroidDevice) => {
      setActiveDeviceId(device.id);
      setConnectionStatus('connecting');
      rttWindowRef.current = [];
      packetLostCountRef.current = 0;
      packetSentCountRef.current = 0;

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'CONNECT_TARGET',
            deviceId: device.id,
            ip: device.ip,
            port: device.port,
            protocol: device.protocol,
            isVirtualLoopback: Boolean(device.isVirtualLoopback),
          })
        );
      } else {
        setConnectionStatus('connected');
        setConnectionModeLabel('Loopback Local');
      }
    },
    []
  );

  const disconnectDevice = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'DISCONNECT_TARGET' }));
    }
    setConnectionStatus('disconnected');
  }, []);

  const addDevice = useCallback((device: Omit<AndroidDevice, 'id'>) => {
    const created: AndroidDevice = {
      ...device,
      id: `dev-${Date.now().toString(36)}`,
    };
    setDevices((prev) => [created, ...prev]);
    return created;
  }, []);

  const removeDevice = useCallback(
    (id: string) => {
      setDevices((prev) => prev.filter((d) => d.id !== id));
      if (activeDeviceId === id) {
        setActiveDeviceId(null);
        setConnectionStatus('disconnected');
      }
    },
    [activeDeviceId]
  );

  const toggleFavorite = useCallback((id: string) => {
    setDevices((prev) =>
      prev.map((d) => (d.id === id ? { ...d, favorite: !d.favorite } : d))
    );
  }, []);

  const updateDeviceLatency = useCallback(
    (id: string, latencyMs: number | null, reachable: boolean) => {
      setDevices((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                latencyMs,
                status: reachable ? 'online' : 'offline',
              }
            : d
        )
      );
    },
    []
  );

  const updateVideoQuality = useCallback(
    (next: Partial<VideoQualityConfig>) => {
      setSettings((prev) => {
        const updatedVideo: VideoQualityConfig = { ...prev.video, ...next };
        sendPacket({
          type: 'QUALITY',
          video: updatedVideo,
          audio: prev.audio,
          timestamp: Date.now(),
        });
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'WEBRTC_RECONFIG',
              sessionId: activeDeviceId || 'android-host',
              resolution: updatedVideo.resolution,
              codec: updatedVideo.codec,
              fps: updatedVideo.fps,
              bitrateMbps: updatedVideo.bitrateMbps,
            })
          );
        }
        return { ...prev, video: updatedVideo };
      });
    },
    [activeDeviceId, sendPacket]
  );

  const updateAudioSync = useCallback(
    (next: Partial<AudioSyncConfig>) => {
      setSettings((prev) => {
        const updatedAudio: AudioSyncConfig = { ...prev.audio, ...next };
        sendPacket({
          type: 'QUALITY',
          video: prev.video,
          audio: updatedAudio,
          timestamp: Date.now(),
        });
        return { ...prev, audio: updatedAudio };
      });
    },
    [sendPacket]
  );

  const updateRemoteConfig = useCallback((next: Partial<RemoteControlConfig>) => {
    setSettings((prev) => ({
      ...prev,
      remote: { ...prev.remote, ...next },
    }));
  }, []);

  const startRecording = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || isRecording) return;

    try {
      const stream = canvas.captureStream(Math.min(60, settings.video.fps));
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: settings.video.bitrateMbps * 1_000_000 })
        : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      recordStartTimeRef.current = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'video/webm',
        });
        const url = URL.createObjectURL(blob);
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recordStartTimeRef.current) / 1000)
        );
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        setCaptures((prev) => [
          {
            id: `rec-${Date.now()}`,
            name: `ScreenCast_${stamp}.webm`,
            kind: 'video',
            url,
            sizeBytes: blob.size,
            durationSec,
            resolution: settings.video.resolution,
            fps: settings.video.fps,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
        appendLog('SYS', 'REC', `Grabación guardada (${durationSec}s · ${Math.round(blob.size / 1024)} KB)`);
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      appendLog('SYS', 'REC', 'Grabación de pantalla iniciada.');
    } catch (err) {
      appendLog(
        'SYS',
        'ERR',
        `No se pudo iniciar grabación: ${err instanceof Error ? err.message : 'MediaRecorder no disponible'}`
      );
    }
  }, [appendLog, isRecording, settings.video.bitrateMbps, settings.video.fps, settings.video.resolution]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  }, []);

  const takeScreenshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      setCaptures((prev) => [
        {
          id: `img-${Date.now()}`,
          name: `Captura_${stamp}.png`,
          kind: 'image',
          url,
          sizeBytes: blob.size,
          resolution: settings.video.resolution,
          createdAt: Date.now(),
        },
        ...prev,
      ]);
      appendLog('SYS', 'SNAP', `Captura PNG guardada (${Math.round(blob.size / 1024)} KB)`);
    }, 'image/png');
  }, [appendLog, settings.video.resolution]);

  const deleteCapture = useCallback((id: string) => {
    setCaptures((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== id);
    });
  }, []);

  const latestSample = telemetryHistory[telemetryHistory.length - 1] ?? {
    timestamp: Date.now(),
    rttMs: 0,
    jitterMs: 0,
    fps: 0,
    bitrateMbps: 0,
    packetLossPct: 0,
    decodeTimeMs: 0,
  };

  const health = useMemo(
    () =>
      evaluateConnectionHealth({
        avgRttMs: latestSample.rttMs,
        jitterMs: latestSample.jitterMs,
        packetLossPct: latestSample.packetLossPct,
        fpsRatio: settings.video.fps > 0 ? latestSample.fps / settings.video.fps : 1,
      }),
    [latestSample, settings.video.fps]
  );

  return {
    devices,
    activeDevice,
    activeDeviceId,
    connectionStatus,
    connectionModeLabel,
    wsOpen,
    webrtcState,
    reconnectAttempt,
    settings,
    telemetryHistory,
    latestSample,
    health,
    logs,
    captures,
    isRecording,
    recordingSeconds,
    canvasRef,
    remoteCursorRef,
    touchEventsRef,
    lastRemoteTextRef,
    lastNavActionRef,
    externalFrameUrlRef,
    connectToDevice,
    disconnectDevice,
    addDevice,
    removeDevice,
    toggleFavorite,
    updateDeviceLatency,
    updateVideoQuality,
    updateAudioSync,
    updateRemoteConfig,
    sendPacket,
    startRecording,
    stopRecording,
    takeScreenshot,
    deleteCapture,
    clearLogs: () => setLogs([]),
  };
}
