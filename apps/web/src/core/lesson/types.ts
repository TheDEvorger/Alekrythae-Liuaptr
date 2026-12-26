import type { MediaState, Participant, RoomInfo, ScreenMode } from '@derslink/protocol';
import type { TransferView } from '../channels/FileTransfer';
import type { PeerState } from '../rtc/PeerSession';
import type { AudioMode } from '../rtc/senderProfiles';
import type { QualitySnapshot } from '../rtc/stats';
import type { SignalingStatus } from '../signaling/SignalingClient';
import type { StopwatchState } from './Stopwatch';

export type LessonPhase =
  'connecting' | 'lobby' | 'live' | 'denied' | 'kicked' | 'replaced' | 'ended' | 'left' | 'error';

export const TERMINAL_PHASES: ReadonlySet<LessonPhase> = new Set([
  'denied',
  'kicked',
  'replaced',
  'ended',
  'left',
  'error',
]);

export type JoinMode = { kind: 'teacher' } | { kind: 'invite'; invite: string; name: string };

export interface PeerView {
  participant: Participant;
  connection: PeerState;
  /** Emoji Short Authentication String; must match on both screens. */
  safetyCode: string | null;
  media: MediaState | null;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  audioStreams: MediaStream[];
}

export interface LocalView {
  micMuted: boolean;
  hasMic: boolean;
  /** The microphone is live but sends pure digital silence: the other side hears nothing. */
  micSilent: boolean;
  cameraOn: boolean;
  cameraStream: MediaStream | null;
  micTrack: MediaStreamTrack | null;
  screen: { active: boolean; mode: ScreenMode; stream: MediaStream | null; hasAudio: boolean };
  audioMode: AudioMode;
  speakerId: string | undefined;
}

export interface ChatEntry {
  id: string;
  from: 'self' | 'peer';
  author: string;
  text: string;
  ts: number;
}

export interface Notice {
  id: number;
  kind: 'info' | 'success' | 'warn' | 'error';
  text: string;
}

export interface LessonState {
  phase: LessonPhase;
  errorText: string | null;
  signaling: SignalingStatus;
  room: RoomInfo | null;
  self: Participant | null;
  peer: PeerView | null;
  peers: PeerView[];
  remoteAudioStreams: MediaStream[];
  group: boolean;
  lobby: Participant[];
  local: LocalView;
  chat: ChatEntry[];
  unreadChat: number;
  transfers: Array<TransferView & { participantName?: string }>;
  recording: { local: boolean; peer: boolean; startedAt: number | null };
  stopwatch: StopwatchState;
  stats: QualitySnapshot | null;
  notices: Notice[];
  startedAt: number | null;
}
