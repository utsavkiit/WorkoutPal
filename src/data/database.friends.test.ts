import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

// Exercise the production database module, replacing only the native bridge.
const raw = new DatabaseSync(":memory:");
(globalThis as any).__friendTestSQLite = {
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
      return { format: "commonjs", source: "exports.openDatabaseAsync=async()=>globalThis.__friendTestSQLite;", shortCircuit: true };
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (specifier === "expo-sqlite")
      return { url: "data:text/javascript,export const openDatabaseAsync=async()=>globalThis.__friendTestSQLite;", shortCircuit: true };
    if (specifier === "expo-crypto") return next("node:crypto", context);
    return next(specifier, context);
  },
});

const ME = "11111111-0000-4000-8000-000000000001";
const PRIYA = { id: "22222222-0000-4000-8000-000000000002", name: "Priya", myName: "Utsav" };
const day = "2026-12-26";
const queued = () => raw.prepare("SELECT entity, payload FROM outbox WHERE entity LIKE '%food_log_entry' ORDER BY rowid").all().map((row: any) => ({ entity: row.entity, ...JSON.parse(row.payload) }));

async function setup() {
  const db = await import("./database");
  await db.initializeDatabase();
  raw.exec("DELETE FROM outbox; DELETE FROM friends; DELETE FROM friend_food_entries; DELETE FROM food_log_entries; DELETE FROM foods");
  db.setFoodSessionOwner(ME);
  await db.mergeFriends([PRIYA], ME);
  const pasta = await db.createCustomFood({ name: "Pasta", servingLabel: "1 bowl", servingGrams: 400, calories: 600, proteinG: 20, carbsG: 80, fatG: 16, micros: { ironMg: 4 } });
  const log = { food: pasta, quantity: 1, meal: "dinner" as const, confidence: "medium" as const, day };
  return { db, log };
}

test("a split puts each part in the right log, offline, and never in the user's own totals", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "split", friendId: PRIYA.id }, 60);
  const [mine] = await db.listFoodLog(day); const [theirs] = await db.listFriendFoodLog(PRIYA.id, day);
  assert.equal((await db.listFoodLog(day)).length, 1);
  assert.deepEqual([mine.calories, mine.ownerId, mine.addedBy, mine.micros.ironMg], [360, ME, null, 2.4]);
  assert.deepEqual([theirs.calories, theirs.ownerId, theirs.addedByName, theirs.micros.ironMg], [240, PRIYA.id, "Utsav", 1.6]);
  assert.deepEqual(queued().map(row => [row.entity, row.owner_id, row.added_by]), [["food_log_entry", ME, undefined], ["friend_food_log_entry", PRIYA.id, ME]]);
  // Uploaded by the account that added it, and by no other.
  assert.equal((await db.getOutbox(ME)).filter(row => row.entity === "friend_food_log_entry").length, 1);
  assert.equal((await db.getOutbox(PRIYA.id)).filter(row => row.entity === "friend_food_log_entry").length, 0);
});

test("logging for a friend leaves the user's log alone, and a failed save keeps neither part", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "friend", friendId: PRIYA.id });
  assert.deepEqual([(await db.listFoodLog(day)).length, (await db.listFriendFoodLog(PRIYA.id, day))[0].calories], [0, 600]);
  await assert.rejects(db.logSharedFood(log, { kind: "split", friendId: "stranger" }), /no longer connected/);
  assert.equal((await db.listFoodLog(day)).length, 0, "the user's part is rolled back too");
  assert.equal(queued().length, 1);
});

test("only meals the user added can be removed from a friend's log", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "friend", friendId: PRIYA.id });
  const [added] = await db.listFriendFoodLog(PRIYA.id, day);
  const own = { ...queued()[0], id: "own-meal", added_by: null, added_by_name: null, food_name: "Toast" };
  delete own.entity;
  await db.mergeFriendFoodEntries([own], PRIYA.id, "2026-11-26");
  await db.deleteFriendFoodEntry("own-meal");
  await db.deleteFriendFoodEntry(added.id);
  assert.deepEqual((await db.listFriendFoodLog(PRIYA.id, day)).map(entry => entry.foodName), ["Toast"]);
  assert.equal(queued().length, 1); assert.ok(queued()[0].deleted_at, "the removal is sent");
  // A pull that started before the removal must not bring it back.
  await db.mergeFriendFoodEntries([{ ...own, id: added.id, added_by: ME }], PRIYA.id, "2026-11-26");
  assert.equal((await db.listFriendFoodLog(PRIYA.id, day)).length, 1);
});

test("a meal added by a friend shows who added it, and the label is not sent back", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "me" });
  const [mine] = await db.listFoodLog(day);
  const row = { ...queued()[0], updated_at: "2090-01-01T00:00:00+00:00", added_by: PRIYA.id, added_by_name: "Priya" }; delete row.entity;
  raw.exec("DELETE FROM outbox");
  await db.mergeFoodRemoteData([], [row], ME);
  assert.equal((await db.listFoodLog(day))[0].addedByName, "Priya");
  await db.rateFoodEntry(mine.id, "low");
  assert.equal(queued()[0].added_by, undefined);
  assert.equal((await db.listFoodLog(day))[0].addedByName, "Priya");
});

test("disconnecting removes the friend's meals and anything unsent, and keeps the user's own", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "split", friendId: PRIYA.id });
  const late = queued().find(row => row.entity === "friend_food_log_entry"); delete late.entity;
  await db.mergeFriends([], ME);
  assert.deepEqual(await db.listFriends(), []);
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM friend_food_entries").get() as any).n, 0);
  assert.deepEqual(queued().map(row => row.entity), ["food_log_entry"]);
  assert.equal((await db.listFoodLog(day)).length, 1);
  // Rows that were still downloading are ignored.
  await db.mergeFriendFoodEntries([late], PRIYA.id, "2026-11-26");
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM friend_food_entries").get() as any).n, 0);
});

test("another account on this phone sees neither the friend nor their meals", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "friend", friendId: PRIYA.id });
  db.setFoodSessionOwner("someone-else");
  assert.deepEqual([await db.listFriends(), await db.listFriendFoodLog(PRIYA.id, day)], [[], []]);
});

test("an install from before sharing gains the new columns and keeps its log", async () => {
  const { db, log } = await setup();
  await db.logSharedFood(log, { kind: "me" });
  raw.exec("ALTER TABLE food_log_entries DROP COLUMN added_by; ALTER TABLE food_log_entries DROP COLUMN added_by_name");
  const { upgradeFoodSchema } = await import("./foodStore");
  await upgradeFoodSchema((globalThis as any).__friendTestSQLite);
  await upgradeFoodSchema((globalThis as any).__friendTestSQLite);
  assert.deepEqual((await db.listFoodLog(day)).map(entry => [entry.foodName, entry.addedByName]), [["Pasta", null]]);
});
