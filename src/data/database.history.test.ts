import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { FEED_FIXTURE_WIRES } from "../feed/fixtures";

// Exercise production SQL and orchestration against an in-memory database,
// replacing only the native bridge.
const raw = new DatabaseSync(":memory:");
const calls = { queries: 0 };
const bridge = {
  execAsync: async (sql: string) => raw.exec(sql),
  runAsync: async (sql: string, ...values: any[]) => {
    calls.queries += 1;
    return raw.prepare(sql).run(...values);
  },
  getFirstAsync: async (sql: string, ...values: any[]) => {
    calls.queries += 1;
    return raw.prepare(sql).get(...values) ?? null;
  },
  getAllAsync: async (sql: string, ...values: any[]) => {
    calls.queries += 1;
    return raw.prepare(sql).all(...values);
  },
  withTransactionAsync: async (work: () => Promise<void>) => {
    raw.exec("BEGIN");
    try {
      await work();
      raw.exec("COMMIT");
    } catch (error) {
      raw.exec("ROLLBACK");
      throw error;
    }
  },
};
(globalThis as any).__historyTestSQLite = bridge;
registerHooks({
  load(url, context, next) {
    if (url.startsWith("data:text/javascript,"))
      return {
        format: "commonjs",
        source: "exports.openDatabaseAsync=async()=>globalThis.__historyTestSQLite;",
        shortCircuit: true,
      };
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (specifier === "expo-sqlite")
      return {
        url: "data:text/javascript,export const openDatabaseAsync=async()=>globalThis.__historyTestSQLite;",
        shortCircuit: true,
      };
    if (specifier === "expo-crypto") return next("node:crypto", context);
    return next(specifier, context);
  },
});

const COUNT = 26;

function seedHistory() {
  const sessions = raw.prepare("INSERT INTO workout_sessions VALUES (?,NULL,NULL,?,?,?,?,?,NULL)");
  const exercises = raw.prepare("INSERT INTO workout_exercises VALUES (?,?,?,?,?,?,?)");
  const sets = raw.prepare("INSERT INTO workout_sets VALUES (?,?,?,?,?,?,?,?)");
  for (let index = 0; index < COUNT; index += 1) {
    const day = String(26 - index).padStart(2, "0");
    const endedAt = `2026-11-${day}T12:00:00.000Z`;
    const sessionId = `session-${index}`;
    sessions.run(sessionId, `Workout ${index}`, "completed", endedAt, endedAt, endedAt);
    for (let exercise = 0; exercise < 2; exercise += 1) {
      const workoutExerciseId = `${sessionId}-exercise-${exercise}`;
      exercises.run(workoutExerciseId, sessionId, `exercise-${exercise}`, `Exercise ${exercise}`, "weighted", exercise, endedAt);
      for (let setNumber = 1; setNumber <= 3; setNumber += 1) {
        sets.run(
          `${workoutExerciseId}-set-${setNumber}`,
          workoutExerciseId,
          setNumber,
          (COUNT - index) * 10 + setNumber,
          5,
          "lb",
          endedAt,
          endedAt,
        );
      }
    }
  }
  raw.prepare("INSERT INTO workout_plan_links VALUES (?,?)").run(
    "session-2",
    JSON.stringify({ planId: "plan-1", dayId: "day-1", weekStart: "2026-11-23", timezone: "UTC" }),
  );
}

