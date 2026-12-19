import { LIMITS, type FileOffer, type PeerMessage } from '@derslink/protocol';
import { Emitter } from '../util/emitter';
import { randomId } from '../util/ids';

export type TransferStatus =
  | 'awaiting-answer'
  | 'incoming'
  | 'transferring'
  | 'verifying'
  | 'done'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export interface TransferView {
  id: string;
  direction: 'out' | 'in';
  name: string;
  size: number;
  mime: string;
  transferred: number;
  status: TransferStatus;
  /** Object URL of the verified file (incoming only). */
  url?: string;
  error?: string;
}

export interface BinaryChannelLike {
  readonly readyState: RTCDataChannelState;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  send(data: ArrayBuffer): void | Promise<void>;
  addEventListener(type: 'bufferedamountlow', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'bufferedamountlow', listener: () => void): void;
}

export interface FileTransferDeps {
  sendControl: (message: PeerMessage) => boolean;
  channel: () => BinaryChannelLike | null;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
}

interface Outgoing {
  view: TransferView;
  file: Blob;
  seq: number;
}
interface Incoming {
  view: TransferView;
  offer: FileOffer;
  parts: ArrayBuffer[];
}

const HIGH_WATER = 1024 * 1024;
const MAX_INCOMING = 3;

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Peer-to-peer file transfer over the encrypted "files" DataChannel.
 *  - Receiver must explicitly accept (no unsolicited downloads).
 *  - Each chunk carries a 4-byte transfer handle (stale chunks after cancel are dropped).
 *  - Backpressure via bufferedAmountLowThreshold (no memory blow-up on large files).
 *  - SHA-256 integrity check before the file is offered for download.
 *  - Downloads are typed application/octet-stream so a malicious HTML/SVG never
 *    renders inside our origin.
 */
