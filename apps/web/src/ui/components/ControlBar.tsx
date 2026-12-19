import type { ScreenMode } from '@derslink/protocol';
import type { LessonController } from '../../core/lesson/LessonController';
import { LessonRecorder } from '../../core/recording/LessonRecorder';
import { MediaManager } from '../../core/media/MediaManager';
import { tr } from '../i18n/tr';
import { useLesson } from '../hooks/useLesson';
import { AudioMeter } from './AudioMeter';
import { Icon } from './Icon';

export type SidePanel = 'chat' | 'settings' | 'stats' | null;

interface Props {
  controller: LessonController;
  boardOpen: boolean;
  annotate: boolean;
  canAnnotate: boolean;
  panel: SidePanel;
  onToggleBoard: () => void;
  onToggleAnnotate: () => void;
  onPanel: (p: SidePanel) => void;
  onFullscreen: () => void;
  onLeave: () => void;
}

export function ControlBar(props: Props) {
  const { controller, panel } = props;
  const local = useLesson(controller, (s) => s.local);
  const unread = useLesson(controller, (s) => s.unreadChat);
  const recording = useLesson(controller, (s) => s.recording.local);
  const role = useLesson(controller, (s) => s.self?.role);

  const share = (mode: ScreenMode) => void controller.startScreenShare(mode);

  return (
    <nav className="controlbar" aria-label="Ders kontrolleri">
      <div className="controlbar__group">
        <button
          className={`ctrl ${local.micMuted ? 'ctrl--off' : ''}`}
          onClick={() => void controller.toggleMic()}
          title={
            local.micSilent
              ? tr.audio.micSilentBadge
              : local.micMuted
                ? tr.controls.micOff
                : tr.controls.micOn
          }
          aria-pressed={!local.micMuted}
        >
          <Icon name={local.micMuted ? 'micOff' : 'mic'} />
          {!local.micMuted && <AudioMeter track={local.micTrack} bars={3} />}
          {local.micSilent && (
            <span className="badge badge--warn" aria-label={tr.audio.micSilentBadge}>
              !
            </span>
          )}
        </button>
        <button
          className={`ctrl ${local.cameraOn ? '' : 'ctrl--off'}`}
          onClick={() => void controller.toggleCamera()}
          title={local.cameraOn ? tr.controls.camOn : tr.controls.camOff}
          aria-pressed={local.cameraOn}
        >
          <Icon name={local.cameraOn ? 'video' : 'videoOff'} />
        </button>
      </div>

      <div className="controlbar__group">
        {MediaManager.canShareScreen() &&
          (local.screen.active ? (
            <>
              <button
                className="ctrl ctrl--accent is-on"
                onClick={() => void controller.stopScreenShare()}
                title={tr.controls.stopShare}
              >
                <Icon name="screen" />
                <span className="ctrl__text">{tr.room.stopShare}</span>
              </button>
              <select
                className="ctrl-select"
                value={local.screen.mode}
                onChange={(e) => void controller.setScreenMode(e.target.value as ScreenMode)}
                aria-label="Paylaşım kalitesi"
              >
                <option value="detail">{tr.controls.modeDetail}</option>
                <option value="motion">{tr.controls.modeMotion}</option>
              </select>
            </>
          ) : (
            <button className="ctrl" onClick={() => share('detail')} title={tr.controls.share}>
              <Icon name="screen" />
            </button>
          ))}
        <button
          className={`ctrl ${props.boardOpen ? 'is-on' : ''}`}
          onClick={props.onToggleBoard}
          title={tr.controls.board}
          aria-pressed={props.boardOpen}
        >
          <Icon name="board" />
        </button>
        <button
          className={`ctrl ${props.annotate ? 'is-on' : ''}`}
          onClick={props.onToggleAnnotate}
          disabled={!props.canAnnotate}
          title={tr.controls.annotate}
          aria-pressed={props.annotate}
        >
          <Icon name="annotate" />
        </button>
        <button
          className={`ctrl ${panel === 'chat' ? 'is-on' : ''}`}
          onClick={() => props.onPanel(panel === 'chat' ? null : 'chat')}
          title={tr.controls.chat}
          aria-pressed={panel === 'chat'}
        >
          <Icon name="chat" />
          {unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
        </button>
        {role === 'teacher' && LessonRecorder.isSupported() && (
          <button
            className={`ctrl ${recording ? 'ctrl--rec' : ''}`}
            onClick={() => void (recording ? controller.stopRecording() : controller.startRecording())}
            title={recording ? tr.controls.stopRecord : tr.controls.record}
            aria-pressed={recording}
          >
            <Icon name={recording ? 'stop' : 'record'} />
          </button>
        )}
      </div>

      <div className="controlbar__group">
        <button
          className={`ctrl ctrl--small ${panel === 'stats' ? 'is-on' : ''}`}
          onClick={() => props.onPanel(panel === 'stats' ? null : 'stats')}
          title={tr.controls.stats}
        >
          <Icon name="activity" size={18} />
        </button>
        <button
          className={`ctrl ctrl--small ${panel === 'settings' ? 'is-on' : ''}`}
          onClick={() => props.onPanel(panel === 'settings' ? null : 'settings')}
          title={tr.controls.settings}
        >
          <Icon name="settings" size={18} />
        </button>
        <button
          className="ctrl ctrl--small ctrl--wide-only"
          onClick={props.onFullscreen}
          title={tr.controls.fullscreen}
        >
          <Icon name="expand" size={18} />
        </button>
        <button
          className="ctrl ctrl--danger"
          onClick={props.onLeave}
          title={role === 'teacher' ? tr.controls.end : tr.controls.leave}
        >
          <Icon name="leave" />
          <span className="ctrl__text">{role === 'teacher' ? tr.controls.end : tr.controls.leave}</span>
        </button>
      </div>
    </nav>
  );
}
