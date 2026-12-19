import type { LessonPhase } from '../../core/lesson/types';
import { navigate } from '../../app/router';
import { Moon } from '../components/Moon';
import { tr } from '../i18n/tr';

export function EndScreen({
  phase,
  errorText,
  role,
  onRejoin,
}: {
  phase: LessonPhase;
  errorText: string | null;
  role: 'teacher' | 'student';
  onRejoin: () => void;
}) {
  const title = (tr.end as Record<string, string>)[phase] ?? tr.end.ended;
  const canRejoin = phase === 'left' || phase === 'error';
  return (
    <main className="center-page">
      <div className="card card--narrow stack center">
        <Moon
          size={104}
          sparkles={phase === 'ended' || phase === 'left'}
          className={phase === 'ended' || phase === 'left' ? 'moon--float' : 'moon--dim'}
        />
        <h1>{title}</h1>
        {errorText && <p className="muted">{errorText}</p>}
        {phase === 'ended' && <p className="muted">{tr.end.thanks}</p>}
        <div className="row center">
          {canRejoin && (
            <button className="btn btn--primary" onClick={onRejoin}>
              {tr.end.rejoin}
            </button>
          )}
          {role === 'teacher' && (
            <button className="btn" onClick={() => navigate('/')}>
              {tr.end.dashboard}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