export class FileTransferManager extends Emitter<{ change: TransferView[] }> {
  private readonly outgoing = new Map<string, Outgoing>();
  private readonly incoming = new Map<string, Incoming>();
  private readonly incomingBySeq = new Map<number, Incoming>();
  private nextSeq = (crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000) + 1;
  private emitTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: FileTransferDeps) {
    super();
  }

  list(): TransferView[] {
    return [...this.outgoing.values(), ...this.incoming.values()].map((t) => ({ ...t.view }));
  }

  async offer(file: File, knownHash?: string): Promise<string> {
    if (file.size > LIMITS.FILE_MAX_BYTES) throw new Error('too-large');
    const id = randomId('f');
    const seq = this.nextSeq++;
    const view: TransferView = {
      id,
      direction: 'out',
      name: file.name.slice(0, LIMITS.FILE_NAME_MAX) || 'dosya',
      size: file.size,
      mime: (file.type || 'application/octet-stream').slice(0, 200),
      transferred: 0,
      status: 'awaiting-answer',
    };
    this.outgoing.set(id, { view, file, seq });
    this.changed(true);
    const sha256 = knownHash ?? (await sha256Hex(await file.arrayBuffer()));
    if (view.status !== 'awaiting-answer') return id; // cancelled while hashing
    const sent = this.deps.sendControl({
      t: 'file-offer',
      id,
      seq,
      name: view.name,
      size: view.size,
      mime: view.mime,
      sha256,
    });
    if (!sent) this.fail(view, 'Bağlantı yok.');
    return id;
  }

  answer(id: string, accept: boolean): void {
    const t = this.incoming.get(id);
    if (!t || t.view.status !== 'incoming') return;
    this.deps.sendControl({ t: 'file-answer', id, accept });
    if (!accept) {
      t.view.status = 'rejected';
      this.forgetIncoming(t);
    } else {
      t.view.status = 'transferring';
      if (t.offer.size === 0) void this.complete(t);
    }
    this.changed(true);
  }

  cancel(id: string): void {
    const t = this.outgoing.get(id) ?? this.incoming.get(id);
    if (!t || !['awaiting-answer', 'incoming', 'transferring'].includes(t.view.status)) return;
    t.view.status = 'cancelled';
    this.deps.sendControl({ t: 'file-cancel', id });
    if (this.incoming.has(id)) this.forgetIncoming(this.incoming.get(id)!);
    this.changed(true);
  }

  dismiss(id: string): void {
    const inc = this.incoming.get(id);
    if (inc?.view.url) (this.deps.revokeObjectURL ?? URL.revokeObjectURL)(inc.view.url);
    this.incoming.delete(id);
    this.outgoing.delete(id);
    this.changed(true);
  }

  handleControl(msg: PeerMessage): void {
    switch (msg.t) {
      case 'file-offer': {
        const active = [...this.incoming.values()].filter((t) =>
          ['incoming', 'transferring', 'verifying'].includes(t.view.status),
        );
        if (active.length >= MAX_INCOMING || this.incoming.has(msg.id) || this.incomingBySeq.has(msg.seq)) {
          this.deps.sendControl({ t: 'file-answer', id: msg.id, accept: false });
          return;
        }
        const t: Incoming = {
          offer: msg,
          parts: [],
          view: {
            id: msg.id,
            direction: 'in',
            name: msg.name,
            size: msg.size,
            mime: msg.mime,
            transferred: 0,
            status: 'incoming',
          },
        };
        this.incoming.set(msg.id, t);
        this.incomingBySeq.set(msg.seq, t);
        this.changed(true);
        return;
      }
      case 'file-answer': {
        const t = this.outgoing.get(msg.id);
        if (!t || t.view.status !== 'awaiting-answer') return;
        if (!msg.accept) {
          t.view.status = 'rejected';
          this.changed(true);
          return;
        }
        t.view.status = 'transferring';
        this.changed(true);
        void this.pump(t);
        return;
      }
      case 'file-cancel': {
        const t = this.outgoing.get(msg.id) ?? this.incoming.get(msg.id);
        if (!t || ['done', 'failed', 'rejected', 'cancelled'].includes(t.view.status)) return;
        t.view.status = 'cancelled';
        const inc = this.incoming.get(msg.id);
        if (inc) this.forgetIncoming(inc);
        this.changed(true);
        return;
      }
      default:
        return;
    }
  }

  handleChunk(frame: ArrayBuffer): void {
    if (frame.byteLength <= 4 || frame.byteLength > LIMITS.FILE_CHUNK_BYTES + 4) return;
    const seq = new DataView(frame).getUint32(0);
    const t = this.incomingBySeq.get(seq);
    if (!t || t.view.status !== 'transferring') return;
    const chunk = frame.slice(4);
    if (t.view.transferred + chunk.byteLength > t.offer.size) {
      this.fail(t.view, 'Beklenenden fazla veri alındı.');
      this.forgetIncoming(t);
      return;
    }
    t.parts.push(chunk);
    t.view.transferred += chunk.byteLength;
    if (t.view.transferred === t.offer.size) void this.complete(t);
    else this.changed();
  }

  /** The peer went away: anything in flight is lost. */
  failActive(reason: string): void {
    for (const t of [...this.outgoing.values(), ...this.incoming.values()]) {
      if (['awaiting-answer', 'incoming', 'transferring', 'verifying'].includes(t.view.status)) {
        this.fail(t.view, reason);
      }
    }
    for (const t of [...this.incoming.values()]) if (t.view.status === 'failed') this.forgetIncoming(t);
  }

  /** Keep completed downloads without retaining a departed participant's transport. */
  detach(reason: string): void {
    this.failActive(reason);
    this.deps.channel = () => null;
    this.deps.sendControl = () => false;
  }

  dispose(): void {
    if (this.emitTimer) clearTimeout(this.emitTimer);
    for (const t of this.incoming.values())
      if (t.view.url) (this.deps.revokeObjectURL ?? URL.revokeObjectURL)(t.view.url);
    this.incoming.clear();
    this.outgoing.clear();
    this.incomingBySeq.clear();
    this.removeAllListeners();
  }

  /* ------------------------------------------------------------------ */

  private async pump(t: Outgoing): Promise<void> {
    const { view, file, seq } = t;
    let offset = 0;
    try {
      while (offset < view.size) {
        if (view.status !== 'transferring') return;
        const ch = this.deps.channel();
        if (!ch || ch.readyState !== 'open') throw new Error('Bağlantı koptu.');
        if (ch.bufferedAmount > HIGH_WATER) {
          await waitForDrain(ch);
          continue;
        }
        const chunk = await file.slice(offset, offset + LIMITS.FILE_CHUNK_BYTES).arrayBuffer();
        const frame = new Uint8Array(4 + chunk.byteLength);
        new DataView(frame.buffer).setUint32(0, seq);
        frame.set(new Uint8Array(chunk), 4);
        await ch.send(frame.buffer);
        offset += chunk.byteLength;
        view.transferred = offset;
        this.changed();
      }
      view.status = 'done';
      this.changed(true);
    } catch (err) {
      this.fail(view, err instanceof Error ? err.message : 'Gönderim başarısız.');
    }
  }

  private async complete(t: Incoming): Promise<void> {
    t.view.status = 'verifying';
    this.changed(true);
    const blob = new Blob(t.parts, { type: 'application/octet-stream' });
    t.parts = [];
    const hash = await sha256Hex(await blob.arrayBuffer());
    if (t.view.status !== 'verifying') return;
    if (hash !== t.offer.sha256) {
      this.fail(t.view, 'Bütünlük doğrulaması başarısız (dosya bozuk).');
    } else {
      t.view.url = (this.deps.createObjectURL ?? URL.createObjectURL)(blob);
      t.view.status = 'done';
      this.changed(true);
    }
    this.incomingBySeq.delete(t.offer.seq);
  }

  private forgetIncoming(t: Incoming): void {
    t.parts = [];
    this.incomingBySeq.delete(t.offer.seq);
  }

  private fail(view: TransferView, error: string): void {
    view.status = 'failed';
    view.error = error;
    this.changed(true);
  }

  /** Progress updates are throttled; state transitions are emitted immediately. */
  private changed(immediate = false): void {
    if (immediate) {
      if (this.emitTimer) clearTimeout(this.emitTimer);
      this.emitTimer = null;
      this.emit('change', this.list());
      return;
    }
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emit('change', this.list());
    }, 150);
  }
}

function waitForDrain(ch: BinaryChannelLike): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      ch.removeEventListener('bufferedamountlow', done);
      resolve();
    };
    const timer = setTimeout(done, 1_000);
    ch.addEventListener('bufferedamountlow', done, { once: true });
  });
}
