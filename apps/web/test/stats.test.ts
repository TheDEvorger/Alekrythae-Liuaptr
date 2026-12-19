import { describe, expect, it } from 'vitest';
import { StatsSampler, qualityLevel } from '../src/core/rtc/stats';

type S = Record<string, unknown> & { id: string; type: string; timestamp: number };
const report = (stats: S[]) => ({ forEach: (cb: (s: S) => void) => stats.forEach(cb) });

function snapshot(ts: number, bytesIn: number, lost: number, received: number): S[] {
  return [
    {
      id: 'cp',
      type: 'candidate-pair',
      timestamp: ts,
      nominated: true,
      state: 'succeeded',
      currentRoundTripTime: 0.042,
      availableOutgoingBitrate: 2_500_000,
      localCandidateId: 'lc',
      remoteCandidateId: 'rc',
    },
    { id: 'lc', type: 'local-candidate', timestamp: ts, candidateType: 'relay', protocol: 'udp' },
    { id: 'rc', type: 'remote-candidate', timestamp: ts, candidateType: 'host' },
    {
      id: 'ia',
      type: 'inbound-rtp',
      kind: 'audio',
      timestamp: ts,
      bytesReceived: bytesIn,
      packetsLost: lost,
      packetsReceived: received,
      jitter: 0.012,
    },
    {
      id: 'iv',
      type: 'inbound-rtp',
      kind: 'video',
      timestamp: ts,
      bytesReceived: bytesIn * 10,
      frameWidth: 1920,
      frameHeight: 1080,
      framesPerSecond: 15,
    },
    {
      id: 'ov',
      type: 'outbound-rtp',
      kind: 'video',
      timestamp: ts,
      bytesSent: 1000,
      qualityLimitationReason: 'bandwidth',
    },
  ];
}

describe('StatsSampler', () => {
  it('derives rtt, route, loss, bitrate and resolution', () => {
    const sampler = new StatsSampler();
    sampler.sample(report(snapshot(1000, 0, 0, 0)));
    const q = sampler.sample(report(snapshot(3000, 25_000, 2, 98)));
    expect(q.rttMs).toBe(42);
    expect(q.route).toBe('relay');
    expect(q.protocol).toBe('udp');
    expect(q.availableOutKbps).toBe(2500);
    expect(q.audioLossPct).toBe(2);
    expect(q.audioJitterMs).toBe(12);
    expect(q.inKbps).toBe(1100); // (25k + 250k) bytes * 8 / 2000 ms
    expect(q.video).toEqual({ width: 1920, height: 1080, fps: 15 });
    expect(q.qualityLimitation).toBe('bandwidth');
    expect(q.level).toBe('good');
  });
});

describe('qualityLevel', () => {
  it('grades by rtt and loss', () => {
    expect(qualityLevel(30, 0)).toBe('excellent');
    expect(qualityLevel(200, 0)).toBe('good');
    expect(qualityLevel(300, 0)).toBe('fair');
    expect(qualityLevel(50, 12)).toBe('poor');
  });
});
