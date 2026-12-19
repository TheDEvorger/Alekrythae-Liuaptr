/**
 * SDP tuning for audio quality.
 *
 * Opus fmtp parameters describe what the RECEIVER of a stream wants. We tune
 * the REMOTE description before applying it, which configures OUR encoder:
 *   - useinbandfec=1  : forward error correction, hides packet loss
 *   - usedtx=0        : no discontinuous transmission (no clipped word onsets)
 *   - maxaveragebitrate: headroom for full-band 48 kHz speech / music
 *   - stereo          : only on m-sections carrying shared system/tab audio
 */
export interface OpusTuning {
  maxAverageBitrate: number;
  fec: boolean;
  dtx: boolean;
  /** m-section mids that should be encoded in stereo (e.g. screen-share audio). */
  stereoMids: ReadonlySet<string>;
}

export const DEFAULT_OPUS_TUNING: OpusTuning = {
  maxAverageBitrate: 128_000,
  fec: true,
  dtx: false,
  stereoMids: new Set(),
};

export function splitSections(sdp: string): { eol: string; session: string[]; media: string[][] } {
  const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(eol);
  if (lines.at(-1) === '') lines.pop();
  const session: string[] = [];
  const media: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('m=')) media.push([line]);
    else if (media.length) media[media.length - 1]!.push(line);
    else session.push(line);
  }
  return { eol, session, media };
}

function joinSections(eol: string, session: string[], media: string[][]): string {
  return [...session, ...media.flat()].join(eol) + eol;
}

function parseFmtp(params: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of params.split(';')) {
    const [k, v] = part.split('=');
    if (k?.trim()) map.set(k.trim(), (v ?? '').trim());
  }
  return map;
}

export function tuneOpus(sdp: string, tuning: OpusTuning = DEFAULT_OPUS_TUNING): string {
  const { eol, session, media } = splitSections(sdp);
  for (const section of media) {
    if (!section[0]?.startsWith('m=audio')) continue;
    const mid =
      section
        .find((l) => l.startsWith('a=mid:'))
        ?.slice(6)
        .trim() ?? '';
    const stereo = tuning.stereoMids.has(mid);
    const opusPts = section
      .map((l) => /^a=rtpmap:(\d+) opus\/48000/i.exec(l)?.[1])
      .filter((pt): pt is string => Boolean(pt));

    for (const pt of opusPts) {
      const fmtpIdx = section.findIndex((l) => l.startsWith(`a=fmtp:${pt} `));
      const params = fmtpIdx >= 0 ? parseFmtp(section[fmtpIdx]!.slice(`a=fmtp:${pt} `.length)) : new Map();
      params.set('useinbandfec', tuning.fec ? '1' : '0');
      params.set('usedtx', tuning.dtx ? '1' : '0');
      params.set('maxaveragebitrate', String(tuning.maxAverageBitrate));
      params.set('maxplaybackrate', '48000');
      params.set('stereo', stereo ? '1' : '0');
      params.set('sprop-stereo', stereo ? '1' : '0');
      const line = `a=fmtp:${pt} ${[...params].map(([k, v]) => (v ? `${k}=${v}` : k)).join(';')}`;
      if (fmtpIdx >= 0) {
        section[fmtpIdx] = line;
      } else {
        const rtpmapIdx = section.findIndex((l) => l.startsWith(`a=rtpmap:${pt} `));
        section.splice(rtpmapIdx + 1, 0, line);
      }
    }
  }
  return joinSections(eol, session, media);
}

/** DTLS certificate fingerprint (session- or media-level). */
export function extractFingerprint(sdp: string): string | null {
  const m = /^a=fingerprint:(\S+) ([0-9A-Fa-f:]+)\s*$/m.exec(sdp);
  return m ? `${m[1]!.toLowerCase()} ${m[2]!.toUpperCase()}` : null;
}
