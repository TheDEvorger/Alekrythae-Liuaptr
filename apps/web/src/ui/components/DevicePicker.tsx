import { useEffect, useState } from 'react';
import type { DeviceInfo, MediaManager } from '../../core/media/MediaManager';

/** Device list kept fresh on hot-plug (headset connected mid-lesson, etc.). */
export function useDevices(media: MediaManager, refreshKey: unknown = null): DeviceInfo[] {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  useEffect(() => {
    let alive = true;
    void media
      .listDevices()
      .then((d) => alive && setDevices(d))
      .catch(() => {});
    const off = media.on('devices', (d) => alive && setDevices(d));
    return () => {
      alive = false;
      off();
    };
  }, [media, refreshKey]);
  return devices;
}

interface PickerProps {
  label: string;
  kind: MediaDeviceKind;
  devices: DeviceInfo[];
  value: string | undefined;
  onChange: (deviceId: string) => void;
  disabled?: boolean;
}

export function DevicePicker({ label, kind, devices, value, onChange, disabled }: PickerProps) {
  const options = devices.filter((d) => d.kind === kind);
  if (!options.length) return null;
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {!value && <option value="">Varsayılan</option>}
        {options.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label}
          </option>
        ))}
      </select>
    </label>
  );
}
