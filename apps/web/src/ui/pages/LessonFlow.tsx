import { useEffect, useState } from 'react';
import { api } from '../../app/api';
import { LessonController } from '../../core/lesson/LessonController';
import { TERMINAL_PHASES } from '../../core/lesson/types';
import { MediaManager } from '../../core/media/MediaManager';
import { audioContext } from '../../core/media/audioGraph';
import { useLesson } from '../hooks/useLesson';
import { tr } from '../i18n/tr';
import { EndScreen } from './EndScreen';
import { PrejoinPage } from './PrejoinPage';
import { RoomPage } from './RoomPage';

type FlowProps =
  { kind: 'teacher'; roomId: string } | { kind: 'student'; roomId: string; invite: string | null };

/** prejoin -> live lesson -> end screen, owning the MediaManager and LessonController lifetimes. */
export function LessonFlow(props: FlowProps) {
  const [media] = useState(() => new MediaManager());
  const [controller, setController] = useState<LessonController | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  useEffect(() => () => media.stopAll(), [media]);
  useEffect(() => () => controller?.dispose(), [controller]);

  // Students: validate the link before asking for camera/mic.
  useEffect(() => {
    if (props.kind !== 'student') return;
    if (!props.invite) {
      setInviteError(tr.prejoin.invalidInvite);
      return;
    }
    api
      .inspectInvite(props.roomId, props.invite)
      .then((r) => setTitle(r.title))
      .catch((err: { status?: number }) =>
        setInviteError(err.status === 410 ? tr.prejoin.revokedInvite : tr.prejoin.invalidInvite),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.roomId]);

  const join = (name: string) => {
    audioContext(); // unlock Web Audio inside the user gesture
    const c = new LessonController({
      roomId: props.roomId,
      media,
      join:
        props.kind === 'teacher' ? { kind: 'teacher' } : { kind: 'invite', invite: props.invite ?? '', name },
    });
    c.start();
    setController(c);
  };

  if (inviteError) {
    return (
      <main className="center-page">
        <div className="card card--narrow">
          <p className="alert alert--error">{inviteError}</p>
        </div>
      </main>
    );
  }

  if (!controller) {
    return <PrejoinPage media={media} role={props.kind} title={title} onJoin={join} />;
  }
  return (
    <ActiveLesson
      controller={controller}
      media={media}
      role={props.kind}
      onRejoin={() => location.reload()}
    />
  );
}

function ActiveLesson({
  controller,
  media,
  role,
  onRejoin,
}: {
  controller: LessonController;
  media: MediaManager;
  role: 'teacher' | 'student';
  onRejoin: () => void;
}) {
  const phase = useLesson(controller, (s) => s.phase);
  const errorText = useLesson(controller, (s) => s.errorText);
  const terminal = TERMINAL_PHASES.has(phase);

  useEffect(() => {
    if (terminal) media.stopAll();
  }, [terminal, media]);

  if (terminal) return <EndScreen phase={phase} errorText={errorText} role={role} onRejoin={onRejoin} />;
  return <RoomPage controller={controller} media={media} />;
}
