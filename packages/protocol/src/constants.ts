/**
 * Protocol-wide constants. Every limit here is enforced on BOTH sides:
 * the server rejects oversize signaling frames, peers reject oversize
 * DataChannel messages. Change them in one place only.
 */
export const PROTOCOL_VERSION = 1 as const;

export const LIMITS = {
  /** Hard cap for a single WebSocket frame (server `maxPayload`). */
  WS_MAX_PAYLOAD_BYTES: 256 * 1024,
  SDP_MAX_LENGTH: 200_000,
  ICE_CANDIDATE_MAX_LENGTH: 2_048,
  DISPLAY_NAME_MAX: 40,
  ROOM_TITLE_MAX: 80,
  TOKEN_MAX_LENGTH: 2_048,
  LOCAL_LAUNCH_TTL_MS: 120_000,
  LOCAL_LAUNCH_MAX_TICKETS: 8,
  /** One teacher and up to fifty students over the group SFU. */
  ROOM_CAPACITY: 51,
  /** Direct media remains available when no group server is configured. */
  P2P_ROOM_CAPACITY: 2,
  LOBBY_CAPACITY: 50,
  CHAT_MAX_LENGTH: 4_000,
  PEER_MESSAGE_MAX_BYTES: 64 * 1024,
  FILE_MAX_BYTES: 200 * 1024 * 1024,
  FILE_NAME_MAX: 200,
  TRANSFER_HISTORY_PARTICIPANTS: 20,
  FILE_CHUNK_BYTES: 12 * 1024,
  BOARD_POINTS_PER_MESSAGE: 256,
  BOARD_POINTS_PER_STROKE: 4_000,
  BOARD_MAX_STROKES_PER_LAYER: 3_000,
  /** The lesson stopwatch stops counting here. */
  STOPWATCH_MAX_MS: 24 * 60 * 60 * 1000,
} as const;

export const ROLES = ['teacher', 'student'] as const;
export type Role = (typeof ROLES)[number];

/** Custom WebSocket close codes (4000-4999 are reserved for applications). */
export const CLOSE_CODES = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  POLICY: 1008,
  TOO_BIG: 1009,
  UNAUTHORIZED: 4001,
  FORBIDDEN: 4003,
  NOT_FOUND: 4004,
  REPLACED: 4005,
  KICKED: 4006,
  DENIED: 4007,
  ROOM_ENDED: 4008,
  /** Resume impossible: client should fall back to a fresh hello (not terminal). */
  SESSION_EXPIRED: 4010,
  RATE_LIMITED: 4029,
  HELLO_TIMEOUT: 4030,
} as const;

/** Close codes after which the client must NOT auto-reconnect. */
export const TERMINAL_CLOSE_CODES: ReadonlySet<number> = new Set([
  CLOSE_CODES.UNAUTHORIZED,
  CLOSE_CODES.FORBIDDEN,
  CLOSE_CODES.NOT_FOUND,
  CLOSE_CODES.REPLACED,
  CLOSE_CODES.KICKED,
  CLOSE_CODES.DENIED,
  CLOSE_CODES.ROOM_ENDED,
]);
