import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Maximize2,
  Minimize2,
  RotateCw,
  Square,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  AndroidDevice,
  ControlPacket,
  VideoCodec,
  VideoQualityConfig,
  VideoResolution,
  clampNormalized,
} from '../lib/protocol';
import {
  ActiveConnectionDetails,
  AdbState,
  BridgeConnectionStatus,
  TouchVisualEvent,
} from '../hooks/useScreencastBridge';

interface AndroidScreenViewportProps {
  device: AndroidDevice | null;
  activeEndpoint: ActiveConnectionDetails;
  adbState: AdbState;
  connectionStatus: BridgeConnectionStatus;
  connectionModeLabel: string;
  webrtcState: 'idle' | 'negotiating' | 'connected' | 'reconnecting';
  reconnectAttempt: number;
  videoConfig: VideoQualityConfig;
  audioEnabled: boolean;
  showRemoteCursor: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  fpsReal: number;
  bitrateMbps: number;
  rttMs: number;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  remoteCursorRef: React.RefObject<{ x: number; y: number }>;
  touchEventsRef: React.RefObject<TouchVisualEvent[]>;
  lastRemoteTextRef: React.RefObject<string>;
  lastNavActionRef: React.RefObject<{ label: string; at: number } | null>;
  externalFrameUrlRef: React.RefObject<string | null>;
  onSendPacket: (packet: ControlPacket) => void;
  onQuickReconfigure: (next: Partial<VideoQualityConfig>) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onTakeScreenshot: () => void;
  onToggleAudio: () => void;
  onReconnect: () => void;
}

