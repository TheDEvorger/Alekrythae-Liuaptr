import { useEffect, useRef, useState } from 'react';
import { LIMITS } from '@derslink/protocol';
import type { TransferView } from '../../core/channels/FileTransfer';
import type { LessonController } from '../../core/lesson/LessonController';
import { tr } from '../i18n/tr';
import { useLesson } from '../hooks/useLesson';
import { Icon } from './Icon';

const fmtBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;
const fmtTime = (ts: number) =>
  new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const URL_RE = /(https?:\/\/[^\s<]+)/g;

/** Renders text with safe, clickable links (no HTML injection: React escapes everything). */
function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function Transfer({
  t,
  controller,
}: {
  t: TransferView & { participantName?: string };
  controller: LessonController;
}) {
  const pct = t.size ? Math.round((t.transferred / t.size) * 100) : 100;
  const busy = t.status === 'transferring' || t.status === 'verifying';
  return (
    <div className={`transfer transfer--${t.status}`}>
      <div className="transfer__head">
        <Icon name="paperclip" size={16} />
        <span className="transfer__name" title={t.name}>
          {t.name}
        </span>
        <span className="muted">{fmtBytes(t.size)}</span>
      </div>
      {busy && (
        <div
          className="progress"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="transfer__foot">
        <span className="muted">
          {t.participantName ? `${t.participantName} · ` : ''}
          {tr.chat.status[t.status]}
          {busy ? ` · %${pct}` : ''}
          {t.error ? ` · ${t.error}` : ''}
        </span>
        <span className="transfer__actions">
          {t.status === 'incoming' && (
            <>
              <button
                className="btn btn--sm btn--primary"
                onClick={() => controller.files.answer(t.id, true)}
              >
                {tr.chat.accept}
              </button>
              <button className="btn btn--sm" onClick={() => controller.files.answer(t.id, false)}>
                {tr.chat.reject}
              </button>
            </>
          )}
          {(t.status === 'awaiting-answer' || t.status === 'transferring') && (
            <button className="btn btn--sm" onClick={() => controller.files.cancel(t.id)}>
              {tr.chat.cancel}
            </button>
          )}
          {t.status === 'done' && t.url && (
            <a className="btn btn--sm btn--primary" href={t.url} download={t.name}>
              <Icon name="download" size={14} /> {tr.chat.download}
            </a>
          )}
          {['done', 'failed', 'rejected', 'cancelled'].includes(t.status) && (
            <button
              className="icon-btn icon-btn--ghost"
              onClick={() => controller.files.dismiss(t.id)}
              aria-label={tr.chat.dismiss}
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

export function ChatPanel({ controller }: { controller: LessonController }) {
  const chat = useLesson(controller, (s) => s.chat);
  const transfers = useLesson(controller, (s) => s.transfers);
  const connected = useLesson(controller, (s) => s.peers.some((peer) => peer.connection === 'connected'));
  const [draft, setDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    controller.setChatVisible(true);
    return () => controller.setChatVisible(false);
  }, [controller]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  }, [chat.length, transfers.length]);

  const submit = () => {
    if (controller.sendChat(draft)) setDraft('');
  };

  const sendFiles = (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) void controller.sendFile(f);
  };

  return (
    <section
      className={`panel chat ${dragging ? 'chat--drop' : ''}`}
      aria-label={tr.chat.title}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        sendFiles(e.dataTransfer.files);
      }}
    >
      <header className="panel__head">
        <h2>{tr.chat.title}</h2>
      </header>
      <div className="chat__list" ref={list}>
        {chat.length === 0 && transfers.length === 0 && (
          <p className="chat__empty">
            <Icon name="lock" size={16} /> {tr.chat.empty}
          </p>
        )}
        {chat.map((m) => (
          <div key={m.id} className={`msg msg--${m.from}`}>
            <div className="msg__meta">
              {m.author} · {fmtTime(m.ts)}
            </div>
            <div className="msg__bubble">
              <Linkified text={m.text} />
            </div>
          </div>
        ))}
        {transfers.map((t) => (
          <Transfer key={t.id} t={t} controller={controller} />
        ))}
      </div>
      <div className="chat__composer">
        <button
          className="icon-btn"
          onClick={() => fileInput.current?.click()}
          disabled={!connected}
          title={tr.chat.attach}
          aria-label={tr.chat.attach}
        >
          <Icon name="paperclip" size={18} />
        </button>
        <input ref={fileInput} type="file" hidden multiple onChange={(e) => sendFiles(e.target.files)} />
        <textarea
          value={draft}
          maxLength={LIMITS.CHAT_MAX_LENGTH}
          placeholder={tr.chat.placeholder}
          rows={1}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label={tr.chat.placeholder}
        />
        <button
          className="icon-btn icon-btn--primary"
          onClick={submit}
          disabled={!draft.trim()}
          aria-label={tr.chat.send}
        >
          <Icon name="send" size={18} />
        </button>
      </div>
    </section>
  );
}
