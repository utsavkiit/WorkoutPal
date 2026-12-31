import type { SQLiteDatabase } from 'expo-sqlite';
import { isDayKey } from '../nutrition/food';
import { MICRONUTRIENTS } from '../nutrition/micros';
import { MACRO_FIELDS, RegimenDetails, RegimenVersion, UserRegimenRow, cleanRegimen, compareVersions, regimenErrors, sameRegimen, toRegimenVersion } from '../regimen/regimen';

export type { UserRegimenRow };

type DB = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/**
 * Medications and supplements, temporal like user_goals. Rows are only ever added: a newer row
 * for the same item_id supersedes the older one from its valid_from day on, and active = 0 stops it.
 */
export const regimenSchema = `
CREATE TABLE IF NOT EXISTS user_regimen (
  id TEXT PRIMARY KEY, owner_id TEXT, item_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('medication','supplement')), name TEXT NOT NULL,
  dose_amount REAL NOT NULL CHECK (dose_amount > 0), dose_unit TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekdays','interval','as_needed')),
  times_per_day INTEGER NOT NULL, weekdays TEXT NOT NULL, interval_days INTEGER, interval_from TEXT,
  note TEXT, nutrients TEXT NOT NULL, active INTEGER NOT NULL,
  valid_from TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS user_regimen_item ON user_regimen(item_id, valid_from, created_at);
`;

type LocalRow = Omit<UserRegimenRow, 'weekdays' | 'nutrients' | 'active'> & { weekdays: string; nutrients: string; active: number };
const COLUMNS = ['id', 'owner_id', 'item_id', 'kind', 'name', 'dose_amount', 'dose_unit', 'frequency', 'times_per_day', 'weekdays', 'interval_days', 'interval_from', 'note', 'nutrients', 'active', 'valid_from', 'created_at'] as const;

const fromLocal = (row: LocalRow): UserRegimenRow => ({ ...row, weekdays: JSON.parse(row.weekdays), nutrients: JSON.parse(row.nutrients), active: !!row.active });
async function insert(db: DB, row: UserRegimenRow): Promise<void> {
  const local: LocalRow = { ...row, weekdays: JSON.stringify(row.weekdays), nutrients: JSON.stringify(row.nutrients), active: row.active ? 1 : 0 };
  await db.runAsync(`INSERT INTO user_regimen (${COLUMNS.join(',')}) VALUES (${COLUMNS.map(() => '?').join(',')}) ON CONFLICT(id) DO NOTHING`, ...COLUMNS.map(column => local[column]));
}

/** Every version of every item. A signed-in user never sees another account's list. */
export async function listRegimenVersions(db: DB, ownerId: string | null): Promise<RegimenVersion[]> {
  const rows = await db.getAllAsync<LocalRow>(`SELECT ${COLUMNS.join(',')} FROM user_regimen WHERE owner_id IS NULL OR ? IS NULL OR owner_id=? ORDER BY valid_from, created_at, id`, ownerId, ownerId);
  return rows.map(row => toRegimenVersion(fromLocal(row)));
}

export interface RegimenChange extends RegimenDetails { /** Null adds a new item. */ itemId: string | null; active: boolean; /** The day the change applies from. */ from: string }

/** Adds the row for a new, changed, stopped or restarted item. Returns null when nothing changed. */
export async function saveRegimenChange(db: DB, change: RegimenChange, { today, at, ownerId, makeId }: { today: string; at: string; ownerId: string | null; makeId: () => string }): Promise<UserRegimenRow | null> {
  const errors = regimenErrors(change);
  if (errors.length) throw new Error(errors.join(' '));
  if (!isDayKey(change.from)) throw new Error('Enter the date as YYYY-MM-DD.');
  if (change.from > today) throw new Error('The date cannot be in the future.');
  const previous = change.itemId === null ? null : (await listRegimenVersions(db, ownerId)).filter(version => version.itemId === change.itemId).sort(compareVersions).at(-1) ?? null;
  if (change.itemId !== null && !previous) throw new Error('This item no longer exists.');
  if (previous && change.from < previous.validFrom) throw new Error(`The date cannot be before the last change, ${previous.validFrom}.`);
  const next = cleanRegimen(change);
  if (previous && previous.active === change.active && sameRegimen(previous, next)) return null;
  const keepsRhythm = previous?.active && previous.frequency === 'interval' && previous.intervalDays === next.intervalDays;
  const row: UserRegimenRow = {
    id: makeId(), owner_id: ownerId, item_id: change.itemId ?? makeId(), kind: next.kind, name: next.name, dose_amount: next.doseAmount, dose_unit: next.doseUnit,
    frequency: next.frequency, times_per_day: next.timesPerDay, weekdays: next.weekdays, interval_days: next.intervalDays,
    // Editing the dose or note must not move an every-few-days schedule.
    interval_from: next.frequency !== 'interval' ? null : keepsRhythm ? previous.intervalFrom ?? previous.validFrom : change.from,
    note: next.note, nutrients: Object.fromEntries([...MACRO_FIELDS.map(({ key, column }) => [column, next.macros[key]] as const), ...MICRONUTRIENTS.map(({ key, column }) => [column, next.nutrients[key]] as const)].filter((pair): pair is readonly [string, number] => pair[1] !== undefined)),
    active: change.active, valid_from: change.from,
    // Strictly later than the row it supersedes, even if the clock moved back.
    created_at: new Date(Math.max(Date.parse(at), previous ? Date.parse(previous.createdAt) + 1 : 0)).toISOString(),
  };
  await insert(db, row);
  return row;
}

/** Rows never change once written, so a pulled row is either new or already here. */
export async function mergeRegimenRow(db: DB, row: UserRegimenRow, ownerId: string): Promise<void> {
  if (row.owner_id !== ownerId) throw new Error('Regimen sync owner mismatch');
  await insert(db, { ...row, created_at: new Date(row.created_at).toISOString() });
}

/** Claims items added before signing in. Returns the rows to queue again with their owner. */
export async function attachRegimenOwner(db: DB, ownerId: string): Promise<UserRegimenRow[]> {
  const rows = await db.getAllAsync<LocalRow>(`SELECT ${COLUMNS.join(',')} FROM user_regimen WHERE owner_id IS NULL ORDER BY created_at, id`);
  await db.runAsync('UPDATE user_regimen SET owner_id=? WHERE owner_id IS NULL', ownerId);
  return rows.map(row => ({ ...fromLocal(row), owner_id: ownerId }));
}
