import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, type ServerMessage } from '@derslink/protocol';
import type { Connection } from '../src/rooms/room';
import { RoomRegistry } from '../src/rooms/room-registry';
import { SignalingHub } from '../src/signaling/hub';
import { TokenService } from '../src/security/tokens';
import { silentLogger } from '../src/util/logger';

class FakeConn implements Connection {
  static n = 0;
  readonly id = `c${++FakeConn.n}`;
  readonly remoteAddress = '127.0.0.1';
  sent: ServerMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  send(m: ServerMessage) {
    if (!this.closed) this.sent.push(m);
  }
  close(code: number, reason: string) {
    this.closed ??= { code, reason };
  }
  last<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }> | undefined {
    return [...this.sent].reverse().find((m) => m.type === type) as
      Extract<ServerMessage, { type: T }> | undefined;
  }
}

const TEACHER = { teacher: { typ: 'teacher' as const, name: 'Öğretmen' } };
const NOBODY = { teacher: null };

function setup(group = false) {
  let seq = 0;
  const ids = (prefix = '') => `${prefix}id${String(++seq).padStart(6, '0')}`;
  const tokens = new TokenService('s'.repeat(40));
  const rooms = new RoomRegistry(ids);
  const hub = new SignalingHub({
    rooms,
    tokens,
    ids,
    log: silentLogger,
    reconnectGraceMs: 30_000,
    ice: () => ({ iceServers: [{ urls: 'stun:example.org' }], iceTransportPolicy: 'all' }),
    media: group ? () => ({ url: 'ws://localhost:7880', token: 'group-access-token' }) : undefined,
  });
  const room = rooms.create('Matematik');
  const invite = hub.issueInvite(room, 3600);

  const teacher = new FakeConn();
  hub.hello(teacher, { kind: 'teacher', roomId: room.id }, TEACHER);

  const knock = (name = 'Ali') => {
    const c = new FakeConn();
    hub.hello(c, { kind: 'invite', roomId: room.id, invite, name }, NOBODY);
    return c;
  };
  const admitted = () => {
    const s = knock();
    const lobby = teacher.last('lobby')!;
    hub.handle(teacher, { type: 'admit', participantId: lobby.waiting.at(-1)!.id });
    return s;
  };
  return { hub, rooms, room, invite, teacher, knock, admitted, tokens };
}

