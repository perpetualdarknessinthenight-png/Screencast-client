import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Delete,
  Gamepad2,
  Home,
  Keyboard,
  LayoutGrid,
  MousePointer2,
  Play,
  Power,
  Send,
  Volume1,
  Volume2,
} from 'lucide-react';
import {
  ControlPacket,
  DPadAction,
  RemoteNavAction,
  applyTrackpadDelta,
} from '../lib/protocol';

interface RemoteControlDockProps {
  sensitivity: number;
  connected: boolean;
  endpointLabel?: string;
  onSendPacket: (packet: ControlPacket) => void;
}

export const RemoteControlDock: React.FC<RemoteControlDockProps> = ({
  sensitivity,
  connected,
  endpointLabel,
  onSendPacket,
}) => {
  const [mode, setMode] = useState<'trackpad' | 'dpad'>('trackpad');
  const [cursor, setCursor] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const [textInput, setTextInput] = useState('');

  const draggingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const padRef = useRef<HTMLDivElement | null>(null);

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!connected) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    lastPosRef.current = { x: e.clientX, y: e.clientY };
    onSendPacket({
      type: 'TOUCH',
      action: 'DOWN',
      x: cursor.x,
      y: cursor.y,
      timestamp: Date.now(),
    });
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !lastPosRef.current || !connected) return;
    const dx = e.clientX - lastPosRef.current.x;
    const dy = e.clientY - lastPosRef.current.y;
    lastPosRef.current = { x: e.clientX, y: e.clientY };

    const rect = padRef.current?.getBoundingClientRect();
    const next = applyTrackpadDelta(
      cursor,
      dx,
      dy,
      sensitivity,
      rect?.width || 320,
      rect?.height || 240
    );
    setCursor(next);
    onSendPacket({
      type: 'TOUCH',
      action: 'MOVE',
      x: next.x,
      y: next.y,
      dx,
      dy,
      timestamp: Date.now(),
    });
  };

  const handlePadPointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    lastPosRef.current = null;
    onSendPacket({
      type: 'TOUCH',
      action: 'UP',
      x: cursor.x,
      y: cursor.y,
      timestamp: Date.now(),
    });
  };

  const triggerScroll = (dy: number) => {
    onSendPacket({
      type: 'TOUCH',
      action: 'SCROLL',
      x: cursor.x,
      y: cursor.y,
      dx: 0,
      dy,
      timestamp: Date.now(),
    });
  };

  const sendNav = (action: RemoteNavAction) => {
    onSendPacket({ type: 'NAV', action, timestamp: Date.now() });
  };

  const sendDPad = (action: DPadAction) => {
    onSendPacket({ type: 'DPAD', action, timestamp: Date.now() });
  };

  const sendQuickKey = (key: string) => {
    onSendPacket({ type: 'KEY', key, timestamp: Date.now() });
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    onSendPacket({ type: 'TEXT', text: trimmed, timestamp: Date.now() });
    setTextInput('');
  };

  return (
    <aside className="flex flex-col gap-4 bg-[#080D1A] border border-cyan-500/20 rounded-2xl p-4 shadow-[0_0_24px_rgba(34,211,238,0.05)]">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Control remoto interactivo</h2>
          <p className="text-xs text-cyan-300/80 font-mono truncate max-w-[260px]">
            {endpointLabel || `Sensibilidad ${sensitivity.toFixed(1)}x · TCP 45454`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCursor({ x: 0.5, y: 0.5 })}
          className="px-2.5 py-1 text-xs font-medium text-cyan-200 hover:text-white border border-cyan-500/30 hover:border-cyan-400/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Centrar
        </button>
      </div>

      {/* Mode Switch: Trackpad | D-Pad TV */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-[#04070F] border border-cyan-500/15 rounded-xl">
        <button
          type="button"
          onClick={() => setMode('trackpad')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
            mode === 'trackpad'
              ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/45 shadow-[0_0_12px_rgba(34,211,238,0.18)]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MousePointer2 className="w-3.5 h-3.5" />
          <span>Trackpad</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('dpad')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
            mode === 'dpad'
              ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/45 shadow-[0_0_12px_rgba(34,211,238,0.18)]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Gamepad2 className="w-3.5 h-3.5" />
          <span>D-Pad TV</span>
        </button>
      </div>

      {mode === 'trackpad' ? (
        <div className="space-y-3">
          <div className="flex gap-2.5">
            {/* Precision Trackpad Grid */}
            <div
              ref={padRef}
              data-testid="remote-trackpad"
              onPointerDown={handlePadPointerDown}
              onPointerMove={handlePadPointerMove}
              onPointerUp={handlePadPointerUp}
              onContextMenu={(e) => {
                e.preventDefault();
                onSendPacket({
                  type: 'TOUCH',
                  action: 'RIGHT_CLICK',
                  x: cursor.x,
                  y: cursor.y,
                  timestamp: Date.now(),
                });
              }}
              className="relative flex-1 h-56 rounded-xl bg-[#040812] border border-cyan-500/25 overflow-hidden cursor-crosshair touch-none select-none"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(34,211,238,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(34,211,238,0.09) 1px, transparent 1px)',
                backgroundSize: '36px 36px',
              }}
            >
              {/* Coordinate Readout */}
              <div
                data-testid="trackpad-coords"
                className="absolute top-2.5 left-2.5 px-2 py-1 rounded-md bg-[#070D1D]/90 border border-cyan-500/30 text-[11px] font-mono tabular-nums text-cyan-300"
              >
                X {cursor.x.toFixed(2)} · Y {cursor.y.toFixed(2)}
              </div>

              {/* Crosshair Lines */}
              <div
                className="absolute top-0 bottom-0 w-px bg-cyan-400/35 pointer-events-none"
                style={{ left: `${cursor.x * 100}%` }}
              />
              <div
                className="absolute left-0 right-0 h-px bg-cyan-400/35 pointer-events-none"
                style={{ top: `${cursor.y * 100}%` }}
              />

              {/* Pointer Puck */}
              <div
                className="absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full bg-cyan-400/25 border border-cyan-300/70 shadow-[0_0_16px_rgba(34,211,238,0.6)] flex items-center justify-center pointer-events-none"
                style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }}
              >
                <div className="w-2.5 h-2.5 rounded-full bg-cyan-300" />
              </div>

              <div className="absolute bottom-2.5 left-2.5 right-2.5 text-[11px] text-slate-500 pointer-events-none">
                Desliza para mover · Clic izq. / der. para pulsar
              </div>
            </div>

            {/* Vertical Scroll Strip */}
            <div className="w-11 flex flex-col items-center justify-between py-2 rounded-xl bg-[#040812] border border-cyan-500/20">
              <button
                type="button"
                aria-label="Desplazar arriba"
                onClick={() => triggerScroll(-140)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-sky-300 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <span className="text-[10px] font-mono tracking-widest text-slate-500 [writing-mode:vertical-rl] select-none">
                SCROLL
              </span>
              <button
                type="button"
                aria-label="Desplazar abajo"
                onClick={() => triggerScroll(140)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-sky-300 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Left / Right Click */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                onSendPacket({
                  type: 'TOUCH',
                  action: 'TAP',
                  x: cursor.x,
                  y: cursor.y,
                  timestamp: Date.now(),
                });
              }}
              className="py-2.5 px-3 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/25 hover:border-cyan-400/50 text-xs font-medium text-cyan-300 transition-colors cursor-pointer"
            >
              Clic izq.
            </button>
            <button
              type="button"
              onClick={() =>
                onSendPacket({
                  type: 'TOUCH',
                  action: 'RIGHT_CLICK',
                  x: cursor.x,
                  y: cursor.y,
                  timestamp: Date.now(),
                })
              }
              className="py-2.5 px-3 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/25 hover:border-cyan-400/50 text-xs font-medium text-cyan-300 transition-colors cursor-pointer"
            >
              Clic der.
            </button>
          </div>
        </div>
      ) : (
        /* D-Pad TV Mode */
        <div className="flex flex-col items-center gap-3 py-2">
          <div className="grid grid-cols-3 gap-2 w-48">
            <div />
            <button
              type="button"
              aria-label="D-Pad Arriba"
              onClick={() => sendDPad('UP')}
              className="h-12 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/25 flex items-center justify-center text-cyan-200 cursor-pointer"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <div />

            <button
              type="button"
              aria-label="D-Pad Izquierda"
              onClick={() => sendDPad('LEFT')}
              className="h-12 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/25 flex items-center justify-center text-cyan-200 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => sendDPad('CENTER')}
              className="h-12 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-semibold text-xs neon-glow-btn cursor-pointer"
            >
              OK
            </button>
            <button
              type="button"
              aria-label="D-Pad Derecha"
              onClick={() => sendDPad('RIGHT')}
              className="h-12 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/25 flex items-center justify-center text-cyan-200 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <div />
            <button
              type="button"
              aria-label="D-Pad Abajo"
              onClick={() => sendDPad('DOWN')}
              className="h-12 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/25 flex items-center justify-center text-cyan-200 cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div />
          </div>

          <div className="grid grid-cols-4 gap-2 w-full pt-1">
            <button
              type="button"
              onClick={() => sendNav('VOL_DOWN')}
              className="flex items-center justify-center gap-1 py-2 rounded-lg bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs text-slate-300 cursor-pointer"
            >
              <Volume1 className="w-3.5 h-3.5" />
              <span>Vol-</span>
            </button>
            <button
              type="button"
              onClick={() => sendDPad('PLAY_PAUSE')}
              className="flex items-center justify-center gap-1 py-2 rounded-lg bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs text-slate-300 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Play</span>
            </button>
            <button
              type="button"
              onClick={() => sendNav('VOL_UP')}
              className="flex items-center justify-center gap-1 py-2 rounded-lg bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs text-slate-300 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Vol+</span>
            </button>
            <button
              type="button"
              onClick={() => sendNav('POWER')}
              className="flex items-center justify-center gap-1 py-2 rounded-lg bg-[#0B1224] hover:bg-rose-950/60 border border-rose-500/25 text-xs text-rose-300 cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Reposo</span>
            </button>
          </div>
        </div>
      )}

      {/* Android Navigation Row */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => sendNav('BACK')}
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Atrás</span>
        </button>
        <button
          type="button"
          onClick={() => sendNav('HOME')}
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
        >
          <Home className="w-3.5 h-3.5" />
          <span>Inicio</span>
        </button>
        <button
          type="button"
          onClick={() => sendNav('MENU')}
          className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Menú</span>
        </button>
      </div>

      {/* Remote Keyboard */}
      <div className="pt-2 border-t border-cyan-500/15 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
          <Keyboard className="w-3.5 h-3.5 text-cyan-400" />
          <span>Teclado remoto</span>
        </div>

        <form onSubmit={handleTextSubmit} className="flex gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Escribe texto para enviar..."
            aria-label="Texto para enviar al dispositivo"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#04070F] border border-cyan-500/25 focus:border-cyan-400 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            aria-label="Enviar texto al dispositivo"
            className="px-3.5 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 neon-glow-btn transition-all shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => sendQuickKey('BACKSPACE')}
            className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs text-cyan-300 cursor-pointer"
          >
            <Delete className="w-3.5 h-3.5" />
            <span>Borrar</span>
          </button>
          <button
            type="button"
            onClick={() => sendQuickKey('ENTER')}
            className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0B1224] hover:bg-[#111C38] border border-cyan-500/20 text-xs text-cyan-300 cursor-pointer"
          >
            <span>Enter</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {['Espacio', 'Tab', 'Esc', 'Ctrl+C', 'Ctrl+V'].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => sendQuickKey(k.toUpperCase())}
              className="px-2.5 py-1.5 rounded-lg bg-[#04070F] hover:bg-[#0E1830] border border-cyan-500/20 text-[11px] font-mono text-cyan-200/80 transition-colors cursor-pointer"
            >
              {k}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
};
