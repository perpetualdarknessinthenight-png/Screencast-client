import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  CheckCircle2,
  Cpu,
  Gauge,
  Trash2,
  Zap,
} from 'lucide-react';
import { BridgeLogEntry } from '../hooks/useScreencastBridge';
import { TelemetrySample, recommendAdaptiveBitrate } from '../lib/telemetry';

interface TelemetryViewProps {
  history: TelemetrySample[];
  latest: TelemetrySample;
  health: {
    grade: 'Excelente' | 'Óptima' | 'Aceptable' | 'Inestable';
    score: number;
    advice: string;
  };
  targetFps: number;
  maxBitrateMbps: number;
  logs: BridgeLogEntry[];
  onClearLogs: () => void;
  onApplyBitrate: (mbps: number) => void;
}

function buildPolyline(
  values: number[],
  maxValue: number,
  width: number,
  height: number
): string {
  if (values.length === 0) return '';
  const safeMax = Math.max(1, maxValue);
  return values
    .map((val, idx) => {
      const x =
        values.length === 1 ? width : (idx / Math.max(1, values.length - 1)) * width;
      const y = height - Math.min(1, Math.max(0, val / safeMax)) * (height - 14) - 7;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export const TelemetryView: React.FC<TelemetryViewProps> = ({
  history,
  latest,
  health,
  targetFps,
  maxBitrateMbps,
  logs,
  onClearLogs,
  onApplyBitrate,
}) => {
  const [logFilter, setLogFilter] = useState<'ALL' | 'TX' | 'RX' | 'SYS'>('ALL');

  const rtts = history.map((s) => s.rttMs);
  const jitters = history.map((s) => s.jitterMs);
  const fpsList = history.map((s) => s.fps);
  const bitrates = history.map((s) => s.bitrateMbps);

  const maxRttScale = Math.max(25, ...rtts, ...jitters);
  const maxFpsScale = Math.max(targetFps, ...fpsList, 60);

  const recommendation = useMemo(
    () =>
      recommendAdaptiveBitrate(
        maxBitrateMbps,
        latest.rttMs,
        latest.packetLossPct,
        50
      ),
    [latest.packetLossPct, latest.rttMs, maxBitrateMbps]
  );

  const filteredLogs = logs.filter((l) =>
    logFilter === 'ALL' ? true : l.direction === logFilter
  );

  const gradeColor =
    health.grade === 'Excelente'
      ? 'text-emerald-400'
      : health.grade === 'Óptima'
        ? 'text-sky-400'
        : health.grade === 'Aceptable'
          ? 'text-amber-400'
          : 'text-rose-400';

  return (
    <div className="space-y-6">
      {/* Header + Health Verdict */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-50">
            Métricas de calidad de conexión
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Telemetría WebSocket en tiempo real: latencia RTT, jitter RFC 3550, estabilidad de cuadros y tasa de bits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="text-right">
            <div className={`text-sm font-semibold ${gradeColor}`}>
              Calidad {health.grade} ({health.score}/100)
            </div>
            <div className="text-xs text-slate-400">{health.advice}</div>
          </div>
          {recommendation.targetMbps !== maxBitrateMbps && (
            <button
              type="button"
              onClick={() => onApplyBitrate(recommendation.targetMbps)}
              className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              Ajustar a {recommendation.targetMbps} Mbps
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Latencia RTT</span>
            <Zap className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-2xl font-mono tabular-nums font-semibold text-slate-50 mt-2">
            {latest.rttMs > 0 ? `${latest.rttMs} ms` : '--'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Jitter: {latest.jitterMs} ms
          </div>
        </div>

        <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>FPS Reales</span>
            <Gauge className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-2xl font-mono tabular-nums font-semibold text-slate-50 mt-2">
            {latest.fps} fps
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Objetivo: {targetFps} fps
          </div>
        </div>

        <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Bitrate Efectivo</span>
            <ArrowDownUp className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-2xl font-mono tabular-nums font-semibold text-slate-50 mt-2">
            {latest.bitrateMbps} Mbps
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Límite: {maxBitrateMbps} Mbps
          </div>
        </div>

        <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Decodificación y Pérdida</span>
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-2xl font-mono tabular-nums font-semibold text-slate-50 mt-2">
            {latest.decodeTimeMs} ms
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Pérdida paquetes: {latest.packetLossPct}%
          </div>
        </div>
      </div>

      {/* Live Rolling Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-400" />
              <span>Latencia RTT y Jitter (60s)</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              RTT {latest.rttMs} ms · Jitter {latest.jitterMs} ms
            </span>
          </div>

          <div className="h-44 w-full rounded-xl bg-[#090E1A] border border-slate-800 p-3">
            <svg viewBox="0 0 500 140" className="w-full h-full overflow-visible">
              <line x1="0" y1="35" x2="500" y2="35" stroke="#1E293B" strokeDasharray="4 4" />
              <line x1="0" y1="70" x2="500" y2="70" stroke="#1E293B" strokeDasharray="4 4" />
              <line x1="0" y1="105" x2="500" y2="105" stroke="#1E293B" strokeDasharray="4 4" />
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={buildPolyline(rtts, maxRttScale, 500, 140)}
              />
              <polyline
                fill="none"
                stroke="#FBBF24"
                strokeWidth="1.75"
                strokeLinejoin="round"
                points={buildPolyline(jitters, maxRttScale, 500, 140)}
              />
            </svg>
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-sky-400 inline-block" />
              RTT (ms)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-amber-400 inline-block" />
              Jitter (ms)
            </span>
          </div>
        </section>

        <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Estabilidad FPS y Throughput</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {latest.fps} fps · {latest.bitrateMbps} Mbps
            </span>
          </div>

          <div className="h-44 w-full rounded-xl bg-[#090E1A] border border-slate-800 p-3">
            <svg viewBox="0 0 500 140" className="w-full h-full overflow-visible">
              <line x1="0" y1="35" x2="500" y2="35" stroke="#1E293B" strokeDasharray="4 4" />
              <line x1="0" y1="70" x2="500" y2="70" stroke="#1E293B" strokeDasharray="4 4" />
              <line x1="0" y1="105" x2="500" y2="105" stroke="#1E293B" strokeDasharray="4 4" />
              <polyline
                fill="none"
                stroke="#34D399"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={buildPolyline(fpsList, maxFpsScale, 500, 140)}
              />
              <polyline
                fill="none"
                stroke="#60A5FA"
                strokeWidth="1.75"
                strokeLinejoin="round"
                points={buildPolyline(bitrates, Math.max(50, maxBitrateMbps), 500, 140)}
              />
            </svg>
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" />
              FPS Reales
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-blue-400 inline-block" />
              Bitrate (Mbps)
            </span>
          </div>
        </section>
      </div>

      {/* Protocol Packet & Event Log */}
      <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800/80">
          <h2 className="text-sm font-semibold text-slate-100">
            Registro de paquetes TCP 45454 / WebSocket
          </h2>

          <div className="flex items-center gap-2">
            <div className="flex items-center p-0.5 rounded-lg bg-[#090E1A] border border-slate-800">
              {(['ALL', 'TX', 'RX', 'SYS'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setLogFilter(tab)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                    logFilter === tab
                      ? 'bg-[#162742] text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab === 'ALL' ? 'Todos' : tab}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClearLogs}
              aria-label="Limpiar registro de paquetes"
              className="p-2 rounded-lg border border-slate-800 hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60 font-mono text-xs">
          {filteredLogs.length === 0 ? (
            <div className="p-6 text-center text-slate-500">
              Sin eventos registrados en este filtro.
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-3 px-5 py-2.5 hover:bg-[#121B30]/50"
              >
                <span className="text-slate-500 tabular-nums shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString('es-ES')}
                </span>
                <span
                  className={`w-8 shrink-0 font-semibold ${
                    entry.direction === 'TX'
                      ? 'text-sky-400'
                      : entry.direction === 'RX'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                  }`}
                >
                  {entry.direction}
                </span>
                <span className="w-16 shrink-0 text-slate-300">{entry.tag}</span>
                <span className="text-slate-400 truncate">{entry.summary}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
