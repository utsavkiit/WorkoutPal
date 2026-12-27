import type { SQLiteDatabase } from 'expo-sqlite';
import { FoodLogEntry } from '../nutrition/food';
import { Friend } from '../nutrition/sharing';
import { MICRO_COLUMNS } from '../nutrition/micros';
import { FoodSyncRow, mergeFoodSyncRow, foodEntryColumns } from './foodSync';
import { EntryRow, LogFoodInput, insertEntry, toEntry } from './foodStore';

type DB = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/**
 * A friend's meals live apart from the user's own, so no total, recent food or
 * goal can ever pick them up. `account_id` is the signed-in user the copy
 * belongs to.
 */
export const friendSchema = `
CREATE TABLE IF NOT EXISTS friends (
  account_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, my_name TEXT NOT NULL,
  PRIMARY KEY (account_id, id)
);
CREATE TABLE IF NOT EXISTS friend_food_entries (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, food_id TEXT NOT NULL, food_name TEXT NOT NULL,
  serving_label TEXT NOT NULL, serving_grams REAL, quantity REAL NOT NULL,
  calories REAL NOT NULL, protein_g REAL NOT NULL, carbs_g REAL NOT NULL, fat_g REAL NOT NULL,
  meal TEXT NOT NULL, logged_on TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, confidence TEXT,
  added_by TEXT, added_by_name TEXT, ${MICRO_COLUMNS.map(column => `${column} REAL`).join(', ')}
);
CREATE INDEX IF NOT EXISTS friend_food_day ON friend_food_entries(owner_id, logged_on);
`;

export interface FriendshipRow { user_a: string; user_b: string; name_a: string; name_b: string }
export const friendFromRow = (row: FriendshipRow, accountId: string): Friend => row.user_a === accountId
  ? { id: row.user_b, name: row.name_b, myName: row.name_a }
  : { id: row.user_a, name: row.name_a, myName: row.name_b };

export async function listFriends(db: DB, accountId: string | null): Promise<Friend[]> {
  if (!accountId) return [];
  const rows = await db.getAllAsync<{ id: string; name: string; my_name: string }>('SELECT id,name,my_name FROM friends WHERE account_id=? ORDER BY name, id', accountId);
  return rows.map(row => ({ id: row.id, name: row.name, myName: row.my_name }));
}

export async function listFriendEntries(db: DB, accountId: string | null, friendId: string, day: string): Promise<FoodLogEntry[]> {
  const rows = await db.getAllAsync<EntryRow>(
    'SELECT * FROM friend_food_entries WHERE owner_id=? AND logged_on=? AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM friends WHERE account_id=? AND id=?) ORDER BY created_at, rowid', friendId, day, accountId, friendId);
  return rows.map(toEntry);
}

/** Saves a meal for a friend on this phone and returns the row to upload. */
export async function logForFriend(db: DB, input: Omit<LogFoodInput, 'ownerId'> & { accountId: string | null; friendId: string }): Promise<FoodSyncRow> {
  const friend = (await listFriends(db, input.accountId)).find(item => item.id === input.friendId);
  if (!friend) throw new Error('You are no longer connected to this person.');
  await insertEntry(db, 'friend_food_entries', { ...input, ownerId: friend.id });
  await db.runAsync('UPDATE friend_food_entries SET added_by=?, added_by_name=? WHERE id=?', input.accountId, friend.myName, input.id);
  return (await friendEntrySnapshot(db, input.id))!;
}

const friendEntrySnapshot = (db: DB, id: string) => db.getFirstAsync<FoodSyncRow>(`SELECT ${[...foodEntryColumns, 'added_by', 'added_by_name'].join(',')} FROM friend_food_entries WHERE id=?`, id);

/** Removes a meal the user added for a friend. Meals the friend logged themselves cannot be touched. */
export async function deleteFriendEntry(db: DB, accountId: string | null, id: string, at: string): Promise<FoodSyncRow | null> {
  const row = await db.getFirstAsync<{ updated_at: string }>('SELECT updated_at FROM friend_food_entries WHERE id=? AND added_by=? AND deleted_at IS NULL', id, accountId);
  if (!row) return null;
  at = new Date(Math.max(Date.parse(at), Date.parse(row.updated_at) + 1)).toISOString();
  await db.runAsync('UPDATE friend_food_entries SET deleted_at=?, updated_at=? WHERE id=?', at, at, id);
  return friendEntrySnapshot(db, id);
}

/**
 * Makes the phone match the server's list of friends. When a connection has
 * ended, the friend's meals and anything still waiting to be sent are removed.
 */
export async function replaceFriends(db: DB, friends: readonly Friend[], accountId: string): Promise<void> {
  const keep = new Set(friends.map(friend => friend.id));
  for (const old of await listFriends(db, accountId)) if (!keep.has(old.id)) await forgetFriend(db, accountId, old.id);
  for (const friend of friends) await db.runAsync('INSERT INTO friends (account_id,id,name,my_name) VALUES (?,?,?,?) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,my_name=excluded.my_name', accountId, friend.id, friend.name, friend.myName);
}

export async function forgetFriend(db: DB, accountId: string, friendId: string): Promise<void> {
  await db.runAsync("DELETE FROM outbox WHERE entity='friend_food_log_entry' AND json_extract(payload,'$.owner_id')=? AND json_extract(payload,'$.added_by')=?", friendId, accountId);
  await db.runAsync('DELETE FROM friends WHERE account_id=? AND id=?', accountId, friendId);
  await db.runAsync('DELETE FROM friend_food_entries WHERE owner_id=?', friendId);
}

export async function mergeFriendEntries(db: DB, rows: readonly FoodSyncRow[], friendId: string, oldestDay: string): Promise<void> {
  // The connection may have ended while the rows were downloading.
  if (!(await db.getFirstAsync('SELECT id FROM friends WHERE id=?', friendId))) return;
  for (const row of rows) await mergeFoodSyncRow(db, 'friend_food_log_entry', row, friendId);
  await db.runAsync("DELETE FROM friend_food_entries WHERE owner_id=? AND logged_on<? AND id NOT IN (SELECT entity_id FROM outbox WHERE entity='friend_food_log_entry')", friendId, oldestDay);
}
