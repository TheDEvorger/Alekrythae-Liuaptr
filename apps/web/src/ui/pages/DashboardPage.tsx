import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, type RoomSummary, type SharingStatus } from '../../app/api';
import { navigate } from '../../app/router';
import { beginRoomSecretCleanup } from '../../core/rtc/roomSecret';
import { Icon } from '../components/Icon';
import { InviteActions } from '../components/InviteActions';
import { Moon, SkyMoon } from '../components/Moon';
import { tr } from '../i18n/tr';
import { absoluteInviteUrl } from '../invite';

export function DashboardPage({
  teacherName,
  capacity,
  onLogout,
}: {
  teacherName: string;
  capacity: number;
  onLogout: () => void;
}) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState<SharingStatus>();

  const refresh = useCallback(async () => {
    const cleanUpKeys = beginRoomSecretCleanup();
    try {
      const result = await api.listRooms();
      cleanUpKeys(result.rooms.map((room) => room.id));
      setRooms(result.rooms);
      setSharing(result.sharing);
      setError(null);
    } catch {
      setError(tr.errors.network);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 5_000);
    return () => clearInterval(id);
  }, [refresh]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { room, invitePath } = await api.createRoom(title.trim() || 'Ders');
      setTitle('');
      setRooms((r) => [{ ...room, invitePath }, ...r]);
      await copy(invitePath);
      setError(null);
    } catch {
      setError(tr.errors.network);
    }
  };

  /** Put a freshly created/rotated link on the clipboard right away (best effort). */
  const copy = async (invitePath?: string) => {
    if (invitePath) await navigator.clipboard.writeText(absoluteInviteUrl(invitePath)).catch(() => {});
  };

  const rotate = async (id: string) => {
    try {
      const { invitePath } = await api.rotateInvite(id);
      setRooms((rs) => rs.map((r) => (r.id === id ? { ...r, invitePath } : r)));
      await copy(invitePath);
    } catch {
      setError(tr.errors.network);
    }
  };

  const end = async (id: string) => {
    if (!confirm(tr.dashboard.endConfirm)) return;
    await api.endRoom(id).catch(() => {});
    void refresh();
  };

  return (
    <main className="dashboard">
      <SkyMoon />
      <header className="topbar">
        <div className="brand">
          <Moon size={26} />
          <span className="brand__name">{tr.appName}</span>
        </div>
        <div className="topbar__right">
          <span className="muted">{teacherName}</span>
          <button className="btn btn--sm" onClick={onLogout}>
            <Icon name="leave" size={14} /> {tr.dashboard.logout}
          </button>
        </div>
      </header>

      {sharing && (
        <p className="card" role="status">
          {sharing.state === 'preparing'
            ? 'Paneliniz hazır. Öğrenci bağlantısı hazırlanıyor; hazır olduğunda paylaşım düğmeleri görünecek. Bu pencereyi açık bırakın.'
            : sharing.state === 'unavailable'
              ? `Paneliniz açık. Öğrenci bağlantısı şu an kullanılamıyor. ${sharing.message}`
              : 'Öğrenci bağlantısı hazır. Dersinizi oluşturup daveti paylaşabilirsiniz.'}
        </p>
      )}

      <section className="card stack">
        <h1>{tr.dashboard.newLesson}</h1>
        <p className="hint">{tr.dashboard.capacity(capacity - 1)}</p>
        <form className="row" onSubmit={create}>
          <input
            className="grow"
            value={title}
            maxLength={80}
            placeholder={tr.dashboard.lessonPlaceholder}
            aria-label={tr.dashboard.lessonTitle}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button className="btn btn--primary">
            <Icon name="plus" size={16} /> {tr.dashboard.create}
          </button>
        </form>
        <p className="hint">
          <Icon name="shield" size={14} /> Davet bağlantısı imzalıdır ve süreli; öğrenci ancak siz onaylayınca
          derse girer.
        </p>
      </section>

      <section className="stack">
        <h2>{tr.dashboard.title}</h2>
        {error && <p className="alert alert--error">{error}</p>}
        {rooms.length === 0 && <p className="muted">{tr.dashboard.empty}</p>}
        <ul className="room-list">
          {rooms.map((r) => {
            const students = r.members.filter((m) => m.role === 'student');
            return (
              <li key={r.id} className="card room-card">
                <div className="room-card__main">
                  <h3>{r.title}</h3>
                  <div className="room-card__meta">
                    <span>{new Date(r.createdAt).toLocaleString('tr-TR')}</span>
                    {students.map((student) => (
                      <span key={student.id} className={`chip ${student.connected ? 'chip--ok' : ''}`}>
                        {student.name} · {student.connected ? tr.dashboard.online : tr.dashboard.offline}
                      </span>
                    ))}
                    {r.waiting > 0 && (
                      <span className="chip chip--warn">{tr.dashboard.waiting(r.waiting)}</span>
                    )}
                  </div>
                </div>
                <div className="room-card__actions">
                  <button className="btn btn--primary" onClick={() => navigate(`/r/${r.id}`)}>
                    {tr.dashboard.enter}
                  </button>
                  <InviteActions title={r.title} invitePath={r.invitePath} />
                  <button
                    className="icon-btn"
                    onClick={() => void rotate(r.id)}
                    title={`${tr.dashboard.rotate} — ${tr.dashboard.rotateHint}`}
                  >
                    <Icon name="refresh" size={16} />
                  </button>
                  <button
                    className="icon-btn icon-btn--danger"
                    onClick={() => void end(r.id)}
                    title={tr.dashboard.end}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
