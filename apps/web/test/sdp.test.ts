import { describe, expect, it } from 'vitest';
import { extractFingerprint, splitSections, tuneOpus } from '../src/core/rtc/sdp';

const SDP = [
  'v=0',
  'o=- 1 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0 1 2',
  'a=fingerprint:sha-256 AB:CD:EF:01',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
  'a=mid:0',
  'a=rtpmap:111 opus/48000/2',
  'a=fmtp:111 minptime=10;useinbandfec=0;usedtx=1',
  'a=rtpmap:63 red/48000/2',
  'm=video 9 UDP/TLS/RTP/SAVPF 96',
  'a=mid:1',
  'a=rtpmap:96 VP8/90000',
  'm=audio 9 UDP/TLS/RTP/SAVPF 109',
  'a=mid:2',
  'a=rtpmap:109 opus/48000/2',
  '',
].join('\r\n');

const fmtp = (sdp: string, pt: string) => sdp.split('\r\n').find((l) => l.startsWith(`a=fmtp:${pt} `));

describe('tuneOpus', () => {
  it('enables FEC, disables DTX and raises the bitrate ceiling', () => {
    const out = tuneOpus(SDP);
    const line = fmtp(out, '111')!;
    expect(line).toContain('minptime=10');
    expect(line).toContain('useinbandfec=1');
    expect(line).toContain('usedtx=0');
    expect(line).toContain('maxaveragebitrate=128000');
    expect(line).toContain('stereo=0');
  });

  it('adds a fmtp line when missing and only enables stereo on chosen mids', () => {
    const out = tuneOpus(SDP, {
      maxAverageBitrate: 96000,
      fec: true,
      dtx: false,
      stereoMids: new Set(['2']),
    });
    expect(fmtp(out, '109')).toContain('stereo=1;sprop-stereo=1');
    expect(fmtp(out, '111')).toContain('stereo=0');
    const lines = out.split('\r\n');
    expect(lines.indexOf(fmtp(out, '109')!)).toBe(lines.indexOf('a=rtpmap:109 opus/48000/2') + 1);
  });

  it('leaves video sections and line endings untouched', () => {
    const out = tuneOpus(SDP);
    expect(out.endsWith('\r\n')).toBe(true);
    expect(out).toContain('m=video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:1\r\na=rtpmap:96 VP8/90000');
    expect(splitSections(out).media).toHaveLength(3);
  });

  it('is idempotent', () => {
    expect(tuneOpus(tuneOpus(SDP))).toBe(tuneOpus(SDP));
  });
});

describe('extractFingerprint', () => {
  it('normalizes the DTLS fingerprint', () => {
    expect(extractFingerprint(SDP)).toBe('sha-256 AB:CD:EF:01');
    expect(extractFingerprint('v=0\r\n')).toBeNull();
  });
});
