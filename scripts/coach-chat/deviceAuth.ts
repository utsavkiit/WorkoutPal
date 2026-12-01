import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const value = (flag: string) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : undefined; };
const device = value('--device') ?? process.env.COACH_LAB_DEVICE;
if (!device) throw new Error('Pass --device <UDID> once to import the signed-in WorkoutPal session.');

const destination = resolve('.coach-lab/session.json');
const temporary = mkdtempSync(join(tmpdir(), 'workoutpal-coach-auth-'));
const databasePath = join(temporary, 'ExpoSQLiteStorage');

try {
  execFileSync('xcrun', [
    'devicectl', 'device', 'copy', 'from',
    '--device', device,
    '--domain-type', 'appDataContainer',
    '--domain-identifier', 'com.utsavmehta.workoutpal',
    '--source', 'Documents/SQLite',
    '--destination', temporary,
  ], { stdio: 'ignore' });
  const database = new DatabaseSync(databasePath, { readOnly: true });
  const row = database.prepare("select value from storage where key like 'sb-%-auth-token' limit 1").get() as { value?: string } | undefined;
  database.close();
  if (!row?.value) throw new Error('No Supabase session was found on the device. Sign in once in WorkoutPal first.');
  const session = JSON.parse(row.value) as { access_token?: string };
  if (!session.access_token) throw new Error('The stored Supabase session is incomplete.');
  const payload = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString('utf8')) as { exp?: number };
  if (!payload.exp || payload.exp * 1000 <= Date.now()) throw new Error('The device session is expired. Open WorkoutPal and sign in again before importing it.');
  mkdirSync(resolve('.coach-lab'), { recursive: true });
  writeFileSync(destination, JSON.stringify({ access_token: session.access_token, expires_at: payload.exp }), { mode: 0o600 });
  chmodSync(destination, 0o600);
  console.log('Coach lab authentication is ready. The cached session is local and git-ignored.');
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
