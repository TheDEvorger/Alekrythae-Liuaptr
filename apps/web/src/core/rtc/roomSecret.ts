const key = (roomId: string) => `liuaptr:encryption:${roomId}`;
const VALID = /^[A-Za-z0-9_-]{43}$/;

/** The shared key stays out of this application's API; invite sharing services can see the fragment. */
export function getRoomSecret(roomId: string): string | null {
  return sessionStorage.getItem(key(roomId)) ?? localStorage.getItem(key(roomId));
}

export function acceptRoomSecret(roomId: string, secret: string): boolean {
  if (!VALID.test(secret)) return false;
  sessionStorage.setItem(key(roomId), secret);
  return true;
}

export function ensureRoomSecret(roomId: string): string {
  const existing = getRoomSecret(roomId);
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  localStorage.setItem(key(roomId), secret);
  return secret;
}
