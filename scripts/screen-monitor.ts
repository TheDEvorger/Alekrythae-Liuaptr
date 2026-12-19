import path from 'node:path';
import { parseArgs } from 'node:util';
import { formatScreenMonitor, readApplicationMonitor, readWindowsObservations } from './lib/screen-monitor';

const { values } = parseArgs({
  options: {
    once: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    interval: { type: 'string', default: '3' },
  },
});
const seconds = Number(values.interval);
if (!Number.isFinite(seconds) || seconds < 1 || seconds > 60) {
  console.error('Kontrol aralığı 1 ile 60 saniye arasında olmalı.');
  process.exit(2);
}
const root = path.resolve(import.meta.dirname, '..');
let stopped = false;
process.on('SIGINT', () => {
  stopped = true;
});
process.on('SIGTERM', () => {
  stopped = true;
});
let windows: Awaited<ReturnType<typeof readWindowsObservations>> | undefined;
do {
  if (!windows || Date.now() - windows.checkedAt >= 15_000) windows = await readWindowsObservations();
  const app = await readApplicationMonitor(root);
  if (values.json)
    console.log(
      JSON.stringify(
        {
          scope: 'application-teacher-capture-and-windows-observations',
          guaranteesNoSurveillance: false,
          application: app,
          windows,
        },
        null,
        2,
      ),
    );
  else {
    if (process.stdout.isTTY) console.clear();
    console.log(formatScreenMonitor(app, windows));
  }
  if (values.once || values.json || stopped) break;
  await new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));
} while (!stopped);
