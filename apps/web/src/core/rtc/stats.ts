/**
 * Turns raw RTCStatsReport snapshots into a compact connection-quality
 * reading (RTT, loss, jitter, bitrates, route) shown in the UI.
 */
export type QualityLevel = 'excellent' | 'good' | 'fair' | 'poor';

export interface QualitySnapshot {
  ts: number;
  rttMs: number | null;
  route: 'direct' | 'relay' | 'unknown';
  protocol: string | null;
  availableOutKbps: number | null;
  inKbps: number;
  outKbps: number;
  audioLossPct: number | null;
  audioJitterMs: number | null;
  video: { width: number; height: number; fps: number | null } | null;
  qualityLimitation: string | null;
  level: QualityLevel;
}

type Stat = Record<string, unknown> & { id: string; type: string; timestamp: number };
type Prev = { bytes: number; ts: number; lost?: number; received?: number };

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function qualityLevel(rttMs: number | null, lossPct: number | null): QualityLevel {
  const rtt = rttMs ?? 0;
  const loss = lossPct ?? 0;
  if (rtt > 450 || loss > 8) return 'poor';
  if (rtt > 250 || loss > 3) return 'fair';
  if (rtt > 120 || loss > 1) return 'good';
  return 'excellent';
}

export class StatsSampler {
  private prev = new Map<string, Prev>();

  sample(report: { forEach(cb: (s: Stat) => void): void }): QualitySnapshot {
    const stats = new Map<string, Stat>();
    report.forEach((s) => stats.set(s.id, s));
    const next = new Map<string, Prev>();
    const rate = (s: Stat, bytes: number) => {
      const p = this.prev.get(s.id);
      next.set(s.id, { bytes, ts: s.timestamp });
      if (!p || s.timestamp <= p.ts) return 0;
      return Math.max(0, ((bytes - p.bytes) * 8) / (s.timestamp - p.ts)); // kbps (bits per ms)
    };

    let rttMs: number | null = null;
    let route: QualitySnapshot['route'] = 'unknown';
    let protocol: string | null = null;
    let availableOutKbps: number | null = null;
    let inKbps = 0;
    let outKbps = 0;
    let audioLossPct: number | null = null;
    let audioJitterMs: number | null = null;
    let video: QualitySnapshot['video'] = null;
    let videoBytes = -1;
    let qualityLimitation: string | null = null;

    for (const s of stats.values()) {
      if (
        s.type === 'candidate-pair' &&
        (s.nominated === true || s.selected === true) &&
        s.state === 'succeeded'
      ) {
        const rtt = num(s.currentRoundTripTime);
        if (rtt !== undefined) rttMs = Math.round(rtt * 1000);
        const avail = num(s.availableOutgoingBitrate);
        if (avail !== undefined) availableOutKbps = Math.round(avail / 1000);
        const local = stats.get(String(s.localCandidateId));
        const remote = stats.get(String(s.remoteCandidateId));
        if (local) {
          route = local.candidateType === 'relay' || remote?.candidateType === 'relay' ? 'relay' : 'direct';
          protocol = typeof local.protocol === 'string' ? local.protocol : null;
        }
      } else if (s.type === 'inbound-rtp') {
        const bytes = num(s.bytesReceived) ?? 0;
        inKbps += rate(s, bytes);
        if (s.kind === 'audio') {
          const lost = num(s.packetsLost) ?? 0;
          const received = num(s.packetsReceived) ?? 0;
          const p = this.prev.get(s.id);
          next.set(s.id, { bytes, ts: s.timestamp, lost, received });
          if (p?.lost !== undefined && p.received !== undefined) {
            const dl = Math.max(0, lost - p.lost);
            const dr = Math.max(0, received - p.received);
            const pct = dl + dr > 0 ? (dl / (dl + dr)) * 100 : 0;
            audioLossPct = Math.max(audioLossPct ?? 0, Math.round(pct * 10) / 10);
          }
          const jitter = num(s.jitter);
          if (jitter !== undefined) audioJitterMs = Math.round(jitter * 1000);
        } else if (s.kind === 'video' && bytes > videoBytes) {
          videoBytes = bytes;
          const w = num(s.frameWidth);
          const h = num(s.frameHeight);
          video = w && h ? { width: w, height: h, fps: num(s.framesPerSecond) ?? null } : video;
        }
      } else if (s.type === 'outbound-rtp') {
        outKbps += rate(s, num(s.bytesSent) ?? 0);
        if (
          s.kind === 'video' &&
          typeof s.qualityLimitationReason === 'string' &&
          s.qualityLimitationReason !== 'none'
        ) {
          qualityLimitation = s.qualityLimitationReason;
        }
      }
    }
    this.prev = next;
    return {
      ts: Date.now(),
      rttMs,
      route,
      protocol,
      availableOutKbps,
      inKbps: Math.round(inKbps),
      outKbps: Math.round(outKbps),
      audioLossPct,
      audioJitterMs,
      video,
      qualityLimitation,
      level: qualityLevel(rttMs, audioLossPct),
    };
  }
}
