import React, { useState } from 'react';
import {
  Check,
  Clipboard,
  Code2,
  Copy,
  Download,
  FileUp,
  Film,
  Image as ImageIcon,
  Send,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { MediaCaptureItem } from '../hooks/useScreencastBridge';
import { ControlPacket } from '../lib/protocol';
import {
  ADB_REVERSE_COMMANDS,
  JETPACK_COMPOSE_METRICS_SNIPPET,
  KOTLIN_TCP_SERVER_SNIPPET,
  KOTLIN_WEBRTC_CLIENT_SNIPPET,
  KOTLIN_WS_STREAMER_SNIPPET,
} from '../lib/kotlinSnippets';

interface UtilitiesViewProps {
  captures: MediaCaptureItem[];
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
  onDeleteCapture,
  onSendPacket,
}) => {
  const [clipboardText, setClipboardText] = useState('');
  const [clipboardHistory, setClipboardHistory] = useState<string[]>([
    'adb reverse tcp:3000 tcp:3000',
    '192.168.1.170:45454',
  ]);
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [snippetTab, setSnippetTab] = useState<'webrtc' | 'compose' | 'tcp' | 'ws' | 'adb'>('webrtc');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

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

  const activeSnippet =
    snippetTab === 'webrtc'
      ? KOTLIN_WEBRTC_CLIENT_SNIPPET
      : snippetTab === 'compose'
        ? JETPACK_COMPOSE_METRICS_SNIPPET
        : snippetTab === 'tcp'
          ? KOTLIN_TCP_SERVER_SNIPPET
          : snippetTab === 'ws'
            ? KOTLIN_WS_STREAMER_SNIPPET
            : ADB_REVERSE_COMMANDS;

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5">
        <h1 className="text-xl font-semibold text-slate-50">
          Utilidades, grabaciones e integración Kotlin
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Descarga tus grabaciones de pantalla, sincroniza el portapapeles y obtén el código Kotlin listo para tu app Android.
        </p>
      </div>

      {/* Recordings & Screenshots Gallery */}
      <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Film className="w-4 h-4 text-sky-400" />
            <span>Grabaciones y capturas de sesión ({captures.length})</span>
          </h2>
        </div>

        {captures.length === 0 ? (
          <div className="rounded-xl bg-[#090E1A] border border-slate-800 p-8 text-center space-y-2">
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
                className="rounded-xl bg-[#090E1A] border border-slate-800 overflow-hidden flex flex-col"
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
                      className="p-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors"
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
        {/* Bidirectional Clipboard */}
        <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Clipboard className="w-4 h-4 text-sky-400" />
            <span>Portapapeles rápido hacia Android</span>
          </h2>

          <form onSubmit={handleSendClipboard} className="flex gap-2">
            <input
              type="text"
              value={clipboardText}
              onChange={(e) => setClipboardText(e.target.value)}
              placeholder="Pega URL, token o texto para enviar al portapapeles..."
              aria-label="Contenido para portapapeles remoto"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#090E1A] border border-slate-800 focus:border-sky-500 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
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
                  className="px-3 py-1.5 rounded-lg bg-[#090E1A] hover:bg-[#17233D] border border-slate-800 text-xs font-mono text-slate-300 max-w-full truncate cursor-pointer"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Quick File / APK Transfer */}
        <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-sky-400" />
            <span>Envío rápido de archivos / APK por LAN</span>
          </h2>

          <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl bg-[#090E1A] border border-dashed border-slate-700 hover:border-sky-500/70 transition-colors cursor-pointer text-center">
            <FileUp className="w-6 h-6 text-sky-400" />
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
            <div className="divide-y divide-slate-800/70 rounded-xl bg-[#090E1A] border border-slate-800">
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

      {/* Kotlin Integration Code Snippets */}
      <section className="bg-[#0E1525] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              SDK de enlace para tu app Android en Kotlin
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex flex-wrap items-center p-0.5 rounded-lg bg-[#090E1A] border border-slate-800">
              <button
                type="button"
                onClick={() => setSnippetTab('webrtc')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  snippetTab === 'webrtc'
                    ? 'bg-[#162742] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                WebRtcClient.kt
              </button>
              <button
                type="button"
                onClick={() => setSnippetTab('compose')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  snippetTab === 'compose'
                    ? 'bg-[#162742] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                ComposeMetrics.kt
              </button>
              <button
                type="button"
                onClick={() => setSnippetTab('tcp')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  snippetTab === 'tcp'
                    ? 'bg-[#162742] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                TcpControlServer.kt
              </button>
              <button
                type="button"
                onClick={() => setSnippetTab('ws')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  snippetTab === 'ws'
                    ? 'bg-[#162742] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                WebSocketVideo.kt
              </button>
              <button
                type="button"
                onClick={() => setSnippetTab('adb')}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  snippetTab === 'adb'
                    ? 'bg-[#162742] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                ADB / USB
              </button>
            </div>

            <button
              type="button"
              onClick={copySnippet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#111A2E] hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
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

        <pre className="p-5 bg-[#090E1A] text-xs font-mono text-slate-300 overflow-x-auto max-h-96 leading-relaxed">
          {activeSnippet}
        </pre>
      </section>
    </div>
  );
};
