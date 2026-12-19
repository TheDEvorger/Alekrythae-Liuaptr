/** Shared .env creation/editing used by `npm run setup` and the free sharing launcher. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { hashPassword } from '../../apps/server/src/security/password';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const ENV_PATH = path.join(ROOT, '.env');

export const generatePassword = (): string => randomBytes(12).toString('base64url');

/** Values containing `$` (scrypt hashes) must be single-quoted for Node's --env-file and Docker Compose. */
const quote = (key: string, value: string) => (key === 'TEACHER_PASSWORD_HASH' ? `'${value}'` : value);

export async function renderEnvFile(opts: {
  password: string;
  origin: string;
  name: string;
}): Promise<string> {
  return `# Alekrythae-Liuaptr configuration — generated ${new Date().toISOString()}
# Never commit this file.

PUBLIC_ORIGIN=${opts.origin}
TOKEN_SECRET=${randomBytes(48).toString('base64url')}
TEACHER_PASSWORD_HASH=${quote('TEACHER_PASSWORD_HASH', await hashPassword(opts.password))}
TEACHER_NAME=${opts.name}

# --- Group lessons (up to 50 students; see docs/GROUP-SETUP.md) ---
# LIVEKIT_URL=wss://media.example.com
# LIVEKIT_API_KEY=
# LIVEKIT_API_SECRET=
# LIVEKIT_INTERNAL_URL=https://media.example.com

# --- TURN (recommended for school / corporate / mobile networks) ---
# Option A — free managed TURN (Cloudflare Realtime, free monthly allowance):
# CLOUDFLARE_TURN_KEY_ID=
# CLOUDFLARE_TURN_API_TOKEN=
# Option B — your own coturn (docker compose sets TURN_URLS from DOMAIN):
# TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp
TURN_SECRET=${randomBytes(32).toString('base64url')}
# FORCE_RELAY=true   # hide IP addresses: all media via TURN

# INVITE_TTL_HOURS=24
# RECONNECT_GRACE_SECONDS=45
`;
}

export async function writeNewEnvFile(opts: {
  password: string;
  origin: string;
  name: string;
  target?: string;
}): Promise<string> {
  const target = opts.target ?? ENV_PATH;
  writeFileSync(target, await renderEnvFile(opts), { mode: 0o600 });
  return target;
}

/** Replace (or append) one KEY=value line, keeping comments and every other setting intact. */
export function setEnvValue(content: string, key: string, value: string): string {
  const line = `${key}=${quote(key, value)}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (re.test(content)) return content.replace(re, () => line);
  return `${content.replace(/\n?$/, '\n')}${line}\n`;
}

export async function resetTeacherPassword(password: string, target: string = ENV_PATH): Promise<void> {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
  writeFileSync(target, setEnvValue(current, 'TEACHER_PASSWORD_HASH', await hashPassword(password)), {
    mode: 0o600,
  });
}
