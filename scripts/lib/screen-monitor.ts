import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { screenMonitorSchema, type ScreenMonitor } from '@derslink/protocol';

const execute = promisify(execFile);
export type AppMonitorResult =
  { state: 'available'; snapshot: ScreenMonitor } | { state: 'unknown'; reason: string };
export type WindowsProcess = { Id: number; ProcessName: string; SessionId: number };
export type ToolEvidence = WindowsProcess & { category: 'remote-access' | 'capture' | 'conference' };
type Check<T> = { state: 'ok'; value: T } | { state: 'unknown'; reason: string };
export interface WindowsObservations {
  checkedAt: number;
  processes: Check<ToolEvidence[]>;
  sessions: Check<string>;
}

const processSchema = z.array(
  z.object({
    Id: z.number().int().nonnegative(),
    ProcessName: z.string(),
    SessionId: z.number().int().nonnegative(),
  }),
);
const knownTools: Array<{ category: ToolEvidence['category']; names: RegExp }> = [
  {
    category: 'remote-access',
    names:
      /^(?:anydesk|teamviewer(?:_service|_desktop)?|rustdesk|remoting_host|chrome_remote_desktop_host|quickassist|msra|winvnc|tvnserver|vncserver|dwagent|dwservice|parsecd|screenconnect\.clientservice|srmanager|srservice|srastray|splashtop-streamer)$/i,
  },
  {
    category: 'capture',
    names:
      /^(?:obs(?:32|64)?|sharex|snippingtool|screenclippinghost|camtasiarecorder|camrecorder|screenrec|bdcam|screenpresso)$/i,
  },
  {
    category: 'conference',
    names: /^(?:zoom|teams|ms-teams|skype|discord|webex|cisco(?:collabhost|webexstart))$/i,
  },
];

export function classifyTools(processes: WindowsProcess[]): ToolEvidence[] {
  return processes.flatMap((item) => {
    const match = knownTools.find((tool) => tool.names.test(item.ProcessName));
    return match ? [{ ...item, category: match.category }] : [];
  });
}

export function parseProcessEvidence(output: string): ToolEvidence[] {
  return classifyTools(processSchema.parse(JSON.parse(output.replace(/^\uFEFF/, ''))));
}

