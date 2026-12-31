import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

// Exercise the production database module, replacing only the native bridge.
const raw = new DatabaseSync(":memory:");
(globalThis as any).__foodTestSQLite = {
  execAsync: async (sql: string) => raw.exec(sql),
  runAsync: async (sql: string, ...values: any[]) => raw.prepare(sql).run(...values),
  getFirstAsync: async (sql: string, ...values: any[]) => raw.prepare(sql).get(...values) ?? null,
  getAllAsync: async (sql: string, ...values: any[]) => raw.prepare(sql).all(...values),
  withTransactionAsync: async (work: () => Promise<void>) => {
    raw.exec("BEGIN");
    try { await work(); raw.exec("COMMIT"); } catch (error) { raw.exec("ROLLBACK"); throw error; }
  },
};
registerHooks({
  load(url, context, next) {
    if (url.startsWith("data:text/javascript,"))
      return { format: "commonjs", source: "exports.openDatabaseAsync=async()=>globalThis.__foodTestSQLite;", shortCircuit: true };
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (specifier === "expo-sqlite")
      return { url: "data:text/javascript,export const openDatabaseAsync=async()=>globalThis.__foodTestSQLite;", shortCircuit: true };
    if (specifier === "expo-crypto") return next("node:crypto", context);
    return next(specifier, context);
  },
});

const outboxCount = () => (raw.prepare("SELECT COUNT(*) AS n FROM outbox").get() as any).n;

test("food logging through the production database: lazy USDA seed, brands, undo and ownership, durable offline outbox", async () => {
  const db = await import("./database");
  await db.initializeDatabase();

  // Cold start must not pay for the catalog, and an existing install just gains empty tables.
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM foods").get() as any).n, 0);
  assert.ok((raw.prepare("SELECT COUNT(*) AS n FROM exercises").get() as any).n > 0, "existing data untouched");

  await Promise.all([db.ensureFoodCatalog(), db.ensureFoodCatalog()]);
  await db.ensureFoodCatalog();
  const seeded = (raw.prepare("SELECT COUNT(*) AS n FROM foods WHERE source='usda'").get() as any).n;
  assert.ok(seeded > 5000);
  const queuedBefore = outboxCount();

  const [banana] = await db.searchFoodCatalog({ query: "bananas raw" });
  assert.equal(banana.name, "Bananas, raw");
  const entry = await db.logFoodEntry({ food: banana, quantity: 0.5, meal: "breakfast", confidence: "high", day: "2026-12-24" });
  assert.deepEqual([entry.calories, entry.proteinG], [100.2, 1.3]);

  const mine = await db.createCustomFood({ name: "Protein shake", servingLabel: "1 bottle", servingGrams: 330, calories: 160, proteinG: 30, carbsG: 4, fatG: 3 });
  await assert.rejects(() => db.createCustomFood({ name: "protein SHAKE", servingLabel: "1 bottle", calories: 1, proteinG: 0, carbsG: 0, fatG: 0 }), /already have/);
  assert.equal((await db.searchFoodCatalog({ query: "shake" }))[0].id, mine.id);

  await db.deleteFoodEntry(entry.id);
  assert.deepEqual(await db.listFoodLog("2026-12-24"), []);
  await db.undoDeleteFoodEntry(entry.id);
  assert.equal((await db.listFoodLog("2026-12-24")).length, 1);

  // Archiving a custom food hides it from search but keeps logged history.
  const shakeEntry = await db.logFoodEntry({ food: mine, quantity: 1, meal: "snack", confidence: "high", day: "2026-12-24" });
  await db.archiveFood(mine.id);
  assert.deepEqual(await db.searchFoodCatalog({ query: "shake", scope: "custom" }), []);
  assert.equal((await db.listFoodLog("2026-12-24")).find(e => e.id === shakeEntry.id)?.foodName, "Protein shake");

  // Signing in claims local rows, never the shared USDA rows.
  await db.attachLocalOwner("user-1");
  assert.equal((raw.prepare("SELECT owner_id FROM foods WHERE id=?").get(mine.id) as any).owner_id, "user-1");
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM foods WHERE source='usda' AND owner_id IS NOT NULL").get() as any).n, 0);
  assert.equal((raw.prepare("SELECT owner_id FROM food_log_entries WHERE id=?").get(entry.id) as any).owner_id, "user-1");

  // A picked brand is stored once and found again without a connection.
  const branded = { fdcId: 2757738, name: "Vanilla Greek Yogurt", brand: "Chobani", category: "Yogurt", servingLabel: "150 g", servingGrams: 150, calories: 110, proteinG: 12, carbsG: 15, fatG: 0, micros: { calciumMg: 150 } };
  const yogurt = await db.keepBrandedFood(branded);
  assert.equal((await db.keepBrandedFood(branded)).id, yogurt.id);
  assert.deepEqual((await db.searchFoodCatalog({ query: "chobani", scope: "branded" })).map(f => f.id), [yogurt.id]);
  assert.equal((await db.logFoodEntry({ food: yogurt, quantity: 1, meal: "snack", confidence: "high", day: "2026-12-25" })).foodName, "Chobani Vanilla Greek Yogurt");

  const yogurtLog = (await db.listFoodLog('2026-12-25'))[0];
  assert.deepEqual(yogurtLog.micros, { calciumMg: 150 });
  const queued = JSON.parse((await db.getOutbox()).find(p => p.entity_id === yogurtLog.id)!.payload);
  assert.deepEqual([queued.calcium_mg, queued.iron_mg], [150, null], 'unknown nutrients sync as null');

  assert.equal(outboxCount(), queuedBefore + 4, "only custom foods and log snapshots are queued");
  const pending = await db.getOutbox();
  assert.equal(pending.filter(p => p.entity === 'food').length, 1);
  assert.equal(JSON.parse(pending.find(p => p.entity_id === mine.id)!.payload).archived, true);
  assert.equal(JSON.parse(pending.find(p => p.entity_id === entry.id)!.payload).deleted_at, null);
  await db.attachLocalOwner('user-1');
  assert.ok((await db.getOutbox('user-1')).every(p => JSON.parse(p.payload).owner_id === 'user-1'));
  assert.equal((await db.getOutbox('other')).length, 0, 'other accounts cannot upload these snapshots');
});

