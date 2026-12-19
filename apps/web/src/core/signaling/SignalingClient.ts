import {
  LIMITS,
  TERMINAL_CLOSE_CODES,
  decodeJson,
  serverMessageSchema,
  type ClientMessage,
  type HelloMessage,
  type ServerMessage,
} from '@derslink/protocol';
import { backoffDelay, DEFAULT_BACKOFF, type BackoffOptions } from '../util/backoff';
import { Emitter } from '../util/emitter';
import { createLogger, type Logger } from '../util/logger';

export type SignalingStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface SignalingEvents {
  status: SignalingStatus;
  message: ServerMessage;
  /** Fired once when the client gives up (intentional close or terminal close code). */
  closed: { code: number; reason: string; terminal: boolean };
}

export interface SignalingClientOptions {
  url: string;
  /** Re-evaluated on every (re)connect so the controller can switch to a resume hello. */
  hello: () => HelloMessage;
  WebSocketImpl?: typeof WebSocket;
  backoff?: BackoffOptions;
  log?: Logger;
}

const MAX_QUEUE = 300;

/**
 * Resilient signaling transport: auto-reconnect with jittered backoff,
 * outbound queue while offline, schema validation of every inbound frame.
 * Media keeps flowing peer-to-peer while this reconnects.
 */
export class SignalingClient extends Emitter<SignalingEvents> {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private queue: string[] = [];
  private readonly log: Logger;
  status: SignalingStatus = 'idle';

  constructor(private readonly opts: SignalingClientOptions) {
    super();
    this.log = opts.log ?? createLogger('signaling');
  }

  connect(): void {
    if (!this.stopped) return;
    this.stopped = false;
    globalThis.addEventListener?.('online', this.onOnline);
    this.open();
  }

  send(message: ClientMessage): void {
    const data = JSON.stringify(message);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(data);
      return;
    }
    if (this.queue.length >= MAX_QUEUE) this.queue.shift();
    this.queue.push(data);
  }

  close(code = 1000, reason = 'client closed'): void {
    if (this.stopped) return;
    this.stopped = true;
    globalThis.removeEventListener?.('online', this.onOnline);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const ws = this.ws;
    this.ws = null;
    ws?.close(code, reason);
    this.queue = [];
    this.setStatus('closed');
    this.emit('closed', { code, reason, terminal: true });
  }

  private open(): void {
    this.setStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const Impl = this.opts.WebSocketImpl ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new Impl(this.opts.url);
    } catch (err) {
      this.log.error('cannot open websocket', err);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (ws !== this.ws) return;
      ws.send(JSON.stringify(this.opts.hello()));
      const pending = this.queue;
      this.queue = [];
      for (const data of pending) ws.send(data);
      this.setStatus('open');
    };

    ws.onmessage = (event: MessageEvent) => {
      if (ws !== this.ws || typeof event.data !== 'string') return;
      const decoded = decodeJson(serverMessageSchema, event.data, LIMITS.WS_MAX_PAYLOAD_BYTES);
      if (!decoded.ok) {
        this.log.warn('dropping invalid server message', decoded.error);
        return;
      }
      if (decoded.value.type === 'welcome' || decoded.value.type === 'lobby-waiting') this.attempt = 0;
      this.emit('message', decoded.value);
    };

    ws.onclose = (event: CloseEvent) => {
      if (ws !== this.ws) return;
      this.ws = null;
      const terminal = TERMINAL_CLOSE_CODES.has(event.code);
      if (this.stopped || terminal) {
        this.stopped = true;
        this.setStatus('closed');
        this.emit('closed', { code: event.code, reason: event.reason, terminal: true });
        return;
      }
      this.log.info(`socket closed (${event.code}); reconnecting`);
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      /* a close event always follows */
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    this.setStatus('reconnecting');
    const delay = backoffDelay(this.attempt++, this.opts.backoff ?? DEFAULT_BACKOFF);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private readonly onOnline = (): void => {
    // Network came back: skip the remaining backoff.
    if (this.status === 'reconnecting' && this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.open();
    }
  };

  private setStatus(status: SignalingStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.emit('status', status);
  }
}
