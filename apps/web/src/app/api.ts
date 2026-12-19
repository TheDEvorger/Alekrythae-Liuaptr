/** Thin typed client for the REST API (same-origin, cookie session, JSON only). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'error');
  return body as T;
}

export interface RoomSummary {
  id: string;
  title: string;
  createdAt: number;
  members: Array<{ id: string; name: string; role: 'teacher' | 'student'; connected: boolean }>;
  waiting: number;
  invitePath?: string;
}

export type SharingStatus =
  { state: 'preparing' } | { state: 'unavailable'; message: string } | { state: 'ready'; origin: string };

export const api = {
  me: () =>
    request<{
      authenticated: boolean;
      name?: string;
      roomCapacity: number;
      group: boolean;
      loginMode: 'local' | 'password';
    }>('/api/auth/me'),
  login: (password: string) =>
    request<{ ok: true; name: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  listRooms: () => request<{ rooms: RoomSummary[]; sharing?: SharingStatus }>('/api/rooms'),
  createRoom: (title: string) =>
    request<{ room: RoomSummary; invitePath?: string }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  rotateInvite: (id: string) =>
    request<{ invitePath?: string }>(`/api/rooms/${encodeURIComponent(id)}/invite`, { method: 'POST' }),
  endRoom: (id: string) =>
    request<{ ok: true }>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  inspectInvite: (roomId: string, invite: string) =>
    request<{ title: string; expiresAt: number }>('/api/invites/inspect', {
      method: 'POST',
      body: JSON.stringify({ roomId, invite }),
    }),
};
