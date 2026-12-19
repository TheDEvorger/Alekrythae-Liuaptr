/** Usage: npm run hash-password -- "my strong password"   (or pipe it on stdin) */
import { hashPassword } from '../apps/server/src/security/password';

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8').trim();
}

const password = process.argv[2] ?? (await readStdin());
if (!password) {
  console.error('Usage: npm run hash-password -- "<password>"');
  process.exit(1);
}
console.log(await hashPassword(password));
