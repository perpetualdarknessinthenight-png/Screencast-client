import { useEffect, useState } from 'react';
import {
  Activity,
  Cast,
  Copy as RestoreIcon,
  Maximize2,
  Minus,
  MonitorPlay,
  Pin,
  SlidersHorizontal,
  Smartphone,
  Wrench,
  X,
} from 'lucide-react';
import { AndroidScreenViewport } from './components/AndroidScreenViewport';
import { DeviceManagerView } from './components/DeviceManagerView';
import { QualitySettingsView } from './components/QualitySettingsView';
import { RemoteControlDock } from './components/RemoteControlDock';
import { TelemetryView } from './components/TelemetryView';
import { UtilitiesView } from './components/UtilitiesView';
import { useScreencastBridge } from './hooks/useScreencastBridge';

type WorkspaceTab = 'stream' | 'devices' | 'quality' | 'telemetry' | 'utilities';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof MonitorPlay;
}> = [
  { id: 'stream', label: 'Transmisión', icon: MonitorPlay },
  { id: 'devices', label: 'Dispositivos', icon: Smartphone },
  { id: 'quality', label: 'Calidad', icon: SlidersHorizontal },
  { id: 'telemetry', label: 'Métricas', icon: Activity },
  { id: 'utilities', label: 'Utilidades', icon: Wrench },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('stream');
  const [isMaximized, setIsMaximized] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const bridge = useScreencastBridge();
  const isElectron = Boolean(window.electronAPI?.isElectron);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    void api.getWindowState().then((st) => {
      setIsMaximized(st.isMaximized);
      setAlwaysOnTop(st.isAlwaysOnTop);
    });
    return api.onMaximizedChange((maxed) => setIsMaximized(maxed));
  }, []);

  const handleToggleMaximize = () => {
    if (window.electronAPI) {
      window.electronAPI.toggleMaximize();
      return;
    }
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
      setIsMaximized(true);
    } else {
      void document.exitFullscreen?.().catch(() => {});
      setIsMaximized(false);
    }
  };

  const handleTogglePin = async () => {
    if (window.electronAPI) {
      const next = await window.electronAPI.toggleAlwaysOnTop();
      setAlwaysOnTop(next);
    } else {
      setAlwaysOnTop((v) => !v);
    }
  };

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Transmisión';

  return (
    <div className="min-h-screen bg-[#04070F] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto border-r border-cyan-500/15 bg-[#050914] p-4 justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 py-1 app-drag">
            <div className="w-9 h-9 rounded-xl bg-cyan-400 flex items-center justify-center text-slate-950 shrink-0 shadow-[0_0_18px_rgba(34,211,238,0.45)]">
              <Cast className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold font-display tracking-tight text-white truncate">
                ScreenCast
              </div>
              <div className="text-[11px] text-cyan-300/70 truncate">
                Neon Studio · Kotlin
              </div>
            </div>
          </div>

          <nav aria-label="Navegación principal" className="space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-cyan-400/12 text-cyan-300 border border-cyan-400/45 shadow-[0_0_16px_rgba(34,211,238,0.16)]'
                      : 'text-slate-400 hover:text-cyan-200 hover:bg-cyan-500/5 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-cyan-300' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Active Host Exact Connection Identity */}
        <div className="p-3.5 rounded-xl bg-[#080E1E] border border-cyan-500/20 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Enlace activo</span>
            <span
              className={`font-mono font-medium ${
                bridge.connectionStatus === 'connected'
                  ? 'text-emerald-400'
                  : 'text-slate-400'
              }`}
            >
              {bridge.connectionStatus === 'connected' ? 'En línea' : 'En espera'}
            </span>
          </div>
          <div className="text-xs font-semibold text-slate-100 truncate">
            {bridge.activeEndpoint.name}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-cyan-300 truncate">
            {bridge.activeEndpoint.ip}:{bridge.activeEndpoint.port}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-400">
            {bridge.latestSample.fps} fps · {bridge.latestSample.rttMs || '--'} ms ·{' '}
            {bridge.settings.video.bitrateMbps} Mbps
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Frameless Drag Titlebar + Top Bar */}
        <header className="app-drag flex items-center justify-between gap-4 px-4 sm:px-6 py-3 border-b border-cyan-500/15 bg-[#050914]/95 backdrop-blur-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-400 text-slate-950 shrink-0 shadow-[0_0_14px_rgba(34,211,238,0.4)]">
              <Cast className="w-4 h-4" />
            </span>
            <span className="text-sm font-semibold text-white whitespace-nowrap shrink-0">
              ScreenCast Studio
            </span>
            <span className="text-cyan-500/50 hidden sm:inline">/</span>
            <span className="text-sm text-cyan-300/80 hidden sm:inline whitespace-nowrap shrink-0">
              {currentNavLabel}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2.5 text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap min-w-0">
            <span className="text-slate-200 truncate max-w-[160px]">{bridge.activeEndpoint.name}</span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-300">
              {bridge.activeEndpoint.ip}:{bridge.activeEndpoint.port}
            </span>
            <span aria-hidden="true">·</span>
            <span>{bridge.latestSample.fps} fps</span>
            <span aria-hidden="true">·</span>
            <span>{bridge.latestSample.rttMs > 0 ? `${bridge.latestSample.rttMs} ms` : '--'}</span>
          </div>

          <div className="app-no-drag flex items-center gap-2 shrink-0">
            {bridge.connectionStatus === 'connected' ? (
              <button
                type="button"
                onClick={bridge.disconnectDevice}
                className="px-3.5 py-1.5 rounded-xl border border-cyan-500/30 bg-[#0B1326] hover:bg-[#111D38] text-xs font-medium text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Desconectar
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const target = bridge.activeDevice ?? bridge.devices[0];
                  if (target) bridge.connectToDevice(target);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-xs font-semibold text-slate-950 neon-glow-btn transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                Conectar equipo
              </button>
            )}

            {/* Frameless Window Controls */}
            <div className="hidden sm:flex items-center gap-1 pl-2 ml-1 border-l border-cyan-500/20">
              <button
                type="button"
                onClick={handleTogglePin}
                aria-label="Fijar ventana siempre visible"
                title={alwaysOnTop ? 'Soltar ventana' : 'Siempre visible'}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  alwaysOnTop
                    ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-cyan-200 hover:bg-slate-800/60'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
              {isElectron && (
                <button
                  type="button"
                  onClick={() => window.electronAPI?.minimize()}
                  aria-label="Minimizar ventana"
                  title="Minimizar"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-200 hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleToggleMaximize}
                aria-label={isMaximized ? 'Restaurar ventana' : 'Maximizar ventana'}
                title={isMaximized ? 'Restaurar' : 'Maximizar'}
                className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-200 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                {isMaximized ? (
                  <RestoreIcon className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
              {isElectron && (
                <button
                  type="button"
                  onClick={() => window.electronAPI?.close()}
                  aria-label="Cerrar ventana"
                  title="Cerrar"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'stream' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7">
                <AndroidScreenViewport
                  device={bridge.activeDevice}
                  activeEndpoint={bridge.activeEndpoint}
                  adbState={bridge.adbState}
                  connectionStatus={bridge.connectionStatus}
                  connectionModeLabel={bridge.connectionModeLabel}
                  webrtcState={bridge.webrtcState}
                  reconnectAttempt={bridge.reconnectAttempt}
                  videoConfig={bridge.settings.video}
                  audioEnabled={bridge.settings.audio.enabled}
                  showRemoteCursor={bridge.settings.remote.showRemoteCursor}
                  isRecording={bridge.isRecording}
                  recordingSeconds={bridge.recordingSeconds}
                  fpsReal={bridge.latestSample.fps}
                  bitrateMbps={bridge.latestSample.bitrateMbps}
                  rttMs={bridge.latestSample.rttMs}
                  canvasRef={bridge.canvasRef}
                  remoteCursorRef={bridge.remoteCursorRef}
                  touchEventsRef={bridge.touchEventsRef}
                  lastRemoteTextRef={bridge.lastRemoteTextRef}
                  lastNavActionRef={bridge.lastNavActionRef}
                  externalFrameUrlRef={bridge.externalFrameUrlRef}
                  onSendPacket={bridge.sendPacket}
                  onQuickReconfigure={bridge.updateVideoQuality}
                  onStartRecording={bridge.startRecording}
                  onStopRecording={bridge.stopRecording}
                  onTakeScreenshot={bridge.takeScreenshot}
                  onToggleAudio={() =>
                    bridge.updateAudioSync({ enabled: !bridge.settings.audio.enabled })
                  }
                  onReconnect={() => {
                    const target = bridge.activeDevice ?? bridge.devices[0];
                    if (target) bridge.connectToDevice(target);
                  }}
                />
              </div>

              <div className="lg:col-span-5 space-y-4">
                <RemoteControlDock
                  sensitivity={bridge.settings.remote.trackpadSensitivity}
                  connected={bridge.connectionStatus === 'connected'}
                  endpointLabel={`${bridge.activeEndpoint.name} · ${bridge.activeEndpoint.ip}:${bridge.activeEndpoint.port}`}
                  onSendPacket={bridge.sendPacket}
                />

                {bridge.captures.length > 0 && (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#080D1A] border border-cyan-500/20">
                    <span className="text-xs text-slate-300">
                      {bridge.captures.length} captura(s) listas para descargar
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('utilities')}
                      className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer whitespace-nowrap"
                    >
                      Ver grabaciones
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'devices' && (
            <DeviceManagerView
              devices={bridge.devices}
              activeDeviceId={bridge.activeDeviceId}
              connectionStatus={bridge.connectionStatus}
              networkInfo={bridge.networkInfo}
              incomingPeers={bridge.incomingPeers}
              onConnect={(dev) => {
                bridge.connectToDevice(dev);
                setActiveTab('stream');
              }}
              onDisconnect={bridge.disconnectDevice}
              onAddDevice={bridge.addDevice}
              onRemoveDevice={bridge.removeDevice}
              onToggleFavorite={bridge.toggleFavorite}
              onUpdateLatency={bridge.updateDeviceLatency}
            />
          )}

          {activeTab === 'quality' && (
            <QualitySettingsView
              video={bridge.settings.video}
              audio={bridge.settings.audio}
              remote={bridge.settings.remote}
              onUpdateVideo={bridge.updateVideoQuality}
              onUpdateAudio={bridge.updateAudioSync}
              onUpdateRemote={bridge.updateRemoteConfig}
            />
          )}

          {activeTab === 'telemetry' && (
            <TelemetryView
              history={bridge.telemetryHistory}
              latest={bridge.latestSample}
              health={bridge.health}
              targetFps={bridge.settings.video.fps}
              maxBitrateMbps={bridge.settings.video.bitrateMbps}
              logs={bridge.logs}
              onClearLogs={bridge.clearLogs}
              onApplyBitrate={(mbps) =>
                bridge.updateVideoQuality({ preset: 'custom', bitrateMbps: mbps })
              }
            />
          )}

          {activeTab === 'utilities' && (
            <UtilitiesView
              captures={bridge.captures}
              activeIp={bridge.activeEndpoint.ip}
              adbState={bridge.adbState}
              onRefreshAdb={bridge.refreshAdbStatus}
              onConnectAdbWifi={bridge.connectAdbWifi}
              onToggleAdbAutoExecute={bridge.setAdbAutoExecute}
              onDeleteCapture={bridge.deleteCapture}
              onSendPacket={bridge.sendPacket}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 bg-[#050914]/95 backdrop-blur-md border-t border-cyan-500/20"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
