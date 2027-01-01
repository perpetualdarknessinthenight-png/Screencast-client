import { useState } from 'react';
import {
  Activity,
  Cast,
  MonitorPlay,
  SlidersHorizontal,
  Smartphone,
  Wrench,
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
  const bridge = useScreencastBridge();

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Transmisión';

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto border-r border-slate-800/90 bg-[#0B111E] p-4 justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 py-1">
            <div className="w-9 h-9 rounded-xl bg-sky-500 flex items-center justify-center text-slate-950 shrink-0">
              <Cast className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold font-display tracking-tight text-slate-50 truncate">
                ScreenCast
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Cliente Kotlin Studio
              </div>
            </div>
          </div>

          <nav aria-label="Navegación principal" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#13223D] text-sky-300 border border-sky-500/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Active Host Summary */}
        <div className="p-3.5 rounded-xl bg-[#0E1525] border border-slate-800/90 space-y-2">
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
            {bridge.activeDevice?.name ?? 'Sin equipo'}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-400">
            {bridge.latestSample.fps} fps · {bridge.latestSample.rttMs || '--'} ms ·{' '}
            {bridge.settings.video.bitrateMbps} Mbps
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Top Bar (3-zone clean header) */}
        <header className="flex items-center justify-between gap-8 px-4 sm:px-6 py-3.5 border-b border-slate-800/90 bg-[#0B111E]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sky-500 text-slate-950 shrink-0">
              <Cast className="w-4 h-4" />
            </span>
            <span className="text-sm font-semibold text-slate-100 whitespace-nowrap shrink-0">
              ScreenCast Studio
            </span>
            <span className="text-slate-600 hidden sm:inline">/</span>
            <span className="text-sm text-slate-400 hidden sm:inline whitespace-nowrap shrink-0">
              {currentNavLabel}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
            <span>{bridge.connectionModeLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{bridge.settings.video.resolution}</span>
            <span aria-hidden="true">·</span>
            <span>{bridge.latestSample.fps} fps</span>
            <span aria-hidden="true">·</span>
            <span>{bridge.latestSample.rttMs > 0 ? `${bridge.latestSample.rttMs} ms` : '--'}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {bridge.connectionStatus === 'connected' ? (
              <button
                type="button"
                onClick={bridge.disconnectDevice}
                className="px-4 py-2 rounded-xl border border-slate-700 bg-[#111A2E] hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Conectar equipo
              </button>
            )}
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'stream' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7">
                <AndroidScreenViewport
                  device={bridge.activeDevice}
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
                  onSendPacket={bridge.sendPacket}
                />

                {bridge.captures.length > 0 && (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0E1525] border border-slate-800/90">
                    <span className="text-xs text-slate-300">
                      {bridge.captures.length} captura(s) listas para descargar
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('utilities')}
                      className="text-xs font-semibold text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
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
              onDeleteCapture={bridge.deleteCapture}
              onSendPacket={bridge.sendPacket}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (matches Android ScreenCast screenshots) */}
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 bg-[#0B111E]/95 backdrop-blur-md border-t border-slate-800"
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
                isActive ? 'text-sky-400' : 'text-slate-400'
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