export async function readApplicationMonitor(root: string): Promise<AppMonitorResult> {
  let state: { serverPid: number; port: number };
  try {
    state = z
      .object({
        serverPid: z.number().int().positive(),
        port: z.number().int().min(1).max(65535),
      })
      .parse(JSON.parse(await readFile(path.join(root, '.cache/launcher.json'), 'utf8')));
  } catch {
    return {
      state: 'unknown',
      reason: 'Başlatıcı bilgisi okunamadı. Uygulama kapalı veya henüz başlamamış olabilir.',
    };
  }
  const base = `http://127.0.0.1:${state.port}`;
  try {
    const status = await fetch(`${base}/host/status`, {
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    const identity = z
      .object({ app: z.literal('alekrythae-liuaptr'), pid: z.literal(state.serverPid) })
      .safeParse(await status.json());
    if (!status.ok || !identity.success)
      return { state: 'unknown', reason: 'Çalışan sunucunun kimliği doğrulanamadı.' };
    const response = await fetch(`${base}/host/monitor`, {
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    const data = screenMonitorSchema.safeParse(await response.json().catch(() => null));
    if (!response.ok || !data.success || data.data.pid !== state.serverPid)
      return {
        state: 'unknown',
        reason: 'Sunucu denetim verisi sağlamıyor. Yeni sürümle başlatıp ders sekmesini yenileyin.',
      };
    if (Math.abs(Date.now() - data.data.checkedAt) > 10_000)
      return { state: 'unknown', reason: 'Denetim yanıtı güncel değil; canlı durum doğrulanamadı.' };
    return { state: 'available', snapshot: data.data };
  } catch {
    return { state: 'unknown', reason: 'Sunucuya ulaşılamadı veya denetim yanıtı doğrulanamadı.' };
  }
}

export function applicationCaptureState(
  snapshot: ScreenMonitor,
): 'active' | 'inactive' | 'unknown' | 'no-active-lesson' {
  if (snapshot.rooms.length === 0) return 'no-active-lesson';
  if (snapshot.rooms.some((room) => room.screen === 'active')) return 'active';
  if (snapshot.rooms.some((room) => room.screen === 'unknown')) return 'unknown';
  return 'inactive';
}

export async function readWindowsObservations(): Promise<WindowsObservations> {
  const unknown = (reason: string): Check<never> => ({ state: 'unknown', reason });
  if (process.platform !== 'win32')
    return {
      checkedAt: Date.now(),
      processes: unknown('Windows süreç denetimi bu sistemde kullanılamıyor.'),
      sessions: unknown('Windows RDP oturumları bu sistemde sorgulanamaz.'),
    };
  const results = await Promise.allSettled([
    execute(
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); $ErrorActionPreference = 'Stop'; ConvertTo-Json -InputObject @(Get-Process | Select-Object Id,ProcessName,SessionId) -Compress",
      ],
      { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024, encoding: 'utf8' },
    ),
    execute(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'qwinsta.exe'), [], {
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 64 * 1024,
      encoding: 'utf8',
    }),
  ]);
  let processes: Check<ToolEvidence[]> = unknown(
    'Süreç listesi okunamadı; sonuç temiz olarak değerlendirilemez.',
  );
  if (results[0].status === 'fulfilled') {
    try {
      processes = {
        state: 'ok',
        value: parseProcessEvidence(results[0].value.stdout),
      };
    } catch {
      /* missing or malformed evidence remains unknown */
    }
  }
  const sessions: Check<string> =
    results[1].status === 'fulfilled' && results[1].value.stdout.trim()
      ? { state: 'ok', value: results[1].value.stdout.trim() }
      : unknown('RDP oturumları sorgulanamadı; yetki veya Windows sürümü bu sorguyu desteklemiyor olabilir.');
  return { checkedAt: Date.now(), processes, sessions };
}

// Remove terminal control sequences from names before displaying them.
// eslint-disable-next-line no-control-regex
const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
export function formatScreenMonitor(app: AppMonitorResult, windows: WindowsObservations): string {
  const lines = [
    'EKRAN PAYLASIMI VE UZAK ERISIM DENETIMI',
    new Date().toLocaleString('tr-TR'),
    '',
    'KAPSAM: Bu uygulamanın öğretmen ekran yakalaması ve Windows bulguları.',
    'Bilgisayar genelinde "kimse izlemiyor" garantisi vermez.',
    '',
  ];
  if (app.state === 'unknown') lines.push(`UYGULAMA: DOGRULANAMADI — ${app.reason}`);
  else {
    const labels = {
      active: 'AKTIF — Öğretmen tarayıcısı canlı ekran yakalaması bildiriyor.',
      inactive: 'KAPALI — Güncel öğretmen tarayıcısı bildirimlerinde ekran yakalaması kapalı.',
      unknown: 'DOGRULANAMADI — Güncel tarayıcı bildirimi eksik veya bağlantı kesik.',
      'no-active-lesson': 'ACIK DERS YOK — Sunucuda ders bulunmuyor; diğer programlar için sonuç değildir.',
    };
    lines.push(`UYGULAMA: ${labels[applicationCaptureState(app.snapshot)]}`);
    for (const room of app.snapshot.rooms) {
      lines.push(
        '',
        `Ders: ${clean(room.title)} | Ekran: ${room.screen === 'active' ? 'AKTIF' : room.screen === 'inactive' ? 'KAPALI' : 'DOGRULANAMADI'}`,
      );
      if (room.reportAgeMs !== null)
        lines.push(
          `Son tarayıcı bildirimi: ${Math.round(room.reportAgeMs / 1000)} sn önce; o anda ${room.lastReportedActive ? 'aktif' : 'kapalı'}.`,
        );
      for (const participant of room.participants)
        lines.push(
          `  ${participant.role === 'teacher' ? 'Öğretmen' : 'Öğrenci'}: ${clean(participant.name)} — ${participant.connected ? 'sinyal bağlantısı açık' : 'bağlantı kesik; medya durumu belirsiz'}`,
        );
      lines.push(`Bekleme salonu: ${room.waiting} kişi (henüz derse alınmamış).`);
    }
    lines.push('', 'Bağlı katılımcı listesi, birinin ekranı gerçekten izlediğini kanıtlamaz.');
  }
  lines.push('', 'WINDOWS: CALISAN BILINEN ARACLAR (aktif izleme kanıtı değildir)');
  if (windows.processes.state === 'unknown') lines.push(`DOGRULANAMADI — ${windows.processes.reason}`);
  else if (!windows.processes.value.length)
    lines.push('Listelenen bilinen araçlardan çalışan bulunmadı. Bu, izleme olmadığı anlamına gelmez.');
  else
    for (const tool of windows.processes.value)
      lines.push(
        `  ${clean(tool.ProcessName)} | PID ${tool.Id} | ${tool.category === 'remote-access' ? 'uzak erişim aracı' : tool.category === 'capture' ? 'kayıt/yakalama aracı' : 'konferans aracı'}`,
      );
  lines.push('', 'WINDOWS RDP OTURUMLARI (Windows komutunun ham çıktısı)');
  lines.push(
    windows.sessions.state === 'ok' ? windows.sessions.value : `DOGRULANAMADI — ${windows.sessions.reason}`,
  );
  lines.push(
    '',
    `Windows bulgularının zamanı: ${new Date(windows.checkedAt).toLocaleTimeString('tr-TR')}`,
    'Çıkış: Ctrl+C. Hiçbir paylaşım başlatılmaz; hiçbir süreç kapatılmaz.',
  );
  return lines.join('\n');
}
