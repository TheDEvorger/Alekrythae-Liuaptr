import type { LessonController } from '../../core/lesson/LessonController';
import { playTestTone } from '../../core/media/audioGraph';
import type { MediaManager } from '../../core/media/MediaManager';
import { tr } from '../i18n/tr';
import { useLesson } from '../hooks/useLesson';
import { AudioMeter } from './AudioMeter';
import { DevicePicker, useDevices } from './DevicePicker';
import { Icon } from './Icon';

export function SettingsPanel({ controller, media }: { controller: LessonController; media: MediaManager }) {
  const local = useLesson(controller, (s) => s.local);
  const devices = useDevices(media, local.micTrack?.id);
  const supportsSink = 'setSinkId' in HTMLMediaElement.prototype;

  return (
    <section className="panel" aria-label={tr.settings.title}>
      <header className="panel__head">
        <h2>{tr.settings.title}</h2>
      </header>
      <div className="panel__body stack">
        <DevicePicker
          label={tr.prejoin.mic}
          kind="audioinput"
          devices={devices}
          value={local.micTrack?.getSettings().deviceId}
          onChange={(id) => void controller.switchMic(id)}
        />
        <AudioMeter track={local.micTrack} bars={12} />
        {local.micSilent && (
          <p className="alert alert--warn" role="status">
            {tr.audio.micSilent(local.micTrack?.label ?? '')}
          </p>
        )}
        <DevicePicker
          label={tr.prejoin.camera}
          kind="videoinput"
          devices={devices}
          value={media.cameraTrack?.getSettings().deviceId ?? media.prefs.cameraId}
          onChange={(id) => void controller.switchCamera(id)}
        />
        {supportsSink && (
          <>
            <DevicePicker
              label={tr.prejoin.speaker}
              kind="audiooutput"
              devices={devices}
              value={local.speakerId}
              onChange={(id) => controller.setSpeaker(id)}
            />
            <button className="btn btn--sm" onClick={() => void playTestTone(local.speakerId)}>
              <Icon name="speaker" size={16} /> {tr.prejoin.testSpeaker}
            </button>
          </>
        )}

        <fieldset className="segmented-field">
          <legend className="field__label">{tr.settings.audioMode}</legend>
          <div className="segmented">
            <button
              className={local.audioMode === 'voice' ? 'is-on' : ''}
              onClick={() => void controller.setAudioMode('voice')}
              aria-pressed={local.audioMode === 'voice'}
            >
              <Icon name="mic" size={16} /> {tr.settings.voice}
            </button>
            <button
              className={local.audioMode === 'music' ? 'is-on' : ''}
              onClick={() => void controller.setAudioMode('music')}
              aria-pressed={local.audioMode === 'music'}
            >
              <Icon name="music" size={16} /> {tr.settings.music}
            </button>
          </div>
          <p className="hint">
            {local.audioMode === 'music' ? tr.settings.musicHint : tr.settings.voiceHint}
          </p>
        </fieldset>
      </div>
    </section>
  );
}
