import type { SQLiteDatabase } from 'expo-sqlite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { searchKey } from '../nutrition/food';
import { MICRO_COLUMNS } from '../nutrition/micros';

type DB = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;
/** A friend_food_log_entry is a meal in a friend's log, kept in its own table on the phone. */
export type FoodSyncEntity = 'food' | 'food_log_entry' | 'friend_food_log_entry';
export const foodSyncTable = (entity: FoodSyncEntity) => entity === 'food' ? 'foods' : 'food_log_entries';
export type FoodSyncRow = Record<string, string | number | boolean | null> & { id: string; owner_id: string | null; updated_at: string };
const foodColumns = ['id','owner_id','name','source','fdc_id','category','brand','serving_label','serving_grams','calories','protein_g','carbs_g','fat_g','archived','created_at','updated_at',...MICRO_COLUMNS];
/** Who added an entry is stamped by the server, so it is only read, never sent with the owner's own snapshots. */
const authorColumns = ['added_by', 'added_by_name'];
export const foodEntryColumns = ['id','owner_id','food_id','food_name','serving_label','serving_grams','quantity','calories','protein_g','carbs_g','fat_g','meal','confidence','logged_on','created_at','updated_at','deleted_at',...MICRO_COLUMNS];
export async function foodSyncSnapshot(db: DB, entity: FoodSyncEntity, id: string): Promise<FoodSyncRow | null> {
  const columns = entity === 'food' ? foodColumns : foodEntryColumns;
  const row = await db.getFirstAsync<FoodSyncRow>(`SELECT ${columns.join(',')} FROM ${foodSyncTable(entity)} WHERE id=?`, id);
  if (row && entity === 'food') row.archived = !!row.archived;
  return row;
}

/** Keep timestamp formats comparable; Postgres returns offsets while SQLite writes ISO UTC. */
export async function mergeFoodSyncRow(db: DB, entity: FoodSyncEntity, row: FoodSyncRow, ownerId: string) {
  if (row.owner_id !== ownerId) throw new Error('Food sync owner mismatch');
  if (entity === 'food' && row.source !== 'custom') throw new Error('Only custom foods are synced');
  const table = entity === 'friend_food_log_entry' ? 'friend_food_entries' : foodSyncTable(entity);
  const local = await db.getFirstAsync<FoodSyncRow>(`SELECT owner_id, updated_at FROM ${table} WHERE id=?`, row.id);
  if (local && (local.owner_id !== ownerId || Date.parse(local.updated_at) > Date.parse(row.updated_at))) return;
  // A mutation made during a network request must remain intact until it is pushed.
  if (await db.getFirstAsync('SELECT id FROM outbox WHERE entity=? AND entity_id=?', entity, row.id)) return;
  // A remote row without a newer column (a server not migrated yet) must not erase the local value.
  const columns = (entity === 'food' ? foodColumns : [...foodEntryColumns, ...authorColumns]).filter(column => !(MICRO_COLUMNS.includes(column) || authorColumns.includes(column)) || column in row);
  const normalized: FoodSyncRow = { ...row, ...(entity !== 'food' ? { confidence: row.confidence ?? null } : {}), created_at: new Date(String(row.created_at)).toISOString(), updated_at: new Date(row.updated_at).toISOString() };
  if (entity === 'food') { columns.push('search_name'); normalized.search_name = searchKey(String(row.name)); normalized.archived = row.archived ? 1 : 0; }
  if (entity !== 'food' && row.deleted_at) normalized.deleted_at = new Date(String(row.deleted_at)).toISOString();
  await db.runAsync(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${columns.filter(c => c !== 'id').map(c => `${c}=excluded.${c}`).join(',')}`, ...columns.map(c => normalized[c] as string | number | null));
}

/** Paginate history: Supabase caps a single select, which would otherwise silently truncate a diet backup. */
export const pullFoodRows = (client: SupabaseClient, entity: FoodSyncEntity, ownerId: string) => pullOwnedRows<FoodSyncRow>(client, foodSyncTable(entity), ownerId);
export async function pullOwnedRows<Row>(client: SupabaseClient, table: string, ownerId: string, sinceDay?: string): Promise<Row[]> {
  const rows: Row[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const owned = client.from(table).select('*').eq('owner_id', ownerId);
    const { data, error } = await (sinceDay ? owned.gte('logged_on', sinceDay) : owned).order('id').range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data ?? []) as Row[]);
    if ((data?.length ?? 0) < pageSize) return rows;
  }
}