export const AndroidScreenViewport: React.FC<AndroidScreenViewportProps> = ({
  device,
  activeEndpoint,
  adbState,
  connectionStatus,
  connectionModeLabel,
  webrtcState,
  reconnectAttempt,
  videoConfig,
  audioEnabled,
  showRemoteCursor,
  isRecording,
  recordingSeconds,
  fpsReal,
  bitrateMbps,
  rttMs,
  canvasRef,
  remoteCursorRef,
  touchEventsRef,
  lastRemoteTextRef,
  lastNavActionRef,
  externalFrameUrlRef,
  onSendPacket,
  onQuickReconfigure,
  onStartRecording,
  onStopRecording,
  onTakeScreenshot,
  onToggleAudio,
  onReconnect,
}) => {
  const [landscape, setLandscape] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const isPointerDownRef = useRef(false);
  const activeAppRef = useRef<'home' | 'gallery' | 'player' | 'notes'>('home');
  const scrollOffsetRef = useRef(0);

  const propsRef = useRef({
    connectionStatus,
    videoConfig,
    showRemoteCursor,
    device,
    activeEndpoint,
    landscape,
    fpsReal,
    rttMs,
  });
  propsRef.current = {
    connectionStatus,
    videoConfig,
    showRemoteCursor,
    device,
    activeEndpoint,
    landscape,
    fpsReal,
    rttMs,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const loadedExternalImg = new Image();
    let loadedUrl = '';

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const {
        connectionStatus: status,
        videoConfig: vid,
        showRemoteCursor: cursorVisible,
        device: activeDev,
        activeEndpoint: endpoint,
        landscape: isLandscape,
        fpsReal: currentFps,
        rttMs: currentRtt,
      } = propsRef.current;

      const minInterval = 1000 / Math.min(60, vid.fps);
      if (now - lastDraw < minInterval) return;
      lastDraw = now;

      const targetW = isLandscape ? 680 : 360;
      const targetH = isLandscape ? 380 : 740;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const extUrl = externalFrameUrlRef.current;
      if (extUrl && extUrl !== loadedUrl) {
        loadedUrl = extUrl;
        loadedExternalImg.src = extUrl;
      }

      if (status !== 'connected' || !activeDev) {
        ctx.fillStyle = '#04070F';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 1;
        ctx.strokeRect(12, 12, targetW - 24, targetH - 24);
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 15px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Transmisión en espera', targetW / 2, targetH / 2 - 12);
        ctx.fillStyle = '#64748B';
        ctx.font = '400 12px "DM Sans", sans-serif';
        ctx.fillText('Empareja vía QR StreamSync o IP manual', targetW / 2, targetH / 2 + 12);
        return;
      }

      if (extUrl && loadedExternalImg.complete && loadedExternalImg.naturalWidth > 0) {
        ctx.drawImage(loadedExternalImg, 0, 0, targetW, targetH);
      } else {
        const bgGrad = ctx.createLinearGradient(0, 0, 0, targetH);
        bgGrad.addColorStop(0, '#060C1A');
        bgGrad.addColorStop(0.55, '#040812');
        bgGrad.addColorStop(1, '#02040A');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, targetW, targetH);

        ctx.strokeStyle = 'rgba(34, 211, 238, 0.065)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx < targetW; gx += 32) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, targetH);
          ctx.stroke();
        }
        for (let gy = 0; gy < targetH; gy += 32) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(targetW, gy);
          ctx.stroke();
        }

        const dateStr = new Date().toLocaleTimeString('es-ES', {
          hour: '2-digit',
          minute: '2-digit',
        });
        ctx.fillStyle = '#E2E8F0';
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(dateStr, 20, 26);

        const islandW = 166;
        const islandX = (targetW - islandW) / 2;
        ctx.fillStyle = '#03060C';
        ctx.beginPath();
        ctx.roundRect(islandX, 11, islandW, 24, 12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#22D3EE';
        ctx.beginPath();
        ctx.arc(islandX + 16, 23, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '500 10.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`${currentFps || vid.fps} fps · ${currentRtt || 4} ms`, islandX + 27, 26.5);

        ctx.fillStyle = '#94A3B8';
        ctx.textAlign = 'right';
        ctx.fillText(`${activeDev.batteryPct ?? 84}%`, targetW - 20, 26);

        const pad = 20;
        const cardW = targetW - pad * 2;
        ctx.fillStyle = '#091124';
        ctx.beginPath();
        ctx.roundRect(pad, 54, cardW, 88, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
        ctx.stroke();

        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'left';
        ctx.font = '600 14.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(endpoint.name || activeDev.name, pad + 16, 80);
        ctx.fillStyle = '#22D3EE';
        ctx.font = '500 11.5px "JetBrains Mono", monospace';
        ctx.fillText(`${endpoint.ip}:${endpoint.port} · ${endpoint.mode}`, pad + 16, 102);
        ctx.fillStyle = '#64748B';
        ctx.font = '400 11px "DM Sans", sans-serif';
        ctx.fillText(
          `${vid.resolution} · ${vid.codec} · Activo: ${activeAppRef.current.toUpperCase()}`,
          pad + 16,
          124
        );

        const apps: Array<{ id: 'home' | 'gallery' | 'player' | 'notes'; title: string; sub: string; accent: string }> = [
          { id: 'home', title: 'StreamSync', sub: `TCP ${endpoint.port}`, accent: '#22D3EE' },
          { id: 'gallery', title: 'Galería HDR', sub: 'Baja latencia', accent: '#60A5FA' },
          { id: 'player', title: 'Reproductor', sub: 'Audio Sync', accent: '#34D399' },
          { id: 'notes', title: 'Notas / Input', sub: 'Teclado remoto', accent: '#FBBF24' },
        ];

        const cols = isLandscape ? 4 : 2;
        const gap = 12;
        const tileW = (cardW - gap * (cols - 1)) / cols;
        const tileH = isLandscape ? 92 : 96;
        const startY = 158;

        apps.forEach((app, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const tx = pad + col * (tileW + gap);
          const ty = startY + row * (tileH + gap);
          const isSelected = activeAppRef.current === app.id;

          ctx.fillStyle = isSelected ? '#0F1E3A' : '#081020';
          ctx.beginPath();
          ctx.roundRect(tx, ty, tileW, tileH, 12);
          ctx.fill();
          ctx.strokeStyle = isSelected ? '#22D3EE' : '#1E293B';
          ctx.lineWidth = isSelected ? 1.5 : 1;
          ctx.stroke();

          ctx.fillStyle = app.accent;
          ctx.beginPath();
          ctx.roundRect(tx + 12, ty + 14, 24, 24, 7);
          ctx.fill();

          ctx.fillStyle = '#F1F5F9';
          ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(app.title, tx + 12, ty + 58);

          ctx.fillStyle = '#64748B';
          ctx.font = '400 10.5px "DM Sans", sans-serif';
          ctx.fillText(app.sub, tx + 12, ty + 76);
        });

        const waveY = isLandscape ? 276 : 388 + scrollOffsetRef.current;
        if (waveY < targetH - 70) {
          ctx.fillStyle = '#081020';
          ctx.beginPath();
          ctx.roundRect(pad, waveY, cardW, 120, 12);
          ctx.fill();
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.2)';
          ctx.stroke();

          ctx.fillStyle = '#94A3B8';
          ctx.font = '500 11px "JetBrains Mono", monospace';
          ctx.fillText('SEÑAL DE VIDEO EN TIEMPO REAL', pad + 14, waveY + 24);

          ctx.strokeStyle = '#22D3EE';
          ctx.lineWidth = 2;
          ctx.beginPath();
          const phase = now * 0.004;
          for (let px = 0; px <= cardW - 28; px += 4) {
            const amp = Math.sin(px * 0.045 + phase) * 18 + Math.cos(px * 0.02 - phase * 1.4) * 8;
            const py = waveY + 68 + amp;
            if (px === 0) ctx.moveTo(pad + 14 + px, py);
            else ctx.lineTo(pad + 14 + px, py);
          }
          ctx.stroke();

          if (lastRemoteTextRef.current) {
            ctx.fillStyle = '#E2E8F0';
            ctx.font = '500 12px "JetBrains Mono", monospace';
            ctx.fillText(`Input: "${lastRemoteTextRef.current.slice(0, 32)}"`, pad + 14, waveY + 105);
          }
        }

        const nav = lastNavActionRef.current;
        if (nav && now - nav.at < 2600) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
          ctx.beginPath();
          ctx.roundRect(targetW / 2 - 96, targetH - 86, 192, 32, 8);
          ctx.fill();
          ctx.strokeStyle = '#22D3EE';
          ctx.stroke();
          ctx.fillStyle = '#E0F2FE';
          ctx.font = '500 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(nav.label, targetW / 2, targetH - 66);
        }

        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.roundRect(targetW / 2 - 48, targetH - 16, 96, 4, 2);
        ctx.fill();
      }

      const nowEpoch = Date.now();
      const events = touchEventsRef.current;
      for (const ev of events) {
        const age = nowEpoch - ev.timestamp;
        if (age > 650) continue;
        const progress = age / 650;
        const cx = ev.x * targetW;
        const cy = ev.y * targetH;
        ctx.strokeStyle = `rgba(34, 211, 238, ${1 - progress})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 8 + progress * 24, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (cursorVisible) {
        const rx = remoteCursorRef.current.x * targetW;
        const ry = remoteCursorRef.current.y * targetH;
        ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
        ctx.beginPath();
        ctx.arc(rx, ry, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22D3EE';
        ctx.beginPath();
        ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    canvasRef,
    externalFrameUrlRef,
    lastNavActionRef,
    lastRemoteTextRef,
    remoteCursorRef,
    touchEventsRef,
  ]);

  const mapPointerToNormalized = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clampNormalized((e.clientX - rect.left) / Math.max(1, rect.width));
    const ny = clampNormalized((e.clientY - rect.top) / Math.max(1, rect.height));
    return { x: nx, y: ny };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (connectionStatus !== 'connected') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isPointerDownRef.current = true;
    const { x, y } = mapPointerToNormalized(e);
    remoteCursorRef.current = { x, y };

    if (y > 0.2 && y < 0.5) {
      if (x < 0.5 && y < 0.35) activeAppRef.current = 'home';
      else if (x >= 0.5 && y < 0.35) activeAppRef.current = 'gallery';
      else if (x < 0.5 && y >= 0.35) activeAppRef.current = 'player';
      else activeAppRef.current = 'notes';
    }

    if (e.button === 2) {
      onSendPacket({
        type: 'TOUCH',
        action: 'RIGHT_CLICK',
        x,
        y,
        pointerId: e.pointerId,
        timestamp: Date.now(),
      });
      return;
    }

    onSendPacket({
      type: 'TOUCH',
      action: 'TAP',
      x,
      y,
      pointerId: e.pointerId,
      timestamp: Date.now(),
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current || connectionStatus !== 'connected') return;
    const { x, y } = mapPointerToNormalized(e);
    const dx = Math.round((x - remoteCursorRef.current.x) * 1000);
    const dy = Math.round((y - remoteCursorRef.current.y) * 1000);
    onSendPacket({
      type: 'TOUCH',
      action: 'MOVE',
      x,
      y,
      dx,
      dy,
      pointerId: e.pointerId,
      timestamp: Date.now(),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    const { x, y } = mapPointerToNormalized(e);
    onSendPacket({
      type: 'TOUCH',
      action: 'UP',
      x,
      y,
      pointerId: e.pointerId,
      timestamp: Date.now(),
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (connectionStatus !== 'connected') return;
    scrollOffsetRef.current = Math.max(
      -90,
      Math.min(60, scrollOffsetRef.current - Math.sign(e.deltaY) * 18)
    );
    const rect = e.currentTarget.getBoundingClientRect();
    const x = clampNormalized((e.clientX - rect.left) / Math.max(1, rect.width));
    const y = clampNormalized((e.clientY - rect.top) / Math.max(1, rect.height));
    onSendPacket({
      type: 'TOUCH',
      action: 'SCROLL',
      x,
      y,
      dx: 0,
      dy: Math.round(e.deltaY),
      timestamp: Date.now(),
    });
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <section
      className={`flex flex-col bg-[#080D1A] border border-cyan-500/20 rounded-2xl overflow-hidden shadow-[0_0_28px_rgba(34,211,238,0.06)] ${
        expanded ? 'lg:col-span-12' : ''
      }`}
    >
      {/* Viewport toolbar */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 border-b border-cyan-500/15 bg-[#050914]">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              connectionStatus === 'connected'
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                : connectionStatus === 'connecting'
                  ? 'bg-amber-400'
                  : 'bg-slate-600'
            }`}
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              {activeEndpoint.name || device?.name || 'Sin dispositivo activo'}
            </h2>
            <p className="text-[11px] text-cyan-300/80 font-mono tabular-nums truncate">
              IP {activeEndpoint.ip} · Port {activeEndpoint.port} · {connectionModeLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isRecording ? (
            <button
              type="button"
              onClick={onStopRecording}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-medium shadow-[0_0_14px_rgba(244,63,94,0.4)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Detener ({formatTimer(recordingSeconds)})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartRecording}
              disabled={connectionStatus !== 'connected'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 text-xs font-semibold neon-glow-btn transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" />
              <span>Grabar pantalla</span>
            </button>
          )}

          <button
            type="button"
            onClick={onTakeScreenshot}
            disabled={connectionStatus !== 'connected'}
            aria-label="Tomar captura de pantalla"
            title="Tomar captura PNG"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-500/25 bg-[#0B1224] hover:border-cyan-400/50 disabled:opacity-40 text-cyan-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Captura</span>
          </button>

          <button
            type="button"
            onClick={() => setLandscape((v) => !v)}
            aria-label="Rotar orientación de pantalla"
            title="Rotar pantalla"
            className="p-2 rounded-lg border border-cyan-500/25 bg-[#0B1224] hover:border-cyan-400/50 text-cyan-200 transition-colors cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleAudio}
            aria-label={audioEnabled ? 'Silenciar audio remoto' : 'Activar audio remoto'}
            title={audioEnabled ? 'Audio activo' : 'Audio silenciado'}
            className="p-2 rounded-lg border border-cyan-500/25 bg-[#0B1224] hover:border-cyan-400/50 text-cyan-200 transition-colors cursor-pointer"
          >
            {audioEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Contraer vista de pantalla' : 'Expandir vista de pantalla'}
            title={expanded ? 'Vista normal' : 'Expandir visor'}
            className="p-2 rounded-lg border border-cyan-500/25 bg-[#0B1224] hover:border-cyan-400/50 text-cyan-200 transition-colors cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Precise Connection Identity Strip: Name, IP, Port, Transport & ADB Status */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2 border-b border-cyan-500/15 bg-[#04070F] text-[11px] font-mono">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-slate-500 shrink-0">Nombre:</span>
          <span className="text-slate-100 font-semibold truncate">{activeEndpoint.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-slate-500">IP:</span>
          <span className="text-cyan-300">{activeEndpoint.ip}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-slate-500">Puerto:</span>
          <span className="text-cyan-300">{activeEndpoint.port}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-slate-500">Ejecución:</span>
          <span className={adbState.serials.length > 0 ? 'text-emerald-400' : 'text-amber-300/90'}>
            {adbState.serials.length > 0 ? 'ADB Activo' : 'Accesibilidad Móvil'}
          </span>
        </div>
      </div>

      {/* Live WebRTC Metrics & On-the-Fly Resolution/Codec Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 border-b border-cyan-500/15 bg-[#04070F]">
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-cyan-100">
          <span>{fpsReal || 0} fps</span>
          <span aria-hidden="true" className="text-cyan-500/40">·</span>
          <span>{bitrateMbps.toFixed(1)} Mbps</span>
          <span aria-hidden="true" className="text-cyan-500/40">·</span>
          <span>{rttMs > 0 ? `${rttMs} ms` : '--'}</span>
          {webrtcState === 'reconnecting' && (
            <>
              <span aria-hidden="true" className="text-cyan-500/40">·</span>
              <span className="text-amber-400">Reconectando ({reconnectAttempt})</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Resolución en tiempo real"
            value={videoConfig.resolution}
            onChange={(e) =>
              onQuickReconfigure({
                preset: 'custom',
                resolution: e.target.value as VideoResolution,
              })
            }
            className="px-2.5 py-1 rounded-lg bg-[#080E1E] border border-cyan-500/25 text-xs font-mono text-cyan-300 focus:border-cyan-400 focus:outline-none cursor-pointer"
          >
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
            <option value="1440p">1440p</option>
          </select>

          <select
            aria-label="Códec de video en tiempo real"
            value={videoConfig.codec}
            onChange={(e) =>
              onQuickReconfigure({
                preset: 'custom',
                codec: e.target.value as VideoCodec,
              })
            }
            className="px-2.5 py-1 rounded-lg bg-[#080E1E] border border-cyan-500/25 text-xs font-mono text-cyan-300 focus:border-cyan-400 focus:outline-none cursor-pointer"
          >
            <option value="H264_LL">H.264 LL</option>
            <option value="H265_HEVC">H.265 HEVC</option>
            <option value="AV1">AV1</option>
          </select>
        </div>
      </div>

      {/* Frameless Edge-to-Edge Screen Canvas Stage (Sin marco) */}
      <div className="relative flex-1 flex flex-col items-center justify-center p-4 min-h-[450px] bg-[#04070F]">
        <div
          className={`relative rounded-xl overflow-hidden border border-cyan-400/35 shadow-[0_0_32px_rgba(34,211,238,0.14)] transition-all duration-200 ${
            landscape ? 'w-full max-w-[660px]' : 'w-full max-w-[295px]'
          }`}
        >
          <canvas
            ref={canvasRef}
            data-testid="android-screen-canvas"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onWheel={handleWheel}
            className="w-full h-auto block cursor-crosshair touch-none select-none"
          />

          {connectionStatus === 'disconnected' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/85 backdrop-blur-xs p-6 text-center">
              <WifiOff className="w-8 h-8 text-cyan-400/70" />
              <p className="text-sm font-medium text-slate-200">
                Conexión pausada con el dispositivo
              </p>
              <button
                type="button"
                onClick={onReconnect}
                className="px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold neon-glow-btn transition-all cursor-pointer"
              >
                Reconectar ahora
              </button>
            </div>
          )}
        </div>

        <p className="mt-3 text-xs text-slate-500 text-center">
          Visor sin marco · Haz clic o arrastra sobre la pantalla para inyectar toques en tiempo real.
        </p>
      </div>
    </section>
  );
};
