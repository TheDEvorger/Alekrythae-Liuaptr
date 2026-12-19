import {
  CLOSE_CODES,
  type ClientMessage,
  type ErrorCode,
  type HelloAuth,
  type Participant,
  type ServerMessage,
  type SignalData,
  type GroupMedia,
  LIMITS,
} from '@derslink/protocol';
import type { Connection, Room, Session } from '../rooms/room';
import type { RoomRegistry } from '../rooms/room-registry';
import type { IceConfigProvider } from '../security/ice';
import type { TeacherClaims, TokenService } from '../security/tokens';
import type { IdFactory } from '../util/ids';
import type { Logger } from '../util/logger';

export interface SignalingHubDeps {
  rooms: RoomRegistry;
  tokens: TokenService;
  ice: IceConfigProvider;
  ids: IdFactory;
  log: Logger;
  reconnectGraceMs: number;
  /** Resume tokens only need to outlive the grace window (plus clock skew). */
  resumeTtlSeconds?: number;
  media?: (roomId: string, participant: Participant) => GroupMedia;
  onMemberRemoved?: (roomId: string, participantId: string) => void;
  onRoomEnded?: (roomId: string, identities: string[]) => void;
}

export interface HelloContext {
  /** Verified teacher session from the HttpOnly cookie, if any. */
  teacher: TeacherClaims | null;
}

/** Thrown by handlers to answer with a typed error (and optionally close). */
class HubError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly closeCode?: number,
  ) {
    super(message);
  }
}

/**
 * Signaling core. Owns sessions, lobby/admission, membership and the relay of
 * SDP/ICE between the two peers. Transport-agnostic and fully synchronous,
 * so message ordering per connection is preserved and it is trivially testable.
 *
 * Media NEVER flows through here: it is peer-to-peer (DTLS-SRTP), so the
 * server cannot see or hear the lesson.
 */
export class SignalingHub {
  private readonly sessions = new Map<Connection, Session>();
  private readonly resumeTtl: number;

  constructor(private readonly deps: SignalingHubDeps) {
    this.resumeTtl = deps.resumeTtlSeconds ?? Math.ceil(deps.reconnectGraceMs / 1000) + 3600;
  }

  /* ---------------------------------------------------------------- */
  /* Connection lifecycle                                               */
  /* ---------------------------------------------------------------- */

  isAuthenticated(conn: Connection): boolean {
    return this.sessions.has(conn);
  }

  hello(conn: Connection, auth: HelloAuth, ctx: HelloContext): void {
    this.guard(conn, () => {
      if (this.sessions.has(conn)) throw new HubError('bad-request', 'Already authenticated.');
      switch (auth.kind) {
        case 'teacher':
          return this.helloTeacher(conn, auth.roomId, ctx);
        case 'invite':
          return this.helloInvite(conn, auth.roomId, auth.invite, auth.name);
        case 'resume':
          return this.helloResume(conn, auth.resumeToken, auth.restore);
      }
    });
  }

  handle(conn: Connection, msg: Exclude<ClientMessage, { type: 'hello' }>): void {
    this.guard(conn, () => {
      const session = this.sessions.get(conn);
      if (!session) throw new HubError('unauthorized', 'Send hello first.', CLOSE_CODES.UNAUTHORIZED);
      const room = this.deps.rooms.get(session.roomId);
      if (!room) throw new HubError('not-found', 'Room no longer exists.', CLOSE_CODES.NOT_FOUND);

      switch (msg.type) {
        case 'signal':
          return this.relaySignal(room, session, msg.to, msg.data);
        case 'admit':
          return this.admit(room, session, msg.participantId);
        case 'deny':
          return this.deny(room, session, msg.participantId);
        case 'kick':
          return this.kick(room, session, msg.participantId);
        case 'leave':
          return this.leave(room, session);
        case 'end-room':
          this.requireTeacher(session);
          return this.endRoom(room.id);
        case 'capture-status':
          this.requireTeacher(session);
          session.captureReport = { active: msg.active, receivedAt: performance.now() };
          return;
      }
    });
  }

