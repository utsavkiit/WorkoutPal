import { stableJson } from "../stableJson";
import type { SQLiteDatabase } from "expo-sqlite";
import {
  TrainingPlan,
  PlanDecision,
  PlanAssignment,
  validatePlan,
} from "../plans/model";
import { PlanRun, proposalErrors } from "../plans/coaching";
import type { WorkoutMoves } from "../training/warmUp";

export const planSchema = `
CREATE TABLE IF NOT EXISTS training_plans (id TEXT PRIMARY KEY, owner_id TEXT, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workout_plan_links (session_id TEXT PRIMARY KEY REFERENCES workout_sessions(id) ON DELETE CASCADE, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workout_moves (session_id TEXT PRIMARY KEY REFERENCES workout_sessions(id) ON DELETE CASCADE, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS coach_plan_runs (id TEXT PRIMARY KEY, owner_id TEXT, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS coach_plan_decisions (id TEXT PRIMARY KEY, owner_id TEXT, payload TEXT NOT NULL);
`;
type DB = Pick<SQLiteDatabase, "runAsync" | "getAllAsync" | "getFirstAsync">;
export async function readPlans(db: DB): Promise<TrainingPlan[]> {
  const rows = await db.getAllAsync<{ payload: string }>(
    "SELECT payload FROM training_plans",
  );
  return rows.map((row) => {
    const value = JSON.parse(row.payload);
    validatePlan(value);
    return value;
  });
}
export async function insertPlan(
  db: DB,
  plan: TrainingPlan,
  owner: string | null = null,
) {
  validatePlan(plan);
  const old = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM training_plans WHERE id=?",
    plan.id,
  );
  if (old && stableJson(JSON.parse(old.payload)) !== stableJson(plan))
    throw new Error(
      "This plan was adopted differently on another device. Both local workouts and the original recommendation are preserved.",
    );
  await db.runAsync(
    "INSERT OR IGNORE INTO training_plans (id,owner_id,payload) VALUES (?,?,?)",
    plan.id,
    owner,
    JSON.stringify(plan),
  );
}
export async function readRuns(db: DB): Promise<PlanRun[]> {
  return (
    await db.getAllAsync<{ payload: string }>(
      "SELECT payload FROM coach_plan_runs",
    )
  )
    .map((r) => JSON.parse(r.payload) as PlanRun)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function insertRun(
  db: DB,
  run: PlanRun,
  owner: string | null = null,
) {
  if (
    !run ||
    run.version !== 1 ||
    !run.id ||
    !["processing", "succeeded", "failed"].includes(run.status) ||
    !run.input?.context
  )
    throw new Error("Invalid coach generation record.");
  if (
    run.status === "succeeded" &&
    proposalErrors(run.proposal, run.input).length
  )
    throw new Error("Invalid plan recommendation.");
  const previous = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM coach_plan_runs WHERE id=?",
    run.id,
  );
  if (previous && JSON.parse(previous.payload).status !== "processing") return;
  await db.runAsync(
    "INSERT INTO coach_plan_runs (id,owner_id,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,owner_id=excluded.owner_id",
    run.id,
    owner,
    JSON.stringify(run),
  );
}
export async function readDecisions(db: DB): Promise<PlanDecision[]> {
  return (
    await db.getAllAsync<{ payload: string }>(
      "SELECT payload FROM coach_plan_decisions",
    )
  ).map((r) => JSON.parse(r.payload));
}
export async function insertDecision(
  db: DB,
  decision: PlanDecision,
  owner: string | null = null,
) {
  if (
    !decision.id ||
    !["accepted", "declined"].includes(decision.status) ||
    !Number.isFinite(Date.parse(decision.decidedAt)) ||
    (decision.status === "accepted"
      ? !decision.planId
      : decision.planId !== null)
  )
    throw new Error("Invalid plan decision.");
  const old = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM coach_plan_decisions WHERE id=?",
    decision.id,
  );
  if (old && JSON.parse(old.payload).status !== decision.status)
    throw new Error(
      "This recommendation already has a different decision on another device.",
    );
  await db.runAsync(
    "INSERT OR IGNORE INTO coach_plan_decisions (id,owner_id,payload) VALUES (?,?,?)",
    decision.id,
    owner,
    JSON.stringify(decision),
  );
}
export async function assignSession(
  db: DB,
  sessionId: string,
  assignment: PlanAssignment,
) {
  await validateAssignment(db, assignment);
  await db.runAsync(
    "INSERT OR IGNORE INTO workout_plan_links (session_id,payload) VALUES (?,?)",
    sessionId,
    JSON.stringify(assignment),
  );
}

async function validateAssignment(db: DB, assignment: PlanAssignment) {
  const plan = (await readPlans(db)).find((p) => p.id === assignment.planId);
  if (
    !plan ||
    !plan.days.some((d) => d.id === assignment.dayId) ||
    plan.timezone !== assignment.timezone ||
    !/^\d{4}-\d{2}-\d{2}$/.test(assignment.weekStart)
  )
    throw new Error("Workout does not belong to a saved plan.");
}

// Associates (or re-associates) a workout with a plan day, overwriting any
// previous link. Used when the user links or corrects an existing workout.
export async function upsertSessionAssignment(
  db: DB,
  sessionId: string,
  assignment: PlanAssignment,
) {
  await validateAssignment(db, assignment);
  await db.runAsync(
    "INSERT INTO workout_plan_links (session_id,payload) VALUES (?,?) ON CONFLICT(session_id) DO UPDATE SET payload=excluded.payload",
    sessionId,
    JSON.stringify(assignment),
  );
}

export async function unassignSession(db: DB, sessionId: string) {
  await db.runAsync("DELETE FROM workout_plan_links WHERE session_id=?", sessionId);
}

/** The warm-up and cool-down of one workout. While it is in progress only ticked
 * moves are stored; finishing it stores the whole list, ticked or not. */
export async function readWorkoutMoves(db: DB, sessionId: string): Promise<WorkoutMoves | null> {
  const row = await db.getFirstAsync<{ payload: string }>("SELECT payload FROM workout_moves WHERE session_id=?", sessionId);
  return row ? JSON.parse(row.payload) : null;
}

export async function writeWorkoutMoves(db: DB, sessionId: string, moves: WorkoutMoves | null) {
  if (moves) await db.runAsync("INSERT INTO workout_moves (session_id,payload) VALUES (?,?) ON CONFLICT(session_id) DO UPDATE SET payload=excluded.payload", sessionId, JSON.stringify(moves));
  else await db.runAsync("DELETE FROM workout_moves WHERE session_id=?", sessionId);
}
