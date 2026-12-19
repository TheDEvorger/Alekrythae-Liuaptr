import type { LessonController } from '../../core/lesson/LessonController';
import { tr } from '../i18n/tr';
import { useLesson } from '../hooks/useLesson';

const dash = '—';

export function StatsPanel({ controller }: { controller: LessonController }) {
  const stats = useLesson(controller, (s) => s.stats);
  const rows: Array<[string, string]> = stats
    ? [
        [tr.stats.rtt, stats.rttMs !== null ? `${stats.rttMs} ms` : dash],
        [tr.stats.loss, stats.audioLossPct !== null ? `%${stats.audioLossPct}` : dash],
        [tr.stats.jitter, stats.audioJitterMs !== null ? `${stats.audioJitterMs} ms` : dash],
        [
          tr.stats.route,
          `${tr.stats[stats.route]}${stats.protocol ? ` · ${stats.protocol.toUpperCase()}` : ''}`,
        ],
        [tr.stats.inbound, `${stats.inKbps} kbps`],
        [tr.stats.outbound, `${stats.outKbps} kbps`],
        [tr.stats.available, stats.availableOutKbps !== null ? `${stats.availableOutKbps} kbps` : dash],
        [
          tr.stats.video,
          stats.video
            ? `${stats.video.width}×${stats.video.height}${stats.video.fps ? ` @ ${stats.video.fps} fps` : ''}`
            : dash,
        ],
        [
          tr.stats.limited,
          stats.qualityLimitation
            ? (tr.stats.limitReason[stats.qualityLimitation] ?? stats.qualityLimitation)
            : dash,
        ],
      ]
    : [];
  return (
    <section className="panel" aria-label={tr.stats.title}>
      <header className="panel__head">
        <h2>{tr.stats.title}</h2>
        {stats && <span className={`quality quality--${stats.level}`}>{tr.stats.level[stats.level]}</span>}
      </header>
      <div className="panel__body">
        {stats ? (
          <dl className="stats">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="muted">{tr.stats.unknown}…</p>
        )}
      </div>
    </section>
  );
}
