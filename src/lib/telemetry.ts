export interface TelemetrySample {
  timestamp: number;
  rttMs: number;
  jitterMs: number;
  fps: number;
  bitrateMbps: number;
  packetLossPct: number;
  decodeTimeMs: number;
}

export interface LatencyStats {
  avgMs: number;
  minMs: number;
  maxMs: number;
  jitterMs: number;
}

export function computeLatencyStats(rtts: number[]): LatencyStats {
  const valid = rtts.filter((n) => Number.isFinite(n) && n >= 0);
  if (valid.length === 0) {
    return { avgMs: 0, minMs: 0, maxMs: 0, jitterMs: 0 };
  }
  let sum = 0;
  let min = valid[0];
  let max = valid[0];
  let diffSum = 0;

  for (let i = 0; i < valid.length; i++) {
    const v = valid[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
    if (i > 0) {
      diffSum += Math.abs(v - valid[i - 1]);
    }
  }

  const avgMs = Math.round((sum / valid.length) * 10) / 10;
  const jitterMs =
    valid.length > 1 ? Math.round((diffSum / (valid.length - 1)) * 10) / 10 : 0;

  return {
    avgMs,
    minMs: Math.round(min * 10) / 10,
    maxMs: Math.round(max * 10) / 10,
    jitterMs,
  };
}

export function evaluateConnectionHealth(params: {
  avgRttMs: number;
  jitterMs: number;
  packetLossPct: number;
  fpsRatio: number;
}): {
  grade: 'Excelente' | 'Óptima' | 'Aceptable' | 'Inestable';
  score: number;
  advice: string;
} {
  const { avgRttMs, jitterMs, packetLossPct, fpsRatio } = params;
  let score = 100;

  score -= Math.min(35, Math.max(0, (avgRttMs - 8) * 0.7));
  score -= Math.min(25, Math.max(0, (jitterMs - 2) * 1.8));
  score -= Math.min(30, packetLossPct * 10);
  score -= Math.min(25, Math.max(0, (1 - Math.min(1, fpsRatio)) * 45));

  const rounded = Math.max(0, Math.min(100, Math.round(score)));

  if (rounded >= 85) {
    return {
      grade: 'Excelente',
      score: rounded,
      advice: 'Enlace Wi-Fi LAN óptimo para control táctil a 60–120 fps.',
    };
  }
  if (rounded >= 68) {
    return {
      grade: 'Óptima',
      score: rounded,
      advice: 'Transmisión estable. Latencia adecuada para uso interactivo.',
    };
  }
  if (rounded >= 45) {
    return {
      grade: 'Aceptable',
      score: rounded,
      advice: 'Ligera variación de jitter; considera activar Bitrate Adaptativo.',
    };
  }
  return {
    grade: 'Inestable',
    score: rounded,
    advice: 'Congestión detectada. Reduce la resolución a 720p o usa banda 5 GHz.',
  };
}

export function recommendAdaptiveBitrate(
  currentMbps: number,
  avgRttMs: number,
  packetLossPct: number,
  maxMbps = 50
): { targetMbps: number; reason: string } {
  if (packetLossPct > 1.5 || avgRttMs > 45) {
    const reduced = Math.max(2, Math.round(currentMbps * 0.7));
    return {
      targetMbps: reduced,
      reason: 'Reducción automática por pérdida de paquetes o latencia elevada.',
    };
  }
  if (packetLossPct < 0.2 && avgRttMs < 15 && currentMbps < maxMbps) {
    const increased = Math.min(maxMbps, Math.round(currentMbps * 1.15 + 1));
    return {
      targetMbps: increased,
      reason: 'Margen disponible en red local para mayor nitidez.',
    };
  }
  return {
    targetMbps: currentMbps,
    reason: 'Bitrate estable acorde al enlace actual.',
  };
}
