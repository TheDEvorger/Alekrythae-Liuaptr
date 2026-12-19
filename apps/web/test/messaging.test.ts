import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '@derslink/protocol';
import { PeerMessenger, type ChannelLike } from '../src/core/channels/PeerMessenger';
import { SignalingClient } from '../src/core/signaling/SignalingClient';
import { backoffDelay } from '../src/core/util/backoff';
import { nullLogger } from '../src/core/util/logger';

describe('PeerMessenger', () => {
  it('queues until open, then flushes; validates inbound', () => {
    const sent: string[] = [];
    const ch: ChannelLike & { readyState: RTCDataChannelState } = {
      readyState: 'connecting',
      send: (d) => sent.push(d),
    };
    const m = new PeerMessenger(nullLogger);
    const got: unknown[] = [];
    m.on('message', (msg) => got.push(msg));
    m.attach(ch);
    m.send({ t: 'board-clear', layer: 'board' });
    expect(sent).toHaveLength(0);
    ch.readyState = 'open';
    m.opened();
    expect(sent).toHaveLength(1);

    m.receive('{"t":"chat","id":"m_123456","text":"  merhaba  ","ts":1}');
    m.receive('{"t":"chat","id":"bad id!","text":"x","ts":1}');
    m.receive('<script>');
    expect(got).toEqual([{ t: 'chat', id: 'm_123456', text: 'merhaba', ts: 1 }]);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially with bounded jitter', () => {
    const mid = () => 0.5;
    expect(backoffDelay(0, undefined, mid)).toBe(400);
    expect(backoffDelay(3, undefined, mid)).toBe(3200);
    expect(backoffDelay(20, undefined, mid)).toBe(8000);
    expect(backoffDelay(1, { baseMs: 100, maxMs: 1000, jitter: 0.5 }, () => 0)).toBe(100);
  });
});

class FakeWS {
  static instances: FakeWS[] = [];
  static OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeWS.instances.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  serverClose(code: number) {
    this.readyState = 3;
    this.onclose?.({ code, reason: '' });
  }
  push(m: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

describe('SignalingClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWS.instances = [];
    vi.stubGlobal('WebSocket', FakeWS);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const make = () => {
    let n = 0;
    const client = new SignalingClient({
      url: 'ws://x/ws',
      hello: () => ({ type: 'hello', v: 1, auth: { kind: 'teacher', roomId: `room_${++n}xxxx` } }),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      log: nullLogger,
    });
    return client;
  };

  it('sends hello first, then queued messages', () => {
    const c = make();
    c.send({ type: 'leave' });
    c.connect();
    FakeWS.instances[0]!.open();
    expect(FakeWS.instances[0]!.sent.map((s) => JSON.parse(s).type)).toEqual(['hello', 'leave']);
  });

  it('reconnects with a fresh hello after a network drop', () => {
    const c = make();
    const statuses: string[] = [];
    c.on('status', (s) => statuses.push(s));
    c.connect();
    FakeWS.instances[0]!.open();
    FakeWS.instances[0]!.serverClose(1006);
    vi.advanceTimersByTime(10_000);
    expect(FakeWS.instances).toHaveLength(2);
    FakeWS.instances[1]!.open();
    expect(JSON.parse(FakeWS.instances[1]!.sent[0]!).auth.roomId).toBe('room_2xxxx');
    expect(statuses).toEqual(['connecting', 'open', 'reconnecting', 'open']);
  });

  it('does not reconnect after a terminal close (kicked / ended)', () => {
    const c = make();
    const closed = vi.fn();
    c.on('closed', closed);
    c.connect();
    FakeWS.instances[0]!.open();
    FakeWS.instances[0]!.serverClose(4008);
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.instances).toHaveLength(1);
    expect(closed).toHaveBeenCalledWith({ code: 4008, reason: '', terminal: true });
  });

  it('drops invalid server frames', () => {
    const c = make();
    const msgs = vi.fn();
    c.on('message', msgs);
    c.connect();
    const ws = FakeWS.instances[0]!;
    ws.open();
    ws.onmessage?.({ data: '{"type":"welcome"}' });
    ws.push({ type: 'room-ended' });
    expect(msgs).toHaveBeenCalledTimes(1);
  });
});
