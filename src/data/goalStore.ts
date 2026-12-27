import type { SQLiteDatabase } from 'expo-sqlite';
import { isDayKey } from '../nutrition/food';
import { GOAL_METRICS, NutritionGoals, NutritionGoalsInput, cleanGoals, goalErrors, goalsFromTargets, targetsFromGoals } from '../nutrition/goals';

type DB = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/**
 * Temporal goals. Rows are only ever added: a newer row for the same metric supersedes
 * the older one from its valid_from day on, and the older row stays as history.
 * A null target ends the goal. When a row stopped applying is derived, never stored,
 * so two offline devices cannot leave overlapping periods behind.
 */
export const goalSchema = `
CREATE TABLE IF NOT EXISTS user_goals (
  id TEXT PRIMARY KEY, owner_id TEXT,
  domain TEXT NOT NULL CHECK (domain IN ('nutrition','strength')), metric TEXT NOT NULL,
  target REAL CHECK (target > 0), unit TEXT NOT NULL,
  valid_from TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS user_goals_metric ON user_goals(domain, metric, valid_from, created_at);
`;

export type UserGoalRow = { id: string; owner_id: string | null; domain: 'nutrition' | 'strength'; metric: string; target: number | null; unit: string; valid_from: string; created_at: string };
const COLUMNS = 'id,owner_id,domain,metric,target,unit,valid_from,created_at';

/** The row in force for each nutrition metric on a day. A signed-in user never sees another account's goals. */
async function rowsInForce(db: DB, day: string, ownerId: string | null): Promise<Map<string, UserGoalRow>> {
  const rows = await db.getAllAsync<UserGoalRow>(
    `SELECT ${COLUMNS} FROM user_goals WHERE domain='nutrition' AND valid_from<=? AND (owner_id IS NULL OR ? IS NULL OR owner_id=?) ORDER BY valid_from, created_at, id`,
    day, ownerId, ownerId,
  );
  return new Map(rows.map(row => [row.metric, row]));
}

/** The nutrition goals in force on a day, or null when none are. */
export async function goalsForDay(db: DB, day: string, ownerId: string | null): Promise<NutritionGoals | null> {
  return goalsFromTargets(new Map([...await rowsInForce(db, day, ownerId)].map(([metric, row]) => [metric, row.target])));
}

/** Adds a row for each goal that differs from the one in force on `day`. Returns the new rows; unchanged goals add nothing. */
export async function saveGoals(db: DB, input: NutritionGoalsInput, { day, at, ownerId, makeId }: { day: string; at: string; ownerId: string | null; makeId: () => string }): Promise<UserGoalRow[]> {
  const errors = goalErrors(input);
  if (errors.length) throw new Error(errors.join(' '));
  if (!isDayKey(day)) throw new Error('Invalid date.');
  const current = await rowsInForce(db, day, ownerId); const targets = targetsFromGoals(cleanGoals(input));
  const added: UserGoalRow[] = [];
  for (const { metric, unit } of GOAL_METRICS) {
    const previous = current.get(metric); const target = targets.get(metric) ?? null;
    if ((previous?.target ?? null) === target) continue;
    // Strictly later than the row it supersedes, even if the clock moved back.
    const createdAt = new Date(Math.max(Date.parse(at), previous ? Date.parse(previous.created_at) + 1 : 0)).toISOString();
    const row: UserGoalRow = { id: makeId(), owner_id: ownerId, domain: 'nutrition', metric, target, unit, valid_from: day, created_at: createdAt };
    await db.runAsync(`INSERT INTO user_goals (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?)`, row.id, row.owner_id, row.domain, row.metric, row.target, row.unit, row.valid_from, row.created_at);
    added.push(row);
  }
  return added;
}

/** Rows never change once written, so a pulled row is either new or already here. */
export async function mergeUserGoal(db: DB, row: UserGoalRow, ownerId: string): Promise<void> {
  if (row.owner_id !== ownerId) throw new Error('Goal sync owner mismatch');
  await db.runAsync(`INSERT INTO user_goals (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`, row.id, row.owner_id, row.domain, row.metric, row.target, row.unit, row.valid_from, new Date(row.created_at).toISOString());
}

/** Claims goals set before signing in, including their queued snapshots. Returns the rows to queue again. */
export async function attachGoalOwner(db: DB, ownerId: string): Promise<UserGoalRow[]> {
  const rows = await db.getAllAsync<UserGoalRow>(`SELECT ${COLUMNS} FROM user_goals WHERE owner_id IS NULL ORDER BY created_at, id`);
  await db.runAsync('UPDATE user_goals SET owner_id=? WHERE owner_id IS NULL', ownerId);
  return rows.map(row => ({ ...row, owner_id: ownerId }));
}
