import type { SQLiteDatabase } from 'expo-sqlite';
import { MobilityPlan, MobilitySession, mobilityPlanError } from '../mobility/model';
import { MobilityRun } from '../mobility/run';

type DB = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/** Plans are written outside the app and only pulled. Finished sessions are written here and synced. */
export const mobilitySchema = `
CREATE TABLE IF NOT EXISTS mobility_plans (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mobility_sessions (
  id TEXT PRIMARY KEY, owner_id TEXT, plan_id TEXT NOT NULL, plan_session_id TEXT NOT NULL, week_start TEXT NOT NULL,
  name TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT NOT NULL, active_seconds INTEGER NOT NULL,
  moves TEXT NOT NULL, note TEXT, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS mobility_sessions_date ON mobility_sessions(ended_at DESC);
CREATE TABLE IF NOT EXISTS mobility_run (id TEXT PRIMARY KEY CHECK (id = 'local'), payload TEXT NOT NULL);
`;

const COLUMNS = ['id', 'owner_id', 'plan_id', 'plan_session_id', 'week_start', 'name', 'started_at', 'ended_at', 'active_seconds', 'moves', 'note', 'updated_at', 'deleted_at'] as const;
/** A row as Supabase holds it. SQLite keeps `moves` as JSON text. */
export type MobilitySessionRow = { id: string; owner_id: string | null; plan_id: string; plan_session_id: string; week_start: string; name: string; started_at: string; ended_at: string; active_seconds: number; moves: MobilitySession['moves']; note: string | null; updated_at: string; deleted_at: string | null };
type LocalRow = Omit<MobilitySessionRow, 'moves'> & { moves: string };
export type RemoteMobilityPlan = { id: string; owner_id: string; payload: unknown };

const fromLocal = (row: LocalRow): MobilitySessionRow => ({ ...row, moves: JSON.parse(row.moves) });
const toSession = (row: MobilitySessionRow): MobilitySession => ({ id: row.id, ownerId: row.owner_id, planId: row.plan_id, planSessionId: row.plan_session_id, weekStart: row.week_start, name: row.name, startedAt: row.started_at, endedAt: row.ended_at, activeSeconds: row.active_seconds, moves: row.moves, note: row.note, updatedAt: row.updated_at });

async function writeRow(db: DB, row: MobilitySessionRow) {
  const values = COLUMNS.map((column) => column === 'moves' ? JSON.stringify(row.moves) : row[column]);
  await db.runAsync(`INSERT INTO mobility_sessions (${COLUMNS.join(',')}) VALUES (${COLUMNS.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${COLUMNS.filter((column) => column !== 'id').map((column) => `${column}=excluded.${column}`).join(',')}`, ...values);
}

/** Skips a plan this version cannot show, such as one naming a newer move, so it never hides the others. */
export async function readMobilityPlans(db: DB, ownerId: string | null): Promise<MobilityPlan[]> {
  const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM mobility_plans WHERE owner_id=?', ownerId ?? '');
  return rows.map((row) => JSON.parse(row.payload)).filter((plan): plan is MobilityPlan => {
    const error = mobilityPlanError(plan);
    if (error) console.warn('[mobility] plan skipped:', error);
    return !error;
  });
}

/** Plans never change once saved, so a pulled plan is either new or already here. */
export async function mergeMobilityPlan(db: DB, row: RemoteMobilityPlan, ownerId: string): Promise<void> {
  if (row.owner_id !== ownerId) throw new Error('Mobility plan sync owner mismatch');
  await db.runAsync('INSERT OR IGNORE INTO mobility_plans (id,owner_id,payload) VALUES (?,?,?)', row.id, row.owner_id, JSON.stringify(row.payload));
}

/** Newest first. A signed-in user never sees another account's sessions. */
export async function readMobilitySessions(db: DB, ownerId: string | null): Promise<MobilitySession[]> {
  const rows = await db.getAllAsync<LocalRow>(`SELECT ${COLUMNS.join(',')} FROM mobility_sessions WHERE deleted_at IS NULL AND (owner_id IS NULL OR owner_id=?) ORDER BY ended_at DESC, id DESC`, ownerId ?? '');
  return rows.map((row) => toSession(fromLocal(row)));
}

export async function insertMobilitySession(db: DB, session: MobilitySession): Promise<MobilitySessionRow> {
  if (!session.moves.some((move) => move.completed.length)) throw new Error('Finish at least one set before saving.');
  const row: MobilitySessionRow = { id: session.id, owner_id: session.ownerId, plan_id: session.planId, plan_session_id: session.planSessionId, week_start: session.weekStart, name: session.name, started_at: session.startedAt, ended_at: session.endedAt, active_seconds: session.activeSeconds, moves: session.moves, note: session.note, updated_at: session.updatedAt, deleted_at: null };
  await writeRow(db, row);
  return row;
}

/** Keeps the row so the deletion reaches Supabase and other devices. */
export async function softDeleteMobilitySession(db: DB, id: string, at: string): Promise<MobilitySessionRow | null> {
  const row = await db.getFirstAsync<LocalRow>(`SELECT ${COLUMNS.join(',')} FROM mobility_sessions WHERE id=? AND deleted_at IS NULL`, id);
  if (!row) return null;
  const deleted = { ...fromLocal(row), updated_at: at, deleted_at: at };
  await writeRow(db, deleted);
  return deleted;
}

export async function mergeMobilitySession(db: DB, row: MobilitySessionRow, ownerId: string): Promise<void> {
  if (row.owner_id !== ownerId) throw new Error('Mobility session sync owner mismatch');
  const local = await db.getFirstAsync<{ owner_id: string | null; updated_at: string }>('SELECT owner_id,updated_at FROM mobility_sessions WHERE id=?', row.id);
  if (local && (local.owner_id !== ownerId || Date.parse(local.updated_at) >= Date.parse(row.updated_at))) return;
  // A change made while the pull was running must survive until it is pushed.
  if (await db.getFirstAsync("SELECT id FROM outbox WHERE entity='mobility_session' AND entity_id=?", row.id)) return;
  // Postgres returns offsets; SQLite sorts these as text, so keep one format.
  const iso = (value: string) => new Date(value).toISOString();
  await writeRow(db, { ...row, started_at: iso(row.started_at), ended_at: iso(row.ended_at), updated_at: iso(row.updated_at), deleted_at: row.deleted_at && iso(row.deleted_at) });
}

/** Claims sessions saved before signing in. Returns the rows to queue again. */
export async function attachMobilityOwner(db: DB, ownerId: string): Promise<MobilitySessionRow[]> {
  const rows = await db.getAllAsync<LocalRow>(`SELECT ${COLUMNS.join(',')} FROM mobility_sessions WHERE owner_id IS NULL`);
  await db.runAsync('UPDATE mobility_sessions SET owner_id=? WHERE owner_id IS NULL', ownerId);
  return rows.map((row) => ({ ...fromLocal(row), owner_id: ownerId }));
}

export async function readMobilityRun(db: DB): Promise<MobilityRun | null> {
  const row = await db.getFirstAsync<{ payload: string }>("SELECT payload FROM mobility_run WHERE id='local'");
  return row ? JSON.parse(row.payload) : null;
}
export async function writeMobilityRun(db: DB, run: MobilityRun): Promise<void> { await db.runAsync("INSERT OR REPLACE INTO mobility_run (id,payload) VALUES ('local',?)", JSON.stringify(run)); }
export async function clearMobilityRun(db: DB): Promise<void> { await db.runAsync('DELETE FROM mobility_run'); }
