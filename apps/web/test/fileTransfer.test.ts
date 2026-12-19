import { describe, expect, it } from 'vitest';
import type { PeerMessage } from '@derslink/protocol';
import { FileTransferManager, sha256Hex, type BinaryChannelLike } from '../src/core/channels/FileTransfer';

/** In-memory "DataChannel" pair with a bounded buffer that drains asynchronously. */
class FakeChannel implements BinaryChannelLike {
  readyState: RTCDataChannelState = 'open';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  peer: FakeChannel | null = null;
  onData: (b: ArrayBuffer) => void = () => {};
  corrupt = false;
  /** Simulated network latency per chunk (0 = microtask). */
  delayMs = 0;
  private lowListeners = new Set<() => void>();
  send(data: ArrayBuffer) {
    const copy = data.slice(0);
    if (this.corrupt) {
      const view = new Uint8Array(copy);
      view[10] = (view[10] ?? 0) ^ 0xff;
    }
    this.bufferedAmount += copy.byteLength;
    const deliver = () => {
      this.bufferedAmount -= copy.byteLength;
      this.peer?.onData(copy);
      if (this.bufferedAmount <= this.bufferedAmountLowThreshold) this.lowListeners.forEach((l) => l());
    };
    if (this.delayMs) setTimeout(deliver, this.delayMs);
    else queueMicrotask(deliver);
  }
  addEventListener(_t: 'bufferedamountlow', l: () => void) {
    this.lowListeners.add(l);
  }
  removeEventListener(_t: 'bufferedamountlow', l: () => void) {
    this.lowListeners.delete(l);
  }
}

function link() {
  const chA = new FakeChannel();
  const chB = new FakeChannel();
  chA.peer = chB;
  chB.peer = chA;
  const ref: { a?: FileTransferManager; b?: FileTransferManager } = {};
  const relay = (to: () => FileTransferManager) => (m: PeerMessage) => {
    queueMicrotask(() => to().handleControl(JSON.parse(JSON.stringify(m)) as PeerMessage));
    return true;
  };
  const urls: Blob[] = [];
  const deps = {
    createObjectURL: (blob: Blob) => (urls.push(blob), `blob:${urls.length}`),
    revokeObjectURL: () => {},
  };
  const a = new FileTransferManager({ sendControl: relay(() => ref.b!), channel: () => chA, ...deps });
  const b = new FileTransferManager({ sendControl: relay(() => ref.a!), channel: () => chB, ...deps });
  ref.a = a;
  ref.b = b;
  chB.onData = (buf) => b.handleChunk(buf);
  chA.onData = (buf) => a.handleChunk(buf);
  return { a, b, chA, urls };
}

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

const bytes = (n: number) => {
  const u = new Uint8Array(n);
  for (let i = 0; i < n; i++) u[i] = (i * 31 + 7) & 0xff;
  return u;
};

describe('FileTransferManager', () => {
  it('ignores empty and oversized chunks without accumulating parts', async () => {
    const { a, b } = link();
    await a.offer(new File([bytes(100)], 'bounded.bin'));
    await until(() => b.list()[0]?.status === 'incoming');
    const offer = b.list()[0]!;
    // A sender's sequence is opaque, so intercept the control offer to obtain it.
    const receiver = new FileTransferManager({ sendControl: () => true, channel: () => null });
    const payload = bytes(100);
    receiver.handleControl({
      t: 'file-offer',
      id: offer.id,
      seq: 42,
      name: 'bounded.bin',
      size: 100,
      mime: 'application/octet-stream',
      sha256: await sha256Hex(payload.buffer),
    });
    receiver.answer(offer.id, true);
    const empty = new ArrayBuffer(4);
    new DataView(empty).setUint32(0, 42);
    for (let i = 0; i < 100; i++) receiver.handleChunk(empty);
    const oversized = new ArrayBuffer(20_000);
    new DataView(oversized).setUint32(0, 42);
    receiver.handleChunk(oversized);
    expect(receiver.list()[0]?.transferred).toBe(0);
    const valid = new Uint8Array(104);
    new DataView(valid.buffer).setUint32(0, 42);
    valid.set(payload, 4);
    receiver.handleChunk(valid.buffer);
    await until(() => receiver.list()[0]?.status === 'done');
    receiver.dispose();
    a.dispose();
    b.dispose();
  });
  it('requires acceptance, transfers in chunks and verifies integrity', async () => {
    const { a, b, urls } = link();
    const data = bytes(100_000);
    await a.offer(new File([data], 'odev.pdf', { type: 'application/pdf' }));
    await until(() => b.list()[0]?.status === 'incoming');
    expect(a.list()[0]?.status).toBe('awaiting-answer');

    b.answer(b.list()[0]!.id, true);
    await until(() => b.list()[0]?.status === 'done');
    expect(a.list()[0]?.status).toBe('done');
    const received = new Uint8Array(await urls[0]!.arrayBuffer());
    expect(await sha256Hex(received.buffer)).toBe(await sha256Hex(data.buffer));
    expect(urls[0]!.type).toBe('application/octet-stream');
  });

  it('honours rejection', async () => {
    const { a, b } = link();
    await a.offer(new File([bytes(10)], 'x.bin'));
    await until(() => b.list()[0]?.status === 'incoming');
    b.answer(b.list()[0]!.id, false);
    await until(() => a.list()[0]?.status === 'rejected');
  });

  it('detects corruption', async () => {
    const { a, b, chA } = link();
    chA.corrupt = true;
    await a.offer(new File([bytes(50_000)], 'x.bin'));
    await until(() => b.list()[0]?.status === 'incoming');
    b.answer(b.list()[0]!.id, true);
    await until(() => b.list()[0]?.status === 'failed');
    expect(b.list()[0]?.error).toMatch(/Bütünlük/);
  });

  it('cancels from the receiving side', async () => {
    const { a, b, chA } = link();
    chA.delayMs = 2;
    await a.offer(new File([bytes(3_000_000)], 'big.bin'));
    await until(() => b.list()[0]?.status === 'incoming');
    b.answer(b.list()[0]!.id, true);
    await until(() => (b.list()[0]?.transferred ?? 0) > 0);
    b.cancel(b.list()[0]!.id);
    await until(() => a.list()[0]?.status === 'cancelled');
  });

  it('drops chunks for unknown transfers', () => {
    const { b } = link();
    const frame = new Uint8Array(10);
    new DataView(frame.buffer).setUint32(0, 424242);
    expect(() => b.handleChunk(frame.buffer)).not.toThrow();
    expect(b.list()).toEqual([]);
  });
});