describe('SignalingHub', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('welcomes an authenticated teacher', () => {
    const { teacher } = setup();
    const w = teacher.last('welcome')!;
    expect(w.self.role).toBe('teacher');
    expect(w.peers).toEqual([]);
    expect(w.resumeToken.length).toBeGreaterThan(20);
    expect(w.captureReports).toBe(true);
  });
  it('accepts capture evidence only from the authenticated teacher connection', () => {
    const { hub, teacher, room, admitted } = setup();
    hub.handle(teacher, { type: 'capture-status', active: true });
    expect(room.teacher()?.captureReport?.active).toBe(true);
    const student = admitted();
    hub.handle(student, { type: 'capture-status', active: false });
    expect(student.last('error')?.code).toBe('forbidden');
    expect(room.teacher()?.captureReport?.active).toBe(true);
    hub.handle(teacher, { type: 'capture-status', active: false });
    expect(room.teacher()?.captureReport?.active).toBe(false);
  });

  it('refuses teacher hello without a session cookie', () => {
    const { hub, room } = setup();
    const c = new FakeConn();
    hub.hello(c, { kind: 'teacher', roomId: room.id }, NOBODY);
    expect(c.last('error')?.code).toBe('unauthorized');
    expect(c.closed?.code).toBe(4001);
  });

  it('puts students in the lobby until admitted', () => {
    const { hub, teacher, knock } = setup();
    const student = knock('Zeynep');
    expect(student.last('lobby-waiting')).toBeDefined();
    expect(student.last('welcome')).toBeUndefined();
    const lobby = teacher.last('lobby')!;
    expect(lobby.waiting.map((p) => p.name)).toEqual(['Zeynep']);

    // A lobby participant cannot signal anyone.
    hub.handle(student, {
      type: 'signal',
      to: teacher.last('welcome')!.self.id,
      data: { kind: 'candidate', candidate: null },
    });
    expect(student.last('error')?.code).toBe('forbidden');

    hub.handle(teacher, { type: 'admit', participantId: lobby.waiting[0]!.id });
    expect(student.last('welcome')?.peers.map((p) => p.role)).toEqual(['teacher']);
    expect(teacher.last('peer-joined')?.participant.name).toBe('Zeynep');
    expect(teacher.last('lobby')?.waiting).toEqual([]);
  });

  it('rejects forged and revoked invites', () => {
    const { hub, room, tokens } = setup();
    const forged = new FakeConn();
    hub.hello(forged, { kind: 'invite', roomId: room.id, invite: 'a'.repeat(40), name: 'X' }, NOBODY);
    expect(forged.closed?.code).toBe(4001);

    const old = tokens.sign({ typ: 'invite', rid: room.id, ver: 1 }, 60);
    hub.rotateInvite(room, 60);
    const revoked = new FakeConn();
    hub.hello(revoked, { kind: 'invite', roomId: room.id, invite: old, name: 'X' }, NOBODY);
    expect(revoked.last('error')?.code).toBe('invite-expired');
  });

  it('only lets the teacher admit, deny, kick or end', () => {
    const { hub, admitted, knock, teacher } = setup();
    const student = admitted();
    knock('Mallory');
    const waitingId = teacher.last('lobby')!.waiting[0]!.id;
    hub.handle(student, { type: 'admit', participantId: waitingId });
    expect(student.last('error')?.code).toBe('forbidden');
    hub.handle(student, { type: 'end-room' });
    expect(student.last('error')?.code).toBe('forbidden');
  });

  it('enforces one student per lesson', () => {
    const { hub, admitted, knock, teacher } = setup();
    admitted();
    knock('Second');
    hub.handle(teacher, { type: 'admit', participantId: teacher.last('lobby')!.waiting[0]!.id });
    expect(teacher.last('error')?.code).toBe('room-full');
  });

  it('admits 25 students in group mode and preserves every existing participant', () => {
    const { admitted, room, teacher } = setup(true);
    for (let i = 0; i < 25; i++) {
      const student = admitted();
      const welcome = student.last('welcome')!;
      expect(welcome.peers).toHaveLength(i + 1);
      expect(welcome.media?.url).toBe('ws://localhost:7880');
    }
    expect(room.members.size).toBe(26);
    expect(teacher.closed).toBeNull();
  });

  it('enforces group capacity without removing existing students', () => {
    const { admitted, knock, hub, teacher, room } = setup(true);
    for (let i = 1; i < LIMITS.ROOM_CAPACITY; i++) admitted();
    const waiting = knock('Extra');
    hub.handle(teacher, { type: 'admit', participantId: teacher.last('lobby')!.waiting[0]!.id });
    expect(teacher.last('error')?.code).toBe('room-full');
    expect(waiting.last('welcome')).toBeUndefined();
    expect(room.members.size).toBe(LIMITS.ROOM_CAPACITY);
  });

  it('relays signals only between members', () => {
    const { hub, admitted, teacher } = setup();
    const student = admitted();
    const studentId = student.last('welcome')!.self.id;
    const teacherId = teacher.last('welcome')!.self.id;
    hub.handle(teacher, {
      type: 'signal',
      to: studentId,
      data: { kind: 'description', description: { type: 'offer', sdp: 'v=0' } },
    });
    expect(student.last('signal')).toEqual({
      type: 'signal',
      from: teacherId,
      data: { kind: 'description', description: { type: 'offer', sdp: 'v=0' } },
    });
    hub.handle(teacher, { type: 'signal', to: 'pnobody000', data: { kind: 'candidate', candidate: null } });
    expect(teacher.last('error')?.code).toBe('not-found');
  });

  it('keeps a dropped member for the grace window and lets it resume', () => {
    const { hub, admitted, teacher } = setup();
    const student = admitted();
    const welcome = student.last('welcome')!;
    hub.disconnected(student);

    vi.advanceTimersByTime(20_000);
    expect(teacher.last('peer-left')).toBeUndefined();

    const again = new FakeConn();
    hub.hello(again, { kind: 'resume', resumeToken: welcome.resumeToken, restore: 'live' }, NOBODY);
    const resumed = again.last('welcome')!;
    expect(resumed.resumed).toBe(true);
    expect(resumed.self.id).toBe(welcome.self.id);

    vi.advanceTimersByTime(60_000);
    expect(teacher.last('peer-left')).toBeUndefined();
  });

  it('asks peers to rebuild when the resumer lost its RTCPeerConnection', () => {
    const { hub, admitted, teacher } = setup();
    const student = admitted();
    const token = student.last('welcome')!.resumeToken;
    const before = teacher.sent.filter((m) => m.type === 'peer-joined').length;
    hub.disconnected(student);
    hub.hello(new FakeConn(), { kind: 'resume', resumeToken: token, restore: 'fresh' }, NOBODY);
    expect(teacher.sent.filter((m) => m.type === 'peer-joined').length).toBe(before + 1);
  });

  it('removes a member after the grace window', () => {
    const { hub, admitted, teacher } = setup();
    const student = admitted();
    hub.disconnected(student);
    vi.advanceTimersByTime(30_001);
    expect(teacher.last('peer-left')?.reason).toBe('timeout');

    const late = new FakeConn();
    hub.hello(
      late,
      { kind: 'resume', resumeToken: student.last('welcome')!.resumeToken, restore: 'fresh' },
      NOBODY,
    );
    expect(late.last('error')?.code).toBe('session-expired');
    expect(late.closed?.code).toBe(4010);
  });

  it('kicking revokes the invite link', () => {
    const { hub, admitted, teacher, room, invite } = setup();
    const student = admitted();
    hub.handle(teacher, { type: 'kick', participantId: student.last('welcome')!.self.id });
    expect(student.last('kicked')?.reason).toBe('teacher');
    expect(student.closed?.code).toBe(4006);

    const back = new FakeConn();
    hub.hello(back, { kind: 'invite', roomId: room.id, invite, name: 'Ali' }, NOBODY);
    expect(back.last('error')?.code).toBe('invite-expired');
  });

  it('a second teacher tab replaces the first', () => {
    const { hub, room, teacher, admitted } = setup();
    const student = admitted();
    const tab2 = new FakeConn();
    hub.hello(tab2, { kind: 'teacher', roomId: room.id }, TEACHER);
    expect(teacher.last('kicked')?.reason).toBe('replaced');
    expect(teacher.closed?.code).toBe(4005);
    expect(student.last('peer-left')?.reason).toBe('replaced');
    expect(student.last('peer-joined')?.participant.role).toBe('teacher');
  });

  it('ending the room disconnects everyone and deletes it', () => {
    const { hub, rooms, room, admitted, teacher, knock } = setup();
    const student = admitted();
    const waiting = knock('Late');
    hub.handle(teacher, { type: 'end-room' });
    for (const c of [teacher, student, waiting]) {
      expect(c.last('room-ended')).toBeDefined();
      expect(c.closed?.code).toBe(4008);
    }
    expect(rooms.get(room.id)).toBeUndefined();
  });

  it('a lobby participant that disconnects disappears from the lobby', () => {
    const { hub, knock, teacher } = setup();
    const s = knock();
    hub.disconnected(s);
    expect(teacher.last('lobby')?.waiting).toEqual([]);
  });

  it('rejects messages before hello', () => {
    const { hub } = setup();
    const c = new FakeConn();
    hub.handle(c, { type: 'leave' });
    expect(c.last('error')?.code).toBe('unauthorized');
  });
});
