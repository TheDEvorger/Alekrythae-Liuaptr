/**
 * Codec preference ordering. Must be called right after addTransceiver
 * (before negotiation) and never throws: unsupported browsers keep defaults.
 */
type Kind = 'audio' | 'video';

function reorder(kind: Kind, preferred: readonly string[]): RTCRtpCodec[] | null {
  const caps = RTCRtpReceiver.getCapabilities?.(kind);
  if (!caps?.codecs?.length) return null;
  const rank = (c: RTCRtpCodec) => {
    const i = preferred.indexOf(c.mimeType.toLowerCase());
    return i === -1 ? preferred.length : i;
  };
  return [...caps.codecs].sort((a, b) => rank(a) - rank(b));
}

export function preferCodecs(transceiver: RTCRtpTransceiver, kind: Kind, preferred: readonly string[]): void {
  try {
    const codecs = reorder(kind, preferred);
    if (codecs && typeof transceiver.setCodecPreferences === 'function')
      transceiver.setCodecPreferences(codecs);
  } catch (err) {
    console.warn('[codecs] setCodecPreferences failed; using browser defaults', err);
  }
}

/** RED (RFC 2198) carries redundant Opus frames: speech survives bursty packet loss. */
export const VOICE_CODECS = ['audio/red', 'audio/opus'] as const;
/** VP9 has dedicated screen-content tools: crisp text at low bitrate. */
export const SCREEN_CODECS = ['video/vp9', 'video/av1', 'video/vp8', 'video/h264'] as const;
