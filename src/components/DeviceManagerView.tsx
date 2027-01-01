import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Cast,
  Check,
  CheckCircle2,
  Copy,
  ImageUp,
  Monitor,
  Network,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Smartphone,
  Star,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import { ConnectedPeerSummary, NetworkBridgeInfo } from '../hooks/useScreencastBridge';
import {
  AndroidDevice,
  ConnectionMode,
  DeviceProtocol,
  ParsedQrPairing,
  buildQrPairingPayload,
  parseQrPairingPayload,
  validateDeviceAddress,
} from '../lib/protocol';

interface DeviceManagerViewProps {
  devices: AndroidDevice[];
  activeDeviceId: string | null;
  connectionStatus: 'disconnected' | 'connecting' | 'connected';
  networkInfo: NetworkBridgeInfo;
  incomingPeers: ConnectedPeerSummary[];
  onConnect: (device: AndroidDevice) => void;
  onDisconnect: () => void;
  onAddDevice: (device: Omit<AndroidDevice, 'id'>) => AndroidDevice;
  onRemoveDevice: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onUpdateLatency: (id: string, latencyMs: number | null, reachable: boolean) => void;
}

export const DeviceManagerView: React.FC<DeviceManagerViewProps> = ({
  devices,
  activeDeviceId,
  connectionStatus,
  networkInfo,
  incomingPeers,
  onConnect,
  onDisconnect,
  onAddDevice,
  onRemoveDevice,
  onToggleFavorite,
  onUpdateLatency,
}) => {
  const [castMode, setCastMode] = useState<ConnectionMode>('transmit');
  const [searchQuery, setSearchQuery] = useState('');
  const [probingId, setProbingId] = useState<string | null>(null);
  const [isScanningAll, setIsScanningAll] = useState(false);

  // Manual IP modal state
  const [showIpModal, setShowIpModal] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualIp, setManualIp] = useState('');
  const [manualPort, setManualPort] = useState('45454');
  const [manualProtocol, setManualProtocol] = useState<DeviceProtocol>('TCP_45454');
  const [formError, setFormError] = useState<string | null>(null);

  // QR modal state (Generate StreamSync QR + Scan/Decode Mobile QR)
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrTab, setQrTab] = useState<'generate' | 'scan'>('generate');
  const [qrStationName, setQrStationName] = useState(networkInfo.stationName || 'ScreenCast-Studio-PC');
  const [qrHostIp, setQrHostIp] = useState(networkInfo.lanIps[0] || '192.168.1.188');
  const [qrPort, setQrPort] = useState(String(networkInfo.tcpPort || 45454));
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrPayloadText, setQrPayloadText] = useState('');
  const [qrLoading, setQrLoading] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);

  // Scanner state
  const [scanInput, setScanInput] = useState('');
  const [decodedQr, setDecodedQr] = useState<ParsedQrPairing | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (networkInfo.lanIps.length > 0 && (qrHostIp === '192.168.1.188' || qrHostIp === '127.0.0.1')) {
      setQrHostIp(networkInfo.lanIps[0]);
    }
    if (networkInfo.stationName) {
      setQrStationName(networkInfo.stationName);
    }
  }, [networkInfo.lanIps, networkInfo.stationName, qrHostIp]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!showQrModal || qrTab !== 'scan') {
      stopCamera();
    }
  }, [qrTab, showQrModal]);

  const generateStreamSyncQr = async (hostIp: string, portNum: number, name: string) => {
    setQrLoading(true);
    try {
      const res = await fetch('/api/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: hostIp,
          port: portNum,
          name,
          format: 'streamsync',
        }),
      });
      const data = (await res.json()) as { dataUrl?: string; payload?: string };
      setQrDataUrl(data.dataUrl ?? null);
      setQrPayloadText(data.payload ?? buildQrPairingPayload(hostIp, portNum, name));
    } catch {
      setQrDataUrl(null);
      setQrPayloadText(buildQrPairingPayload(hostIp, portNum, name));
    } finally {
      setQrLoading(false);
    }
  };

  const openQrPairing = async (initialTab: 'generate' | 'scan' = 'generate') => {
    setShowQrModal(true);
    setQrTab(initialTab);
    setScanError(null);
    setDecodedQr(null);
    const defaultHost = networkInfo.lanIps[0] || qrHostIp || '192.168.1.188';
    setQrHostIp(defaultHost);
    await generateStreamSyncQr(defaultHost, Number(qrPort) || 45454, qrStationName);
  };

  const handleDecodeQrString = (raw: string) => {
    setScanInput(raw);
    const parsed = parseQrPairingPayload(raw);
    if (parsed) {
      setDecodedQr(parsed);
      setScanError(null);
    } else {
      setDecodedQr(null);
      if (raw.trim()) {
        setScanError('Formato no reconocido. Usa StreamSync:<Nombre>:<IP>:<Puerto> o sube la foto del QR.');
      }
    }
  };

  const handleQrImageUpload = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setScanError(null);
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setScanError('No se pudo procesar la imagen del QR.');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (!code || !code.data) {
          setScanError('No se detectó ningún código QR legible en la imagen.');
          return;
        }
        handleDecodeQrString(code.data);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScanError('No se pudo abrir la imagen seleccionada.');
    };
    img.src = objectUrl;
  };

  const startCameraScan = async () => {
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError('Cámara no disponible en este navegador. Sube una captura o pega el código.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setScanError('Permiso de cámara denegado o sin cámara activa. Usa "Subir captura del QR".');
    }
  };

  useEffect(() => {
    if (!cameraActive) return;
    let rafId = 0;
    const canvas = document.createElement('canvas');
    const tick = () => {
      const video = videoRef.current;
      if (video && video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code?.data) {
            handleDecodeQrString(code.data);
            stopCamera();
            return;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cameraActive]);

  const confirmPairDecodedDevice = () => {
    if (!decodedQr) return;
    const created = onAddDevice({
      name: decodedQr.name,
      model: 'Android StreamSync · QR Emparejado',
      osLabel: `TCP ${decodedQr.port}`,
      ip: decodedQr.ip,
      port: decodedQr.port,
      protocol: decodedQr.protocol,
      channel: 'TCP Direct',
      status: 'online',
      latencyMs: null,
      favorite: true,
    });
    stopCamera();
    setShowQrModal(false);
    onConnect(created);
  };

  const filteredDevices = devices.filter((d) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.ip.toLowerCase().includes(q) ||
      String(d.port).includes(q) ||
      d.model.toLowerCase().includes(q) ||
      d.channel.toLowerCase().includes(q)
    );
  });

  const probeSingleDevice = async (device: AndroidDevice) => {
    setProbingId(device.id);
    try {
      const res = await fetch('/api/devices/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip: device.ip, port: device.port }),
      });
      const data = (await res.json()) as { reachable?: boolean; latencyMs?: number | null };
      onUpdateLatency(device.id, data.latencyMs ?? null, Boolean(data.reachable));
    } catch {
      onUpdateLatency(device.id, null, false);
    } finally {
      setProbingId(null);
    }
  };

  const scanAllDevices = async () => {
    setIsScanningAll(true);
    await Promise.all(devices.map((d) => probeSingleDevice(d)));
    setIsScanningAll(false);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const portNum = Number(manualPort);
    const check = validateDeviceAddress(manualIp, portNum);
    if (!check.valid) {
      setFormError(check.error || 'Dirección inválida.');
      return;
    }

    const cleanName = manualName.trim() || `StreamSync-${manualIp.trim()}`;
    const channelMap: Record<DeviceProtocol, AndroidDevice['channel']> = {
      TCP_45454: 'TCP Direct',
      WEBSOCKET: 'NSD',
      NSD_CAST: 'Cast OS',
      WEBRTC: 'NSD',
    };

    const created = onAddDevice({
      name: cleanName,
      model: 'Android ScreenCast Host',
      osLabel: `Puerto ${portNum}`,
      ip: manualIp.trim(),
      port: portNum,
      protocol: manualProtocol,
      channel: channelMap[manualProtocol],
      status: 'online',
      latencyMs: null,
      favorite: false,
    });

    setFormError(null);
    setManualName('');
    setManualIp('');
    setManualPort('45454');
    setShowIpModal(false);
    void probeSingleDevice(created);
  };

  return (
    <div className="space-y-6">
      {/* Top Mode & Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-50">
            Gestión de dispositivos y emparejamiento StreamSync
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Conecta tu móvil Android mediante QR compatible con StreamSync, escaneo directo o TCP 45454.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center p-1 rounded-xl bg-[#04070F] border border-cyan-500/20">
            <button
              type="button"
              onClick={() => setCastMode('transmit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                castMode === 'transmit'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Cast className="w-3.5 h-3.5" />
              <span>Transmitir</span>
            </button>
            <button
              type="button"
              onClick={() => setCastMode('receiver')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                castMode === 'receiver'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Receptor TV</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void openQrPairing('generate')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-cyan-500/35 bg-[#0B1429] hover:bg-[#112040] text-cyan-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-cyan-400" />
            <span>QR StreamSync</span>
          </button>

          <button
            type="button"
            onClick={() => void openQrPairing('scan')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-cyan-500/35 bg-[#0B1429] hover:bg-[#112040] text-cyan-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <ScanLine className="w-4 h-4 text-cyan-400" />
            <span>Leer QR Móvil</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowIpModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold neon-glow-btn transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>IP manual</span>
          </button>
        </div>
      </div>

      {/* Precise Local TCP 45454 Station Endpoint Card */}
      <div className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Estación PC (Nombre)</div>
          <div className="text-sm font-mono font-semibold text-cyan-300 truncate">
            {networkInfo.stationName}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">IP LAN Detectada</div>
          <div className="text-sm font-mono font-semibold text-slate-100">
            {networkInfo.lanIps[0] || '127.0.0.1'}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Puerto TCP Listener</div>
          <div className="text-sm font-mono font-semibold text-emerald-400">
            :{networkInfo.tcpPort} · {networkInfo.tcpServerListening ? 'Escuchando' : 'En espera'}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Móviles enlazados al PC</div>
          <div className="text-sm font-mono text-slate-200">
            {incomingPeers.length > 0
              ? `${incomingPeers[0].name} (${incomingPeers[0].ip}:${incomingPeers[0].port})`
              : 'Esperando conexión QR/TCP'}
          </div>
        </div>
      </div>

      {/* Filter & Discovery Strip */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar por nombre, IP, puerto o protocolo..."
            aria-label="Filtrar dispositivos"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#080D1A] border border-cyan-500/20 focus:border-cyan-400 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <button
          type="button"
          onClick={scanAllDevices}
          disabled={isScanningAll}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-cyan-500/25 bg-[#080D1A] hover:bg-[#0D162B] text-xs font-medium text-cyan-200 transition-colors whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isScanningAll ? 'animate-spin' : ''}`} />
          <span>{isScanningAll ? 'Sondeando red...' : 'Sondear disponibilidad TCP'}</span>
        </button>
      </div>

      {/* Device Table */}
      <div className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl overflow-hidden">
        {filteredDevices.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Network className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-200">
              No se encontraron dispositivos con "{searchQuery}"
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              Limpiar filtro
            </button>
          </div>
        ) : (
          <div className="divide-y divide-cyan-500/10">
            {filteredDevices.map((dev) => {
              const isActive = dev.id === activeDeviceId && connectionStatus === 'connected';
              const isTv = dev.channel === 'AirPlay' || dev.channel === 'Cast OS';
              return (
                <div
                  key={dev.id}
                  data-testid={`device-row-${dev.ip}`}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-5 py-4 hover:bg-[#0E172E]/70 transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#0D1A33] border border-cyan-500/25 flex items-center justify-center shrink-0 text-cyan-400">
                      {isTv ? <Tv className="w-5 h-5" /> : dev.isVirtualLoopback ? <Monitor className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-100 truncate">
                          {dev.name}
                        </h3>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Enlazado</span>
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-400">
                        <span className="text-cyan-300">IP: {dev.ip}</span>
                        <span>·</span>
                        <span className="text-cyan-300">Port: {dev.port}</span>
                        <span>·</span>
                        <span>{dev.channel}</span>
                        <span>·</span>
                        <span className="text-slate-500">{dev.model}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="text-right mr-2">
                      <div className="text-xs font-mono tabular-nums text-slate-200">
                        {dev.latencyMs !== null ? `${dev.latencyMs} ms` : 'Sin sondeo'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {dev.status === 'online' ? 'Disponible' : dev.status === 'offline' ? 'Fuera de línea' : 'Transmitiendo'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(dev.id)}
                      aria-label={`Marcar favorito ${dev.name}`}
                      className="p-2 rounded-lg border border-slate-800 hover:bg-slate-800/70 text-slate-400 transition-colors cursor-pointer"
                    >
                      <Star
                        className={`w-4 h-4 ${dev.favorite ? 'fill-amber-400 text-amber-400' : ''}`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => probeSingleDevice(dev)}
                      disabled={probingId === dev.id}
                      className="px-3 py-2 rounded-lg border border-cyan-500/25 bg-[#04070F] hover:bg-[#0E172E] text-xs font-medium text-cyan-200 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {probingId === dev.id ? 'Probando...' : 'Probar TCP'}
                    </button>

                    {isActive ? (
                      <button
                        type="button"
                        onClick={onDisconnect}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Desconectar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onConnect(dev)}
                        className="px-3.5 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-xs font-semibold text-slate-950 neon-glow-btn transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Conectar
                      </button>
                    )}

                    {!dev.isVirtualLoopback && (
                      <button
                        type="button"
                        onClick={() => onRemoveDevice(dev.id)}
                        aria-label={`Eliminar ${dev.name}`}
                        className="p-2 rounded-lg border border-slate-800 hover:bg-rose-950/50 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Manual IP Modal */}
      {showIpModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-ip-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-[#080D1A] border border-cyan-500/30 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="manual-ip-title" className="text-base font-semibold text-slate-100">
                Añadir dispositivo por IP manual
              </h2>
              <button
                type="button"
                aria-label="Cerrar diálogo IP manual"
                onClick={() => setShowIpModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div>
                <label htmlFor="manual-device-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Nombre del equipo
                </label>
                <input
                  id="manual-device-name"
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Ej. StreamSync-25100RA69G"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-sm text-slate-100"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor="manual-device-ip" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Dirección IP o Hostname
                  </label>
                  <input
                    id="manual-device-ip"
                    type="text"
                    value={manualIp}
                    onChange={(e) => {
                      setManualIp(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="192.168.1.95"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-sm font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="manual-device-port" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Puerto
                  </label>
                  <input
                    id="manual-device-port"
                    type="number"
                    value={manualPort}
                    onChange={(e) => setManualPort(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-sm font-mono text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="manual-device-proto" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Protocolo de transporte
                </label>
                <select
                  id="manual-device-proto"
                  value={manualProtocol}
                  onChange={(e) => setManualProtocol(e.target.value as DeviceProtocol)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-sm text-slate-100"
                >
                  <option value="TCP_45454">TCP 45454 (Control + Host Kotlin)</option>
                  <option value="WEBSOCKET">WebSocket Low-Latency</option>
                  <option value="NSD_CAST">NSD / Cast OS</option>
                </select>
              </div>

              {formError && (
                <p role="alert" className="text-xs text-rose-400 font-medium">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowIpModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Guardar dispositivo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bidirectional StreamSync QR Modal (Generate + Scan Mobile QR) */}
      {showQrModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-lg bg-[#080D1A] border border-cyan-500/35 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="qr-modal-title" className="text-base font-semibold text-slate-100">
                Emparejamiento StreamSync por Código QR
              </h2>
              <button
                type="button"
                aria-label="Cerrar diálogo QR"
                onClick={() => {
                  stopCamera();
                  setShowQrModal(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Sub-tabs */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#04070F] border border-cyan-500/20">
              <button
                type="button"
                onClick={() => setQrTab('generate')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  qrTab === 'generate'
                    ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                QR del PC (para el Móvil)
              </button>
              <button
                type="button"
                onClick={() => setQrTab('scan')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  qrTab === 'scan'
                    ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Leer QR del Móvil
              </button>
            </div>

            {qrTab === 'generate' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="qr-name-input" className="block text-[11px] text-slate-400 mb-1">
                      Nombre de estación
                    </label>
                    <input
                      id="qr-name-input"
                      type="text"
                      value={qrStationName}
                      onChange={(e) => setQrStationName(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#04070F] border border-cyan-500/25 text-xs font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="qr-ip-input" className="block text-[11px] text-slate-400 mb-1">
                      IP LAN del PC
                    </label>
                    <input
                      id="qr-ip-input"
                      type="text"
                      list="lan-ip-options"
                      value={qrHostIp}
                      onChange={(e) => setQrHostIp(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#04070F] border border-cyan-500/25 text-xs font-mono text-slate-100"
                    />
                    <datalist id="lan-ip-options">
                      {networkInfo.lanIps.map((ip) => (
                        <option key={ip} value={ip} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label htmlFor="qr-port-input" className="block text-[11px] text-slate-400 mb-1">
                      Puerto TCP
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="qr-port-input"
                        type="number"
                        value={qrPort}
                        onChange={(e) => setQrPort(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-[#04070F] border border-cyan-500/25 text-xs font-mono text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void generateStreamSyncQr(qrHostIp, Number(qrPort) || 45454, qrStationName)
                        }
                        className="px-2.5 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Aplicar
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center p-5 rounded-2xl bg-white min-h-[250px]">
                  {qrLoading ? (
                    <span className="text-xs text-slate-700">Generando QR StreamSync...</span>
                  ) : qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Código QR StreamSync para escanear desde Android"
                      className="w-52 h-52"
                    />
                  ) : (
                    <span className="text-xs text-rose-600">No se pudo generar el QR.</span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25">
                  <code className="text-xs font-mono text-cyan-300 truncate">{qrPayloadText}</code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(qrPayloadText);
                      setCopiedPayload(true);
                      window.setTimeout(() => setCopiedPayload(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E172E] text-xs text-cyan-200 cursor-pointer shrink-0"
                  >
                    {copiedPayload ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPayload ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>

                <p className="text-xs text-slate-400 text-center">
                  Formato oficial <strong className="text-cyan-300">StreamSync:Nombre:IP:Puerto</strong>. Escanea este QR en tu app móvil con <strong className="text-slate-200">Escanear QR</strong>.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#04070F] hover:bg-[#0D162B] border border-cyan-500/30 text-xs font-medium text-cyan-200 cursor-pointer">
                    <ImageUp className="w-4 h-4 text-cyan-400" />
                    <span>Subir captura del QR</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleQrImageUpload(e.target.files)}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => (cameraActive ? stopCamera() : void startCameraScan())}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#04070F] hover:bg-[#0D162B] border border-cyan-500/30 text-xs font-medium text-cyan-200 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-cyan-400" />
                    <span>{cameraActive ? 'Detener cámara' : 'Usar cámara'}</span>
                  </button>
                </div>

                {cameraActive && (
                  <div className="rounded-xl overflow-hidden border border-cyan-400/40 bg-black aspect-video">
                    <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
                  </div>
                )}

                <div>
                  <label htmlFor="qr-paste-input" className="block text-xs text-slate-400 mb-1.5">
                    O pega el texto / dirección StreamSync del móvil:
                  </label>
                  <input
                    id="qr-paste-input"
                    type="text"
                    value={scanInput}
                    onChange={(e) => handleDecodeQrString(e.target.value)}
                    placeholder="StreamSync:StreamSync-25100RA69G:192.168.1.95:45454"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-xs font-mono text-slate-100"
                  />
                </div>

                {scanError && (
                  <p role="alert" className="text-xs text-rose-400">
                    {scanError}
                  </p>
                )}

                {decodedQr && (
                  <div
                    data-testid="decoded-qr-preview"
                    className="p-4 rounded-xl bg-[#04070F] border border-emerald-500/40 space-y-3"
                  >
                    <div className="text-xs font-semibold text-emerald-400">
                      QR StreamSync detectado correctamente
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                      <div>
                        <span className="text-slate-500 block text-[10px]">NOMBRE</span>
                        <span className="text-slate-100">{decodedQr.name}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">IP LAN</span>
                        <span className="text-cyan-300">{decodedQr.ip}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">PUERTO</span>
                        <span className="text-cyan-300">{decodedQr.port}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={confirmPairDecodedDevice}
                      className="w-full py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold neon-glow-btn cursor-pointer"
                    >
                      Emparejar y conectar ahora
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
