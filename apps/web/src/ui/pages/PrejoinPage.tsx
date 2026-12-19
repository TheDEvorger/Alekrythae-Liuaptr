import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { MediaError, MediaManager } from '../../core/media/MediaManager';
import { playTestTone } from '../../core/media/audioGraph';
import { AudioMeter } from '../components/AudioMeter';
import { DevicePicker, useDevices } from '../components/DevicePicker';
import { Icon } from '../components/Icon';
import { Moon, SkyMoon } from '../components/Moon';
import { VideoTile } from '../components/VideoTile';
import { useMediaVersion } from '../hooks/useMediaVersion';
import { tr } from '../i18n/tr';

interface Props {
  media: MediaManager;
  role: 'teacher' | 'student';
  title: string | null;
  onJoin: (name: string) => void;
}

const NAME_KEY = 'derslink:name';

/** "Green room": check camera, microphone and speakers before entering. */
export function PrejoinPage({ media, role, title, onJoin }: Props) {
  const version = useMediaVersion(media);
  const devices = useDevices(media, version);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [micError, setMicError] = useState<string | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [wantCamera, setWantCamera] = useState(true);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!media.micTrack) {
        try {
          await media.startMic();
        } catch (err) {
          if (!cancelled)
            setMicError(
              err instanceof MediaError && err.kind === 'denied'
                ? tr.prejoin.noPermission
                : (err as Error).message,
            );
        }
      }
      if (!media.cameraTrack) {
        try {
          await media.startCamera();
        } catch (err) {
          if (!cancelled) {
            setCamError(
              err instanceof MediaError && err.kind === 'denied'
                ? tr.prejoin.noPermission
                : (err as Error).message,
            );
            setWantCamera(false);
          }
        }
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [media]);

  const preview = useMemo(
    () => (media.cameraTrack ? new MediaStream([media.cameraTrack]) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [media, version],
  );

  const toggleCamera = async () => {
    if (media.cameraTrack) {
      media.stopCamera();
      setWantCamera(false);
    } else {
      setWantCamera(true);
      try {
        await media.startCamera();
        setCamError(null);
      } catch (err) {
        setCamError((err as Error).message);
      }
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (role === 'student') {
      if (!clean) return;
      localStorage.setItem(NAME_KEY, clean);
    }
    onJoin(clean);
  };

  if (!MediaManager.isSupported()) {
    return (
      <main className="center-page">
        <div className="card card--narrow">
          <p className="alert alert--error">{tr.prejoin.unsupported}</p>
        </div>
      </main>
    );
  }

  const muted = media.micTrack ? !media.micTrack.enabled : true;

  return (
    <main className="center-page">
      <SkyMoon />
      <form className="card prejoin" onSubmit={submit}>
        <div className="prejoin__preview">
          {preview && wantCamera ? (
            <VideoTile stream={preview} mirror />
          ) : (
            <div className="prejoin__placeholder">
              <Icon name="videoOff" size={40} />
              <span>{camError ?? tr.prejoin.cameraOff}</span>
            </div>
          )}
          <div className="prejoin__toggles">
            <button
              type="button"
              className={`ctrl ${muted ? 'ctrl--off' : ''}`}
              onClick={() => media.setMicEnabled(muted)}
              disabled={!media.micTrack}
              aria-pressed={!muted}
              title={tr.controls.mic}
            >
              <Icon name={muted ? 'micOff' : 'mic'} />
            </button>
            <button
              type="button"
              className={`ctrl ${media.cameraTrack ? '' : 'ctrl--off'}`}
              onClick={() => void toggleCamera()}
              aria-pressed={Boolean(media.cameraTrack)}
              title={tr.prejoin.camera}
            >
              <Icon name={media.cameraTrack ? 'video' : 'videoOff'} />
            </button>
          </div>
        </div>

        <div className="prejoin__side stack">
          <div>
            <p className="eyebrow eyebrow--moon">
              <Moon size={20} />
              {role === 'teacher' ? tr.prejoin.teacherTitle : tr.prejoin.studentTitle}
            </p>
            <h1>{title ?? tr.appName}</h1>
          </div>

          {role === 'student' && (
            <label className="field">
              <span className="field__label">{tr.prejoin.yourName}</span>
              <input
                value={name}
                maxLength={40}
                placeholder={tr.prejoin.namePlaceholder}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
                autoFocus
              />
            </label>
          )}

          <DevicePicker
            label={tr.prejoin.mic}
            kind="audioinput"
            devices={devices}
            value={media.micTrack?.getSettings().deviceId}
            onChange={(id) => void media.startMic(id).catch((err: Error) => setMicError(err.message))}
          />
          <AudioMeter track={media.micTrack} bars={14} />
          {micError && <p className="alert alert--warn">{micError}</p>}
          {!micError && media.micSilent && (
            <p className="alert alert--warn" role="status">
              {tr.audio.micSilent(media.micTrack?.label ?? '')}
            </p>
          )}
          <DevicePicker
            label={tr.prejoin.camera}
            kind="videoinput"
            devices={devices}
            value={media.cameraTrack?.getSettings().deviceId}
            onChange={(id) => void media.startCamera(id).catch((err: Error) => setCamError(err.message))}
          />
          {'setSinkId' in HTMLMediaElement.prototype && (
            <div className="row">
              <div className="grow">
                <DevicePicker
                  label={tr.prejoin.speaker}
                  kind="audiooutput"
                  devices={devices}
                  value={media.prefs.speakerId}
                  onChange={(id) => media.setSpeaker(id)}
                />
              </div>
              <button
                type="button"
                className="btn btn--sm row-end"
                onClick={() => void playTestTone(media.prefs.speakerId)}
              >
                <Icon name="speaker" size={16} /> {tr.prejoin.testSpeaker}
              </button>
            </div>
          )}

          <button
            className="btn btn--primary btn--lg"
            disabled={checking || (role === 'student' && !name.trim())}
          >
            {checking ? tr.prejoin.checking : role === 'teacher' ? tr.prejoin.enter : tr.prejoin.join}
          </button>
          <p className="hint">
            <Icon name="lock" size={14} /> {tr.prejoin.privacy}
          </p>
        </div>
      </form>
    </main>
  );
}
