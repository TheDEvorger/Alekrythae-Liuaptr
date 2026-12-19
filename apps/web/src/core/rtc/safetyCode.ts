import { extractFingerprint } from './sdp';

/**
 * Short Authentication String over both DTLS certificate fingerprints.
 * Both browsers derive the same emoji sequence only if they are talking to
 * each other directly: a man-in-the-middle (e.g. a compromised signaling
 * server) would make the two sequences differ. Compare them out loud.
 */
const EMOJI = [
  '🐶',
  '🐱',
  '🦊',
  '🐻',
  '🐼',
  '🐨',
  '🐯',
  '🦁',
  '🐮',
  '🐷',
  '🐸',
  '🐵',
  '🐔',
  '🐧',
  '🐦',
  '🦉',
  '🐴',
  '🦄',
  '🐝',
  '🦋',
  '🐌',
  '🐞',
  '🐢',
  '🐍',
  '🐙',
  '🦀',
  '🐠',
  '🐬',
  '🐳',
  '🦈',
  '🐊',
  '🦒',
  '🌵',
  '🌲',
  '🌴',
  '🍀',
  '🍁',
  '🍄',
  '🌻',
  '🌹',
  '🍎',
  '🍋',
  '🍌',
  '🍉',
  '🍇',
  '🍓',
  '🥕',
  '🌽',
  '⚽',
  '🏀',
  '🎸',
  '🎺',
  '🎲',
  '🚀',
  '🚲',
  '⛵',
  '🏠',
  '⏰',
  '🔑',
  '🔔',
  '🎈',
  '📚',
  '✏️',
  '💎',
] as const;

export const SAFETY_CODE_LENGTH = 6;

/** All group participants compare a digest of their browser-only shared key. */
export async function computeGroupSafetyCode(secret: string, roomId: string): Promise<string> {
  const input = new TextEncoder().encode(`liuaptr-group-v1|${roomId}|${secret}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return Array.from(digest.slice(0, SAFETY_CODE_LENGTH), (byte) => EMOJI[byte & 63]).join(' ');
}

export async function computeSafetyCode(localSdp: string, remoteSdp: string): Promise<string | null> {
  const a = extractFingerprint(localSdp);
  const b = extractFingerprint(remoteSdp);
  if (!a || !b) return null;
  const [x, y] = [a, b].sort();
  const data = new TextEncoder().encode(`derslink-sas-v1|${x}|${y}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  let bits = 0n;
  for (let i = 0; i < 8; i++) bits = (bits << 8n) | BigInt(digest[i]!);
  const out: string[] = [];
  for (let i = 0; i < SAFETY_CODE_LENGTH; i++) {
    const shift = BigInt(64 - 6 * (i + 1));
    out.push(EMOJI[Number((bits >> shift) & 63n)]!);
  }
  return out.join(' ');
}
