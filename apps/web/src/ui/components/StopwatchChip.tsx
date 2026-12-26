import { useEffect, useState } from 'react';
import type { LessonController } from '../../core/lesson/LessonController';
import { isStopwatchIdle, stopwatchReading } from '../../core/lesson/Stopwatch';
import { formatDuration } from '../hooks/useElapsed';
import { useLesson } from '../hooks/useLesson';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';

/** Short enough that no displayed second is ever skipped. */
const TICK_MS = 200;

/** Lesson stopwatch: the teacher starts, stops and resets it here; students see the same time. */
export function StopwatchChip({ controller }: { controller: LessonController }) {
  const stopwatch = useLesson(controller, (s) => s.stopwatch);
  const [now, setNow] = useState(() => Date.now());
  const running = stopwatch.startedAt !== null;
  const idle = isStopwatchIdle(stopwatch);
  const teacher = controller.role === 'teacher';

  useEffect(() => {
    if (!running) return;
    // Until the first tick `now` may predate `startedAt`; the reading then clamps to the stopped value.
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [running]);

  if (!teacher && idle) return null;

  return (
    <div
      className={`chip stopwatch ${teacher ? 'stopwatch--controls' : ''} ${running ? 'is-running' : ''}`}
      role="group"
      aria-label={tr.stopwatch.title}
      title={teacher ? undefined : tr.stopwatch.title}
    >
      <span className="stopwatch__time" role="timer">
        <Icon name="timer" size={14} /> {formatDuration(stopwatchReading(stopwatch, now))}
      </span>
      {teacher && (
        <>
          <button
            className="stopwatch__btn"
            onClick={() => (running ? controller.stopwatch.stop() : controller.stopwatch.start())}
            aria-label={running ? tr.stopwatch.stop : tr.stopwatch.start}
            title={running ? tr.stopwatch.stop : tr.stopwatch.start}
          >
            <Icon name={running ? 'pause' : 'play'} size={14} />
          </button>
          <button
            className="stopwatch__btn"
            onClick={() => controller.stopwatch.reset()}
            disabled={idle}
            aria-label={tr.stopwatch.reset}
            title={tr.stopwatch.reset}
          >
            <Icon name="undo" size={14} />
          </button>
        </>
      )}
    </div>
  );
}
