import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { api } from '../../app/api';
import type { PenSettings } from '../../core/board/BoardSync';
import { containRect } from '../../core/board/render';
import type { LessonController } from '../../core/lesson/LessonController';
import type { RecordingScene } from '../../core/recording/LessonRecorder';
import { tr } from '../i18n/tr';
import { useLesson } from '../hooks/useLesson';
import { AudioMeter } from './AudioMeter';
import { DrawingCanvas } from './DrawingCanvas';
import { Icon } from './Icon';
import { InviteActions } from './InviteActions';
import { Moon } from './Moon';
import { VideoTile } from './VideoTile';

export type StageMode = 'auto' | 'camera' | 'screen' | 'board';

interface StageProps {
  controller: LessonController;
  mode: StageMode;
  pen: PenSettings;
  annotate: boolean;
  sceneRef: MutableRefObject<RecordingScene>;
}

const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase('tr');

export function resolveStage(mode: StageMode, hasScreen: boolean): 'camera' | 'screen' | 'board' {
  if (mode === 'board') return 'board';
  if (mode === 'screen') return hasScreen ? 'screen' : 'camera';
  if (mode === 'camera') return 'camera';
  return hasScreen ? 'screen' : 'camera';
}

export function Stage({ controller, mode, pen, annotate, sceneRef }: StageProps) {
  const peer = useLesson(controller, (s) => s.peer);
  const peers = useLesson(controller, (s) => s.peers);
  const group = useLesson(controller, (s) => s.group);
  const local = useLesson(controller, (s) => s.local);
  const self = useLesson(controller, (s) => s.self);

  const presenter =
    peers.find((item) => item.participant.role === 'teacher' && item.screenStream) ??
    peers.find((item) => item.screenStream);
  const remoteScreen = presenter?.screenStream ?? null;
  const screenStream = remoteScreen ?? local.screen.stream;
  const view = resolveStage(mode, Boolean(screenStream));

  const mainVideo = useRef<HTMLVideoElement | null>(null);
  const boardCanvas = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvas = useRef<HTMLCanvasElement | null>(null);
  const pipVideo = useRef<HTMLVideoElement | null>(null);

  // Feed the recorder exactly what is on stage.
  sceneRef.current = {
    main: view === 'board' ? boardCanvas.current : mainVideo.current,
    overlay: view === 'screen' ? overlayCanvas.current : null,
    pip: pipVideo.current,
  };

  const peerName = peer?.participant.name ?? '';
  const pipStream = view === 'camera' ? local.cameraStream : (peer?.cameraStream ?? local.cameraStream);
  const pipIsSelf = pipStream === local.cameraStream;

  return (
    <div className={`stage stage--${view} ${group && peers.length ? 'stage--group' : ''}`}>
      <div className="stage__content">
        {view === 'camera' && (
          <div className="stage__camera">
            {peer?.cameraStream ? (
              <VideoTile stream={peer.cameraStream} fit="contain" videoRef={mainVideo} label={peerName} />
            ) : (
              <div className="avatar-card">
                {peer ? (
                  <>
                    <div className="avatar">{initials(peerName)}</div>
                    <div className="avatar-card__name">{peerName}</div>
                    {peer.connection !== 'connected' && <div className="muted">{tr.room.connecting}</div>}
                  </>
                ) : (
                  <>
                    <div className="moon-orbit">
                      <Moon size={104} />
                    </div>
                    <div className="avatar-card__name">
                      {self?.role === 'teacher' ? tr.room.waitingForStudent : tr.room.waitingForTeacher}
                    </div>
                    {self?.role === 'teacher' && <InviteShare roomId={controller.store.get().room?.id} />}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {view === 'screen' && screenStream && (
          <ScreenView
            controller={controller}
            stream={screenStream}
            pen={pen}
            annotate={annotate}
            videoRef={mainVideo}
            overlayRef={overlayCanvas}
            caption={
              remoteScreen ? tr.room.peerScreen(presenter?.participant.name ?? peerName) : tr.room.yourScreen
            }
          />
        )}

        {view === 'board' && (
          <div className="board-frame">
            <DrawingCanvas
              model={controller.board}
              sync={controller.boardSync}
              layer="board"
              pen={pen}
              interactive
              background="#ffffff"
              canvasRef={boardCanvas}
              className="board-canvas"
              label={tr.stage.board}
            />
          </div>
        )}

        {pipStream && (
          <div className={`pip ${pipIsSelf ? 'pip--self' : ''}`}>
            <VideoTile
              stream={pipStream}
              mirror={pipIsSelf}
              videoRef={pipVideo}
              label={pipIsSelf ? tr.room.you : peerName}
            />
            <div className="pip__label">
              {pipIsSelf ? tr.room.you : peerName}
              {pipIsSelf && <AudioMeter track={local.micTrack} bars={3} />}
            </div>
          </div>
        )}
      </div>
      {group && peers.length > 0 && (
        <div className="participants" aria-label={tr.group.participants}>
          {peers.map((item) => (
            <div
              className="participant-card"
              key={item.participant.id}
              data-participant-id={item.participant.id}
            >
              <button
                className="participant-card__focus"
                onClick={() => controller.selectPeer(item.participant.id)}
                aria-pressed={peer?.participant.id === item.participant.id}
                title={tr.group.select(item.participant.name)}
              >
                {item.cameraStream ? (
                  <VideoTile stream={item.cameraStream} label={item.participant.name} />
                ) : (
                  <span className="participant-card__avatar">{initials(item.participant.name)}</span>
                )}
                <span className="participant-card__name">
                  {item.participant.name}
                  {item.media?.micMuted && <Icon name="micOff" size={12} />}
                </span>
              </button>
              {self?.role === 'teacher' && item.participant.role === 'student' && (
                <button
                  className="participant-card__remove icon-btn"
                  title={tr.group.remove(item.participant.name)}
                  aria-label={tr.group.remove(item.participant.name)}
                  onClick={() => {
                    if (confirm(tr.room.removeConfirm)) controller.removeStudent(item.participant.id);
                  }}
                >
                  <Icon name="x" size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ScreenView({
  controller,
  stream,
  pen,
  annotate,
  videoRef,
  overlayRef,
  caption,
}: {
  controller: LessonController;
  stream: MediaStream;
  pen: PenSettings;
  annotate: boolean;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  overlayRef: MutableRefObject<HTMLCanvasElement | null>;
  caption: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState({ x: 0, y: 0, width: 0, height: 0 });

  const update = useCallback(() => {
    const b = box.current;
    const v = videoRef.current;
    if (!b || !v) return;
    setRect(containRect(b.clientWidth, b.clientHeight, v.videoWidth, v.videoHeight));
  }, [videoRef]);

  useEffect(() => {
    const b = box.current;
    if (!b) return;
    const ro = new ResizeObserver(update);
    ro.observe(b);
    return () => ro.disconnect();
  }, [update]);

  return (
    <div className="screen-view" ref={box}>
      <VideoTile stream={stream} fit="contain" videoRef={videoRef} onResize={update} label={caption} />
      <div
        className="screen-view__overlay"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      >
        <DrawingCanvas
          model={controller.board}
          sync={controller.boardSync}
          layer="screen"
          pen={pen}
          interactive={annotate}
          canvasRef={overlayRef}
        />
      </div>
      <div className="screen-view__caption">
        <Icon name="screen" size={14} /> {caption}
      </div>
    </div>
  );
}

/** Teacher convenience: share the invite (WhatsApp / copy) without leaving the lesson. */
function InviteShare({ roomId }: { roomId: string | undefined }) {
  const [invite, setInvite] = useState<{ title: string; invitePath?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api
        .listRooms()
        .then(({ rooms }) => {
          const room = rooms.find((r) => r.id === roomId);
          if (alive && room) setInvite({ title: room.title, invitePath: room.invitePath });
        })
        .catch(() => {});
    void refresh();
    const timer = setInterval(() => void refresh(), 5_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [roomId]);
  if (!invite) return null;
  return <InviteActions title={invite.title} invitePath={invite.invitePath} className="invite-copy" />;
}
