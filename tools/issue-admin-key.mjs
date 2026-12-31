// Run locally in a private terminal. Only the verifier goes into D1.
import { createHash, randomBytes } from 'node:crypto';

export function issue(kind) {
  if (!['setup', 'recovery'].includes(kind)) throw Error('Choose setup or recovery');
  const key = randomBytes(24).toString('hex');
  const hash = createHash('sha256').update(kind + ':' + key).digest('hex');
  const sql = kind === 'setup'
    ? `UPDATE admin_owner SET setup_key='${hash}' WHERE id=1 AND password_hash IS NULL;`
    : `UPDATE admission_settings SET recovery_key='${hash}' WHERE id=1;`;
  return { key, sql };
}

if (import.meta.main) {
  if (!process.stdout.isTTY) throw Error('Use a private interactive terminal');
  const { key, sql } = issue(process.argv[2]);
  console.log('관리자 전용 일회용 키', key);
  console.log('D1에 입력할 SQL', sql);
}