test('upgrades local-only food data, retries durably, and merges cloud snapshots without losing newer pending edits', async () => {
  const db = await import('./database');
  const { foodSyncSnapshot } = await import('./foodSync');
  const bridge = (globalThis as any).__foodTestSQLite;
  // Simulate the previous release: no cloud marker or pending food writes.
  raw.exec("DELETE FROM outbox; DELETE FROM food_catalog_state WHERE key LIKE 'cloud_sync%'");
  const before = raw.prepare('SELECT * FROM food_log_entries ORDER BY id').all();
  await db.attachLocalOwner('user-1');
  assert.deepEqual(raw.prepare('SELECT * FROM food_log_entries ORDER BY id').all(), before);
  const pending = await db.getOutbox('user-1');
  assert.equal(pending.length, 4);
  await db.failOutbox(pending[0].id, 'offline');
  await db.attachLocalOwner('user-1');
  assert.equal((await db.getOutbox())[0].attempts, 1, 'backfill never resets retries');
  for (const item of pending) await db.completeOutbox(item.id);
  await db.attachLocalOwner('user-1');
  assert.equal((await db.getOutbox()).length, 0, 'upgrade backfill runs once');
  const [local] = await db.listFoodLog('2026-12-24');
  const snapshot = (await foodSyncSnapshot(bridge, 'food_log_entry', local.id))!;
  const newer = { ...snapshot, food_name: 'Remote snapshot', updated_at: '2090-01-01T00:00:00+00:00', deleted_at: '2090-01-01T00:00:00+00:00' };
  await db.mergeFoodRemoteData([], [newer], 'user-1');
  assert.ok(!(await db.listFoodLog('2026-12-24')).some(e => e.id === local.id), 'remote tombstone applied');
  await db.mergeFoodRemoteData([], [snapshot], 'user-1');
  assert.ok(!(await db.listFoodLog('2026-12-24')).some(e => e.id === local.id), 'stale pull cannot resurrect');
  await assert.rejects(db.mergeFoodRemoteData([], [newer], 'other'), /owner mismatch/);
  db.setFoodSessionOwner('user-1');
  await db.undoDeleteFoodEntry(local.id);
  await db.mergeFoodRemoteData([], [newer], 'user-1');
  assert.ok((await db.listFoodLog('2026-12-24')).some(e => e.id === local.id), 'pending undo wins over an in-flight pull');
  // Acknowledging the old snapshot must not discard a concurrent mutation.
  const undo = (await db.getOutbox())[0];
  await db.deleteFoodEntry(local.id);
  await db.completeOutbox(undo.id);
  assert.equal((await db.getOutbox()).length, 1);
  const beforeFailure = (await db.listFoodLog('2026-12-25')).length;
  raw.exec("CREATE TRIGGER fail_food_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'outbox unavailable'); END");
  const [banana] = await db.searchFoodCatalog({ query: 'bananas raw' });
  await assert.rejects(db.logFoodEntry({ food: banana, quantity: 1, meal: 'lunch', confidence: "high", day: '2026-12-25' }), /outbox unavailable/);
  assert.equal((await db.listFoodLog('2026-12-25')).length, beforeFailure, 'row and outbox commit atomically');
  raw.exec('DROP TRIGGER fail_food_outbox');
});

