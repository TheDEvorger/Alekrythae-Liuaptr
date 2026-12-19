/**
 * Generates a .env with strong random secrets and a hashed teacher password.
 *   npm run setup                      -> random password (printed once)
 *   npm run setup -- --password "..."  -> your own password
 *   npm run setup -- --force           -> overwrite an existing .env
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ENV_PATH, generatePassword, writeNewEnvFile } from './lib/env-file';

const { values } = parseArgs({
  options: {
    password: { type: 'string' },
    origin: { type: 'string', default: 'http://localhost:5173' },
    name: { type: 'string', default: 'Öğretmen' },
    force: { type: 'boolean', default: false },
  },
});

if (existsSync(ENV_PATH) && !values.force) {
  console.error('.env already exists. Re-run with --force to overwrite it.');
  process.exit(1);
}

const generated = !values.password;
const password = values.password ?? generatePassword();
if (password.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(1);
}

const target = await writeNewEnvFile({ password, origin: values.origin, name: values.name });
console.log(`✔ Wrote ${target}`);
if (generated)
  console.log(`\n  Teacher password: ${password}\n  (shown once — store it in your password manager)\n`);
