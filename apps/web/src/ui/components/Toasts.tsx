import { useEffect } from 'react';
import type { LessonController } from '../../core/lesson/LessonController';
import { useLesson } from '../hooks/useLesson';
import { Icon } from './Icon';

export function Toasts({ controller }: { controller: LessonController }) {
  const notices = useLesson(controller, (s) => s.notices);
  useEffect(() => {
    if (!notices.length) return;
    const timers = notices.map((n) =>
      setTimeout(() => controller.dismissNotice(n.id), n.kind === 'error' ? 8_000 : 4_500),
    );
    return () => timers.forEach(clearTimeout);
  }, [notices, controller]);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {notices.map((n) => (
        <div key={n.id} className={`toast toast--${n.kind}`}>
          <span>{n.text}</span>
          <button
            className="icon-btn icon-btn--ghost"
            onClick={() => controller.dismissNotice(n.id)}
            aria-label="Kapat"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
