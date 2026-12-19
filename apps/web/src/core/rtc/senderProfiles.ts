import type { ScreenMode } from '@derslink/protocol';

/**
 * Bandwidth allocation policy per outgoing track. When the screen is shared,
 * the camera steps down so the slides/code stay razor-sharp, and audio always
 * gets the highest packet priority (DSCP marking via networkPriority).
 */
export interface SenderProfile {
  maxBitrate: number;
  maxFramerate?: number;
  scaleResolutionDownBy?: number;
  priority: RTCPriorityType;
  networkPriority: RTCPriorityType;
  degradation?: 'maintain-framerate' | 'maintain-resolution' | 'balanced';
}

export type AudioMode = 'voice' | 'music';

export const PROFILES = {
  micVoice: { maxBitrate: 64_000, priority: 'high', networkPriority: 'high' },
  micMusic: { maxBitrate: 128_000, priority: 'high', networkPriority: 'high' },
  screenAudio: { maxBitrate: 128_000, priority: 'high', networkPriority: 'high' },
  camera: {
    maxBitrate: 1_500_000,
    maxFramerate: 30,
    priority: 'low',
    networkPriority: 'low',
    degradation: 'balanced',
  },
  cameraWhileSharing: {
    maxBitrate: 300_000,
    maxFramerate: 15,
    scaleResolutionDownBy: 2,
    priority: 'very-low',
    networkPriority: 'low',
    degradation: 'balanced',
  },
  screenDetail: {
    maxBitrate: 4_000_000,
    maxFramerate: 15,
    priority: 'medium',
    networkPriority: 'high',
    degradation: 'maintain-resolution',
  },
  screenMotion: {
    maxBitrate: 6_000_000,
    maxFramerate: 30,
    priority: 'medium',
    networkPriority: 'high',
    degradation: 'maintain-framerate',
  },
} as const satisfies Record<string, SenderProfile>;

export const micProfile = (mode: AudioMode): SenderProfile =>
  mode === 'music' ? PROFILES.micMusic : PROFILES.micVoice;
export const screenProfile = (mode: ScreenMode): SenderProfile =>
  mode === 'motion' ? PROFILES.screenMotion : PROFILES.screenDetail;

export function toEncoding(p: SenderProfile): RTCRtpEncodingParameters {
  const enc: RTCRtpEncodingParameters & Record<string, unknown> = {
    maxBitrate: p.maxBitrate,
    priority: p.priority,
    networkPriority: p.networkPriority,
  };
  if (p.maxFramerate) enc.maxFramerate = p.maxFramerate;
  if (p.scaleResolutionDownBy) enc.scaleResolutionDownBy = p.scaleResolutionDownBy;
  return enc;
}

/** Applies a profile to an already-negotiated sender (no renegotiation needed). */
export async function applySenderProfile(sender: RTCRtpSender, p: SenderProfile): Promise<void> {
  const params = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
  if (!params.encodings?.length) return; // not negotiated yet: initial sendEncodings already applied
  for (const enc of params.encodings) {
    Object.assign(enc, toEncoding(p));
    if (!p.scaleResolutionDownBy && sender.track?.kind === 'video') enc.scaleResolutionDownBy = 1;
  }
  if (p.degradation) params.degradationPreference = p.degradation;
  try {
    await sender.setParameters(params);
  } catch (err) {
    console.warn('[sender] setParameters failed', err);
  }
}