test('a fresh device restores custom foods and meal snapshots even without a catalog row', async () => {
  const db = await import('./database');
  const { foodSyncSnapshot } = await import('./foodSync');
  const bridge = (globalThis as any).__foodTestSQLite;
  const custom = raw.prepare("SELECT id FROM foods WHERE source='custom' LIMIT 1").get() as any;
  const food = { ...(await foodSyncSnapshot(bridge, 'food', custom.id))!, id: 'restored-custom', archived: false, name: 'Restored soup', created_at: '2026-12-25T12:00:00+00:00', updated_at: '2026-12-25T12:00:00+00:00' };
  const saved = raw.prepare('SELECT id FROM food_log_entries LIMIT 1').get() as any;
  const entry = { ...(await foodSyncSnapshot(bridge, 'food_log_entry', saved.id))!, id: 'restored-entry', food_id: 'unavailable-brand', food_name: 'Restored brand snapshot', logged_on: '2026-12-23', deleted_at: null, created_at: food.created_at, updated_at: food.updated_at };
  const pendingBefore = outboxCount();
  await db.mergeFoodRemoteData([food], [entry], 'user-1');
  assert.equal((await db.searchFoodCatalog({ query: 'restored soup', scope: 'custom' }))[0].id, food.id);
  const [restored] = await db.listFoodLog('2026-12-23');
  assert.equal(restored.foodName, 'Restored brand snapshot');
  assert.equal(restored.updatedAt, '2026-12-25T12:00:00.000Z');
  assert.equal(restored.calories, entry.calories);
  assert.equal(outboxCount(), pendingBefore, 'remote merges do not echo back to the server');
  await db.mergeFoodRemoteData([], [{ ...entry, food_name: 'Server tie winner' }], 'user-1');
  assert.equal((await db.listFoodLog('2026-12-23'))[0].foodName, 'Server tie winner', 'equal timestamps converge on the acknowledged server snapshot');
});