  /** Socket closed (any reason). Members get a grace period to resume. */
  disconnected(conn: Connection): void {
    const session = this.sessions.get(conn);
    this.sessions.delete(conn);
    if (!session || session.conn !== conn) return;
    session.conn = null;

    const room = this.deps.rooms.get(session.roomId);
    if (!room) return;

    if (session.status === 'lobby') {
      room.lobby.delete(session.participant.id);
      this.pushLobby(room);
      return;
    }
    session.graceTimer = setTimeout(() => {
      session.graceTimer = null;
      if (session.conn) return;
      this.removeMember(room, session, 'timeout');
      this.deps.log.info({ roomId: room.id, pid: session.participant.id }, 'participant grace expired');
    }, this.deps.reconnectGraceMs);
    session.graceTimer.unref?.();
  }

  /** Ends a lesson for everyone (teacher action or REST). */
  endRoom(roomId: string): boolean {
    const room = this.deps.rooms.get(roomId);
    if (!room) return false;
    const identities = [...room.members.keys()];
    for (const session of room.allSessions()) {
      this.clearGrace(session);
      if (session.conn) {
        this.sessions.delete(session.conn);
        session.conn.send({ type: 'room-ended' });
        session.conn.close(CLOSE_CODES.ROOM_ENDED, 'room ended');
        session.conn = null;
      }
    }
    room.members.clear();
    room.lobby.clear();
    this.deps.rooms.delete(roomId);
    this.deps.onRoomEnded?.(roomId, identities);
    this.deps.log.info({ roomId }, 'room ended');
    return true;
  }

  /** Invalidates every invite link issued so far and returns a fresh one. */
  rotateInvite(room: Room, ttlSeconds: number): string {
    room.inviteVersion += 1;
    return this.issueInvite(room, ttlSeconds);
  }

  issueInvite(room: Room, ttlSeconds: number): string {
    return this.deps.tokens.sign({ typ: 'invite', rid: room.id, ver: room.inviteVersion }, ttlSeconds);
  }

  /** Graceful shutdown: tell clients to reconnect later. */
  shutdown(): void {
    for (const [conn, session] of this.sessions) {
      this.clearGrace(session);
      conn.close(CLOSE_CODES.GOING_AWAY, 'server restarting');
    }
    this.sessions.clear();
  }

  /* ---------------------------------------------------------------- */
  /* Hello flows                                                        */
  /* ---------------------------------------------------------------- */

  private helloTeacher(conn: Connection, roomId: string, ctx: HelloContext): void {
    if (!ctx.teacher) throw new HubError('unauthorized', 'Teacher login required.', CLOSE_CODES.UNAUTHORIZED);
    const room = this.requireRoom(roomId);

    // Only one teacher seat: a newer tab/device replaces the older one.
    const previous = room.teacher();
    if (previous) {
      if (previous.conn) {
        this.sessions.delete(previous.conn);
        previous.conn.send({ type: 'kicked', reason: 'replaced' });
        previous.conn.close(CLOSE_CODES.REPLACED, 'replaced by a newer connection');
        previous.conn = null;
      }
      this.removeMember(room, previous, 'replaced');
    }

    const session = this.createSession(conn, room, { name: ctx.teacher.name, role: 'teacher' }, 'member');
    room.members.set(session.participant.id, session);
    this.welcome(room, session, false);
    this.broadcast(room, session.participant.id, { type: 'peer-joined', participant: session.participant });
    this.pushLobby(room);
    this.deps.log.info({ roomId: room.id, pid: session.participant.id }, 'teacher joined');
  }

