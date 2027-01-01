import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLatencyStats,
  evaluateConnectionHealth,
  recommendAdaptiveBitrate,
} from './telemetry';

test('computeLatencyStats calculates avg, min, max, and RFC3550 jitter', () => {
  const stats = computeLatencyStats([10, 14, 12, 16]);
  assert.equal(stats.avgMs, 13);
  assert.equal(stats.minMs, 10);
  assert.equal(stats.maxMs, 16);
  // |14-10|=4, |12-14|=2, |16-12|=4 -> avg = 10/3 = 3.3
  assert.equal(stats.jitterMs, 3.3);
});

test('computeLatencyStats handles empty input safely', () => {
  assert.deepEqual(computeLatencyStats([]), {
    avgMs: 0,
    minMs: 0,
    maxMs: 0,
    jitterMs: 0,
  });
});

test('evaluateConnectionHealth classifies grades properly', () => {
  const great = evaluateConnectionHealth({
    avgRttMs: 6,
    jitterMs: 1.1,
    packetLossPct: 0,
    fpsRatio: 1,
  });
  assert.equal(great.grade, 'Excelente');
  assert.ok(great.score >= 85);

  const poor = evaluateConnectionHealth({
    avgRttMs: 95,
    jitterMs: 28,
    packetLossPct: 4.5,
    fpsRatio: 0.4,
  });
  assert.equal(poor.grade, 'Inestable');
});

test('recommendAdaptiveBitrate steps down on packet loss and steps up on clean link', () => {
  const down = recommendAdaptiveBitrate(20, 60, 2.5, 50);
  assert.equal(down.targetMbps, 14);

  const up = recommendAdaptiveBitrate(10, 8, 0, 50);
  assert.ok(up.targetMbps > 10);
});