test('rating an entry queues its new confidence, and pulls restore it', async () => {
  const db = await import('./database');
  const { foodSyncSnapshot } = await import('./foodSync');
  raw.exec('DELETE FROM outbox');
  db.setFoodSessionOwner('user-1');
  const [banana] = await db.searchFoodCatalog({ query: 'bananas raw' });
  const entry = await db.logFoodEntry({ food: banana, quantity: 1, meal: 'dinner', confidence: 'medium', day: '2026-12-20' });
  const queued = async () => JSON.parse((await db.getOutbox('user-1')).find(p => p.entity_id === entry.id)!.payload);
  assert.equal((await queued()).confidence, 'medium');
  await db.rateFoodEntry(entry.id, 'low');
  assert.equal((await queued()).confidence, 'low');
  const snapshot = (await foodSyncSnapshot((globalThis as any).__foodTestSQLite, 'food_log_entry', entry.id))!;
  raw.exec('DELETE FROM outbox');
  await db.rateFoodEntry(entry.id, 'low');
  assert.equal(outboxCount(), 0, 'an unchanged level is not sent again');
  const later = { ...snapshot, updated_at: '2090-01-01T00:00:00+00:00' };
  await db.mergeFoodRemoteData([], [{ ...later, confidence: 'high' }], 'user-1');
  assert.equal((await db.listFoodLog('2026-12-20'))[0].confidence, 'high');
  const { confidence: _omitted, ...unrated } = later;
  await db.mergeFoodRemoteData([], [{ ...unrated, id: 'unrated-entry' } as any], 'user-1');
  assert.equal((await db.listFoodLog('2026-12-20')).find(e => e.id === 'unrated-entry')?.confidence, null);
});

test('a new goal supersedes the old one from its day on, keeps history, and survives sync', async () => {
  const db = await import('./database');
  raw.exec('DELETE FROM outbox');
  db.setFoodSessionOwner(null);
  const goals = (over = {}) => ({ calories: 2200, proteinG: 160, carbsG: null, fatG: null, micros: { fiberG: 35 }, ...over });
  const rows = () => raw.prepare('SELECT * FROM user_goals ORDER BY metric, valid_from, created_at').all() as any[];
  await db.saveNutritionGoals(goals(), '2026-12-10');
  assert.equal(await db.getNutritionGoals('2026-12-09'), null, 'days before the first goal have none');
  assert.deepEqual(await db.getNutritionGoals('2026-12-10'), goals());
  assert.equal(outboxCount(), 3, 'one row per goal, each queued');

  await db.saveNutritionGoals(goals(), '2026-12-17');
  assert.equal(rows().length, 3, 'saving without a change adds nothing');
  await db.saveNutritionGoals(goals({ calories: 2000, proteinG: null }), '2026-12-17');
  assert.deepEqual(await db.getNutritionGoals('2026-12-16'), goals(), 'past days keep the goals they had');
  assert.deepEqual(await db.getNutritionGoals('2026-12-30'), goals({ calories: 2000, proteinG: null }));
  assert.equal(rows().length, 5, 'the old rows stay, and removing a goal is a row too');
  await db.saveNutritionGoals(goals({ calories: 1900, proteinG: null }), '2026-12-17');
  assert.equal((await db.getNutritionGoals('2026-12-17'))?.calories, 1900, 'the latest save on the same day wins');
  await assert.rejects(db.saveNutritionGoals(goals({ calories: -1 }), '2026-12-18'), /Calories must be/);

  // Goals set before signing in are claimed with their queued rows.
  await db.attachLocalOwner('user-1');
  const queued = (await db.getOutbox('user-1')).filter(p => p.entity === 'user_goal').map(p => JSON.parse(p.payload));
  assert.equal(queued.length, 6);
  assert.ok(queued.every(p => p.owner_id === 'user-1'));
  assert.equal((await db.getOutbox('other')).filter(p => p.entity === 'user_goal').length, 0);

  // A pull adds rows from another device, and never rewrites or duplicates existing ones.
  db.setFoodSessionOwner('user-1');
  const remote = { ...queued.find(p => p.metric === 'calories'), id: 'other-device', target: 2500, valid_from: '2026-12-20', created_at: '2026-12-20T08:00:00+00:00' };
  await db.mergeUserGoals([...queued.map(p => ({ ...p, target: 1 })), remote], 'user-1');
  assert.equal(rows().length, 7);
  assert.equal((await db.getNutritionGoals('2026-12-19'))?.calories, 1900);
  assert.equal((await db.getNutritionGoals('2026-12-20'))?.calories, 2500);
  await assert.rejects(db.mergeUserGoals([remote], 'other'), /owner mismatch/);
  db.setFoodSessionOwner('other');
  assert.equal(await db.getNutritionGoals('2026-12-20'), null, 'another account on this phone does not see them');
  db.setFoodSessionOwner('user-1');
});

