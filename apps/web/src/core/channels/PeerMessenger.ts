import { LIMITS, decodeJson, peerMessageSchema, type PeerMessage } from '@derslink/protocol';
import { Emitter } from '../util/emitter';
import type { Logger } from '../util/logger';

export interface ChannelLike {
  readonly readyState: RTCDataChannelState;
  send(data: string): void;
}

export interface PeerMessengerEvents {
  message: PeerMessage;
  open: undefined;
}

const MAX_PENDING = 500;

/**
 * Typed, validated message bus over the control DataChannel.
 * Inbound messages from the other browser are untrusted: schema-checked and size-capped.
 */
export class PeerMessenger extends Emitter<PeerMessengerEvents> {
  private channel: ChannelLike | null = null;
  private pending: string[] = [];

  constructor(private readonly log: Logger) {
    super();
  }

  attach(channel: ChannelLike): void {
    this.channel = channel;
    this.pending = [];
  }

  detach(): void {
    this.channel = null;
    this.pending = [];
  }

  /** Call when the channel opens: flush whatever was queued meanwhile. */
  opened(): void {
    const queued = this.pending;
    this.pending = [];
    for (const data of queued) this.channel?.send(data);
    this.emit('open', undefined);
  }

  get isOpen(): boolean {
    return this.channel?.readyState === 'open';
  }

  send(message: PeerMessage): boolean {
    const data = JSON.stringify(message);
    if (data.length > LIMITS.PEER_MESSAGE_MAX_BYTES) {
      this.log.warn('peer message too large, dropped', message.t);
      return false;
    }
    if (this.channel?.readyState === 'open') {
      try {
        this.channel.send(data);
        return true;
      } catch (err) {
        this.log.warn('datachannel send failed', err);
        return false;
      }
    }
    if (!this.channel) return false;
    if (this.pending.length >= MAX_PENDING) this.pending.shift();
    this.pending.push(data);
    return true;
  }

  receive(raw: string): void {
    const decoded = decodeJson(peerMessageSchema, raw, LIMITS.PEER_MESSAGE_MAX_BYTES);
    if (!decoded.ok) {
      this.log.warn('invalid peer message dropped:', decoded.error);
      return;
    }
    this.emit('message', decoded.value);
  }
}