  private helloInvite(conn: Connection, roomId: string, invite: string, name: string): void {
    const room = this.requireRoom(roomId);
    const claims = this.deps.tokens.verify(invite, 'invite');
    if (!claims || claims.rid !== room.id) {
      throw new HubError('unauthorized', 'Invalid invite.', CLOSE_CODES.UNAUTHORIZED);
    }
    if (claims.ver !== room.inviteVersion) {
      throw new HubError('invite-expired', 'This invite link has been revoked.', CLOSE_CODES.UNAUTHORIZED);
    }
    if (room.lobby.size >= LIMITS.LOBBY_CAPACITY)
      throw new HubError('lobby-full', 'Waiting room is full.', CLOSE_CODES.FORBIDDEN);

    const session = this.createSession(conn, room, { name, role: 'student' }, 'lobby');
    room.lobby.set(session.participant.id, session);
    conn.send({ type: 'lobby-waiting', room: room.info });
    this.pushLobby(room);
    this.deps.log.info({ roomId: room.id, pid: session.participant.id }, 'student knocked');
  }

  private helloResume(conn: Connection, token: string, restore: 'live' | 'fresh'): void {
    const claims = this.deps.tokens.verify(token, 'resume');
    if (!claims) throw new HubError('session-expired', 'Resume token invalid.', CLOSE_CODES.SESSION_EXPIRED);
    const room = this.deps.rooms.get(claims.rid);
    if (!room) throw new HubError('not-found', 'Room no longer exists.', CLOSE_CODES.NOT_FOUND);
    const session = room.members.get(claims.pid);
    if (!session)
      throw new HubError('session-expired', 'Session expired, rejoin required.', CLOSE_CODES.SESSION_EXPIRED);

    this.clearGrace(session);
    if (session.conn && session.conn !== conn) {
      const stale = session.conn;
      this.sessions.delete(stale);
      stale.close(CLOSE_CODES.REPLACED, 'resumed elsewhere');
    }
    session.conn = conn;
    session.captureReport = undefined;
    this.sessions.set(conn, session);
    this.welcome(room, session, true);
    if (restore === 'fresh') {
      // The resumer lost its RTCPeerConnection (page reload): peers must rebuild theirs.
      this.broadcast(room, session.participant.id, { type: 'peer-joined', participant: session.participant });
    }
    if (session.participant.role === 'teacher') this.pushLobby(room);
    this.deps.log.info({ roomId: room.id, pid: session.participant.id, restore }, 'participant resumed');
  }

  /* ---------------------------------------------------------------- */
  /* In-room actions                                                    */
  /* ---------------------------------------------------------------- */

  private relaySignal(room: Room, from: Session, to: string, data: SignalData): void {
    if (from.status !== 'member') throw new HubError('forbidden', 'Not admitted yet.');
    if (to === from.participant.id) throw new HubError('bad-request', 'Cannot signal yourself.');
    const target = room.members.get(to);
    if (!target) throw new HubError('not-found', 'Peer not in room.');
    // Peer inside its grace window: drop; ICE restart re-negotiates once it is back.
    target.conn?.send({ type: 'signal', from: from.participant.id, data });
  }

  private admit(room: Room, actor: Session, participantId: string): void {
    this.requireTeacher(actor);
    const session = room.lobby.get(participantId);
    if (!session) throw new HubError('not-found', 'Not in the waiting room.');
    const capacity = this.deps.media ? LIMITS.ROOM_CAPACITY : LIMITS.P2P_ROOM_CAPACITY;
    if (room.members.size >= capacity) throw new HubError('room-full', 'The lesson is at capacity.');

    room.lobby.delete(participantId);
    session.status = 'member';
    room.members.set(participantId, session);
    if (session.conn) this.welcome(room, session, false);
    this.broadcast(room, participantId, { type: 'peer-joined', participant: session.participant });
    this.pushLobby(room);
    this.deps.log.info({ roomId: room.id, pid: participantId }, 'student admitted');
  }

  private deny(room: Room, actor: Session, participantId: string): void {
    this.requireTeacher(actor);
    const session = room.lobby.get(participantId);
    if (!session) throw new HubError('not-found', 'Not in the waiting room.');
    room.lobby.delete(participantId);
    if (session.conn) {
      this.sessions.delete(session.conn);
      session.conn.send({ type: 'denied' });
      session.conn.close(CLOSE_CODES.DENIED, 'denied');
      session.conn = null;
    }
    this.pushLobby(room);
  }

