import { useEffect, useRef, useState } from 'react';
import type { PenSettings } from '../../core/board/BoardSync';
import type { LessonController } from '../../core/lesson/LessonController';
import type { MediaManager } from '../../core/media/MediaManager';
import type { RecordingScene } from '../../core/recording/LessonRecorder';
import { ChatPanel } from '../components/ChatPanel';
import { ControlBar, type SidePanel } from '../components/ControlBar';
import { DrawingToolbar } from '../components/DrawingToolbar';
import { Icon } from '../components/Icon';
import { Moon } from '../components/Moon';
import { LobbyRequests } from '../components/LobbyRequests';
import { RemoteAudio } from '../components/RemoteAudio';
import { RoomHeader } from '../components/RoomHeader';
import { SettingsPanel } from '../components/SettingsPanel';
import { Stage, resolveStage, type StageMode } from '../components/Stage';
import { StatsPanel } from '../components/StatsPanel';
import { Toasts } from '../components/Toasts';
import { VideoTile } from '../components/VideoTile';
import { useLesson } from '../hooks/useLesson';
import { useShortcuts } from '../hooks/useShortcuts';
import { tr } from '../i18n/tr';

const DEFAULT_PEN: PenSettings = { tool: 'pen', color: '#ef4444', width: 4 };
const STAGE_TABS: StageMode[] = ['auto', 'camera', 'screen', 'board'];

export function RoomPage({ controller, media }: { controller: LessonController; media: MediaManager }) {
  const phase = useLesson(controller, (s) => s.phase);
  const role = useLesson(controller, (s) => s.self?.role ?? controller.role);
  const room = useLesson(controller, (s) => s.room);
  const lobbyCount = useLesson(controller, (s) => s.lobby.length);
  const audioStreams = useLesson(controller, (s) => s.remoteAudioStreams);
  const speakerId = useLesson(controller, (s) => s.local.speakerId);
  const hasRemoteScreen = useLesson(controller, (s) => s.peers.some((peer) => Boolean(peer.screenStream)));
  const hasLocalScreen = useLesson(controller, (s) => s.local.screen.active);
  const localCamera = useLesson(controller, (s) => s.local.cameraStream);

  const [stageMode, setStageMode] = useState<StageMode>('auto');
  const [panel, setPanel] = useState<SidePanel>(null);
  const [pen, setPen] = useState<PenSettings>(DEFAULT_PEN);
  const [annotate, setAnnotate] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const sceneRef = useRef<RecordingScene>({ main: null, overlay: null, pip: null });

  const hasScreen = hasRemoteScreen || hasLocalScreen;
  const view = resolveStage(stageMode, hasScreen);
  const drawing = view === 'board' || (view === 'screen' && annotate);
  const drawLayer = view === 'board' ? 'board' : 'screen';

  useEffect(() => {
    controller.setSceneProvider(() => sceneRef.current);
    return () => controller.setSceneProvider(null);
  }, [controller]);

  // A new screen share should be seen immediately.
  useEffect(() => {
    if (hasRemoteScreen) setStageMode((m) => (m === 'camera' ? 'auto' : m));
    if (!hasScreen) setAnnotate(false);
  }, [hasRemoteScreen, hasScreen]);

  // Tab title shows pending knocks even when the teacher is in another tab.
  useEffect(() => {
    const base = room?.title ? `${room.title} · ${tr.appName}` : tr.appName;
    document.title = lobbyCount ? `(${lobbyCount}) ${base}` : base;
  }, [room?.title, lobbyCount]);

  useEffect(() => {
    if (phase !== 'live') return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [phase]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  const onLeave = () => {
    if (role === 'teacher') setLeaving(true);
    else if (confirm(tr.room.leaveConfirm)) void controller.leave();
  };

  useShortcuts({
    m: () => controller.toggleMic(),
    v: () => void controller.toggleCamera(),
    s: () => void (hasLocalScreen ? controller.stopScreenShare() : controller.startScreenShare('detail')),
    b: () => setStageMode((m) => (m === 'board' ? 'auto' : 'board')),
    a: () => hasScreen && setAnnotate((a) => !a),
    c: () => setPanel((p) => (p === 'chat' ? null : 'chat')),
    f: toggleFullscreen,
    'ctrl+z': () => drawing && controller.boardSync.undo(drawLayer),
  });

  if (phase === 'connecting' || phase === 'lobby') {
    return (
      <main className="center-page">
        <div className="card card--narrow stack center waiting-card">
          <div className="waiting-card__preview">
            {localCamera ? <VideoTile stream={localCamera} mirror /> : <Icon name="videoOff" size={36} />}
          </div>
          <div className="moon-orbit moon-orbit--small">
            <Moon size={68} />
          </div>
          <h1>{phase === 'lobby' ? tr.lobby.waitingTitle : tr.room.connecting}</h1>
          {phase === 'lobby' && <p className="muted">{tr.lobby.waitingText}</p>}
          <button className="btn" onClick={() => void controller.leave()}>
            {tr.controls.leave}
          </button>
        </div>
        <Toasts controller={controller} />
      </main>
    );
  }

  return (
    <div className={`room ${panel ? 'room--panel' : ''}`}>
      <RoomHeader controller={controller} />

      <main className="room__stage">
        <div className="stage-tabs" role="tablist" aria-label="Sahne">
          {STAGE_TABS.map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={stageMode === m}
              className={stageMode === m ? 'is-on' : ''}
              disabled={m === 'screen' && !hasScreen}
              onClick={() => setStageMode(m)}
            >
              {tr.stage[m]}
            </button>
          ))}
        </div>
        <Stage controller={controller} mode={stageMode} pen={pen} annotate={annotate} sceneRef={sceneRef} />
        {drawing && (
          <DrawingToolbar
            pen={pen}
            onChange={setPen}
            onUndo={() => controller.boardSync.undo(drawLayer)}
            onClear={() => controller.boardSync.clear(drawLayer)}
          />
        )}
        <LobbyRequests controller={controller} />
      </main>

      {panel && (
        <aside className="room__panel">
          <button
            className="icon-btn icon-btn--ghost panel-close"
            onClick={() => setPanel(null)}
            aria-label="Paneli kapat"
          >
            <Icon name="x" size={18} />
          </button>
          {panel === 'chat' && <ChatPanel controller={controller} />}
          {panel === 'settings' && <SettingsPanel controller={controller} media={media} />}
          {panel === 'stats' && <StatsPanel controller={controller} />}
        </aside>
      )}

      <ControlBar
        controller={controller}
        boardOpen={view === 'board'}
        annotate={annotate}
        canAnnotate={hasScreen}
        panel={panel}
        onToggleBoard={() => setStageMode((m) => (m === 'board' ? 'auto' : 'board'))}
        onToggleAnnotate={() => {
          setAnnotate((a) => !a);
          if (view !== 'screen') setStageMode('screen');
        }}
        onPanel={setPanel}
        onFullscreen={toggleFullscreen}
        onLeave={onLeave}
      />

      <RemoteAudio streams={audioStreams ?? []} sinkId={speakerId} />
      <Toasts controller={controller} />

      {leaving && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setLeaving(false)}>
          <div className="card card--narrow stack" onClick={(e) => e.stopPropagation()}>
            <h2>{tr.controls.end}</h2>
            <button className="btn btn--danger btn--lg" onClick={() => void controller.endLesson()}>
              Dersi herkes için bitir
            </button>
            <button className="btn btn--lg" onClick={() => void controller.leave()}>
              Sadece ayrıl (ders açık kalsın)
            </button>
            <button className="btn btn--ghost" onClick={() => setLeaving(false)}>
              Vazgeç
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
