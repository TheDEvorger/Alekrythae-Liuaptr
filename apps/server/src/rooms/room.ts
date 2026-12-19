import type { Participant, RoomInfo, ServerMessage } from '@derslink/protocol';

/** Transport abstraction: the domain never touches sockets directly (testable, swappable). */
export interface Connection {
  readonly id: string;
  readonly remoteAddress: string;
  send(message: ServerMessage): void;
  close(code: number, reason: string): void;
}

export type SessionStatus = 'lobby' | 'member';

export interface Session {
  readonly participant: Participant;
  readonly roomId: string;
  status: SessionStatus;
  /** null while the participant is inside the reconnect grace window. */
  conn: Connection | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  /** receivedAt uses the server's monotonic clock; wall-clock changes cannot renew a report. */
  captureReport?: { active: boolean; receivedAt: number };
}

export class Room {
  /** Bumped on rotate / kick: every invite link issued before becomes invalid. */
  inviteVersion = 1;
  readonly members = new Map<string, Session>();
  readonly lobby = new Map<string, Session>();
  lastActiveAt: number;

  constructor(
    readonly id: string,
    readonly title: string,
    readonly createdAt: number,
  ) {
    this.lastActiveAt = createdAt;
  }

  get info(): RoomInfo {
    return { id: this.id, title: this.title };
  }

  teacher(): Session | undefined {
    for (const s of this.members.values()) if (s.participant.role === 'teacher') return s;
    return undefined;
  }

  student(): Session | undefined {
    for (const s of this.members.values()) if (s.participant.role === 'student') return s;
    return undefined;
  }

  others(participantId: string): Session[] {
    return [...this.members.values()].filter((s) => s.participant.id !== participantId);
  }

  lobbyList(): Participant[] {
    return [...this.lobby.values()].map((s) => s.participant);
  }

  hasConnectedSessions(): boolean {
    for (const s of this.members.values()) if (s.conn) return true;
    for (const s of this.lobby.values()) if (s.conn) return true;
    return false;
  }

  allSessions(): Session[] {
    return [...this.members.values(), ...this.lobby.values()];
  }
}