test('a medication or supplement is stored once, keeps its history, and survives sync', async () => {
  const db = await import('./database');
  const { regimenOn, regimenHistory, supplementMicros } = await import('../regimen/regimen');
  raw.exec('DELETE FROM outbox');
  db.setFoodSessionOwner(null);
  const today = '2026-12-27';
  const change = (over = {}) => ({ itemId: null as string | null, active: true, from: '2026-12-01', kind: 'supplement' as const, name: 'Vitamin D', doseAmount: 1000, doseUnit: 'IU', frequency: 'interval' as const, timesPerDay: 1, weekdays: [], intervalDays: 3, note: null, nutrients: { vitaminDMcg: 25 }, macros: { calories: 9 }, ...over });
  await db.saveRegimen(change(), today);
  const [first] = await db.listRegimen(); const itemId = first.itemId;
  assert.deepEqual([first.nutrients, first.macros, first.intervalFrom, outboxCount()], [{ vitaminDMcg: 25 }, { calories: 9 }, '2026-12-01', 1]);
  await db.saveRegimen(change({ itemId, from: today }), today);
  assert.equal((await db.listRegimen()).length, 1, 'saving without a change adds nothing');

  await db.saveRegimen(change({ itemId, from: '2026-12-20', doseAmount: 2000, nutrients: { vitaminDMcg: 50 } }), today);
  let versions = await db.listRegimen();
  assert.equal(versions[1].intervalFrom, '2026-12-01', 'a new dose keeps the every-3-days rhythm');
  assert.deepEqual([supplementMicros(versions, '2026-12-19'), supplementMicros(versions, '2026-12-22')], [{ vitaminDMcg: 25 }, { vitaminDMcg: 50 }]);
  await assert.rejects(db.saveRegimen(change({ itemId, from: '2026-12-10' }), today), /before the last change/);
  await assert.rejects(db.saveRegimen(change({ from: '2026-12-28' }), today), /future/);
  await assert.rejects(db.saveRegimen(change({ from: 'soon' }), today), /YYYY-MM-DD/);
  await assert.rejects(db.saveRegimen(change({ itemId: 'missing' }), today), /no longer exists/);

  await db.saveRegimen(change({ itemId, from: '2026-12-25', active: false }), today);
  versions = await db.listRegimen();
  assert.deepEqual([regimenOn(versions, '2026-12-24')[0].active, regimenOn(versions, today)[0].active, regimenHistory(versions, itemId).length], [true, false, 3]);
  assert.equal(outboxCount(), 3);

  // Items added before signing in are claimed with their queued rows.
  await db.attachLocalOwner('user-1');
  const queued = (await db.getOutbox('user-1')).filter(p => p.entity === 'user_regimen').map(p => JSON.parse(p.payload));
  assert.deepEqual([queued.length, queued[0].weekdays, queued[0].nutrients, queued[0].active], [3, [], { calories: 9, vitamin_d_mcg: 25 }, true]);
  assert.ok(queued.every(p => p.owner_id === 'user-1'));
  assert.equal((await db.getOutbox('other')).filter(p => p.entity === 'user_regimen').length, 0);

  // A pull adds another device's rows and never rewrites existing ones.
  db.setFoodSessionOwner('user-1');
  const remote = { ...queued[0], id: 'other-device', item_id: 'other-item', name: 'Zinc', frequency: 'weekdays', weekdays: [1, 5], interval_days: null, interval_from: null, created_at: '2026-12-01T08:00:00+00:00' };
  await db.mergeUserRegimen([{ ...queued[0], name: 'Rewritten' }, remote], 'user-1');
  versions = await db.listRegimen();
  assert.equal(versions.length, 4);
  assert.ok(!versions.some(v => v.name === 'Rewritten'));
  assert.deepEqual(versions.find(v => v.name === 'Zinc')?.weekdays, [1, 5]);
  await assert.rejects(db.mergeUserRegimen([remote], 'other'), /owner mismatch/);
  db.setFoodSessionOwner('other');
  assert.deepEqual(await db.listRegimen(), [], 'another account on this phone does not see them');
  db.setFoodSessionOwner('user-1');
});
