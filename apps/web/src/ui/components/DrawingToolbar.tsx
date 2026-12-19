import type { BoardTool } from '@derslink/protocol';
import type { PenSettings } from '../../core/board/BoardSync';
import { tr } from '../i18n/tr';
import { Icon, type IconName } from './Icon';

export const COLORS = ['#111827', '#ef4444', '#2563eb', '#16a34a', '#f59e0b', '#a855f7', '#ffffff'] as const;
const WIDTHS = [2, 4, 8] as const;
const TOOLS: Array<{ tool: BoardTool; icon: IconName; label: string }> = [
  { tool: 'pen', icon: 'pen', label: tr.board.pen },
  { tool: 'highlighter', icon: 'highlighter', label: tr.board.highlighter },
  { tool: 'laser', icon: 'laser', label: tr.board.laser },
];

interface Props {
  pen: PenSettings;
  onChange: (pen: PenSettings) => void;
  onUndo: () => void;
  onClear: () => void;
}

export function DrawingToolbar({ pen, onChange, onUndo, onClear }: Props) {
  return (
    <div className="drawbar" role="toolbar" aria-label="Çizim araçları">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={`icon-btn ${pen.tool === t.tool ? 'is-on' : ''}`}
          title={t.label}
          aria-label={t.label}
          aria-pressed={pen.tool === t.tool}
          onClick={() =>
            onChange({ ...pen, tool: t.tool, color: t.tool === 'laser' ? '#ef4444' : pen.color })
          }
        >
          <Icon name={t.icon} size={18} />
        </button>
      ))}
      <span className="drawbar__sep" />
      {COLORS.map((c) => (
        <button
          key={c}
          className={`swatch ${pen.color === c ? 'is-on' : ''}`}
          style={{ ['--swatch' as string]: c }}
          title={c}
          aria-label={`Renk ${c}`}
          aria-pressed={pen.color === c}
          onClick={() => onChange({ ...pen, color: c, tool: pen.tool === 'laser' ? 'pen' : pen.tool })}
        />
      ))}
      <span className="drawbar__sep" />
      {WIDTHS.map((w) => (
        <button
          key={w}
          className={`icon-btn width-btn ${pen.width === w ? 'is-on' : ''}`}
          title={`${tr.board.width} ${w}`}
          aria-label={`${tr.board.width} ${w}`}
          aria-pressed={pen.width === w}
          onClick={() => onChange({ ...pen, width: w })}
        >
          <span className={`dot dot--${w}`} />
        </button>
      ))}
      <span className="drawbar__sep" />
      <button className="icon-btn" title={tr.board.undo} aria-label={tr.board.undo} onClick={onUndo}>
        <Icon name="undo" size={18} />
      </button>
      <button
        className="icon-btn"
        title={tr.board.clear}
        aria-label={tr.board.clear}
        onClick={() => {
          if (confirm(tr.board.clearConfirm)) onClear();
        }}
      >
        <Icon name="trash" size={18} />
      </button>
    </div>
  );
}
