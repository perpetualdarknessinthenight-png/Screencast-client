import React, { useState } from 'react';
import {
  Cast,
  CheckCircle2,
  Monitor,
  Network,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Smartphone,
  Star,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import {
  AndroidDevice,
  ConnectionMode,
  DeviceProtocol,
  validateDeviceAddress,
} from '../lib/protocol';

interface DeviceManagerViewProps {
  devices: AndroidDevice[];
  activeDeviceId: string | null;
  connectionStatus: 'disconnected' | 'connecting' | 'connected';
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

  // QR modal state
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrPayloadText, setQrPayloadText] = useState('');
  const [qrLoading, setQrLoading] = useState(false);

  const filteredDevices = devices.filter((d) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.ip.toLowerCase().includes(q) ||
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

  const openQrPairing = async () => {
    setShowQrModal(true);
    setQrLoading(true);
    try {
      const host = window.location.hostname || '192.168.1.100';
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?role=android-host`;
      const res = await fetch('/api/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host,
          port: 45454,
          token: 'sc-studio-pair',
          wsUrl,
        }),
      });
      const data = (await res.json()) as { dataUrl?: string; payload?: string };
      setQrDataUrl(data.dataUrl ?? null);
      setQrPayloadText(data.payload ?? '');
    } catch {
      setQrDataUrl(null);
    } finally {
      setQrLoading(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const portNum = Number(manualPort);
    const check = validateDeviceAddress(manualIp, portNum);
    if (!check.valid) {
      setFormError(check.error || 'Dirección inválida.');
      return;
    }

    const cleanName = manualName.trim() || `Dispositivo ${manualIp.trim()}`;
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
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-50">
            Gestión de dispositivos y red local
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Empareja teléfonos Android Kotlin, receptores Cast OS o hosts TCP 45454 en tu LAN.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Transmitir / Receptor TV Toggle */}
          <div className="flex items-center p-1 rounded-xl bg-[#090E1A] border border-slate-800">
            <button
              type="button"
              onClick={() => setCastMode('transmit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                castMode === 'transmit'
                  ? 'bg-sky-500 text-slate-950'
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
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Receptor TV</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openQrPairing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-700 bg-[#111A2E] hover:bg-[#17233D] text-slate-100 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-sky-400" />
            <span>Código QR</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowIpModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>IP manual</span>
          </button>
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
            placeholder="Filtrar por nombre, IP, modelo o protocolo..."
            aria-label="Filtrar dispositivos"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0E1525] border border-slate-800 focus:border-sky-500 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <button
          type="button"
          onClick={scanAllDevices}
          disabled={isScanningAll}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-800 bg-[#0E1525] hover:bg-[#141E33] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${isScanningAll ? 'animate-spin' : ''}`} />
          <span>{isScanningAll ? 'Sondeando red...' : 'Sondear disponibilidad TCP'}</span>
        </button>
      </div>

      {/* Device Table */}
      <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl overflow-hidden">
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
          <div className="divide-y divide-slate-800/80">
            {filteredDevices.map((dev) => {
              const isActive = dev.id === activeDeviceId && connectionStatus === 'connected';
              const isTv = dev.channel === 'AirPlay' || dev.channel === 'Cast OS';
              return (
                <div
                  key={dev.id}
                  data-testid={`device-row-${dev.ip}`}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-5 py-4 hover:bg-[#121B30]/60 transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#132038] border border-slate-700/70 flex items-center justify-center shrink-0 text-sky-400">
                      {isTv ? <Tv className="w-5 h-5" /> : dev.isVirtualLoopback ? <Monitor className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-100 truncate">
                          {dev.name}
                        </h3>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Conectado</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums truncate">
                        {dev.channel} · {dev.ip}:{dev.port} · {dev.model}
                      </p>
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
                      className="px-3 py-2 rounded-lg border border-slate-700 bg-[#0B111E] hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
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
                        className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-[#0E1525] border border-slate-700 rounded-2xl p-6 space-y-4 shadow-2xl">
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
                  placeholder="Ej. Galaxy S24 Ultra"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090E1A] border border-slate-700 focus:border-sky-500 focus:outline-none text-sm text-slate-100"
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
                    placeholder="192.168.1.205"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090E1A] border border-slate-700 focus:border-sky-500 focus:outline-none text-sm font-mono text-slate-100"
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
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090E1A] border border-slate-700 focus:border-sky-500 focus:outline-none text-sm font-mono text-slate-100"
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
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090E1A] border border-slate-700 focus:border-sky-500 focus:outline-none text-sm text-slate-100"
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
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Guardar dispositivo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Pairing Modal */}
      {showQrModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-[#0E1525] border border-slate-700 rounded-2xl p-6 space-y-4 shadow-2xl text-center">
            <div className="flex items-center justify-between">
              <h2 id="qr-modal-title" className="text-base font-semibold text-slate-100">
                Emparejamiento rápido por QR
              </h2>
              <button
                type="button"
                aria-label="Cerrar diálogo QR"
                onClick={() => setShowQrModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400">
              Abre <strong className="text-slate-200">Escanear QR</strong> en tu app Android ScreenCast para enlazar automáticamente el puerto TCP 45454 y el canal WebSocket.
            </p>

            <div className="flex items-center justify-center p-4 rounded-2xl bg-[#090E1A] border border-slate-800 min-h-[240px]">
              {qrLoading ? (
                <span className="text-xs text-slate-400">Generando código QR...</span>
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Código QR de emparejamiento ScreenCast"
                  className="w-52 h-52 rounded-xl"
                />
              ) : (
                <span className="text-xs text-rose-400">No se pudo generar el QR.</span>
              )}
            </div>

            {qrPayloadText && (
              <pre className="text-[11px] font-mono text-left text-slate-400 bg-[#090E1A] border border-slate-800 rounded-xl p-3 overflow-x-auto">
                {qrPayloadText}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
