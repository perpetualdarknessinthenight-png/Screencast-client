import React from 'react';
import {
  BatteryCharging,
  Cpu,
  Gauge,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  AudioSyncConfig,
  QualityPresetId,
  RemoteControlConfig,
  TargetFps,
  VideoCodec,
  VideoQualityConfig,
  VideoResolution,
  getPresetConfig,
} from '../lib/protocol';

interface QualitySettingsViewProps {
  video: VideoQualityConfig;
  audio: AudioSyncConfig;
  remote: RemoteControlConfig;
  onUpdateVideo: (next: Partial<VideoQualityConfig>) => void;
  onUpdateAudio: (next: Partial<AudioSyncConfig>) => void;
  onUpdateRemote: (next: Partial<RemoteControlConfig>) => void;
}

const PRESETS: Array<{
  id: Exclude<QualityPresetId, 'custom'>;
  title: string;
  spec: string;
  description: string;
}> = [
  {
    id: 'ultra_low_latency',
    title: 'Ultra Baja Latencia',
    spec: '1080p · 120 fps · 18 Mbps',
    description: 'Prioriza respuesta táctil instantánea y cuadros IDR cada 1s.',
  },
  {
    id: 'balanced_60',
    title: 'Fluidez 60 FPS',
    spec: '1080p · 60 fps · 10 Mbps',
    description: 'Perfil estándar de ScreenCast para red local Wi-Fi.',
  },
  {
    id: 'cinema_4k',
    title: 'Cine / TV Alta Nitidez',
    spec: '1440p · 60 fps · 32 Mbps',
    description: 'Codificación HEVC pensada para monitores grandes y Smart TV.',
  },
  {
    id: 'battery_eco',
    title: 'Ahorro de Batería',
    spec: '720p · 30 fps · 5 Mbps',
    description: 'Reduce carga térmica y consumo energético en sesiones largas.',
  },
];