test("history hydration is batched, ordered, and keeps previous-set values", async () => {
  delete process.env.EXPO_PUBLIC_E2E_FIXTURES;
  const db = await import("./database");
  await db.initializeDatabase();
  seedHistory();

  {
    calls.queries = 0;
    const history = await db.listHistory();
    const queryCount = calls.queries;

    assert.equal(history.length, COUNT);
    assert.equal(history[0].name, "Workout 0");
    assert.equal(history[history.length - 1].name, `Workout ${COUNT - 1}`);
    assert.deepEqual(history[0].exercises.map((exercise) => exercise.exerciseName), ["Exercise 0", "Exercise 1"]);
    assert.deepEqual(history[0].exercises[0].sets.map((set) => set.setNumber), [1, 2, 3]);

    // Previous values preserve the original query: the newest completed set for
    // that exercise/set number, regardless of which session is being hydrated.
    assert.deepEqual(history[0].exercises[0].sets[0].previous, { weight: COUNT * 10 + 1, reps: 5, unit: "lb" });
    assert.deepEqual(history[1].exercises[0].sets[0].previous, { weight: COUNT * 10 + 1, reps: 5, unit: "lb" });
    assert.deepEqual(history[1].exercises[1].sets[2].previous, { weight: COUNT * 10 + 3, reps: 5, unit: "lb" });
    assert.deepEqual(history[history.length - 1].exercises[0].sets[0].previous, { weight: COUNT * 10 + 1, reps: 5, unit: "lb" });

    assert.deepEqual(history[2].planAssignment, { planId: "plan-1", dayId: "day-1", weekStart: "2026-11-23", timezone: "UTC" });
    assert.equal(history[3].planAssignment, null);

    // Regression: this used to be one query per exercise/set/link (~3,250 on
    // the real device database). Keep it to a small constant.
    assert.ok(queryCount <= 10, `listHistory issued ${queryCount} queries`);
  }
});

test("listRecentHistory hydrates only the requested newest workouts", async () => {
  delete process.env.EXPO_PUBLIC_E2E_FIXTURES;
  const db = await import("./database");
  await db.initializeDatabase();

  {
    calls.queries = 0;
    const recent = await db.listRecentHistory(3);
    assert.deepEqual(recent.map((session) => session.name), ["Workout 0", "Workout 1", "Workout 2"]);
    assert.equal(recent[2].planAssignment?.planId, "plan-1");
    assert.ok(calls.queries <= 10, `listRecentHistory issued ${calls.queries} queries`);
  }
});

test("exercise history groups completed sets by finished workout, newest first", async () => {
  delete process.env.EXPO_PUBLIC_E2E_FIXTURES;
  const db = await import("./database");
  await db.initializeDatabase();
  const at = "2026-11-28T12:00:00.000Z";
  raw.prepare("INSERT INTO workout_sessions VALUES ('open',NULL,NULL,'Open','active',?,NULL,?,NULL)").run(at, at);
  raw.prepare("INSERT INTO workout_exercises VALUES ('open-1','open','exercise-0','Exercise 0','weighted',0,?)").run(at);
  raw.prepare("INSERT INTO workout_sets VALUES ('open-set','open-1',1,999,5,'lb',?,?)").run(at, at);
  try {
    calls.queries = 0;
    const history = await db.listExerciseHistory(["exercise-0", "exercise-0", "never-done"]);
    assert.equal(calls.queries, 1);
    assert.deepEqual(Object.keys(history), ["exercise-0"]);
    assert.equal(history["exercise-0"].length, COUNT);
    assert.deepEqual(history["exercise-0"][0], {
      sessionId: "session-0",
      endedAt: "2026-11-26T12:00:00.000Z",
      sets: [1, 2, 3].map((setNumber) => ({ setNumber, weight: COUNT * 10 + setNumber, reps: 5, unit: "lb" })),
    });
    assert.deepEqual(await db.listExerciseHistory([]), {});
  } finally {
    raw.prepare("DELETE FROM workout_sessions WHERE id='open'").run();
  }
});

test("feed-only pull merges cards and feedback without a full sync bundle", async () => {
  {
    delete process.env.EXPO_PUBLIC_E2E_FIXTURES;
    const db = await import("./database");
    await db.initializeDatabase();
    const publishedAt = "2026-12-05T13:46:57.000Z";
    await db.mergeFeedRemoteData({
      cards: [{ id: "card-1", owner_id: "owner-1", payload: FEED_FIXTURE_WIRES[0], created_at: publishedAt, published_at: publishedAt, archived_at: null }],
      feedback: [{
        card_id: "card-1",
        owner_id: "owner-1",
        payload: { feedbackVersion: 1, cardId: "card-1", usefulness: "not_useful", createdAt: publishedAt, updatedAt: publishedAt },
        created_at: publishedAt,
        updated_at: publishedAt,
      }],
    });
    const cards = await db.listFeedCards({ limit: 10, includeDismissed: true });
    assert.deepEqual(cards.items.map((card) => card.id), ["card-1"]);
    assert.deepEqual((await db.listFeedFeedback()).map((feedback) => feedback.cardId), ["card-1"]);
  }
});
