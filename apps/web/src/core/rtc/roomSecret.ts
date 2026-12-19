const PREFIX = 'liuaptr:encryption:';
const key = (roomId: string) => `${PREFIX}${roomId}`;
const VALID = /^[A-Za-z0-9_-]{43}$/;
const ROOM_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** The shared key stays out of this application's API; invite sharing services can see the fragment. */
export function getRoomSecret(roomId: string): string | null {
  return sessionStorage.getItem(key(roomId)) ?? localStorage.getItem(key(roomId));
}

export function acceptRoomSecret(roomId: string, secret: string): boolean {
  if (!VALID.test(secret)) return false;
  sessionStorage.setItem(key(roomId), secret);
  return true;
}

/**
 * The teacher's key is persisted so a reload keeps already-sent invites working; it is removed once
 * the room is gone (see forgetRoomSecret and beginRoomSecretCleanup).
 */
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

/** Drops a room's key from this browser once the lesson has ended for everyone. */
export function forgetRoomSecret(roomId: string): void {
  sessionStorage.removeItem(key(roomId));
  localStorage.removeItem(key(roomId));
}

function persistedRoomIds(): string[] {
  const ids: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    const roomId = name?.startsWith(PREFIX) ? name.slice(PREFIX.length) : null;
    if (roomId && ROOM_ID.test(roomId)) ids.push(roomId);
  }
  return ids;
}

/**
 * Starts a cleanup pass of the teacher's persisted keys. Call it right before requesting the server's
 * room list and pass the listed room ids to the returned function. Only keys that already existed
 * when the pass started are candidates: a key is written only after its room exists on the server, so
 * such a key's room is in the list unless it has ended or expired. A key created while the request is
 * in flight is never removed. Returns how many keys were removed.
 */
export function beginRoomSecretCleanup(): (activeRoomIds: Iterable<string>) => number {
  const candidates = persistedRoomIds();
  return (activeRoomIds) => {
    const active = new Set(activeRoomIds);
    let removed = 0;
    for (const roomId of candidates) {
      if (active.has(roomId) || localStorage.getItem(key(roomId)) === null) continue;
      localStorage.removeItem(key(roomId));
      removed++;
    }
    return removed;
  };
}