export const QualitySettingsView: React.FC<QualitySettingsViewProps> = ({
  video,
  audio,
  remote,
  onUpdateVideo,
  onUpdateAudio,
  onUpdateRemote,
}) => {
  const applyPreset = (id: Exclude<QualityPresetId, 'custom'>) => {
    onUpdateVideo(getPresetConfig(id));
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5">
        <h1 className="text-xl font-semibold text-slate-50">
          Calidad de video, audio y control
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Ajusta resolución, tasa de cuadros, bitrate y compensación de audio en tiempo real.
        </p>
      </div>

      {/* Presets Row */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-400" />
          <span>Perfiles de rendimiento</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PRESETS.map((p) => {
            const active = video.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#13223D] border-sky-500 text-slate-50'
                    : 'bg-[#0E1525] border-slate-800/90 hover:border-slate-700 text-slate-200'
                }`}
              >
                <div className="text-sm font-semibold">{p.title}</div>
                <div className="text-xs font-mono tabular-nums text-sky-400 mt-1">{p.spec}</div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">{p.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Video Pipeline Settings */}
        <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-sky-400" />
              <span>Codificación de video</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-sky-400">
              {video.resolution} · {video.fps} fps · {video.bitrateMbps} Mbps
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="video-res" className="block text-xs font-medium text-slate-400 mb-1.5">
                Resolución de salida
              </label>
              <select
                id="video-res"
                value={video.resolution}
                onChange={(e) =>
                  onUpdateVideo({
                    preset: 'custom',
                    resolution: e.target.value as VideoResolution,
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl bg-[#090E1A] border border-slate-800 text-sm text-slate-100"
              >
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="1440p">1440p QHD</option>
                <option value="native">Nativa del dispositivo</option>
              </select>
            </div>

            <div>
              <label htmlFor="video-fps" className="block text-xs font-medium text-slate-400 mb-1.5">
                Tasa de cuadros (FPS)
              </label>
              <select
                id="video-fps"
                value={video.fps}
                onChange={(e) =>
                  onUpdateVideo({
                    preset: 'custom',
                    fps: Number(e.target.value) as TargetFps,
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl bg-[#090E1A] border border-slate-800 text-sm font-mono text-slate-100"
              >
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
                <option value={90}>90 fps</option>
                <option value={120}>120 fps</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="bitrate-slider" className="text-xs font-medium text-slate-300">
                Bitrate máximo
              </label>
              <span className="text-xs font-mono tabular-nums text-sky-400">
                {video.bitrateMbps} Mbps
              </span>
            </div>
            <input
              id="bitrate-slider"
              type="range"
              min={2}
              max={50}
              step={1}
              value={video.bitrateMbps}
              onChange={(e) =>
                onUpdateVideo({ preset: 'custom', bitrateMbps: Number(e.target.value) })
              }
              className="w-full accent-sky-400 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-1">
              <span>2 Mbps</span>
              <span>25 Mbps</span>
              <span>50 Mbps</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="video-codec" className="block text-xs font-medium text-slate-400 mb-1.5">
                Códec de video
              </label>
              <select
                id="video-codec"
                value={video.codec}
                onChange={(e) =>
                  onUpdateVideo({ preset: 'custom', codec: e.target.value as VideoCodec })
                }
                className="w-full px-3 py-2.5 rounded-xl bg-[#090E1A] border border-slate-800 text-sm text-slate-100"
              >
                <option value="H264_LL">H.264 Low-Latency</option>
                <option value="H265_HEVC">H.265 / HEVC</option>
                <option value="AV1">AV1 Hardware</option>
                <option value="MJPEG">MJPEG Directo</option>
              </select>
            </div>

            <div>
              <label htmlFor="idr-interval" className="block text-xs font-medium text-slate-400 mb-1.5">
                Intervalo Keyframe (IDR)
              </label>
              <select
                id="idr-interval"
                value={video.keyframeIntervalSec}
                onChange={(e) =>
                  onUpdateVideo({
                    preset: 'custom',
                    keyframeIntervalSec: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl bg-[#090E1A] border border-slate-800 text-sm font-mono text-slate-100"
              >
                <option value={1}>1 segundo</option>
                <option value={2}>2 segundos</option>
                <option value={3}>3 segundos</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
            <div>
              <div className="text-sm font-medium text-slate-200">Bitrate adaptativo (ABR)</div>
              <div className="text-xs text-slate-400">
                Ajusta la tasa de bits según la pérdida de paquetes Wi-Fi
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Activar bitrate adaptativo"
              checked={video.adaptiveBitrate}
              onChange={(e) => onUpdateVideo({ adaptiveBitrate: e.target.checked })}
              className="w-5 h-5 accent-sky-400 cursor-pointer"
            />
          </div>
        </section>

        {/* Audio & Remote Control Settings (Matching Screenshots 2 & 4) */}
        <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-5">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-sky-400" />
            <span>Audio, sincronización y control remoto</span>
          </h2>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-slate-200">Transmisión de audio</div>
              <div className="text-xs text-slate-400">Desactiva para reducir latencia extrema</div>
            </div>
            <input
              type="checkbox"
              aria-label="Transmisión de audio"
              checked={audio.enabled}
              onChange={(e) => onUpdateAudio({ enabled: e.target.checked })}
              className="w-5 h-5 accent-sky-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="audio-offset" className="text-xs font-medium text-slate-300">
                Compensación de audio
              </label>
              <span className="text-xs font-mono tabular-nums text-sky-400">
                {audio.offsetMs > 0 ? `+${audio.offsetMs}` : audio.offsetMs} ms
              </span>
            </div>
            <input
              id="audio-offset"
              type="range"
              min={-500}
              max={500}
              step={25}
              value={audio.offsetMs}
              onChange={(e) => onUpdateAudio({ offsetMs: Number(e.target.value) })}
              className="w-full accent-sky-400 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-1">
              <span>-500 ms</span>
              <span>0 ms</span>
              <span>+500 ms</span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="trackpad-sens" className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-sky-400" />
                  <span>Sensibilidad del trackpad</span>
                </label>
                <span className="text-xs font-mono tabular-nums text-sky-400">
                  {remote.trackpadSensitivity.toFixed(1)}x
                </span>
              </div>
              <input
                id="trackpad-sens"
                type="range"
                min={0.5}
                max={2.5}
                step={0.1}
                value={remote.trackpadSensitivity}
                onChange={(e) =>
                  onUpdateRemote({ trackpadSensitivity: Number(e.target.value) })
                }
                className="w-full accent-sky-400 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-1">
                <span>0.5x</span>
                <span>1.5x</span>
                <span>2.5x</span>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-slate-200">Mostrar cursor recibido</div>
                <div className="text-xs text-slate-400">
                  Visualiza toques y puntero remoto sobre la pantalla
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Mostrar cursor recibido"
                checked={remote.showRemoteCursor}
                onChange={(e) => onUpdateRemote({ showRemoteCursor: e.target.checked })}
                className="w-5 h-5 accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-slate-200">Isla dinámica (HyperOS)</div>
                <div className="text-xs text-slate-400">
                  Publica cápsula de estado en vivo con controles rápidos
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Isla dinámica HyperOS"
                checked={remote.hyperIslandEnabled}
                onChange={(e) => onUpdateRemote({ hyperIslandEnabled: e.target.checked })}
                className="w-5 h-5 accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BatteryCharging className="w-4 h-4 text-sky-400" />
                <div>
                  <div className="text-sm font-medium text-slate-200">Decodificación por hardware</div>
                  <div className="text-xs text-slate-400">MediaCodec / WebCodecs acelerado</div>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Decodificación por hardware"
                checked={video.hardwareDecoder}
                onChange={(e) => onUpdateVideo({ hardwareDecoder: e.target.checked })}
                className="w-5 h-5 accent-sky-400 cursor-pointer"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
