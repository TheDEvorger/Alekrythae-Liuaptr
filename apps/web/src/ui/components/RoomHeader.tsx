import { useState } from 'react';
import type { LessonController } from '../../core/lesson/LessonController';
import { tr } from '../i18n/tr';
import { useElapsed } from '../hooks/useElapsed';
import { useLesson } from '../hooks/useLesson';
import { Icon } from './Icon';
import { Moon } from './Moon';
import { StopwatchChip } from './StopwatchChip';

export function RoomHeader({ controller }: { controller: LessonController }) {
  const room = useLesson(controller, (s) => s.room);
  const startedAt = useLesson(controller, (s) => s.startedAt);
  const peer = useLesson(controller, (s) => s.peer);
  const peerCount = useLesson(controller, (s) => s.peers.length);
  const group = useLesson(controller, (s) => s.group);
  const stats = useLesson(controller, (s) => s.stats);
  const signaling = useLesson(controller, (s) => s.signaling);
  const recLocal = useLesson(controller, (s) => s.recording.local);
  const recPeer = useLesson(controller, (s) => s.recording.peer);
  const recStarted = useLesson(controller, (s) => s.recording.startedAt);
  const role = useLesson(controller, (s) => s.self?.role);
  const elapsed = useElapsed(startedAt);
  const recElapsed = useElapsed(recStarted);
  const [showHint, setShowHint] = useState(false);

  const reconnecting = peer && (peer.connection === 'reconnecting' || peer.connection === 'failed');

  return (
    <header className="room-header">
      <div className="room-header__title">
        <Moon size={24} />
        <h1>{room?.title ?? tr.appName}</h1>
        <span className="chip chip--mono" title="Ders süresi">
          {elapsed}
        </span>
        <StopwatchChip controller={controller} />
      </div>

      <div className="room-header__status">
        {group && <span className="chip">{tr.group.count(peerCount + 1)}</span>}
        {(recLocal || recPeer) && (
          <span className="chip chip--rec" role="status">
            <span className="rec-dot" />{' '}
            {recLocal ? `${tr.room.recordingByYou} · ${recElapsed}` : tr.room.recordingByTeacher}
          </span>
        )}
        {signaling === 'reconnecting' && <span className="chip chip--warn">{tr.room.signalingOffline}</span>}
        {reconnecting && <span className="chip chip--warn">{tr.room.reconnecting}</span>}
        {peer?.safetyCode && (
          <button className="chip chip--safe" onClick={() => setShowHint((v) => !v)} aria-expanded={showHint}>
            <Icon name="shield" size={14} /> <span className="sas">{peer.safetyCode}</span>
          </button>
        )}
        {stats && (
          <span
            className={`quality quality--${stats.level}`}
            title={`${tr.stats.level[stats.level]} · RTT ${stats.rttMs ?? '?'} ms`}
          >
            <span className="bars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className="quality__label">{tr.stats.level[stats.level]}</span>
          </span>
        )}
        {role === 'teacher' && peer && (
          <button
            className="chip chip--ghost"
            onClick={() => {
              if (confirm(tr.room.removeConfirm)) controller.removeStudent();
            }}
            title={tr.room.removeStudent}
          >
            <Icon name="x" size={14} /> {peer.participant.name}
          </button>
        )}
      </div>
      {showHint && peer?.safetyCode && (
        <div className="popover" role="dialog" aria-label={tr.room.safetyCode}>
          <strong>{tr.room.safetyCode}</strong>
          <div className="sas sas--big">{peer.safetyCode}</div>
          <p>{tr.room.safetyHint}</p>
        </div>
      )}
    </header>
  );
}
