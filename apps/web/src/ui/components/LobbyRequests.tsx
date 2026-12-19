import type { LessonController } from '../../core/lesson/LessonController';
import { tr } from '../i18n/tr';
import { useLesson } from '../hooks/useLesson';
import { Icon } from './Icon';

/** Teacher-only: students knocking in the waiting room. Nobody gets in without a click here. */
export function LobbyRequests({ controller }: { controller: LessonController }) {
  const lobby = useLesson(controller, (s) => s.lobby);
  const role = useLesson(controller, (s) => s.self?.role);
  if (role !== 'teacher' || lobby.length === 0) return null;
  return (
    <div className="lobby-requests" role="region" aria-label="Bekleme salonu">
      {lobby.map((p) => (
        <div key={p.id} className="knock">
          <div className="knock__icon">
            <Icon name="users" size={18} />
          </div>
          <div className="knock__text">{tr.lobby.knock(p.name)}</div>
          <button className="btn btn--sm btn--primary" onClick={() => controller.admit(p.id)}>
            <Icon name="check" size={14} /> {tr.lobby.admit}
          </button>
          <button className="btn btn--sm" onClick={() => controller.deny(p.id)}>
            {tr.lobby.deny}
          </button>
        </div>
      ))}
    </div>
  );
}