  private kick(room: Room, actor: Session, participantId: string): void {
    this.requireTeacher(actor);
    if (room.lobby.has(participantId)) return this.deny(room, actor, participantId);
    const target = room.members.get(participantId);
    if (!target || target === actor) throw new HubError('not-found', 'Participant not found.');
    if (target.conn) {
      this.sessions.delete(target.conn);
      target.conn.send({ type: 'kicked', reason: 'teacher' });
      target.conn.close(CLOSE_CODES.KICKED, 'kicked');
      target.conn = null;
    }
    this.removeMember(room, target, 'kicked');
    // A removed student must not be able to walk back in with the same link.
    room.inviteVersion += 1;
  }

  private leave(room: Room, session: Session): void {
    if (session.conn) {
      this.sessions.delete(session.conn);
      session.conn.close(CLOSE_CODES.NORMAL, 'left');
      session.conn = null;
    }
    if (session.status === 'lobby') {
      room.lobby.delete(session.participant.id);
      this.pushLobby(room);
    } else {
      this.removeMember(room, session, 'left');
    }
  }

  /* ---------------------------------------------------------------- */
  /* Helpers                                                            */
  /* ---------------------------------------------------------------- */

  private createSession(
    conn: Connection,
    room: Room,
    p: Omit<Participant, 'id'>,
    status: Session['status'],
  ): Session {
    const session: Session = {
      participant: { id: this.deps.ids('p'), ...p },
      roomId: room.id,
      status,
      conn,
      graceTimer: null,
    };
    this.sessions.set(conn, session);
    return session;
  }

  private welcome(room: Room, session: Session, resumed: boolean): void {
    const { iceServers, iceTransportPolicy } = this.deps.ice(session.participant.id);
    session.conn?.send({
      type: 'welcome',
      self: session.participant,
      room: room.info,
      peers: room.others(session.participant.id).map((s) => s.participant),
      iceServers,
      iceTransportPolicy,
      resumeToken: this.deps.tokens.sign(
        { typ: 'resume', rid: room.id, pid: session.participant.id },
        this.resumeTtl,
      ),
      resumed,
      captureReports: true,
      ...(this.deps.media ? { media: this.deps.media(room.id, session.participant) } : {}),
    });
  }

  private removeMember(
    room: Room,
    session: Session,
    reason: 'left' | 'timeout' | 'kicked' | 'replaced',
  ): void {
    this.clearGrace(session);
    if (!room.members.delete(session.participant.id)) return;
    this.deps.onMemberRemoved?.(room.id, session.participant.id);
    this.broadcast(room, session.participant.id, {
      type: 'peer-left',
      participantId: session.participant.id,
      reason,
    });
  }

  private broadcast(room: Room, exceptId: string, msg: ServerMessage): void {
    for (const s of room.others(exceptId)) s.conn?.send(msg);
  }

  private pushLobby(room: Room): void {
    room.teacher()?.conn?.send({ type: 'lobby', waiting: room.lobbyList() });
  }

  private requireRoom(roomId: string): Room {
    const room = this.deps.rooms.get(roomId);
    if (!room) throw new HubError('not-found', 'Lesson not found or already ended.', CLOSE_CODES.NOT_FOUND);
    return room;
  }

  private requireTeacher(session: Session): void {
    if (session.participant.role !== 'teacher' || session.status !== 'member') {
      throw new HubError('forbidden', 'Teacher only.');
    }
  }

  private clearGrace(session: Session): void {
    if (session.graceTimer) clearTimeout(session.graceTimer);
    session.graceTimer = null;
  }

  private guard(conn: Connection, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      if (err instanceof HubError) {
        conn.send({ type: 'error', code: err.code, message: err.message });
        if (err.closeCode) {
          const s = this.sessions.get(conn);
          if (s?.conn === conn) this.disconnected(conn);
          this.sessions.delete(conn);
          conn.close(err.closeCode, err.code);
        }
        return;
      }
      this.deps.log.error({ err }, 'signaling hub failure');
      conn.send({ type: 'error', code: 'internal', message: 'Internal error.' });
    }
  }
}
