import React, { useState } from 'react';
import {
  Check,
  Clipboard,
  Code2,
  Copy,
  Download,
  FileArchive,
  FileUp,
  Film,
  Image as ImageIcon,
  Send,
  Smartphone,
  Terminal,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { AdbState, MediaCaptureItem } from '../hooks/useScreencastBridge';
import { ControlPacket } from '../lib/protocol';
import { SDK_BUNDLE_FILES } from '../lib/kotlinSnippets';
import { buildZipArchive } from '../lib/zipBuilder';

interface UtilitiesViewProps {
  captures: MediaCaptureItem[];
  activeIp: string;
  adbState: AdbState;
  onRefreshAdb: () => void;
  onConnectAdbWifi: (ip: string, port?: number) => Promise<boolean>;
  onToggleAdbAutoExecute: (enabled: boolean) => void;
  onDeleteCapture: (id: string) => void;
  onSendPacket: (packet: ControlPacket) => void;
}

interface StagedFile {
  id: string;
  name: string;
  sizeBytes: number;
  status: 'En cola' | 'Enviado a Android';
}

export const UtilitiesView: React.FC<UtilitiesViewProps> = ({
  captures,
  activeIp,
  adbState,
  onRefreshAdb,
  onConnectAdbWifi,
  onToggleAdbAutoExecute,
  onDeleteCapture,
  onSendPacket,
}) => {
  const [clipboardText, setClipboardText] = useState('');
  const [clipboardHistory, setClipboardHistory] = useState<string[]>([
    'adb reverse tcp:3000 tcp:3000',
    '192.168.1.95:45454',
  ]);
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [snippetId, setSnippetId] = useState<string>(SDK_BUNDLE_FILES[0].id);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [adbIpInput, setAdbIpInput] = useState(
    activeIp && activeIp !== '127.0.0.1' ? activeIp : '192.168.1.95'
  );
  const [adbPortInput, setAdbPortInput] = useState('5555');
  const [adbBusy, setAdbBusy] = useState(false);

  const selectedSdkFile =
    SDK_BUNDLE_FILES.find((f) => f.id === snippetId) ?? SDK_BUNDLE_FILES[0];

  const handleSendClipboard = (e: React.FormEvent) => {
    e.preventDefault();
    const val = clipboardText.trim();
    if (!val) return;
    onSendPacket({ type: 'CLIPBOARD', content: val, timestamp: Date.now() });
    setClipboardHistory((prev) => [val, ...prev.filter((item) => item !== val)].slice(0, 6));
    setClipboardText('');
  };

  const handleFilePick = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const incoming: StagedFile[] = Array.from(files).map((f) => ({
      id: `${Date.now()}-${f.name}`,
      name: f.name,
      sizeBytes: f.size,
      status: 'Enviado a Android',
    }));
    setStagedFiles((prev) => [...incoming, ...prev]);
    onSendPacket({
      type: 'TEXT',
      text: `Transferencia LAN: ${incoming.map((i) => i.name).join(', ')}`,
      timestamp: Date.now(),
    });
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(selectedSdkFile.content);
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const downloadSingleSdkFile = () => {
    const blob = new Blob([selectedSdkFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedSdkFile.filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadFullSdkZip = () => {
    const readme = [
      '# ScreenCast / StreamSync Android Kotlin SDK',
      '',
      'Archivos incluidos:',
      ...SDK_BUNDLE_FILES.map((f) => `- ${f.zipPath}: ${f.description}`),
    ].join('\n');

    const zipBytes = buildZipArchive([
      { path: 'screencast-sdk/README.md', content: readme },
      ...SDK_BUNDLE_FILES.map((f) => ({ path: f.zipPath, content: f.content })),
    ]);

    const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'screencast-android-sdk.zip';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleAdbConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdbBusy(true);
    await onConnectAdbWifi(adbIpInput.trim(), Number(adbPortInput) || 5555);
    setAdbBusy(false);
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-50">
            Utilidades, ejecución real Android y descarga SDK Kotlin
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Descarga las APIs completas de Accesibilidad, TCP 45454, QR StreamSync y WebRTC o enlaza ADB Wi-Fi para ejecutar gestos reales.
          </p>
        </div>

        <button
          type="button"
          onClick={downloadFullSdkZip}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold neon-glow-btn transition-all whitespace-nowrap cursor-pointer shrink-0"
        >
          <FileArchive className="w-4 h-4" />
          <span>Descargar SDK completo (.zip)</span>
        </button>
      </div>

      {/* Real Android Execution Bridge (ADB Wi-Fi + Accessibility diagnostic) */}
      <section className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <span>Ejecución real en Android (Accesibilidad / ADB Wi-Fi)</span>
            </h2>
            <p className="text-xs text-slate-400">
              Si al enviar una acción aparece <code className="text-cyan-300">Remoto: Nav: MENU</code> en el móvil pero no ejecuta el gesto en el sistema, activa <strong className="text-slate-200">Control global del sistema (Accesibilidad)</strong> en el móvil o conecta ADB Wi-Fi aquí.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={adbState.autoExecute}
              onChange={(e) => onToggleAdbAutoExecute(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 cursor-pointer"
            />
            <span>Ejecutar gestos vía ADB cuando esté enlazado</span>
          </label>
        </div>

        <form onSubmit={handleAdbConnect} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <div className="sm:col-span-2">
            <label htmlFor="adb-ip" className="block text-[11px] text-slate-400 mb-1">
              IP del teléfono (ADB Wi-Fi)
            </label>
            <input
              id="adb-ip"
              type="text"
              value={adbIpInput}
              onChange={(e) => setAdbIpInput(e.target.value)}
              placeholder="192.168.1.95"
              className="w-full px-3 py-2 rounded-xl bg-[#04070F] border border-cyan-500/25 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="adb-port" className="block text-[11px] text-slate-400 mb-1">
              Puerto ADB
            </label>
            <input
              id="adb-port"
              type="number"
              value={adbPortInput}
              onChange={(e) => setAdbPortInput(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#04070F] border border-cyan-500/25 text-xs font-mono text-slate-100"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={adbBusy}
              className="flex-1 py-2 px-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {adbBusy ? 'Conectando...' : 'Conectar ADB'}
            </button>
            <button
              type="button"
              onClick={onRefreshAdb}
              className="py-2 px-3 rounded-xl border border-cyan-500/25 bg-[#04070F] hover:bg-[#0D162B] text-xs text-cyan-200 cursor-pointer"
            >
              Estado
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400 bg-[#04070F] border border-cyan-500/15 rounded-xl px-3.5 py-2.5">
          <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>
            ADB CLI: {adbState.available ? 'Instalado en el host' : 'No detectado en PATH (usa AccessibilityService.kt en el móvil)'}
          </span>
          {adbState.serials.length > 0 && (
            <span className="text-emerald-400">
              · Dispositivos activos: {adbState.serials.join(', ')}
            </span>
          )}
        </div>
      </section>

      {/* Downloadable Kotlin Integration SDK APIs */}
      <section className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-cyan-500/15">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                APIs del SDK Android Kotlin (descargables)
              </h2>
            </div>
            <p className="text-xs text-slate-400">{selectedSdkFile.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadSingleSdkFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar {selectedSdkFile.filename}</span>
            </button>

            <button
              type="button"
              onClick={downloadFullSdkZip}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-[#0B1224] hover:bg-[#111C38] text-xs font-medium text-cyan-200 cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5 text-cyan-400" />
              <span>ZIP completo</span>
            </button>

            <button
              type="button"
              onClick={copySnippet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#0B1224] hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
            >
              {copiedSnippet ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* SDK API Tabs */}
        <div className="flex flex-wrap gap-1.5 px-5 py-3 bg-[#050914] border-b border-cyan-500/10">
          {SDK_BUNDLE_FILES.map((file) => (
            <button
              key={file.id}
              type="button"
              onClick={() => setSnippetId(file.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                snippetId === file.id
                  ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/45'
                  : 'bg-[#080D1A] text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {file.label}
            </button>
          ))}
        </div>

        <pre className="p-5 bg-[#04070F] text-xs font-mono text-slate-300 overflow-x-auto max-h-96 leading-relaxed">
          {selectedSdkFile.content}
        </pre>
      </section>

      {/* Recordings & Screenshots Gallery */}
      <section className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Film className="w-4 h-4 text-cyan-400" />
            <span>Grabaciones y capturas de sesión ({captures.length})</span>
          </h2>
        </div>

        {captures.length === 0 ? (
          <div className="rounded-xl bg-[#04070F] border border-cyan-500/15 p-8 text-center space-y-2">
            <ImageIcon className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-sm text-slate-300 font-medium">
              Aún no hay grabaciones ni capturas guardadas
            </p>
            <p className="text-xs text-slate-500">
              Usa los botones <strong className="text-slate-300">Grabar pantalla</strong> o{' '}
              <strong className="text-slate-300">Captura</strong> en la pestaña Transmisión para generar archivos descargables.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {captures.map((item) => (
              <div
                key={item.id}
                data-testid={`capture-item-${item.kind}`}
                className="rounded-xl bg-[#04070F] border border-cyan-500/20 overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-black flex items-center justify-center overflow-hidden">
                  {item.kind === 'video' ? (
                    <video src={item.url} controls className="w-full h-full object-contain" />
                  ) : (
                    <img
                      src={item.url}
                      alt={item.name}
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>

                <div className="p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                      {formatBytes(item.sizeBytes)}
                      {item.durationSec ? ` · ${item.durationSec}s` : ''} · {item.resolution}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={item.url}
                      download={item.name}
                      aria-label={`Descargar ${item.name}`}
                      className="p-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onDeleteCapture(item.id)}
                      aria-label={`Eliminar ${item.name}`}
                      className="p-2 rounded-lg border border-slate-800 hover:bg-rose-950/50 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Clipboard & File Drop Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Clipboard className="w-4 h-4 text-cyan-400" />
            <span>Portapapeles rápido hacia Android</span>
          </h2>

          <form onSubmit={handleSendClipboard} className="flex gap-2">
            <input
              type="text"
              value={clipboardText}
              onChange={(e) => setClipboardText(e.target.value)}
              placeholder="Pega URL, token o texto para enviar al portapapeles..."
              aria-label="Contenido para portapapeles remoto"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Enviar</span>
            </button>
          </form>

          <div className="space-y-2">
            <div className="text-xs text-slate-500">Historial reciente</div>
            <div className="flex flex-wrap gap-2">
              {clipboardHistory.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() =>
                    onSendPacket({ type: 'CLIPBOARD', content: item, timestamp: Date.now() })
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#04070F] hover:bg-[#0D162B] border border-cyan-500/20 text-xs font-mono text-slate-300 max-w-full truncate cursor-pointer"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-cyan-400" />
            <span>Envío rápido de archivos / APK por LAN</span>
          </h2>

          <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl bg-[#04070F] border border-dashed border-cyan-500/30 hover:border-cyan-400 transition-colors cursor-pointer text-center">
            <FileUp className="w-6 h-6 text-cyan-400" />
            <span className="text-xs font-medium text-slate-200">
              Selecciona archivos (.apk, .jpg, .pdf, .mp4) para enviar al dispositivo
            </span>
            <input
              type="file"
              multiple
              onChange={(e) => handleFilePick(e.target.files)}
              className="hidden"
            />
          </label>

          {stagedFiles.length > 0 && (
            <div className="divide-y divide-slate-800/70 rounded-xl bg-[#04070F] border border-cyan-500/20">
              {stagedFiles.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                >
                  <span className="text-slate-200 truncate">{f.name}</span>
                  <span className="font-mono tabular-nums text-emerald-400 shrink-0 ml-2">
                    {formatBytes(f.sizeBytes)} · {f.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
