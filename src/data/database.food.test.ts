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

test("food logging through the production database: lazy USDA seed, brands, undo and ownership, all local", async () => {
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
  const entry = await db.logFoodEntry({ food: banana, quantity: 0.5, meal: "breakfast", day: "2026-12-24" });
  assert.deepEqual([entry.calories, entry.proteinG], [100.2, 1.3]);

  const mine = await db.createCustomFood({ name: "Protein shake", servingLabel: "1 bottle", servingGrams: 330, calories: 160, proteinG: 30, carbsG: 4, fatG: 3 });
  await assert.rejects(() => db.createCustomFood({ name: "protein SHAKE", servingLabel: "1 bottle", calories: 1, proteinG: 0, carbsG: 0, fatG: 0 }), /already have/);
  assert.equal((await db.searchFoodCatalog({ query: "shake" }))[0].id, mine.id);

  await db.deleteFoodEntry(entry.id);
  assert.deepEqual(await db.listFoodLog("2026-12-24"), []);
  await db.undoDeleteFoodEntry(entry.id);
  assert.equal((await db.listFoodLog("2026-12-24")).length, 1);

  // Archiving a custom food hides it from search but keeps logged history.
  const shakeEntry = await db.logFoodEntry({ food: mine, quantity: 1, meal: "snack", day: "2026-12-24" });
  await db.archiveFood(mine.id);
  assert.deepEqual(await db.searchFoodCatalog({ query: "shake", scope: "custom" }), []);
  assert.equal((await db.listFoodLog("2026-12-24")).find(e => e.id === shakeEntry.id)?.foodName, "Protein shake");

  // Signing in claims local rows, never the shared USDA rows.
  await db.attachLocalOwner("user-1");
  assert.equal((raw.prepare("SELECT owner_id FROM foods WHERE id=?").get(mine.id) as any).owner_id, "user-1");
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM foods WHERE source='usda' AND owner_id IS NOT NULL").get() as any).n, 0);
  assert.equal((raw.prepare("SELECT owner_id FROM food_log_entries WHERE id=?").get(entry.id) as any).owner_id, "user-1");

  // A picked brand is stored once and found again without a connection.
  const branded = { fdcId: 2757738, name: "Vanilla Greek Yogurt", brand: "Chobani", category: "Yogurt", servingLabel: "150 g", servingGrams: 150, calories: 110, proteinG: 12, carbsG: 15, fatG: 0 };
  const yogurt = await db.keepBrandedFood(branded);
  assert.equal((await db.keepBrandedFood(branded)).id, yogurt.id);
  assert.deepEqual((await db.searchFoodCatalog({ query: "chobani", scope: "branded" })).map(f => f.id), [yogurt.id]);
  assert.equal((await db.logFoodEntry({ food: yogurt, quantity: 1, meal: "snack", day: "2026-12-25" })).foodName, "Chobani Vanilla Greek Yogurt");

  assert.equal(outboxCount(), queuedBefore, "food logging never queues anything for Supabase");
});
