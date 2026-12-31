import { foodSyncSnapshot, mergeFoodSyncRow, FoodSyncEntity, FoodSyncRow } from './foodSync';
import { planSchema, readPlans, insertPlan, readRuns, insertRun, readDecisions, insertDecision, assignSession, upsertSessionAssignment, unassignSession, readWorkoutMoves, writeWorkoutMoves } from './planStore';
import { TrainingPlan, PlanAssignment, SetTarget, selectPlan, weekStart, nextWeek, planProgress, planTargets, dayFromRoutine } from '../plans/model';
import { PlanRun, proposalIsStale } from '../plans/coaching';
import * as SQLite from 'expo-sqlite';
import { SEEDED_EXERCISES } from './exercises';
import { Exercise, ExerciseType, Routine, RoutineExercise, UserPreferences, WeightUnit, WorkoutExercise, WorkoutSession, WorkoutSet } from '../types';
import { canCompleteSet } from '../domain';
import { now } from '../utils';
import { makeId } from './id';
import { CoachingCheckInV1, CoachingProfileV1, validateCoachingCheckIn, validateCoachingProfile } from '../coaching/goals';
import { WeeklyCoachingMetricsV1, calculateWeeklyCoachingMetrics } from '../coaching/metrics';
import { CoachingContextV1, buildCoachingContext } from '../coaching/context';
import { classifyRemoteCoachReviews, StoredCoachReviewV1, validateStoredCoachReview } from '../coaching/reviews';
import { CoachingGenerationRequestV1, validateGenerationRequest } from '../coaching/workflow';
import { CoachReviewFeedbackV1, validateCoachReviewFeedback } from '../coaching/feedback';
import { WeeklyScheduleDecision, weeklyScheduleDecision } from '../coaching/scheduling';
import { CoachRoutineProposalItem, CoachRoutineProposalStatus, sourceRoutineStillMatches, validateStoredCoachRoutineProposal } from '../coaching/proposals';
import { ChatMessageV1, ChatResponseV1, PendingChatTurn } from '../coaching/chat';
import { CoachMemoryV1, MemoryOp, applyMemoryOps } from '../coaching/memory';
import { CoachSessionSummaryV1, ThreadOp, applyThreadOps, validateSessionSummary } from '../coaching/episodes';
import {
  CoachFactEvidenceV1,
  CoachMemoryCandidateV1,
  CoachMemoryEpisodeV1,
  candidateFromMemoryOperation,
  episodeSalience,
  reconcileMemoryCandidates,
} from '../coaching/memoryPipeline';
import {
  feedSchema,
  listFeedCards as listFeedCardsFrom,
  mergeFeedCard,
  markFeedCardSeen as markFeedCardSeenFrom,
  countUnseenFeedCards as countUnseenFeedCardsFrom,
  hasFeedCardsNewerThan as hasFeedCardsNewerThanFrom,
  listFeedFeedback as listFeedFeedbackFrom,
  saveFeedNotUseful as saveFeedNotUsefulFrom,
  undoFeedNotUseful as undoFeedNotUsefulFrom,
  FeedListItem,
  FeedCardFeedbackV1,
  RemoteFeedCardRow,
} from './feedStore';
import { FEED_FIXTURE_WIRES } from '../feed/fixtures';
import {
  foodSchema,
  upgradeFoodSchema,
  setEntryConfidence,
  seedUsdaFoods,
  searchFoods as searchFoodsIn,
  listRecentFoods as listRecentFoodsIn,
  getFood as getFoodIn,
  insertCustomFood,
  archiveCustomFood,
  logFood as logFoodIn,
  listEntries as listFoodEntriesIn,
  softDeleteEntry,
  restoreEntry,
  attachFoodOwner,
  saveBrandedFood,
  FoodSearchOptions,
} from './foodStore';
import { ExerciseSession } from '../training/recommendation';
import { MoveSection, RecommendedMoves, WorkoutMoves, markMove, recommendMoves, withTicks } from '../training/warmUp';
import { UserGoalRow, attachGoalOwner, goalSchema, goalsForDay, mergeUserGoal, saveGoals } from './goalStore';
import { MobilitySessionRow, RemoteMobilityPlan, attachMobilityOwner, clearMobilityRun, insertMobilitySession, mergeMobilityPlan, mergeMobilitySession, mobilitySchema, readMobilityPlans, readMobilityRun, readMobilitySessions, softDeleteMobilitySession, writeMobilityRun } from './mobilityStore';
import { MobilityProgress, MobilitySession, PlannedMove, mobilityProgress } from '../mobility/model';
import { MobilityRun, sessionFromRun, startRun } from '../mobility/run';
import { NutritionGoals, NutritionGoalsInput } from '../nutrition/goals';
import { RegimenChange, UserRegimenRow, attachRegimenOwner, listRegimenVersions, mergeRegimenRow, regimenSchema, saveRegimenChange } from './regimenStore';
import { RegimenVersion } from '../regimen/regimen';
import { BrandedFood } from '../nutrition/brandedFoods';
import { Confidence, CustomFoodInput, Food, FoodLogEntry, Meal, UsdaFoodRow } from '../nutrition/food';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let initializePromise: Promise<void> | null = null;
let proposalSyncTransactionTail: Promise<void> = Promise.resolve();

async function serializeProposalSyncTransaction<T>(work: () => Promise<T>): Promise<T> {
  const previous = proposalSyncTransactionTail;
  let release!: () => void;
  proposalSyncTransactionTail = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try { return await work(); } finally { release(); }
}

const database = () => {
  dbPromise ??= SQLite.openDatabaseAsync('workoutpal.db');
  return dbPromise;
};

const schema = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY, owner_id TEXT, name TEXT NOT NULL, muscle_group TEXT NOT NULL,
  equipment TEXT NOT NULL, type TEXT NOT NULL, is_custom INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS routines (
  id TEXT PRIMARY KEY, owner_id TEXT, name TEXT NOT NULL, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS routine_exercises (
  id TEXT PRIMARY KEY, routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), sort_order INTEGER NOT NULL,
  set_count INTEGER NOT NULL DEFAULT 3, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workout_sessions (
  id TEXT PRIMARY KEY, owner_id TEXT, routine_id TEXT, name TEXT NOT NULL, status TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, updated_at TEXT NOT NULL, synced_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_workout ON workout_sessions(status) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS workout_exercises (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL, exercise_name TEXT NOT NULL, exercise_type TEXT NOT NULL,
  sort_order INTEGER NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workout_sets (
  id TEXT PRIMARY KEY, workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
  set_number INTEGER NOT NULL, weight REAL, reps INTEGER, unit TEXT NOT NULL,
  completed_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS preferences (
  id TEXT PRIMARY KEY CHECK(id = 'local'), unit TEXT NOT NULL, rest_seconds INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY, entity TEXT NOT NULL, entity_id TEXT NOT NULL, operation TEXT NOT NULL,
  payload TEXT NOT NULL, created_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT
);
CREATE TABLE IF NOT EXISTS coaching_profiles (
  revision_id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
  owner_id TEXT, payload TEXT NOT NULL, effective_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(profile_id, revision)
);
CREATE TABLE IF NOT EXISTS coaching_check_ins (
  id TEXT PRIMARY KEY, owner_id TEXT, profile_id TEXT NOT NULL, profile_revision INTEGER NOT NULL,
  payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY(profile_id, profile_revision) REFERENCES coaching_profiles(profile_id, revision)
);
CREATE TABLE IF NOT EXISTS coach_reviews (
  id TEXT PRIMARY KEY, owner_id TEXT, generation_key TEXT NOT NULL UNIQUE, payload TEXT NOT NULL,
  profile_id TEXT NOT NULL, profile_revision INTEGER NOT NULL, context_version INTEGER NOT NULL,
  period_start TEXT NOT NULL, period_end TEXT NOT NULL, latest_workout_id TEXT,
  published_at TEXT NOT NULL, archived_at TEXT,
  FOREIGN KEY(profile_id, profile_revision) REFERENCES coaching_profiles(profile_id, revision)
);
CREATE TABLE IF NOT EXISTS coaching_generation_requests (
  id TEXT PRIMARY KEY, owner_id TEXT, generation_key TEXT NOT NULL UNIQUE, context TEXT NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_error TEXT,
  review_id TEXT, requested_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS coach_review_feedback (
  id TEXT PRIMARY KEY, owner_id TEXT, review_id TEXT NOT NULL UNIQUE, profile_id TEXT NOT NULL,
  profile_revision INTEGER NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY(review_id) REFERENCES coach_reviews(id) ON DELETE CASCADE,
  FOREIGN KEY(profile_id, profile_revision) REFERENCES coaching_profiles(profile_id, revision)
);
CREATE TABLE IF NOT EXISTS coach_routine_proposals (
  id TEXT PRIMARY KEY, owner_id TEXT, review_id TEXT NOT NULL UNIQUE REFERENCES coach_reviews(id) ON DELETE CASCADE,
  generation_key TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','accepted','dismissed')),
  applied_routine_id TEXT, decided_at TEXT, published_at TEXT NOT NULL,
  CHECK((status = 'accepted' AND applied_routine_id IS NOT NULL AND decided_at IS NOT NULL)
    OR (status = 'dismissed' AND applied_routine_id IS NULL AND decided_at IS NOT NULL)
    OR (status = 'pending' AND applied_routine_id IS NULL AND decided_at IS NULL))
);
CREATE TABLE IF NOT EXISTS coach_review_notifications (
  review_id TEXT PRIMARY KEY, delivered_at TEXT NOT NULL,
  FOREIGN KEY(review_id) REFERENCES coach_reviews(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS coach_memories (
  id TEXT PRIMARY KEY, owner_id TEXT, payload TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS coach_memory_episodes (
  id TEXT PRIMARY KEY, owner_id TEXT, session_id TEXT NOT NULL REFERENCES coach_chat_sessions(id) ON DELETE CASCADE,
  payload TEXT NOT NULL, salience INTEGER NOT NULL CHECK(salience BETWEEN 1 AND 5),
  created_at TEXT NOT NULL, consolidated_at TEXT, archived_at TEXT
);
CREATE TABLE IF NOT EXISTS coach_memory_candidates (
  id TEXT PRIMARY KEY, owner_id TEXT, payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','promoted','rejected','conflict')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS coach_fact_evidence (
  fact_id TEXT NOT NULL REFERENCES coach_memories(id) ON DELETE CASCADE,
  episode_id TEXT NOT NULL REFERENCES coach_memory_episodes(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES coach_memory_candidates(id) ON DELETE CASCADE,
  owner_id TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY(fact_id,episode_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS coach_session_summaries (
  id TEXT PRIMARY KEY, owner_id TEXT, payload TEXT NOT NULL, ended_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS coach_chat_sessions (
  id TEXT PRIMARY KEY, owner_id TEXT, started_at TEXT NOT NULL, ended_at TEXT,
  consolidated_at TEXT, consolidation_attempts INTEGER NOT NULL DEFAULT 0,
  consolidation_error TEXT, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS coach_chat_messages (
  id TEXT PRIMARY KEY, owner_id TEXT, session_id TEXT NOT NULL REFERENCES coach_chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL, origin TEXT NOT NULL, trigger TEXT, text TEXT NOT NULL, trace_id TEXT,
  memory_op_ids TEXT NOT NULL DEFAULT '[]', reply_id TEXT, send_status TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS history_date ON workout_sessions(ended_at DESC);
CREATE INDEX IF NOT EXISTS sets_exercise ON workout_sets(workout_exercise_id, set_number);
CREATE INDEX IF NOT EXISTS coaching_profile_latest ON coaching_profiles(profile_id, revision DESC);
CREATE INDEX IF NOT EXISTS coaching_check_ins_date ON coaching_check_ins(created_at DESC);
CREATE INDEX IF NOT EXISTS coach_reviews_period ON coach_reviews(period_end DESC, published_at DESC);
CREATE INDEX IF NOT EXISTS coaching_requests_status ON coaching_generation_requests(status, requested_at DESC);
CREATE INDEX IF NOT EXISTS coach_feedback_date ON coach_review_feedback(updated_at DESC);
CREATE INDEX IF NOT EXISTS coach_proposals_status ON coach_routine_proposals(status, published_at DESC);
CREATE INDEX IF NOT EXISTS coach_memories_status ON coach_memories(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS coach_memory_episodes_retrieval ON coach_memory_episodes(archived_at, created_at DESC, salience DESC);
CREATE INDEX IF NOT EXISTS coach_memory_candidates_status ON coach_memory_candidates(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS coach_summaries_ended ON coach_session_summaries(ended_at DESC);
CREATE INDEX IF NOT EXISTS coach_chat_messages_page ON coach_chat_messages(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS coach_chat_messages_session ON coach_chat_messages(session_id, created_at);
`;

async function initializeDatabaseOnce() {
  const db = await database();
  await db.execAsync(schema + planSchema + feedSchema + foodSchema + goalSchema + mobilitySchema + regimenSchema);
  await upgradeFoodSchema(db);
  const pref = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM preferences');
  if (!pref?.count) await db.runAsync('INSERT INTO preferences VALUES (?, ?, ?, ?)', 'local', 'lb', 90, now());
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const exercise of SEEDED_EXERCISES) {
      await db.runAsync(
        'INSERT OR IGNORE INTO exercises VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        exercise.id, null, exercise.name, exercise.muscleGroup, exercise.equipment, exercise.type, 0, 0, exercise.updatedAt,
      );
    }
  }));
  if (process.env.EXPO_PUBLIC_E2E_FIXTURES === '1') { await seedE2ECoachRoutineProposal(db); await seedE2EWeeklyPlan(db); await seedE2EFeedCards(db); }
}

async function seedE2EFeedCards(db: SQLite.SQLiteDatabase) {
  const base = '2026-12-04T12:00:00.000Z';
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const [index, wire] of FEED_FIXTURE_WIRES.entries()) {
      await mergeFeedCard(db, {
        id: `fe000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        owner_id: null,
        payload: wire,
        created_at: base,
        published_at: new Date(new Date(base).getTime() - index * 60_000).toISOString(),
        archived_at: null,
      });
    }
  }));
}

async function seedE2ECoachRoutineProposal(db: SQLite.SQLiteDatabase) {
  const timestamp = '2026-11-24T12:00:00.000Z';
  const profileId = '91000000-0000-4000-8000-000000000001';
  const reviewId = '91000000-0000-4000-8000-000000000002';
  const proposalId = '91000000-0000-4000-8000-000000000003';
  const generationKey = 'coach-e2e-routine-adoption';
  const profile: CoachingProfileV1 = {
    schemaVersion: 1, id: profileId, revision: 1, effectiveAt: timestamp, updatedAt: timestamp,
    goals: [{ id: '91000000-0000-4000-8000-000000000004', status: 'active', priority: 1, focus: { type: 'general_strength' }, motivation: null, targetDate: null }],
    constraints: { availableDaysPerWeek: 3, sessionMinutes: 45, equipment: ['barbell'], considerations: null },
    preferences: { preferredExerciseIds: [], avoidedExerciseIds: [] },
    consent: { coachingEnabled: true, shareWorkoutHistory: true, includeCheckIns: false, consentedAt: timestamp, revokedAt: null },
    weeklyReview: { enabled: false, dayOfWeek: 1, timezone: 'America/New_York', notificationEnabled: false },
  };
  const review = {
    storageVersion: 1, id: reviewId, revision: 1, profileId, profileRevision: 1, contextVersion: 1, generationKey, publishedAt: timestamp,
    review: {
      contractVersion: 1, generationKey, kind: 'continuity_check_in', authoredBy: 'WorkoutPal E2E', generatedAt: timestamp,
      periodStart: '2026-11-17', periodEnd: '2026-11-23', latestWorkoutId: null, headline: 'A full-body routine is ready.', journeyHighlight: null,
      observations: [{ category: 'uncertainty', text: 'This fixture validates routine adoption without relying on cloud data.', evidenceWorkoutIds: [] }],
      confidence: 'medium', limitations: ['E2E fixture only.'], nextStep: { title: 'Try the recommended routine', rationale: 'Validate the complete local-first adoption flow.' },
      contextUsed: [{ source: 'workoutpal', label: 'WorkoutPal E2E data', status: 'used', startDate: '2026-11-17', endDate: '2026-11-23' }],
    },
  };
  const proposal = {
    storageVersion: 1, id: proposalId, reviewId, generationKey, publishedAt: timestamp, sourceRoutine: null,
    proposal: {
      proposalVersion: 1, name: 'Coach Full Body', summary: 'A compact full-body session for reliable gym testing.',
      exercises: [
        { exerciseId: '00000000-0000-4000-8000-000000000001', setCount: 3, rationale: 'Use a stable compound press.' },
        { exerciseId: '00000000-0000-4000-8000-000000000028', setCount: 3, rationale: 'Balance the press with a pull.' },
      ],
      removed: [], limitations: ['Adjust loads to your current readiness.'],
    },
  };
  const profileValidation = validateCoachingProfile(profile);
  const reviewValidation = validateStoredCoachReview(review);
  const proposalValidation = validateStoredCoachRoutineProposal(proposal);
  if (!profileValidation.ok || !reviewValidation.ok || !proposalValidation.ok) throw new Error('Invalid WorkoutPal E2E coaching fixture.');
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO coaching_profiles (revision_id,profile_id,revision,owner_id,payload,effective_at,updated_at) VALUES (?,?,1,NULL,?,?,?)', `${profileId}:1`, profileId, JSON.stringify(profileValidation.value), timestamp, timestamp);
    await db.runAsync('INSERT OR IGNORE INTO coach_reviews (id,owner_id,generation_key,payload,profile_id,profile_revision,context_version,period_start,period_end,latest_workout_id,published_at,archived_at) VALUES (?,NULL,?,?,?,1,1,?,?,NULL,?,NULL)', reviewId, generationKey, JSON.stringify(reviewValidation.value), profileId, '2026-11-17', '2026-11-23', timestamp);
    await db.runAsync("INSERT OR IGNORE INTO coach_routine_proposals (id,owner_id,review_id,generation_key,payload,status,applied_routine_id,decided_at,published_at) VALUES (?,NULL,?,?,?,'pending',NULL,NULL,?)", proposalId, reviewId, generationKey, JSON.stringify(proposalValidation.value), timestamp);
  }));
}

export function initializeDatabase() {
  initializePromise ??= initializeDatabaseOnce();
  return initializePromise;
}

type ExerciseRow = { id: string; owner_id: string | null; name: string; muscle_group: string; equipment: string; type: ExerciseType; is_custom: number; archived: number; updated_at: string };
const exerciseFromRow = (r: ExerciseRow): Exercise => ({ id: r.id, ownerId: r.owner_id, name: r.name, muscleGroup: r.muscle_group, equipment: r.equipment, type: r.type, isCustom: !!r.is_custom, archived: !!r.archived, updatedAt: r.updated_at });

export async function listExercises(search = '', muscle = 'All') {
  const db = await database();
  const rows = await db.getAllAsync<ExerciseRow>(
    `SELECT * FROM exercises WHERE archived = 0 AND name LIKE ? AND (? = 'All' OR muscle_group = ?) ORDER BY name`,
    `%${search}%`, muscle, muscle,
  );
  return rows.map(exerciseFromRow);
}

export async function createCustomExercise(input: { name: string; muscleGroup: string; equipment: string; type: ExerciseType }) {
  const db = await database(); const id = makeId(); const updatedAt = now();
  await db.runAsync('INSERT INTO exercises VALUES (?,NULL,?,?,?,?,1,0,?)', id, input.name.trim(), input.muscleGroup, input.equipment, input.type, updatedAt);
  await enqueue('exercise', id, 'upsert', { id, ...input, updated_at: updatedAt });
  return id;
}

type RoutineRow = { id: string; owner_id: string | null; name: string; created_at: string; updated_at: string; archived: number };
type RoutineExerciseRow = { id: string; routine_id: string; exercise_id: string; sort_order: number; set_count: number } & ExerciseRow;
export async function listRoutines(): Promise<Routine[]> {
  const db = await database();
  const routines = await db.getAllAsync<RoutineRow>('SELECT * FROM routines WHERE archived = 0 ORDER BY updated_at DESC');
  return Promise.all(routines.map(async (r) => {
    const items = await db.getAllAsync<RoutineExerciseRow>(`SELECT re.*, e.owner_id, e.name, e.muscle_group, e.equipment, e.type, e.is_custom, e.archived, e.updated_at FROM routine_exercises re JOIN exercises e ON e.id = re.exercise_id WHERE re.routine_id = ? ORDER BY re.sort_order`, r.id);
    return { id: r.id, ownerId: r.owner_id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at, archived: !!r.archived, exercises: items.map((i) => ({ id: i.id, routineId: i.routine_id, exerciseId: i.exercise_id, sortOrder: i.sort_order, setCount: i.set_count, exercise: exerciseFromRow({ ...i, id: i.exercise_id }) })) };
  }));
}

export async function getRoutine(id: string) { return (await listRoutines()).find((r) => r.id === id) ?? null; }

export async function saveRoutine(input: { id?: string; name: string; exercises: { exerciseId: string; setCount: number }[] }) {
  const db = await database(); const id = input.id ?? makeId(); const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync('SELECT id FROM routines WHERE id = ?', id);
    if (existing) await db.runAsync('UPDATE routines SET name=?, updated_at=?, archived=0 WHERE id=?', input.name.trim(), timestamp, id);
    else await db.runAsync('INSERT INTO routines VALUES (?,NULL,?,?,?,0)', id, input.name.trim(), timestamp, timestamp);
    await db.runAsync('DELETE FROM routine_exercises WHERE routine_id=?', id);
    for (const [index, item] of input.exercises.entries()) await db.runAsync('INSERT INTO routine_exercises VALUES (?,?,?,?,?,?)', makeId(), id, item.exerciseId, index, item.setCount, timestamp);
  }));
  await enqueueRoutine(id);
  return id;
}

export async function duplicateRoutine(id: string) {
  const routine = await getRoutine(id); if (!routine) return;
  return saveRoutine({ name: `${routine.name} Copy`, exercises: routine.exercises.map((e) => ({ exerciseId: e.exerciseId, setCount: e.setCount })) });
}

export async function archiveRoutine(id: string) {
  const db = await database(); const timestamp = now();
  await db.runAsync('UPDATE routines SET archived=1, updated_at=? WHERE id=?', timestamp, id);
  await enqueue('routine', id, 'delete', { id, updated_at: timestamp });
}

export async function getPreferences(): Promise<UserPreferences> {
  const db = await database();
  const row = await db.getFirstAsync<{ unit: WeightUnit; rest_seconds: number; updated_at: string }>('SELECT * FROM preferences WHERE id=?', 'local');
  return { unit: row?.unit ?? 'lb', restSeconds: row?.rest_seconds ?? 90, updatedAt: row?.updated_at ?? now() };
}

export async function savePreferences(input: Pick<UserPreferences, 'unit' | 'restSeconds'>) {
  const db = await database(); const updatedAt = now();
  await db.runAsync('UPDATE preferences SET unit=?,rest_seconds=?,updated_at=? WHERE id=?', input.unit, input.restSeconds, updatedAt, 'local');
  await enqueue('preference', 'local', 'upsert', { unit: input.unit, rest_seconds: input.restSeconds, updated_at: updatedAt });
}

export async function createWorkout(routineId: string | null) {
  const db = await database();
  const active = await db.getFirstAsync<{ id: string }>("SELECT id FROM workout_sessions WHERE status='active'");
  if (active) return active.id;
  const routine = routineId ? await getRoutine(routineId) : null;
  const id = makeId(); const timestamp = now(); const prefs = await getPreferences();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO workout_sessions VALUES (?,NULL,?,?,?, ?,NULL,?,NULL)', id, routineId, routine?.name ?? 'Quick Workout', 'active', timestamp, timestamp);
    for (const [exerciseIndex, item] of (routine?.exercises ?? []).entries()) {
      const workoutExerciseId = makeId(); const exercise = item.exercise!;
      await db.runAsync('INSERT INTO workout_exercises VALUES (?,?,?,?,?,?,?)', workoutExerciseId, id, exercise.id, exercise.name, exercise.type, exerciseIndex, timestamp);
      for (let setIndex = 0; setIndex < item.setCount; setIndex++) await db.runAsync('INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, unit, completed_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', makeId(), workoutExerciseId, setIndex + 1, null, null, prefs.unit, null, timestamp);
    }
  }));
  return id;
}

type SessionRow = { id: string; owner_id: string | null; routine_id: string | null; name: string; status: 'active'|'completed'; started_at: string; ended_at: string | null; updated_at: string };
type WorkoutExerciseRow = { id: string; session_id: string; exercise_id: string; exercise_name: string; exercise_type: ExerciseType; sort_order: number };
type SetRow = { id: string; workout_exercise_id: string; set_number: number; weight: number | null; reps: number | null; unit: WeightUnit; completed_at: string | null; updated_at: string };

type PreviousSetRow = { exercise_id: string; set_number: number; weight: number | null; reps: number | null; unit: WeightUnit; session_id: string; ended_at: string | null };

// Hydration used to issue one query per exercise, one per set, one per set's
// "previous" lookup, and one per session link. A returning user with 146
// sessions and 2,330 sets therefore ran ~3,250 sequential statements per
// `listHistory()` call, and Home calls it several times. Batch the reads into a
// handful of queries while preserving order and the previous-set values.
const HYDRATE_CHUNK = 400;
function chunk<T>(values: T[]): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += HYDRATE_CHUNK) chunks.push(values.slice(index, index + HYDRATE_CHUNK));
  return chunks;
}

async function hydrateSessions(rows: SessionRow[]): Promise<WorkoutSession[]> {
  if (!rows.length) return [];
  const db = await database();
  const exercisesBySession = new Map<string, WorkoutExerciseRow[]>();
  const setsByExercise = new Map<string, SetRow[]>();
  const linkBySession = new Map<string, string>();
  const movesBySession = new Map<string, string>();

  for (const ids of chunk(rows.map((row) => row.id))) {
    const placeholders = ids.map(() => '?').join(',');
    for (const exercise of await db.getAllAsync<WorkoutExerciseRow>(`SELECT * FROM workout_exercises WHERE session_id IN (${placeholders}) ORDER BY session_id, sort_order`, ...ids)) {
      const list = exercisesBySession.get(exercise.session_id) ?? [];
      list.push(exercise);
      exercisesBySession.set(exercise.session_id, list);
    }
    for (const link of await db.getAllAsync<{ session_id: string; payload: string }>(`SELECT session_id,payload FROM workout_plan_links WHERE session_id IN (${placeholders})`, ...ids)) {
      linkBySession.set(link.session_id, link.payload);
    }
    for (const moves of await db.getAllAsync<{ session_id: string; payload: string }>(`SELECT session_id,payload FROM workout_moves WHERE session_id IN (${placeholders})`, ...ids)) {
      movesBySession.set(moves.session_id, moves.payload);
    }
  }

  const exerciseIds = [...exercisesBySession.values()].flat().map((exercise) => exercise.id);
  for (const ids of chunk(exerciseIds)) {
    const placeholders = ids.map(() => '?').join(',');
    for (const set of await db.getAllAsync<SetRow>(`SELECT * FROM workout_sets WHERE workout_exercise_id IN (${placeholders}) ORDER BY workout_exercise_id, set_number`, ...ids)) {
      const list = setsByExercise.get(set.workout_exercise_id) ?? [];
      list.push(set);
      setsByExercise.set(set.workout_exercise_id, list);
    }
  }

  // One query builds the previous-set lookup for every exercise/set pair. This
  // preserves the original per-set query semantics exactly: the newest
  // completed set for that exercise and set number, regardless of which session
  // is being hydrated.
  const previousByKey = new Map<string, PreviousSetRow>();
  for (const previous of await db.getAllAsync<PreviousSetRow>(`
    SELECT we.exercise_id, ws.set_number, ws.weight, ws.reps, ws.unit, sess.id AS session_id, sess.ended_at
    FROM workout_sets ws
    JOIN workout_exercises we ON we.id=ws.workout_exercise_id
    JOIN workout_sessions sess ON sess.id=we.session_id
    WHERE ws.completed_at IS NOT NULL AND sess.status='completed' AND sess.ended_at IS NOT NULL
    ORDER BY sess.ended_at DESC, sess.id DESC
  `)) {
    const key = `${previous.exercise_id}:${previous.set_number}`;
    if (!previousByKey.has(key)) previousByKey.set(key, previous);
  }
  const previousFor = (exerciseId: string, setNumber: number) => {
    const match = previousByKey.get(`${exerciseId}:${setNumber}`);
    return match ? { weight: match.weight, reps: match.reps, unit: match.unit } : null;
  };

  return rows.map((row) => {
    const hydrated: WorkoutExercise[] = (exercisesBySession.get(row.id) ?? []).map((exercise) => ({
      id: exercise.id,
      sessionId: exercise.session_id,
      exerciseId: exercise.exercise_id,
      exerciseName: exercise.exercise_name,
      exerciseType: exercise.exercise_type,
      sortOrder: exercise.sort_order,
      sets: (setsByExercise.get(exercise.id) ?? []).map((set) => ({
        id: set.id,
        workoutExerciseId: set.workout_exercise_id,
        setNumber: set.set_number,
        weight: set.weight,
        reps: set.reps,
        unit: set.unit,
        completedAt: set.completed_at,
        updatedAt: set.updated_at,
        previous: previousFor(exercise.exercise_id, set.set_number),
      })),
    }));
    const payload = linkBySession.get(row.id); const moves = movesBySession.get(row.id);
    return { planAssignment: payload ? JSON.parse(payload) : null, moves: moves ? JSON.parse(moves) : null, id: row.id, ownerId: row.owner_id, routineId: row.routine_id, name: row.name, status: row.status, startedAt: row.started_at, endedAt: row.ended_at, updatedAt: row.updated_at, exercises: hydrated };
  });
}

async function hydrateSession(row: SessionRow): Promise<WorkoutSession> {
  return (await hydrateSessions([row]))[0];
}

export async function getActiveWorkout() {
  const db = await database(); const row = await db.getFirstAsync<SessionRow>("SELECT * FROM workout_sessions WHERE status='active'");
  return row ? hydrateSession(row) : null;
}
export async function getWorkout(id: string) { const db = await database(); const row = await db.getFirstAsync<SessionRow>('SELECT * FROM workout_sessions WHERE id=?', id); return row ? hydrateSession(row) : null; }
export async function listHistory() { const db = await database(); const rows = await db.getAllAsync<SessionRow>("SELECT * FROM workout_sessions WHERE status='completed' ORDER BY ended_at DESC"); return hydrateSessions(rows); }
// Home only previews a few workouts; hydrate just those rows instead of the
// entire history.
export async function listRecentHistory(limit = 3) { const db = await database(); const rows = await db.getAllAsync<SessionRow>("SELECT * FROM workout_sessions WHERE status='completed' ORDER BY ended_at DESC LIMIT ?", Math.max(1, limit)); return hydrateSessions(rows); }

/** Completed sets per exercise from finished workouts, newest workout first: the
 * source of recommended reps and weights and of each exercise's progress chart. */
export async function listExerciseHistory(exerciseIds: string[]): Promise<Record<string, ExerciseSession[]>> {
  const history: Record<string, ExerciseSession[]> = {};
  const ids = [...new Set(exerciseIds)];
  if (!ids.length) return history;
  const db = await database();
  for (const batch of chunk(ids)) {
    const rows = await db.getAllAsync<{ exercise_id: string; session_id: string; ended_at: string; set_number: number; weight: number | null; reps: number; unit: WeightUnit }>(`
      SELECT we.exercise_id, sess.id AS session_id, sess.ended_at, ws.set_number, ws.weight, ws.reps, ws.unit
      FROM workout_sets ws
      JOIN workout_exercises we ON we.id=ws.workout_exercise_id
      JOIN workout_sessions sess ON sess.id=we.session_id
      WHERE we.exercise_id IN (${batch.map(() => '?').join(',')})
        AND ws.completed_at IS NOT NULL AND ws.reps IS NOT NULL AND sess.status='completed' AND sess.ended_at IS NOT NULL
      ORDER BY sess.ended_at DESC, sess.id DESC, we.sort_order, ws.set_number
    `, ...batch);
    for (const row of rows) {
      const sessions = (history[row.exercise_id] ??= []);
      if (sessions[sessions.length - 1]?.sessionId !== row.session_id) sessions.push({ sessionId: row.session_id, endedAt: row.ended_at, sets: [] });
      sessions[sessions.length - 1].sets.push({ setNumber: row.set_number, weight: row.weight, reps: row.reps, unit: row.unit });
    }
  }
  return history;
}

export async function addExerciseToWorkout(sessionId: string, exerciseId: string) {
  const db = await database(); const exerciseRow = await db.getFirstAsync<ExerciseRow>('SELECT * FROM exercises WHERE id=?', exerciseId); if (!exerciseRow) return;
  const order = await db.getFirstAsync<{ value: number }>('SELECT COALESCE(MAX(sort_order),-1)+1 AS value FROM workout_exercises WHERE session_id=?', sessionId);
  const prefs = await getPreferences(); const id = makeId(); const timestamp = now(); const exercise = exerciseFromRow(exerciseRow);
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO workout_exercises VALUES (?,?,?,?,?,?,?)', id, sessionId, exercise.id, exercise.name, exercise.type, order?.value ?? 0, timestamp);
    for (let i=1; i<=3; i++) await db.runAsync('INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, unit, completed_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', makeId(), id, i, null, null, prefs.unit, null, timestamp);
    await db.runAsync('UPDATE workout_sessions SET updated_at=? WHERE id=?', timestamp, sessionId);
  }));
}

export async function removeWorkoutExercise(id: string) { const db = await database(); await db.runAsync('DELETE FROM workout_exercises WHERE id=?', id); }
export async function moveWorkoutExercise(id: string, direction: -1 | 1) {
  const db = await database(); const item = await db.getFirstAsync<WorkoutExerciseRow>('SELECT * FROM workout_exercises WHERE id=?', id); if (!item) return;
  const swap = await db.getFirstAsync<WorkoutExerciseRow>('SELECT * FROM workout_exercises WHERE session_id=? AND sort_order=?', item.session_id, item.sort_order + direction); if (!swap) return;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { await db.runAsync('UPDATE workout_exercises SET sort_order=-1 WHERE id=?', id); await db.runAsync('UPDATE workout_exercises SET sort_order=? WHERE id=?', item.sort_order, swap.id); await db.runAsync('UPDATE workout_exercises SET sort_order=? WHERE id=?', swap.sort_order, id); }));
}

export async function addSet(workoutExerciseId: string) {
  const db = await database(); const value = await db.getFirstAsync<{ value: number }>('SELECT COALESCE(MAX(set_number),0)+1 AS value FROM workout_sets WHERE workout_exercise_id=?', workoutExerciseId); const prefs = await getPreferences();
  await db.runAsync('INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, unit, completed_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', makeId(), workoutExerciseId, value?.value ?? 1, null, null, prefs.unit, null, now());
}
export async function removeSet(id: string) { const db = await database(); await db.runAsync('DELETE FROM workout_sets WHERE id=? AND completed_at IS NULL', id); }
export async function updateSet(id: string, field: 'weight'|'reps', value: number | null) { const db = await database(); await db.runAsync(`UPDATE workout_sets SET ${field}=?, updated_at=? WHERE id=? AND completed_at IS NULL`, value, now(), id); }
export async function toggleSet(id: string) {
  const db = await database(); const set = await db.getFirstAsync<SetRow>('SELECT * FROM workout_sets WHERE id=?', id); if (!set) return false;
  const completedAt = set.completed_at ? null : now();
  await db.runAsync('UPDATE workout_sets SET completed_at=?,updated_at=? WHERE id=?', completedAt, now(), id);
  return !!completedAt;
}

export type SetCompletionChange =
  | { completed: true; weight: number | null; reps: number }
  | { completed: false };

export async function setSetCompletion(id: string, change: SetCompletionChange) {
  const db = await database();
  const timestamp = now();
  const result = change.completed
    ? await db.runAsync(
        'UPDATE workout_sets SET weight=?,reps=?,completed_at=?,updated_at=? WHERE id=?',
        change.weight,
        change.reps,
        timestamp,
        timestamp,
        id,
      )
    : await db.runAsync(
        'UPDATE workout_sets SET completed_at=NULL,updated_at=? WHERE id=?',
        timestamp,
        id,
      );
  if (result.changes !== 1) throw new Error('Set no longer exists.');
}

export async function finishWorkout(id: string) {
  const db = await database(); const count = await db.getFirstAsync<{ count: number }>(`SELECT COUNT(*) AS count FROM workout_sets ws JOIN workout_exercises we ON we.id=ws.workout_exercise_id WHERE we.session_id=? AND ws.completed_at IS NOT NULL`, id);
  if (!count?.count) throw new Error('Complete at least one set before finishing.');
  const timestamp = now();
  // Never a reason not to finish: without a recommendation, the ticks already stored are kept.
  const moves = await getWorkoutMoves(id).catch((error: unknown) => { console.warn('[workout] warm-up list not saved:', error); return null; });
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { if (moves) await writeWorkoutMoves(db, id, { warmUp: moves.warmUp, coolDown: moves.coolDown }); await db.runAsync(`DELETE FROM workout_sets WHERE completed_at IS NULL AND workout_exercise_id IN (SELECT id FROM workout_exercises WHERE session_id=?)`, id); await db.runAsync("UPDATE workout_sessions SET status='completed',ended_at=?,updated_at=? WHERE id=?", timestamp, timestamp, id); await enqueueWorkout(id); }));
}
export async function discardWorkout(id: string) { const db = await database(); await db.runAsync("DELETE FROM workout_sessions WHERE id=? AND status='active'", id); }

// Corrects a completed workout's name, date, and completed sets in one atomic transaction,
// then re-enqueues a single full snapshot so the correction survives push/pull and remote merge.
export async function saveHistoryEdits(id: string, input: { name: string; startedAt: string; endedAt: string; sets: { id: string; weight: number | null; reps: number }[] }) {
  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('Name is required.');
  if (new Date(input.endedAt).getTime() < new Date(input.startedAt).getTime()) throw new Error('End date cannot be before start date.');
  const db = await database();
  const rows = await db.getAllAsync<{ id: string; exercise_type: ExerciseType }>(
    `SELECT ws.id, we.exercise_type FROM workout_sets ws JOIN workout_exercises we ON we.id = ws.workout_exercise_id WHERE we.session_id = ? AND ws.completed_at IS NOT NULL`, id,
  );
  const typeById = new Map(rows.map((r) => [r.id, r.exercise_type]));
  for (const set of input.sets) {
    const type = typeById.get(set.id);
    if (!type) throw new Error('Set not found.');
    if (!canCompleteSet(type, set.weight, set.reps)) throw new Error(type === 'weighted' ? 'Enter weight and reps for every set.' : 'Enter reps for every set.');
  }
  const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE workout_sessions SET name=?, started_at=?, ended_at=?, updated_at=? WHERE id=?', trimmedName, input.startedAt, input.endedAt, timestamp, id);
    for (const set of input.sets) await db.runAsync('UPDATE workout_sets SET weight=?, reps=?, updated_at=? WHERE id=?', set.weight, set.reps, timestamp, set.id);
  }));
  await enqueueWorkout(id);
}

// Permanently removes a completed workout. Local cascade (FK ON DELETE CASCADE) drops its
// exercises/sets; the outbox 'delete' entry tells the remote side to do the same.
export async function deleteWorkout(id: string) {
  const db = await database();
  const timestamp = now();
  await db.runAsync('DELETE FROM workout_sessions WHERE id=?', id);
  await enqueue('workout', id, 'delete', { id, updated_at: timestamp });
}

// Removes one exercise (and its sets) from a completed workout's history. Refuses to remove
// the workout's only exercise — use deleteWorkout for that. Enqueues an explicit remote delete
// for the exercise (upsert alone can't remove a row) plus a refreshed session snapshot.
export async function deleteHistoryExercise(workoutExerciseId: string) {
  const db = await database();
  const row = await db.getFirstAsync<{ session_id: string }>('SELECT session_id FROM workout_exercises WHERE id=?', workoutExerciseId);
  if (!row) return;
  const count = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM workout_exercises WHERE session_id=?', row.session_id);
  if ((count?.count ?? 0) <= 1) throw new Error('Delete the whole workout instead of its only exercise.');
  const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM workout_exercises WHERE id=?', workoutExerciseId);
    await db.runAsync('UPDATE workout_sessions SET updated_at=? WHERE id=?', timestamp, row.session_id);
  }));
  await enqueue('workout_exercise', workoutExerciseId, 'delete', { id: workoutExerciseId, session_id: row.session_id, updated_at: timestamp });
  await enqueueWorkout(row.session_id);
}

// Removes one completed set from history. Refuses to remove an exercise's only completed set —
// use deleteHistoryExercise for that.
export async function deleteHistorySet(setId: string) {
  const db = await database();
  const set = await db.getFirstAsync<{ workout_exercise_id: string }>('SELECT workout_exercise_id FROM workout_sets WHERE id=? AND completed_at IS NOT NULL', setId);
  if (!set) return;
  const exercise = await db.getFirstAsync<{ session_id: string }>('SELECT session_id FROM workout_exercises WHERE id=?', set.workout_exercise_id);
  if (!exercise) return;
  const count = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM workout_sets WHERE workout_exercise_id=? AND completed_at IS NOT NULL', set.workout_exercise_id);
  if ((count?.count ?? 0) <= 1) throw new Error('Delete the whole exercise instead of its only set.');
  const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM workout_sets WHERE id=?', setId);
    await db.runAsync('UPDATE workout_sessions SET updated_at=? WHERE id=?', timestamp, exercise.session_id);
  }));
  await enqueue('workout_set', setId, 'delete', { id: setId, updated_at: timestamp });
  await enqueueWorkout(exercise.session_id);
}

export type OutboxRow = { id: string; entity: string; entity_id: string; operation: string; payload: string; attempts: number };
async function enqueueWithDatabase(db: Pick<SQLite.SQLiteDatabase, 'runAsync'>, entity: string, entityId: string, operation: string, payload: unknown) {
  await db.runAsync('DELETE FROM outbox WHERE entity=? AND entity_id=?', entity, entityId);
  await db.runAsync('INSERT INTO outbox VALUES (?,?,?,?,?,?,0,NULL)', makeId(), entity, entityId, operation, JSON.stringify(payload), now());
}
export async function enqueue(entity: string, entityId: string, operation: string, payload: unknown) { const db = await database(); await enqueueWithDatabase(db, entity, entityId, operation, payload); }
async function enqueueRoutine(id: string) { const routine = await getRoutine(id); if (routine) await enqueue('routine', id, 'snapshot', routine); }
async function enqueueWorkout(id: string) { const workout = await getWorkout(id); if (workout) await enqueue('workout', id, 'snapshot', workout); }
export async function getOutbox(ownerId?: string) {
  const db = await database();
  const ownerFilter = ownerId ? "WHERE entity NOT IN ('food','food_log_entry','user_goal','mobility_session','user_regimen') OR json_extract(payload,'$.owner_id')=?" : '';
  return db.getAllAsync<OutboxRow>(`SELECT * FROM outbox ${ownerFilter} ORDER BY created_at, rowid LIMIT 50`, ...(ownerId ? [ownerId] : []));
}
export async function completeOutbox(id: string) { const db = await database(); await db.runAsync('DELETE FROM outbox WHERE id=?', id); }
export async function failOutbox(id: string, error: string) { const db = await database(); await db.runAsync('UPDATE outbox SET attempts=attempts+1,last_error=? WHERE id=?', error, id); }
export async function attachLocalOwner(ownerId: string) {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const table of ['training_plans','coach_plan_runs','coach_plan_decisions']) await db.runAsync(`UPDATE ${table} SET owner_id=? WHERE owner_id IS NULL`, ownerId);
    await db.runAsync('UPDATE exercises SET owner_id=? WHERE is_custom=1 AND owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE routines SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE workout_sessions SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coaching_profiles SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coaching_check_ins SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_reviews SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coaching_generation_requests SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_review_feedback SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_routine_proposals SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_memories SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_memory_episodes SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_memory_candidates SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_fact_evidence SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_session_summaries SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_chat_sessions SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE coach_chat_messages SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await db.runAsync('UPDATE fitness_feed_feedback SET owner_id=? WHERE owner_id IS NULL', ownerId);
    await attachFoodOwner(db, ownerId);
    for (const row of await attachGoalOwner(db, ownerId)) await enqueueWithDatabase(db, 'user_goal', row.id, 'insert', row);
    for (const row of await attachRegimenOwner(db, ownerId)) await enqueueWithDatabase(db, 'user_regimen', row.id, 'insert', row);
    for (const row of await attachMobilityOwner(db, ownerId)) await enqueueWithDatabase(db, 'mobility_session', row.id, 'snapshot', row);
    // Upgrade existing local-only installs once per owner, including archived foods and tombstones.
    const key = `cloud_sync_v1:${ownerId}`;
    const backfilled = await db.getFirstAsync('SELECT value FROM food_catalog_state WHERE key=?', key);
    for (const [entity, table] of [['food', 'foods'], ['food_log_entry', 'food_log_entries']] as const) {
      const rows = await db.getAllAsync<{ id: string }>(`SELECT id FROM ${table} WHERE owner_id=? ${entity === 'food' ? "AND source='custom'" : ''} ${backfilled ? 'AND id IN (SELECT entity_id FROM outbox WHERE entity=?)' : ''}`, ...(backfilled ? [ownerId, entity] : [ownerId]));
      for (const row of rows) {
        const snapshot = await foodSyncSnapshot(db, entity, row.id);
        // Claim pending payloads as well as rows. Do not reset attempts for already owned items.
        const pending = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM outbox WHERE entity=? AND entity_id=?', entity, row.id);
        if (!pending || !JSON.parse(pending.payload).owner_id) await enqueueWithDatabase(db, entity, row.id, 'snapshot', snapshot);
      }
    }
    await db.runAsync('INSERT OR REPLACE INTO food_catalog_state (key,value) VALUES (?,?)', key, '1');
  }));
}

type CoachingProfileRow = { payload: string };
type CoachingCheckInRow = { payload: string };

function parseCoachingProfile(row: CoachingProfileRow | null): CoachingProfileV1 | null {
  if (!row) return null;
  const validation = validateCoachingProfile(JSON.parse(row.payload));
  if (!validation.ok) throw new Error(`Stored coaching profile is invalid: ${validation.errors.join(' ')}`);
  return validation.value;
}

function parseCoachingCheckIn(row: CoachingCheckInRow): CoachingCheckInV1 {
  const validation = validateCoachingCheckIn(JSON.parse(row.payload));
  if (!validation.ok) throw new Error(`Stored coaching check-in is invalid: ${validation.errors.join(' ')}`);
  return validation.value;
}

export async function getCurrentCoachingProfile(): Promise<CoachingProfileV1 | null> {
  const db = await database();
  return parseCoachingProfile(await db.getFirstAsync<CoachingProfileRow>('SELECT payload FROM coaching_profiles ORDER BY effective_at DESC, revision DESC LIMIT 1'));
}

export async function listCoachingProfileRevisions(profileId?: string): Promise<CoachingProfileV1[]> {
  const db = await database();
  const rows = profileId
    ? await db.getAllAsync<CoachingProfileRow>('SELECT payload FROM coaching_profiles WHERE profile_id=? ORDER BY revision DESC', profileId)
    : await db.getAllAsync<CoachingProfileRow>('SELECT payload FROM coaching_profiles ORDER BY effective_at DESC, revision DESC');
  return rows.map((row) => parseCoachingProfile(row)!);
}

export async function saveCoachingProfileRevision(profile: CoachingProfileV1): Promise<void> {
  const validation = validateCoachingProfile(profile);
  if (!validation.ok) throw new Error(validation.errors.join(' '));
  const db = await database();
  const latest = await db.getFirstAsync<{ profile_id: string; revision: number }>('SELECT profile_id, revision FROM coaching_profiles ORDER BY effective_at DESC, revision DESC LIMIT 1');
  if (latest && latest.profile_id !== profile.id) throw new Error('Profile identity cannot change when creating a revision.');
  if ((latest?.revision ?? 0) + 1 !== profile.revision) throw new Error(`Profile revision must be ${(latest?.revision ?? 0) + 1}.`);
  const revisionId = `${profile.id}:${profile.revision}`;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO coaching_profiles (revision_id,profile_id,revision,owner_id,payload,effective_at,updated_at) VALUES (?,?,?,NULL,?,?,?)',
      revisionId, profile.id, profile.revision, JSON.stringify(validation.value), profile.effectiveAt, profile.updatedAt,
    );
    await enqueueWithDatabase(db, 'coaching_profile', revisionId, 'upsert', validation.value);
  }));
}

export async function listCoachingCheckIns(profileId?: string): Promise<CoachingCheckInV1[]> {
  const db = await database();
  const rows = profileId
    ? await db.getAllAsync<CoachingCheckInRow>('SELECT payload FROM coaching_check_ins WHERE profile_id=? ORDER BY created_at DESC', profileId)
    : await db.getAllAsync<CoachingCheckInRow>('SELECT payload FROM coaching_check_ins ORDER BY created_at DESC');
  return rows.map(parseCoachingCheckIn);
}

export async function saveCoachingCheckIn(checkIn: CoachingCheckInV1): Promise<void> {
  const validation = validateCoachingCheckIn(checkIn);
  if (!validation.ok) throw new Error(validation.errors.join(' '));
  const db = await database();
  const profile = await db.getFirstAsync('SELECT revision_id FROM coaching_profiles WHERE profile_id=? AND revision=?', checkIn.profileId, checkIn.profileRevision);
  if (!profile) throw new Error('The referenced coaching profile revision does not exist.');
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO coaching_check_ins (id,owner_id,profile_id,profile_revision,payload,created_at,updated_at) VALUES (?,NULL,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE excluded.updated_at > coaching_check_ins.updated_at',
      checkIn.id, checkIn.profileId, checkIn.profileRevision, JSON.stringify(validation.value), checkIn.createdAt, checkIn.updatedAt,
    );
    await enqueueWithDatabase(db, 'coaching_check_in', checkIn.id, 'upsert', validation.value);
  }));
}

export async function getWeeklyCoachingMetrics(at = new Date()): Promise<WeeklyCoachingMetricsV1 | null> {
  const profile = await getCurrentCoachingProfile();
  if (!profile) return null;
  return calculateWeeklyCoachingMetrics(await listHistory(), profile, at);
}

export async function getCoachingContext(at = new Date(), includeCurrentWeek = false): Promise<CoachingContextV1 | null> {
  const profile = await getCurrentCoachingProfile();
  if (!profile || !profile.consent.coachingEnabled || !profile.consent.shareWorkoutHistory) return null;
  const workouts = await listHistory();
  const metrics = calculateWeeklyCoachingMetrics(workouts, profile, at);
  const [routines, checkIns, feedback, memories, recentEpisodes] = await Promise.all([listRoutines(), listCoachingCheckIns(profile.id), listCoachReviewFeedback(), listCoachMemories(), listCoachSessionSummaries()]);
  const latestFeedback=feedback[0]??null;
  return buildCoachingContext({ profile, metrics, workouts, includeCurrentWeek, generatedAt: at.toISOString(), currentRoutine: routines[0] ?? null, currentPlan: selectPlan(await readPlans(await database()), at), checkIns, memories, recentEpisodes, priorReviewDecision:latestFeedback?{feedbackId:latestFeedback.id,reviewId:latestFeedback.reviewId,usefulness:latestFeedback.usefulness,tone:latestFeedback.tone,note:latestFeedback.changedConstraints,updatedAt:latestFeedback.updatedAt}:null });
}

export interface CoachReviewListItem { record: StoredCoachReviewV1; archivedAt: string | null }

function parseCoachReview(row: { payload: string; archived_at: string | null }): CoachReviewListItem {
  const validation = validateStoredCoachReview(JSON.parse(row.payload));
  if (!validation.ok) throw new Error(`Stored coach review is invalid: ${validation.errors.join(' ')}`);
  return { record: validation.value, archivedAt: row.archived_at };
}

export async function listCoachReviews(includeArchived = false): Promise<CoachReviewListItem[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ payload: string; archived_at: string | null }>(`SELECT payload,archived_at FROM coach_reviews ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY period_end DESC,published_at DESC`);
  return rows.map(parseCoachReview);
}

export async function getCoachReview(id: string): Promise<CoachReviewListItem | null> {
  const db = await database();
  const row = await db.getFirstAsync<{ payload: string; archived_at: string | null }>('SELECT payload,archived_at FROM coach_reviews WHERE id=?', id);
  return row ? parseCoachReview(row) : null;
}

export async function saveCoachReview(record: StoredCoachReviewV1): Promise<string> {
  const validation = validateStoredCoachReview(record);
  if (!validation.ok) throw new Error(validation.errors.join(' '));
  const db = await database();
  const duplicate = await db.getFirstAsync<{ id: string }>('SELECT id FROM coach_reviews WHERE generation_key=?', record.generationKey);
  if (duplicate) return duplicate.id;
  const profile = await db.getFirstAsync('SELECT revision_id FROM coaching_profiles WHERE profile_id=? AND revision=?', record.profileId, record.profileRevision);
  if (!profile) throw new Error('The review profile revision does not exist locally.');
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO coach_reviews (id,owner_id,generation_key,payload,profile_id,profile_revision,context_version,period_start,period_end,latest_workout_id,published_at,archived_at) VALUES (?,NULL,?,?,?,?,?,?,?,?,?,NULL)', record.id, record.generationKey, JSON.stringify(validation.value), record.profileId, record.profileRevision, record.contextVersion, record.review.periodStart, record.review.periodEnd, record.review.latestWorkoutId, record.publishedAt);
    await enqueueWithDatabase(db, 'coach_review', record.id, 'insert', validation.value);
  }));
  return record.id;
}

export async function archiveCoachReview(id: string): Promise<void> {
  const db = await database(); const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE coach_reviews SET archived_at=? WHERE id=?', timestamp, id);
    await enqueueWithDatabase(db, 'coach_review_archive', id, 'update', { id, archived_at: timestamp });
  }));
}

function parseGenerationRequest(row: { context: string; id: string; generation_key: string; status: CoachingGenerationRequestV1['status']; attempts: number; requested_at: string; updated_at: string; next_attempt_at: string | null; last_error: string | null; review_id: string | null }): CoachingGenerationRequestV1 {
  const value = { requestVersion: 1, id: row.id, generationKey: row.generation_key, context: JSON.parse(row.context), status: row.status, attempts: row.attempts, requestedAt: row.requested_at, updatedAt: row.updated_at, nextAttemptAt: row.next_attempt_at, lastError: row.last_error, reviewId: row.review_id } as CoachingGenerationRequestV1;
  const validation = validateGenerationRequest(value);
  if (!validation.ok) throw new Error(`Stored generation request is invalid: ${validation.errors.join(' ')}`);
  return validation.value;
}

export async function listCoachingGenerationRequests(): Promise<CoachingGenerationRequestV1[]> {
  const db = await database();
  const rows = await db.getAllAsync<Parameters<typeof parseGenerationRequest>[0]>('SELECT * FROM coaching_generation_requests ORDER BY requested_at DESC');
  return rows.map(parseGenerationRequest);
}

export async function requestCoachReview(at = new Date()): Promise<CoachingGenerationRequestV1> {
  const context = await getCoachingContext(at);
  if (!context) throw new Error('Enable Coach and workout-history access before requesting a review.');
  const db = await database();
  const existing = await db.getFirstAsync<Parameters<typeof parseGenerationRequest>[0]>('SELECT * FROM coaching_generation_requests WHERE generation_key=?', context.generationKey);
  if (existing) return parseGenerationRequest(existing);
  const timestamp = now();
  const request: CoachingGenerationRequestV1 = { requestVersion: 1, id: makeId(), generationKey: context.generationKey, context, status: 'pending', attempts: 0, requestedAt: timestamp, updatedAt: timestamp, nextAttemptAt: null, lastError: null, reviewId: null };
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO coaching_generation_requests (id,owner_id,generation_key,context,status,attempts,next_attempt_at,last_error,review_id,requested_at,updated_at) VALUES (?,NULL,?,?,?,0,NULL,NULL,NULL,?,?)', request.id, request.generationKey, JSON.stringify(context), request.status, request.requestedAt, request.updatedAt);
    await enqueueWithDatabase(db, 'coaching_request', request.id, 'insert', request);
  }));
  return request;
}

export async function scheduleWeeklyCoachReview(at = new Date()): Promise<WeeklyScheduleDecision> {
  const decision = weeklyScheduleDecision(await getCurrentCoachingProfile(), await listCoachingGenerationRequests(), at);
  if (decision.shouldRequest) await requestCoachReview(at);
  return decision;
}

export async function hasDeliveredCoachReviewNotification(reviewId: string): Promise<boolean> {
  const db = await database();
  return !!(await db.getFirstAsync('SELECT review_id FROM coach_review_notifications WHERE review_id=?', reviewId));
}

export async function markCoachReviewNotificationDelivered(reviewId: string): Promise<void> {
  const db = await database();
  await db.runAsync('INSERT OR IGNORE INTO coach_review_notifications (review_id,delivered_at) VALUES (?,?)', reviewId, now());
}

export async function deleteCoachingData(): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM outbox WHERE entity LIKE 'coach%' OR entity LIKE 'coaching_%'");
    await db.runAsync('DELETE FROM coach_plan_decisions');
    await db.runAsync('DELETE FROM coach_plan_runs');
    await db.runAsync('DELETE FROM coach_review_notifications');
    await db.runAsync('DELETE FROM coach_chat_messages');
    await db.runAsync('DELETE FROM coach_chat_sessions');
    await db.runAsync('DELETE FROM coach_session_summaries');
    await db.runAsync('DELETE FROM coach_fact_evidence');
    await db.runAsync('DELETE FROM coach_memory_candidates');
    await db.runAsync('DELETE FROM coach_memory_episodes');
    await db.runAsync('DELETE FROM coach_memories');
    await db.runAsync('DELETE FROM coach_routine_proposals');
    await db.runAsync('DELETE FROM coach_review_feedback');
    await db.runAsync('DELETE FROM coaching_generation_requests');
    await db.runAsync('DELETE FROM coach_reviews');
    await db.runAsync('DELETE FROM coaching_check_ins');
    await db.runAsync('DELETE FROM coaching_profiles');
    await enqueueWithDatabase(db, 'coach_data_delete', 'current-user', 'delete', { requested_at: now() });
  }));
}

function chatMessageFromRow(row: any): ChatMessageV1 {
  return { id: row.id, sessionId: row.session_id, role: row.role, origin: row.origin, trigger: row.trigger,
    text: row.text, traceId: row.trace_id, memoryOpIds: JSON.parse(row.memory_op_ids || '[]'),
    sendStatus: row.send_status, createdAt: row.created_at };
}

export async function listCoachMemories(includeArchived = false): Promise<CoachMemoryV1[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ payload: string }>(`SELECT payload FROM coach_memories ${includeArchived ? '' : "WHERE status='active'"} ORDER BY updated_at DESC`);
  return rows.map((row) => JSON.parse(row.payload));
}

export async function listCoachMemoryEpisodes(includeArchived = false): Promise<CoachMemoryEpisodeV1[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ payload: string }>(`SELECT payload FROM coach_memory_episodes ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY created_at DESC`);
  return rows.map((row) => JSON.parse(row.payload));
}

export async function listCoachMemoryCandidates(): Promise<CoachMemoryCandidateV1[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM coach_memory_candidates ORDER BY updated_at DESC');
  return rows.map((row) => JSON.parse(row.payload));
}

export async function listCoachFactEvidence(): Promise<CoachFactEvidenceV1[]> {
  const db = await database();
  return db.getAllAsync<CoachFactEvidenceV1>('SELECT fact_id AS factId,episode_id AS episodeId,candidate_id AS candidateId,created_at AS createdAt FROM coach_fact_evidence');
}

export async function listCoachSessionSummaries(): Promise<CoachSessionSummaryV1[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM coach_session_summaries ORDER BY ended_at DESC');
  return rows.map((row) => JSON.parse(row.payload));
}

export async function listCoachChatMessages(limit = 50, before?: string): Promise<ChatMessageV1[]> {
  const db = await database();
  const rows = before
    ? await db.getAllAsync<any>('SELECT * FROM coach_chat_messages WHERE created_at < ? ORDER BY created_at DESC,id DESC LIMIT ?', before, limit)
    : await db.getAllAsync<any>('SELECT * FROM coach_chat_messages ORDER BY created_at DESC,id DESC LIMIT ?', limit);
  return rows.map(chatMessageFromRow).reverse();
}

export async function savePendingCoachTurn(turn: PendingChatTurn): Promise<void> {
  const db = await database(); const message = turn.userMessage;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO coach_chat_sessions (id,owner_id,started_at,updated_at) VALUES (?,NULL,?,?)', message.sessionId, message.createdAt, message.createdAt);
    await db.runAsync('INSERT INTO coach_chat_messages (id,owner_id,session_id,role,origin,trigger,text,trace_id,memory_op_ids,reply_id,send_status,created_at,updated_at) VALUES (?,NULL,?,?,?,?,?,NULL,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET reply_id=excluded.reply_id,send_status=excluded.send_status,updated_at=excluded.updated_at', message.id, message.sessionId, message.role, message.origin, message.trigger, message.text, JSON.stringify(message.memoryOpIds), turn.replyId, message.sendStatus, message.createdAt, message.createdAt);
    await enqueueWithDatabase(db, 'coach_chat_session', message.sessionId, 'upsert', { id: message.sessionId, startedAt: message.createdAt, updatedAt: message.createdAt });
    await enqueueWithDatabase(db, 'coach_chat_message', message.id, 'upsert', { ...message, replyId: turn.replyId });
  }));
}

async function persistMemorySnapshot(db: Pick<SQLite.SQLiteDatabase, 'runAsync'>, memories: CoachMemoryV1[]) {
  for (const memory of memories) {
    await db.runAsync('INSERT INTO coach_memories (id,owner_id,payload,status,created_at,updated_at) VALUES (?,NULL,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,status=excluded.status,updated_at=excluded.updated_at WHERE excluded.updated_at >= coach_memories.updated_at', memory.id, JSON.stringify(memory), memory.status, memory.createdAt, memory.updatedAt);
    await enqueueWithDatabase(db, 'coach_memory', memory.id, 'upsert', memory);
  }
}

export async function applyCoachChatResponse(input: { userMessageId: string; replyId: string; sessionId: string; response: ChatResponseV1; at?: string }): Promise<void> {
  const db = await database(); const timestamp = input.at ?? now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const memoryRows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM coach_memories');
    const existing = memoryRows.map((row) => JSON.parse(row.payload) as CoachMemoryV1);
    const next = applyMemoryOps(existing, input.response.memoryOps, timestamp, makeId).map((memory) => memory.updatedAt === timestamp ? { ...memory, sourceTraceId: memory.sourceTraceId ?? input.response.traceId } : memory);
    await persistMemorySnapshot(db, next);
    const forgotten = new Set(existing.map((memory) => memory.id)); next.forEach((memory) => forgotten.delete(memory.id));
    for (const id of forgotten) { await db.runAsync('DELETE FROM coach_memories WHERE id=?', id); await enqueueWithDatabase(db, 'coach_memory', id, 'delete', { id, updatedAt: timestamp }); }
    const opIds = next.filter((memory) => memory.updatedAt === timestamp).map((memory) => memory.id);
    await db.runAsync("UPDATE coach_chat_messages SET send_status='sent',updated_at=? WHERE id=?", timestamp, input.userMessageId);
    const reply: ChatMessageV1 = { id: input.replyId, sessionId: input.sessionId, role: 'assistant', origin: 'coach', trigger: null, text: input.response.reply, traceId: input.response.traceId, memoryOpIds: opIds, sendStatus: null, createdAt: timestamp };
    await db.runAsync('INSERT INTO coach_chat_messages (id,owner_id,session_id,role,origin,trigger,text,trace_id,memory_op_ids,reply_id,send_status,created_at,updated_at) VALUES (?,NULL,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET text=excluded.text,trace_id=excluded.trace_id,memory_op_ids=excluded.memory_op_ids,updated_at=excluded.updated_at', reply.id, reply.sessionId, reply.role, reply.origin, reply.trigger, reply.text, reply.traceId, JSON.stringify(reply.memoryOpIds), null, reply.sendStatus, reply.createdAt, timestamp);
    await enqueueWithDatabase(db, 'coach_chat_message', reply.id, 'upsert', reply);
    const user = await db.getFirstAsync<{ text: string }>('SELECT text FROM coach_chat_messages WHERE id=?', input.userMessageId);
    const episode: CoachMemoryEpisodeV1 = {
      id: input.replyId,
      sessionId: input.sessionId,
      sourceMessageIds: [input.userMessageId, input.replyId],
      text: `${user?.text ?? ''}\n${input.response.reply}`.trim(),
      salience: episodeSalience(`${user?.text ?? ''} ${input.response.reply}`, input.response.memoryOps.length),
      createdAt: timestamp,
      consolidatedAt: null,
      archivedAt: null,
    };
    await db.runAsync('INSERT OR IGNORE INTO coach_memory_episodes (id,owner_id,session_id,payload,salience,created_at,consolidated_at,archived_at) VALUES (?,NULL,?,?,?,?,NULL,NULL)', episode.id, episode.sessionId, JSON.stringify(episode), episode.salience, episode.createdAt);
    await enqueueWithDatabase(db, 'coach_memory_episode', episode.id, 'upsert', episode);
  }));
}

export async function markCoachMessageFailed(id: string): Promise<void> { const db = await database(); await db.runAsync("UPDATE coach_chat_messages SET send_status='failed',updated_at=? WHERE id=?", now(), id); }

export async function saveCoachMemory(memory: CoachMemoryV1): Promise<void> {
  const db = await database(); await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { await persistMemorySnapshot(db, [memory]); }));
}

export async function deleteCoachMemory(id: string): Promise<void> {
  const db = await database(); const timestamp = now(); await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { await db.runAsync('DELETE FROM coach_memories WHERE id=?', id); await enqueueWithDatabase(db, 'coach_memory', id, 'delete', { id, updatedAt: timestamp }); }));
}

export async function applyCoachConsolidation(input: { sessionId: string; memoryOps: MemoryOp[]; summary: CoachSessionSummaryV1; threadOps: ThreadOp[]; at?: string }): Promise<void> {
  const validation = validateSessionSummary(input.summary); if (!validation.ok) throw new Error(validation.errors.join(' '));
  const db = await database(); const timestamp = input.at ?? now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const memoryRows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM coach_memories');
    const existingMemories = memoryRows.map((row) => JSON.parse(row.payload) as CoachMemoryV1);
    const directOps = input.memoryOps.filter((op) => op.type !== 'save');
    const directMemories = applyMemoryOps(existingMemories, directOps, timestamp, makeId);
    const episodeRows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM coach_memory_episodes WHERE session_id=? AND consolidated_at IS NULL', input.sessionId);
    const episodeIds = episodeRows.map((row) => (JSON.parse(row.payload) as CoachMemoryEpisodeV1).id);
    const evidenceEpisodeId = episodeIds[0];
    const priorCandidateRows = await db.getAllAsync<{ payload: string }>("SELECT payload FROM coach_memory_candidates WHERE status='pending'");
    const candidates = priorCandidateRows.map((row) => JSON.parse(row.payload) as CoachMemoryCandidateV1);
    for (const op of input.memoryOps) if (op.type === 'save' && evidenceEpisodeId) candidates.push(candidateFromMemoryOperation({ id: makeId(), category: op.category, text: op.text, episodeId: evidenceEpisodeId, createdAt: timestamp, extractionConfidence: 0.65 }));
    const reconciled = reconcileMemoryCandidates({ memories: directMemories, candidates, now: timestamp, makeId });
    await persistMemorySnapshot(db, reconciled.memories);
    for (const candidate of reconciled.candidates) {
      await db.runAsync('INSERT INTO coach_memory_candidates (id,owner_id,payload,status,created_at,updated_at) VALUES (?,NULL,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,status=excluded.status,updated_at=excluded.updated_at', candidate.id, JSON.stringify(candidate), candidate.status, candidate.createdAt, candidate.updatedAt);
      await enqueueWithDatabase(db, 'coach_memory_candidate', candidate.id, 'upsert', candidate);
    }
    for (const evidence of reconciled.evidence) {
      await db.runAsync('INSERT OR IGNORE INTO coach_fact_evidence (fact_id,episode_id,candidate_id,owner_id,created_at) VALUES (?,?,?,NULL,?)', evidence.factId, evidence.episodeId, evidence.candidateId, evidence.createdAt);
      await enqueueWithDatabase(db, 'coach_fact_evidence', `${evidence.factId}:${evidence.episodeId}:${evidence.candidateId}`, 'upsert', evidence);
    }
    for (const row of episodeRows) {
      const episode = { ...(JSON.parse(row.payload) as CoachMemoryEpisodeV1), consolidatedAt: timestamp };
      await db.runAsync('UPDATE coach_memory_episodes SET payload=?,consolidated_at=? WHERE id=?', JSON.stringify(episode), timestamp, episode.id);
      await enqueueWithDatabase(db, 'coach_memory_episode', episode.id, 'upsert', episode);
    }
    const summaryRows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM coach_session_summaries');
    const summaries = applyThreadOps(summaryRows.map((row) => JSON.parse(row.payload)), input.threadOps, timestamp);
    for (const summary of [...summaries.filter((item) => item.id !== validation.value.id), validation.value]) {
      await db.runAsync('INSERT INTO coach_session_summaries (id,owner_id,payload,ended_at,updated_at) VALUES (?,NULL,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,ended_at=excluded.ended_at,updated_at=excluded.updated_at WHERE excluded.updated_at >= coach_session_summaries.updated_at', summary.id, JSON.stringify(summary), summary.endedAt, summary.updatedAt);
      await enqueueWithDatabase(db, 'coach_session_summary', summary.id, 'upsert', summary);
    }
    await db.runAsync('UPDATE coach_chat_sessions SET consolidated_at=?,ended_at=COALESCE(ended_at,?),consolidation_error=NULL,updated_at=? WHERE id=? AND consolidated_at IS NULL', timestamp, validation.value.endedAt, timestamp, input.sessionId);
    await enqueueWithDatabase(db, 'coach_chat_session', input.sessionId, 'upsert', { id: input.sessionId, endedAt: validation.value.endedAt, consolidatedAt: timestamp, updatedAt: timestamp });
  }));
}

export async function clearCoachChatHistory(sessionId?: string): Promise<void> {
  const db = await database(); const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if (sessionId) { await db.runAsync('DELETE FROM coach_chat_sessions WHERE id=?', sessionId); await enqueueWithDatabase(db, 'coach_chat_session', sessionId, 'delete', { id: sessionId, updatedAt: timestamp }); }
    else { await db.runAsync('DELETE FROM coach_chat_messages'); await db.runAsync('DELETE FROM coach_chat_sessions'); await enqueueWithDatabase(db, 'coach_chat_history', 'all', 'delete', { updatedAt: timestamp }); }
  }));
}

export async function deleteCoachSessionSummary(id: string): Promise<void> {
  const db = await database(); const timestamp = now(); await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { await db.runAsync('DELETE FROM coach_session_summaries WHERE id=?', id); await enqueueWithDatabase(db, 'coach_session_summary', id, 'delete', { id, updatedAt: timestamp }); }));
}

export async function resolveCoachThread(summaryId: string, threadId: string): Promise<void> {
  const summaries = await listCoachSessionSummaries(); const timestamp = now(); const next = applyThreadOps(summaries, [{ type: 'resolve_thread', summaryId, threadId }], timestamp).find((summary) => summary.id === summaryId); if (!next) return;
  const db = await database(); await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { await db.runAsync('UPDATE coach_session_summaries SET payload=?,updated_at=? WHERE id=?', JSON.stringify(next), timestamp, summaryId); await enqueueWithDatabase(db, 'coach_session_summary', summaryId, 'upsert', next); }));
}

export async function listUnconsolidatedCoachSessions(): Promise<{ id: string; attempts: number; messages: ChatMessageV1[]; lastMessageAt: string | null }[]> {
  const db = await database(); const sessions = await db.getAllAsync<{ id: string; consolidation_attempts: number }>('SELECT id,consolidation_attempts FROM coach_chat_sessions WHERE consolidated_at IS NULL AND consolidation_attempts < 3 ORDER BY started_at');
  return Promise.all(sessions.map(async (session) => { const messages=(await db.getAllAsync<any>('SELECT * FROM coach_chat_messages WHERE session_id=? ORDER BY created_at,id', session.id)).map(chatMessageFromRow); return { id: session.id, attempts: session.consolidation_attempts, messages, lastMessageAt: messages.at(-1)?.createdAt ?? null }; }));
}

export async function recordCoachConsolidationFailure(sessionId: string, message: string): Promise<void> { const db = await database(); await db.runAsync('UPDATE coach_chat_sessions SET consolidation_attempts=consolidation_attempts+1,consolidation_error=?,updated_at=? WHERE id=?', message.slice(0,500), now(), sessionId); }

export async function retryCoachingGenerationRequest(id: string): Promise<void> {
  const db = await database(); const timestamp = now();
  const row = await db.getFirstAsync<Parameters<typeof parseGenerationRequest>[0]>('SELECT * FROM coaching_generation_requests WHERE id=?', id);
  if (!row) throw new Error('Generation request not found.');
  const request = parseGenerationRequest(row);
  if (request.status === 'ready') return;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await db.runAsync("UPDATE coaching_generation_requests SET status='pending',next_attempt_at=NULL,last_error=NULL,updated_at=? WHERE id=?", timestamp, id);
    await enqueueWithDatabase(db, 'coaching_request_retry', id, 'update', { id, updated_at: timestamp });
  }));
}

function parseCoachFeedback(row:{payload:string}):CoachReviewFeedbackV1{const validation=validateCoachReviewFeedback(JSON.parse(row.payload));if(!validation.ok)throw new Error(`Stored coach feedback is invalid: ${validation.errors.join(' ')}`);return validation.value}
export async function listCoachReviewFeedback():Promise<CoachReviewFeedbackV1[]>{const db=await database();const rows=await db.getAllAsync<{payload:string}>('SELECT payload FROM coach_review_feedback ORDER BY updated_at DESC');return rows.map(parseCoachFeedback)}
export async function saveCoachReviewFeedback(feedback:CoachReviewFeedbackV1):Promise<void>{const validation=validateCoachReviewFeedback(feedback);if(!validation.ok)throw new Error(validation.errors.join(' '));const db=await database();const review=await db.getFirstAsync('SELECT id FROM coach_reviews WHERE id=?',feedback.reviewId);if(!review)throw new Error('The reviewed coaching record does not exist locally.');await serializeProposalSyncTransaction(() => db.withTransactionAsync(async()=>{await db.runAsync('INSERT INTO coach_review_feedback (id,owner_id,review_id,profile_id,profile_revision,payload,created_at,updated_at) VALUES (?,NULL,?,?,?,?,?,?) ON CONFLICT(review_id) DO UPDATE SET id=excluded.id,profile_id=excluded.profile_id,profile_revision=excluded.profile_revision,payload=excluded.payload,updated_at=excluded.updated_at WHERE excluded.updated_at >= coach_review_feedback.updated_at',feedback.id,feedback.reviewId,feedback.profileId,feedback.profileRevision,JSON.stringify(validation.value),feedback.createdAt,feedback.updatedAt);await enqueueWithDatabase(db,'coach_review_feedback',feedback.reviewId,'upsert',validation.value)}))}

type CoachProposalRow = { id: string; owner_id: string | null; payload: string; status: CoachRoutineProposalStatus; applied_routine_id: string | null; decided_at: string | null };
function parseCoachProposal(row: CoachProposalRow): CoachRoutineProposalItem {
  const validation = validateStoredCoachRoutineProposal(JSON.parse(row.payload));
  if (!validation.ok) throw new Error(`Stored routine proposal is invalid: ${validation.errors.join(' ')}`);
  return { record: validation.value, status: row.status, appliedRoutineId: row.applied_routine_id, decidedAt: row.decided_at };
}

export async function listCoachRoutineProposals(includeDecided = false): Promise<CoachRoutineProposalItem[]> {
  const db = await database();
  const rows = await db.getAllAsync<CoachProposalRow>(`SELECT id,owner_id,payload,status,applied_routine_id,decided_at FROM coach_routine_proposals ${includeDecided ? '' : "WHERE status='pending'"} ORDER BY published_at DESC`);
  return rows.map(parseCoachProposal);
}

export async function getCoachRoutineProposal(id: string): Promise<CoachRoutineProposalItem | null> {
  const db = await database();
  const row = await db.getFirstAsync<CoachProposalRow>('SELECT id,owner_id,payload,status,applied_routine_id,decided_at FROM coach_routine_proposals WHERE id=?', id);
  return row ? parseCoachProposal(row) : null;
}

export async function acceptCoachRoutineProposal(id: string): Promise<string> {
  const db = await database();
  let appliedId: string | null = null;
  await serializeProposalSyncTransaction(() => db.withExclusiveTransactionAsync(async (txn) => {
    const row = await txn.getFirstAsync<CoachProposalRow>('SELECT id,owner_id,payload,status,applied_routine_id,decided_at FROM coach_routine_proposals WHERE id=?', id);
    if (!row) throw new Error('Routine proposal not found.');
    if (row.status === 'accepted' && row.applied_routine_id) { appliedId = row.applied_routine_id; return; }
    if (row.status !== 'pending') throw new Error('This proposal was already declined.');
    const { record } = parseCoachProposal(row);
    const source = record.sourceRoutine;
    const sourceRow = source ? await txn.getFirstAsync<RoutineRow>('SELECT * FROM routines WHERE id=?', source.id) : null;
    const sourceItems = sourceRow ? await txn.getAllAsync<{ exercise_id: string; sort_order: number; set_count: number }>('SELECT exercise_id,sort_order,set_count FROM routine_exercises WHERE routine_id=? ORDER BY sort_order', sourceRow.id) : [];
    const current = sourceRow ? { id: sourceRow.id, name: sourceRow.name, updatedAt: sourceRow.updated_at, archived: !!sourceRow.archived, exercises: sourceItems.map((item) => ({ exerciseId: item.exercise_id, sortOrder: item.sort_order, setCount: item.set_count })) } : null;
    if (!source && await txn.getFirstAsync('SELECT id FROM routines WHERE archived=0 LIMIT 1')) throw new Error('You have created a routine since this starter proposal. Request a fresh recommendation.');
    if (!sourceRoutineStillMatches(source, current)) throw new Error('The source routine changed after Coach created this proposal. Request a fresh recommendation.');
    for (const exercise of record.proposal.exercises) {
      const available = await txn.getFirstAsync<{ id: string }>('SELECT id FROM exercises WHERE id=? AND archived=0 AND (owner_id IS NULL OR owner_id=?)', exercise.exerciseId, row.owner_id);
      if (!available) throw new Error('A proposed exercise is no longer available in your library.');
    }
    const timestamp = now();
    const routineId = makeId();
    const routineExercises = record.proposal.exercises.map((item, index) => ({ id: makeId(), routineId, exerciseId: item.exerciseId, sortOrder: index, setCount: item.setCount }));
    await txn.runAsync('INSERT INTO routines (id,owner_id,name,created_at,updated_at,archived) VALUES (?,?,?,?,?,0)', routineId, row.owner_id, record.proposal.name.trim(), timestamp, timestamp);
    for (const item of routineExercises) await txn.runAsync('INSERT INTO routine_exercises (id,routine_id,exercise_id,sort_order,set_count,updated_at) VALUES (?,?,?,?,?,?)', item.id, routineId, item.exerciseId, item.sortOrder, item.setCount, timestamp);
    await txn.runAsync("UPDATE coach_routine_proposals SET status='accepted',applied_routine_id=?,decided_at=? WHERE id=? AND status='pending'", routineId, timestamp, id);
    await enqueueWithDatabase(txn, 'routine', routineId, 'snapshot', { id: routineId, ownerId: row.owner_id, name: record.proposal.name.trim(), createdAt: timestamp, updatedAt: timestamp, archived: false, exercises: routineExercises });
    await enqueueWithDatabase(txn, 'coach_proposal_decision', id, 'update', { status: 'accepted', applied_routine_id: routineId, decided_at: timestamp });
    appliedId = routineId;
  }));
  if (!appliedId) throw new Error('Could not apply the routine proposal.');
  return appliedId;
}

export async function dismissCoachRoutineProposal(id: string): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withExclusiveTransactionAsync(async (txn) => {
    const row = await txn.getFirstAsync<CoachProposalRow>('SELECT id,owner_id,payload,status,applied_routine_id,decided_at FROM coach_routine_proposals WHERE id=?', id);
    if (!row) throw new Error('Routine proposal not found.');
    if (row.status === 'dismissed') return;
    if (row.status !== 'pending') throw new Error('This proposal was already accepted.');
    const timestamp = now();
    await txn.runAsync("UPDATE coach_routine_proposals SET status='dismissed',decided_at=? WHERE id=? AND status='pending'", timestamp, id);
    await enqueueWithDatabase(txn, 'coach_proposal_decision', id, 'update', { status: 'dismissed', applied_routine_id: null, decided_at: timestamp });
  }));
}

/** Apply server deletion tombstones before reading the outbox to prevent resurrection. */
export async function mergeWorkoutDeletions(ids: string[]) {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    await removeDeletedWorkouts(db, ids);
  }));
}

async function removeDeletedWorkouts(db: SQLite.SQLiteDatabase, ids: Iterable<string>) {
  for (const id of ids) {
    await db.runAsync(`DELETE FROM outbox WHERE
      (entity='workout' AND entity_id=?) OR
      (entity='workout_exercise' AND entity_id IN (SELECT id FROM workout_exercises WHERE session_id=?)) OR
      (entity='workout_set' AND entity_id IN (SELECT s.id FROM workout_sets s JOIN workout_exercises e ON e.id=s.workout_exercise_id WHERE e.session_id=?))`, id, id, id);
    await db.runAsync("DELETE FROM workout_sessions WHERE id=? AND status='completed'", id);
  }
}

export async function mergeRemoteData(bundle: { exercises: any[]; routines: any[]; workouts: any[]; preference: any | null; coachingProfiles: any[]; coachingCheckIns: any[]; coachReviews: any[]; coachingRequests: any[]; coachFeedback: any[]; coachProposals: any[]; coachMemories: any[]; coachSummaries: any[]; coachSessions: any[]; coachMessages: any[]; coachMemoryEpisodes: any[]; coachMemoryCandidates: any[]; coachFactEvidence: any[]; trainingPlans?: any[]; planRuns?: any[]; planDecisions?: any[]; workoutDeletions?: any[]; feedCards?: RemoteFeedCardRow[]; feedFeedback?: any[] }) {
  const db = await database();
  const remoteReviews = classifyRemoteCoachReviews(bundle.coachReviews);
  for (const [id, errors] of remoteReviews.rejected) console.warn(`[sync] quarantined invalid remote coach review ${id}:`, errors.join(' '));
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const row of bundle.trainingPlans ?? []) await insertPlan(db, row.payload, row.owner_id);
    for (const row of bundle.planRuns ?? []) await insertRun(db, row.payload, row.owner_id);
    for (const row of bundle.planDecisions ?? []) await insertDecision(db, row.payload, row.owner_id);
    for (const e of bundle.exercises) await db.runAsync(`INSERT INTO exercises VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,name=excluded.name,muscle_group=excluded.muscle_group,equipment=excluded.equipment,type=excluded.type,archived=excluded.archived,updated_at=excluded.updated_at WHERE excluded.updated_at > exercises.updated_at`, e.id,e.owner_id,e.name,e.muscle_group,e.equipment,e.type,e.is_custom?1:0,e.archived?1:0,e.updated_at);
    for (const r of bundle.routines) {
      const local = await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM routines WHERE id=?',r.id);
      if (local && local.updated_at >= r.updated_at) continue;
      await db.runAsync(`INSERT INTO routines VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,name=excluded.name,updated_at=excluded.updated_at,archived=excluded.archived`,r.id,r.owner_id,r.name,r.created_at,r.updated_at,r.archived?1:0);
      await db.runAsync('DELETE FROM routine_exercises WHERE routine_id=?',r.id);
      for (const item of r.routine_exercises??[]) await db.runAsync('INSERT INTO routine_exercises VALUES (?,?,?,?,?,?)',item.id,r.id,item.exercise_id,item.sort_order,item.set_count,item.updated_at);
    }
    const deletedIds = new Set((bundle.workoutDeletions ?? []).map(d => d.id));
    await removeDeletedWorkouts(db, deletedIds);
    for (const w of bundle.workouts) {
      if (deletedIds.has(w.id)) continue;
      const local = await db.getFirstAsync<{updated_at:string}>('SELECT updated_at FROM workout_sessions WHERE id=?',w.id);
      if (local && local.updated_at >= w.updated_at) continue;
      await db.runAsync(`INSERT INTO workout_sessions VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,routine_id=excluded.routine_id,name=excluded.name,status=excluded.status,started_at=excluded.started_at,ended_at=excluded.ended_at,updated_at=excluded.updated_at,synced_at=excluded.synced_at`,w.id,w.owner_id,w.routine_id,w.name,w.status,w.started_at,w.ended_at,w.updated_at,now());
      if (w.plan_assignment) await upsertSessionAssignment(db, w.id, w.plan_assignment);
      else await unassignSession(db, w.id);
      await writeWorkoutMoves(db, w.id, w.moves ?? null);
      await db.runAsync('DELETE FROM workout_exercises WHERE session_id=?',w.id);
      for (const e of w.workout_exercises??[]) {
        await db.runAsync('INSERT INTO workout_exercises VALUES (?,?,?,?,?,?,?)',e.id,w.id,e.exercise_id,e.exercise_name,e.exercise_type,e.sort_order,e.updated_at);
        for (const s of e.workout_sets??[]) await db.runAsync('INSERT INTO workout_sets (id, workout_exercise_id, set_number, weight, reps, unit, completed_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',s.id,e.id,s.set_number,s.weight,s.reps,s.unit,s.completed_at,s.updated_at);
      }
    }
    if (bundle.preference) {
      const p=bundle.preference;
      await db.runAsync(`UPDATE preferences SET unit=?,rest_seconds=?,updated_at=? WHERE id='local' AND updated_at < ?`,p.unit,p.rest_seconds,p.updated_at,p.updated_at);
    }
    for (const row of bundle.coachingProfiles) {
      const validation = validateCoachingProfile(row.payload);
      if (!validation.ok) throw new Error(`Remote coaching profile is invalid: ${validation.errors.join(' ')}`);
      const profile = validation.value;
      await db.runAsync(
        'INSERT OR IGNORE INTO coaching_profiles (revision_id,profile_id,revision,owner_id,payload,effective_at,updated_at) VALUES (?,?,?,?,?,?,?)',
        `${profile.id}:${profile.revision}`, profile.id, profile.revision, row.owner_id, JSON.stringify(profile), profile.effectiveAt, profile.updatedAt,
      );
    }
    for (const row of bundle.coachingCheckIns) {
      const validation = validateCoachingCheckIn(row.payload);
      if (!validation.ok) throw new Error(`Remote coaching check-in is invalid: ${validation.errors.join(' ')}`);
      const checkIn = validation.value;
      await db.runAsync(
        'INSERT INTO coaching_check_ins (id,owner_id,profile_id,profile_revision,payload,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,payload=excluded.payload,updated_at=excluded.updated_at WHERE excluded.updated_at > coaching_check_ins.updated_at',
        checkIn.id, row.owner_id, checkIn.profileId, checkIn.profileRevision, JSON.stringify(checkIn), checkIn.createdAt, checkIn.updatedAt,
      );
    }
    for (const { row, review } of remoteReviews.accepted) {
      await db.runAsync(
        'INSERT OR IGNORE INTO coach_reviews (id,owner_id,generation_key,payload,profile_id,profile_revision,context_version,period_start,period_end,latest_workout_id,published_at,archived_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        review.id, row.owner_id, review.generationKey, JSON.stringify(review), review.profileId, review.profileRevision, review.contextVersion, review.review.periodStart, review.review.periodEnd, review.review.latestWorkoutId, review.publishedAt, row.archived_at,
      );
      if (row.archived_at) await db.runAsync('UPDATE coach_reviews SET archived_at=? WHERE id=? AND (archived_at IS NULL OR archived_at < ?)', row.archived_at, review.id, row.archived_at);
    }
    for (const row of bundle.coachingRequests) {
      const rejectedReview = typeof row.review_id === 'string' && remoteReviews.rejected.has(row.review_id);
      const value = { requestVersion: row.request_version, id: row.id, generationKey: row.generation_key, context: row.context, status: rejectedReview ? 'failed' : row.status, attempts: row.attempts, requestedAt: row.requested_at, updatedAt: row.updated_at, nextAttemptAt: row.next_attempt_at, lastError: rejectedReview ? 'The published review was rejected because it did not match the WorkoutPal contract.' : row.last_error, reviewId: rejectedReview ? null : row.review_id };
      const validation = validateGenerationRequest(value);
      if (!validation.ok) throw new Error(`Remote generation request is invalid: ${validation.errors.join(' ')}`);
      await db.runAsync('INSERT INTO coaching_generation_requests (id,owner_id,generation_key,context,status,attempts,next_attempt_at,last_error,review_id,requested_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,status=excluded.status,attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,last_error=excluded.last_error,review_id=excluded.review_id,updated_at=excluded.updated_at WHERE excluded.updated_at > coaching_generation_requests.updated_at', row.id, row.owner_id, row.generation_key, JSON.stringify(row.context), row.status, row.attempts, row.next_attempt_at, row.last_error, row.review_id, row.requested_at, row.updated_at);
    }
    for(const row of bundle.coachFeedback){const validation=validateCoachReviewFeedback(row.payload);if(!validation.ok)throw new Error(`Remote coach feedback is invalid: ${validation.errors.join(' ')}`);const feedback=validation.value;await db.runAsync('INSERT INTO coach_review_feedback (id,owner_id,review_id,profile_id,profile_revision,payload,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(review_id) DO UPDATE SET id=excluded.id,owner_id=excluded.owner_id,profile_id=excluded.profile_id,profile_revision=excluded.profile_revision,payload=excluded.payload,updated_at=excluded.updated_at WHERE excluded.updated_at > coach_review_feedback.updated_at',feedback.id,row.owner_id,feedback.reviewId,feedback.profileId,feedback.profileRevision,JSON.stringify(feedback),feedback.createdAt,feedback.updatedAt)}
    for (const row of bundle.coachProposals) {
      const validation = validateStoredCoachRoutineProposal(row.payload);
      const validDecision = ['pending', 'accepted', 'dismissed'].includes(row.status)
        && (row.status === 'pending' ? !row.decided_at && !row.applied_routine_id : row.status === 'dismissed' ? !!row.decided_at && !row.applied_routine_id : !!row.decided_at && !!row.applied_routine_id);
      if (!validation.ok || !validDecision || (validation.ok && (validation.value.id !== row.id || validation.value.reviewId !== row.review_id || validation.value.generationKey !== row.generation_key))) {
        console.warn(`[sync] quarantined invalid routine proposal ${row.id}`);
        continue;
      }
      const record = validation.value;
      const review = await db.getFirstAsync<{ owner_id: string | null; generation_key: string }>('SELECT owner_id,generation_key FROM coach_reviews WHERE id=?', record.reviewId);
      if (!review || review.owner_id !== row.owner_id || review.generation_key !== record.generationKey) {
        console.warn(`[sync] quarantined routine proposal ${row.id} without a matching owned review`);
        continue;
      }
      const local = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM coach_routine_proposals WHERE id=?', record.id);
      if (local && local.payload !== JSON.stringify(record)) {
        console.warn(`[sync] quarantined changed immutable routine proposal ${row.id}`);
        continue;
      }
      await db.runAsync('INSERT OR IGNORE INTO coach_routine_proposals (id,owner_id,review_id,generation_key,payload,status,applied_routine_id,decided_at,published_at) VALUES (?,?,?,?,?,?,?,?,?)', record.id, row.owner_id, record.reviewId, record.generationKey, JSON.stringify(record), row.status, row.applied_routine_id, row.decided_at, record.publishedAt);
      if (row.decided_at) await db.runAsync("UPDATE coach_routine_proposals SET status=?,applied_routine_id=?,decided_at=? WHERE id=? AND (decided_at IS NULL OR decided_at < ?)", row.status, row.applied_routine_id, row.decided_at, record.id, row.decided_at);
    }
    for (const row of bundle.coachMemories) {
      const memory = row.payload as CoachMemoryV1;
      await db.runAsync('INSERT INTO coach_memories (id,owner_id,payload,status,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,payload=excluded.payload,status=excluded.status,updated_at=excluded.updated_at WHERE excluded.updated_at > coach_memories.updated_at', row.id, row.owner_id, JSON.stringify(memory), memory.status, memory.createdAt, memory.updatedAt);
    }
    for (const row of bundle.coachSummaries) {
      const validation = validateSessionSummary(row.payload); if (!validation.ok) { console.warn(`[sync] quarantined invalid coach summary ${row.id}`); continue; }
      await db.runAsync('INSERT INTO coach_session_summaries (id,owner_id,payload,ended_at,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,payload=excluded.payload,ended_at=excluded.ended_at,updated_at=excluded.updated_at WHERE excluded.updated_at > coach_session_summaries.updated_at', row.id, row.owner_id, JSON.stringify(validation.value), row.ended_at, row.updated_at);
    }
    for (const row of bundle.coachSessions) await db.runAsync('INSERT INTO coach_chat_sessions (id,owner_id,started_at,ended_at,consolidated_at,consolidation_attempts,consolidation_error,updated_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,ended_at=excluded.ended_at,consolidated_at=excluded.consolidated_at,consolidation_attempts=excluded.consolidation_attempts,consolidation_error=excluded.consolidation_error,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at WHERE excluded.updated_at > coach_chat_sessions.updated_at', row.id,row.owner_id,row.started_at,row.ended_at,row.consolidated_at,row.consolidation_attempts,row.consolidation_error,row.updated_at,row.deleted_at);
    for (const row of bundle.coachMessages) await db.runAsync('INSERT INTO coach_chat_messages (id,owner_id,session_id,role,origin,trigger,text,trace_id,memory_op_ids,reply_id,send_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,text=excluded.text,trace_id=excluded.trace_id,memory_op_ids=excluded.memory_op_ids,send_status=excluded.send_status,updated_at=excluded.updated_at WHERE excluded.updated_at > coach_chat_messages.updated_at', row.id,row.owner_id,row.session_id,row.role,row.origin,row.trigger,row.text,row.trace_id,JSON.stringify(row.memory_op_ids??[]),row.reply_id,row.send_status,row.created_at,row.updated_at);
    for (const row of bundle.coachMemoryEpisodes) await db.runAsync('INSERT INTO coach_memory_episodes (id,owner_id,session_id,payload,salience,created_at,consolidated_at,archived_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,payload=excluded.payload,salience=excluded.salience,consolidated_at=excluded.consolidated_at,archived_at=excluded.archived_at', row.id,row.owner_id,row.session_id,JSON.stringify(row.payload),row.salience,row.created_at,row.consolidated_at,row.archived_at);
    for (const row of bundle.coachMemoryCandidates) await db.runAsync('INSERT INTO coach_memory_candidates (id,owner_id,payload,status,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,payload=excluded.payload,status=excluded.status,updated_at=excluded.updated_at WHERE excluded.updated_at > coach_memory_candidates.updated_at', row.id,row.owner_id,JSON.stringify(row.payload),row.status,row.created_at,row.updated_at);
    for (const row of bundle.coachFactEvidence) await db.runAsync('INSERT OR IGNORE INTO coach_fact_evidence (fact_id,episode_id,candidate_id,owner_id,created_at) VALUES (?,?,?,?,?)',row.fact_id,row.episode_id,row.candidate_id,row.owner_id,row.created_at);
    for (const row of bundle.feedCards ?? []) await mergeFeedCard(db, row);
    for (const row of bundle.feedFeedback ?? []) await mergeFeedFeedbackRow(db, row);
  }));
}

export type RemoteFeedFeedbackRow = {
  card_id: string;
  owner_id: string | null;
  payload: unknown;
  created_at?: string;
  updated_at: string;
};

async function mergeFeedFeedbackRow(db: Pick<SQLite.SQLiteDatabase, 'runAsync'>, row: RemoteFeedFeedbackRow) {
  const payload = row.payload as { feedbackVersion?: unknown; usefulness?: unknown; cardId?: unknown } | null;
  if (!payload || payload.feedbackVersion !== 1 || payload.usefulness !== 'not_useful' || typeof payload.cardId !== 'string' || payload.cardId !== row.card_id) {
    console.warn(`[feed] quarantined invalid feed feedback ${row.card_id}`);
    return;
  }
  await db.runAsync(
    'INSERT INTO fitness_feed_feedback (card_id, owner_id, usefulness, payload, created_at, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(card_id) DO UPDATE SET owner_id=excluded.owner_id, usefulness=excluded.usefulness, payload=excluded.payload, updated_at=excluded.updated_at WHERE excluded.updated_at >= fitness_feed_feedback.updated_at',
    row.card_id, row.owner_id, 'not_useful', JSON.stringify(payload), row.created_at ?? row.updated_at, row.updated_at,
  );
}

// Pulling only the feed keeps externally published cards fresh without
// re-downloading the entire history on every foreground minute.
export async function mergeFeedRemoteData(bundle: { cards?: RemoteFeedCardRow[]; feedback?: RemoteFeedFeedbackRow[] }) {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const card of bundle.cards ?? []) await mergeFeedCard(db, card);
    for (const feedback of bundle.feedback ?? []) await mergeFeedFeedbackRow(db, feedback);
  }));
}

export async function listTrainingPlans() { return readPlans(await database()); }
export async function getTrainingProgress(at = new Date()) {
  const plan = selectPlan(await listTrainingPlans(), at);
  return plan ? planProgress(plan, await listHistory(), at) : null;
}
export async function listPlanRuns() { return readRuns(await database()); }
export async function listPlanDecisions() { return readDecisions(await database()); }
export async function storePlanRun(run: PlanRun) {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(() => insertRun(db, run)));
}
export async function createManualPlan(name: string, routineIds: string[]) {
  const db = await database();
  const routines = await listRoutines();
  const profile = await getCurrentCoachingProfile();
  const timestamp = now(); const at = new Date(timestamp);
  return serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const current = selectPlan(await readPlans(db), at);
    const timezone = current?.timezone ?? profile?.weeklyReview.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const start = weekStart(at, timezone);
    const plan: TrainingPlan = { version: 1, id: makeId(), name: name.trim(), days: routineIds.map(id => {
      const routine = routines.find(r => r.id === id); if (!routine) throw new Error('A saved workout is no longer available.');
      return dayFromRoutine(routine, makeId());
    }), timezone, effectiveWeek: current ? nextWeek(start) : start, createdAt: timestamp, sourceRunId: null, rationale: 'Created by you' };
    await insertPlan(db, plan);
    await enqueueWithDatabase(db, 'training_plan', plan.id, 'insert', plan);
  }));
}
/** The coach's rep and weight ranges for a workout: from the plan it was started
 * from, or from the current plan when it was started without one. */
export async function getWorkoutTargets(assignment?: PlanAssignment | null, at = new Date()): Promise<Record<string, SetTarget>> {
  const plans = await listTrainingPlans();
  const plan = assignment ? plans.find(p => p.id === assignment.planId) : selectPlan(plans, at);
  return plan ? planTargets(plan, assignment?.dayId) : {};
}
async function muscleGroups(): Promise<Map<string, string>> {
  const rows = await (await database()).getAllAsync<{ id: string; muscle_group: string }>('SELECT id,muscle_group FROM exercises');
  return new Map(rows.map((row) => [row.id, row.muscle_group]));
}
/** The warm-up and cool-down for each day of a plan. */
export async function getPlanMoves(plan: TrainingPlan): Promise<Record<string, RecommendedMoves>> {
  const groups = await muscleGroups();
  return Object.fromEntries(plan.days.map((day) => [day.id, recommendMoves(day.exercises.map((e) => ({ name: e.name, muscleGroup: groups.get(e.exerciseId) ?? '' })), day)]));
}
/** The warm-up and cool-down for a workout in progress: the plan day's own list
 * or one matched to its exercises, together with every move already ticked. */
export async function getWorkoutMoves(sessionId: string): Promise<RecommendedMoves & WorkoutMoves> {
  const db = await database();
  const exercises = await db.getAllAsync<{ name: string; muscleGroup: string | null }>('SELECT we.exercise_name AS name, e.muscle_group AS muscleGroup FROM workout_exercises we LEFT JOIN exercises e ON e.id=we.exercise_id WHERE we.session_id=? ORDER BY we.sort_order', sessionId);
  const link = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM workout_plan_links WHERE session_id=?', sessionId);
  const assignment: PlanAssignment | null = link ? JSON.parse(link.payload) : null;
  const day = assignment && (await readPlans(db)).find((plan) => plan.id === assignment.planId)?.days.find((item) => item.id === assignment.dayId);
  const recommended = recommendMoves(exercises.map((e) => ({ name: e.name, muscleGroup: e.muscleGroup ?? '' })), day);
  return { ...recommended, ...withTicks(recommended, await readWorkoutMoves(db, sessionId)) };
}
/** Ticks or unticks one warm-up or cool-down move of the workout in progress. */
export async function setWorkoutMove(sessionId: string, section: MoveSection, move: PlannedMove, done: boolean): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if (!await db.getFirstAsync("SELECT id FROM workout_sessions WHERE id=? AND status='active'", sessionId)) throw new Error('This workout is no longer in progress.');
    await writeWorkoutMoves(db, sessionId, markMove(await readWorkoutMoves(db, sessionId), section, move, done ? now() : null));
  }));
}
export async function startPlanDay(dayId: string, at = new Date()) {
  const db = await database(); const preferences = await getPreferences();
  let sessionId = '';
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const active = await db.getFirstAsync<{id:string}>("SELECT id FROM workout_sessions WHERE status='active'");
    if (active) { sessionId = active.id; return; }
    const plan = selectPlan(await readPlans(db), at);
    const day = plan?.days.find(d => d.id === dayId);
    if (!plan || !day) throw new Error('The plan changed. Open Plan and select a workout again.');
    sessionId = makeId(); const timestamp = at.toISOString();
    await db.runAsync('INSERT INTO workout_sessions VALUES (?,NULL,NULL,?,?,?,NULL,?,NULL)', sessionId, day.name, 'active', timestamp, timestamp);
    await assignSession(db, sessionId, { planId: plan.id, dayId, weekStart: weekStart(at, plan.timezone), timezone: plan.timezone });
    for (const [index, exercise] of day.exercises.entries()) {
      const exerciseId = makeId();
      await db.runAsync('INSERT INTO workout_exercises VALUES (?,?,?,?,?,?,?)', exerciseId, sessionId, exercise.exerciseId, exercise.name, exercise.type, index, timestamp);
      for (let n=1;n<=exercise.setCount;n++) await db.runAsync('INSERT INTO workout_sets (id,workout_exercise_id,set_number,weight,reps,unit,completed_at,updated_at) VALUES (?,?,?,NULL,NULL,?,NULL,?)', makeId(), exerciseId, n, preferences.unit, timestamp);
    }
  }));
  return sessionId;
}

// Associates an existing qualifying (completed, non-empty) workout with a plan
// day, or corrects an earlier link. Local-first and durable: the link and the
// refreshed snapshot are committed atomically and then enqueued so the change
// syncs. weekStart is derived from when the workout actually ended, so a workout
// from an earlier week never fulfils the current week's days.
export async function linkSessionToPlanDay(sessionId: string, dayId: string) {
  const db = await database();
  const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<SessionRow>(
      "SELECT * FROM workout_sessions WHERE id=? AND status='completed'",
      sessionId,
    );
    if (!row || !row.ended_at) throw new Error('This workout is no longer available to link.');
    const count = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM workout_sets ws JOIN workout_exercises we ON we.id=ws.workout_exercise_id WHERE we.session_id=? AND ws.completed_at IS NOT NULL`,
      sessionId,
    );
    if (!count?.count) throw new Error('Complete at least one set before linking.');
    const at = new Date(row.ended_at);
    const plan = selectPlan(await readPlans(db), at);
    if (!plan || !plan.days.some((d) => d.id === dayId))
      throw new Error('This workout cannot be linked to the current plan.');
    await upsertSessionAssignment(db, sessionId, {
      planId: plan.id,
      dayId,
      weekStart: weekStart(at, plan.timezone),
      timezone: plan.timezone,
    });
    await db.runAsync('UPDATE workout_sessions SET updated_at=? WHERE id=?', timestamp, sessionId);
  }));
  await enqueueWorkout(sessionId);
}

// Removes a plan-day association from a completed workout without touching the
// workout, its sets, or its history. The refreshed snapshot (with no
// plan_assignment) is enqueued so the unlink propagates on sync.
export async function unlinkSessionFromPlan(sessionId: string) {
  const db = await database();
  const timestamp = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM workout_sessions WHERE id=?',
      sessionId,
    );
    if (!row) return;
    await unassignSession(db, sessionId);
    await db.runAsync('UPDATE workout_sessions SET updated_at=? WHERE id=?', timestamp, sessionId);
  }));
  await enqueueWorkout(sessionId);
}

export async function decidePlanRun(id: string, accept: boolean) {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if ((await readDecisions(db)).some(d => d.id === id)) return;
    const run = (await readRuns(db)).find(r => r.id === id);
    if (!run || run.status !== 'succeeded' || !run.proposal || run.replayOf) throw new Error('This recommendation cannot be adopted.');
    const timestamp = now(); const at = new Date(timestamp);
    const current = selectPlan(await readPlans(db), at);
    const context = accept ? await getCoachingContext(at, true) : null;
    if (accept && proposalIsStale(run.input, context, current)) throw new Error('Your training data changed. Request a fresh plan before accepting.');
    let plan: TrainingPlan | null = null;
    if (accept) {
      const timezone = current?.timezone ?? run.input.context.profile.weeklyReview.timezone;
      const start = weekStart(at, timezone);
      plan = { version: 1, id: run.id, name: run.proposal.name, days: run.proposal.days, timezone,
        effectiveWeek: current ? nextWeek(start) : start, createdAt: timestamp, sourceRunId: run.id, rationale: run.proposal.rationale };
      await insertPlan(db, plan);
    }
    const decision = { id, status: accept ? 'accepted' as const : 'declined' as const, planId: plan?.id ?? null, decidedAt: timestamp };
    await insertDecision(db, decision);
    await enqueueWithDatabase(db, 'coach_plan_adoption', id, 'insert', { plan, decision });
  }));
}

async function seedE2EWeeklyPlan(db: SQLite.SQLiteDatabase) {
  const id = '92000000-0000-4000-8000-000000000001';
  if ((await readRuns(db)).some(r => r.id === id)) return;
  const context = await getCoachingContext(new Date(), true);
  if (!context) throw new Error('Missing weekly plan fixture context');
  const exercise = SEEDED_EXERCISES.find(e => e.name === 'Barbell Bench Press')!;
  const timestamp = now();
  const run: PlanRun = {version:1,id,requestId:id,replayOf:null,createdAt:timestamp,completedAt:timestamp,status:'succeeded',input:{version:1,context,currentPlan:null,requestedAt:timestamp},provider:'fixture',requestedModel:'deterministic-fixture',returnedModel:'deterministic-fixture',modelVersionUnavailableReason:null,promptVersion:'fixture-v1',messages:[],parameters:{},tools:[],toolCalls:[],rawResponse:null,proposal:{name:'Three day strength',rationale:'Three sessions matching your available workout days.',limitations:['Local E2E fixture, not a generated coaching result.'],days:[1,2,3].map(n=>({id:`day-${n}`,name:`Strength ${n}`,rationale:'Practice the supported press.',evidenceWorkoutIds:[],exercises:[{exerciseId:exercise.id,name:exercise.name,type:exercise.type,setCount:1,target:{reps:{min:5,max:7},weight:null}}]}))},validationErrors:[],error:null,providerRequestId:null,usage:null,inputHash:'fixture',codeVersion:'fixture',outputSchemaVersion:1};
  await insertRun(db,run);
}

// --- Personalized fitness feed (WP-039) ---

export async function listFeedCards(opts: Parameters<typeof listFeedCardsFrom>[1] = {}) {
  return listFeedCardsFrom(await database(), opts);
}
export async function markFeedCardSeen(cardId: string) {
  await markFeedCardSeenFrom(await database(), cardId);
}
export async function countUnseenFeedCards() {
  return countUnseenFeedCardsFrom(await database());
}
export async function hasFeedCardsNewerThan(watermark: { publishedAt: string; id: string } | null) {
  return hasFeedCardsNewerThanFrom(await database(), watermark);
}
export async function listFeedFeedback(): Promise<FeedCardFeedbackV1[]> {
  return listFeedFeedbackFrom(await database());
}
export async function saveFeedNotUseful(cardId: string): Promise<FeedCardFeedbackV1> {
  const db = await database();
  const feedback = await saveFeedNotUsefulFrom(db, cardId);
  await enqueue('feed_card_feedback', cardId, 'upsert', feedback);
  return feedback;
}
export async function undoFeedNotUseful(cardId: string): Promise<void> {
  const db = await database();
  await undoFeedNotUsefulFrom(db, cardId);
  await enqueue('feed_card_feedback', cardId, 'delete', { card_id: cardId, updated_at: now() });
}

// ---------------------------------------------------------------------------
// Food logging. The USDA catalog is bundled and seeded on first use (not at
// startup, so cold launch is unaffected). Mutations and outbox snapshots commit
// atomically; network requests never block a local save.
// ---------------------------------------------------------------------------

let foodSessionOwner: string | null = null;
export function setFoodSessionOwner(ownerId: string | null) { foodSessionOwner = ownerId; }
async function queueFood(db: SQLite.SQLiteDatabase, entity: FoodSyncEntity, id: string) {
  const snapshot = await foodSyncSnapshot(db, entity, id);
  if (snapshot) await enqueueWithDatabase(db, entity, id, 'snapshot', snapshot);
}
export async function mergeFoodRemoteData(foods: FoodSyncRow[], entries: FoodSyncRow[], ownerId: string) {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const row of foods) await mergeFoodSyncRow(db, 'food', row, ownerId);
    for (const row of entries) await mergeFoodSyncRow(db, 'food_log_entry', row, ownerId);
  }));
}

let foodCatalogPromise: Promise<void> | null = null;

async function loadUsdaCatalog(): Promise<UsdaFoodRow[]> {
  const module = await import('./usdaFoods.json');
  return ((module as { default?: unknown }).default ?? module) as UsdaFoodRow[];
}

/** Seeds the bundled USDA foods once per catalog version. Safe to call repeatedly and concurrently. */
export function ensureFoodCatalog(): Promise<void> {
  foodCatalogPromise ??= (async () => {
    const db = await database();
    await initializeDatabase();
    const catalog = await loadUsdaCatalog();
    await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { await seedUsdaFoods(db, catalog); }));
  })().catch((error) => { foodCatalogPromise = null; throw error; });
  return foodCatalogPromise;
}

export async function searchFoodCatalog(options: FoodSearchOptions): Promise<Food[]> { return searchFoodsIn(await database(), options); }
export async function listRecentFoods(limit = 12): Promise<Food[]> { return listRecentFoodsIn(await database(), limit); }
export async function getFoodById(id: string): Promise<Food | null> { return getFoodIn(await database(), id); }
export async function listFoodLog(day: string): Promise<FoodLogEntry[]> { return listFoodEntriesIn(await database(), day); }

export async function createCustomFood(input: CustomFoodInput): Promise<Food> {
  const db = await database(); const id = makeId(); const at = now();
  let created!: Food;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    created = await insertCustomFood(db, input, foodSessionOwner, id, at);
    await queueFood(db, 'food', id);
  }));
  return created;
}

/** Keeps a branded food on the phone once it is picked, so it can be found and logged again offline. */
export async function keepBrandedFood(food: BrandedFood): Promise<Food> {
  const db = await database(); const at = now();
  let saved!: Food;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { saved = await saveBrandedFood(db, food, at); }));
  return saved;
}

export async function archiveFood(id: string): Promise<void> {
  const db = await database(); const at = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if (await archiveCustomFood(db, id, at)) await queueFood(db, 'food', id);
  }));
}

export async function logFoodEntry(input: { food: Food; quantity: number; meal: Meal; confidence: Confidence; day: string }): Promise<FoodLogEntry> {
  const db = await database(); const id = makeId(); const at = now();
  let entry!: FoodLogEntry;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    entry = await logFoodIn(db, { ...input, id, at, ownerId: foodSessionOwner });
    await queueFood(db, 'food_log_entry', id);
  }));
  return entry;
}

export async function rateFoodEntry(id: string, confidence: Confidence): Promise<void> {
  const db = await database(); const at = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if (await setEntryConfidence(db, id, confidence, at)) await queueFood(db, 'food_log_entry', id);
  }));
}

export async function deleteFoodEntry(id: string): Promise<void> {
  const db = await database(); const at = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if (await softDeleteEntry(db, id, at)) await queueFood(db, 'food_log_entry', id);
  }));
}

export async function undoDeleteFoodEntry(id: string): Promise<void> {
  const db = await database(); const at = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    if (await restoreEntry(db, id, at)) await queueFood(db, 'food_log_entry', id);
  }));
}

/** The daily goals in force on a day, or null when none had been set by then. */
export async function getNutritionGoals(day: string): Promise<NutritionGoals | null> { return goalsForDay(await database(), day, foodSessionOwner); }

/** Saves goals that apply from `day` on. Each change supersedes the old goal, which stays as history for earlier days. */
export async function saveNutritionGoals(input: NutritionGoalsInput, day: string): Promise<void> {
  const db = await database(); const at = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const row of await saveGoals(db, input, { day, at, ownerId: foodSessionOwner, makeId })) await enqueueWithDatabase(db, 'user_goal', row.id, 'insert', row);
  }));
}

export async function mergeUserGoals(rows: UserGoalRow[], ownerId: string): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { for (const row of rows) await mergeUserGoal(db, row, ownerId); }));
}

/** Every version of every medication and supplement, including stopped ones. */
export async function listRegimen(): Promise<RegimenVersion[]> { return listRegimenVersions(await database(), foodSessionOwner); }

/** Adds, changes, stops or restarts an item from `change.from` on. The version it supersedes stays as history. */
export async function saveRegimen(change: RegimenChange, today: string): Promise<void> {
  const db = await database(); const at = now();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const row = await saveRegimenChange(db, change, { today, at, ownerId: foodSessionOwner, makeId });
    if (row) await enqueueWithDatabase(db, 'user_regimen', row.id, 'insert', row);
  }));
}

export async function mergeUserRegimen(rows: UserRegimenRow[], ownerId: string): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => { for (const row of rows) await mergeRegimenRow(db, row, ownerId); }));
}

// --- Mobility ---

/** This week's mobility plan and which sessions are done, or null when there is no plan yet. */
export async function getMobilityProgress(at = new Date()): Promise<MobilityProgress | null> {
  const db = await database();
  return mobilityProgress(await readMobilityPlans(db, foodSessionOwner), await readMobilitySessions(db, foodSessionOwner), at);
}
export async function listMobilitySessions(): Promise<MobilitySession[]> { return readMobilitySessions(await database(), foodSessionOwner); }
export async function getMobilityRun(): Promise<MobilityRun | null> { return readMobilityRun(await database()); }

/** Starts a planned session, or returns the one already in progress. */
export async function startMobilitySession(planSessionId: string, at = new Date()): Promise<MobilityRun> {
  const db = await database();
  let run!: MobilityRun;
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const active = await readMobilityRun(db);
    if (active) { run = active; return; }
    const plan = selectPlan(await readMobilityPlans(db, foodSessionOwner), at);
    const session = plan?.sessions.find((item) => item.id === planSessionId);
    if (!plan || !session) throw new Error('The plan changed. Open Train and choose a session again.');
    run = startRun({ id: makeId(), planId: plan.id, session, weekStart: weekStart(at, plan.timezone), startedAt: at.toISOString() });
    await writeMobilityRun(db, run);
  }));
  return run;
}
export async function saveMobilityRun(run: MobilityRun): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => writeMobilityRun(db, run));
}
export async function discardMobilityRun(): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => clearMobilityRun(db));
}
/** Records the finished session, queues it for sync and clears the one in progress, all or nothing. */
export async function finishMobilityRun(run: MobilityRun, note: string): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const row = await insertMobilitySession(db, sessionFromRun(run, { note, ownerId: foodSessionOwner, at: now() }));
    await enqueueWithDatabase(db, 'mobility_session', row.id, 'snapshot', row);
    await clearMobilityRun(db);
  }));
}
export async function deleteMobilitySession(id: string): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    const row = await softDeleteMobilitySession(db, id, now());
    if (row) await enqueueWithDatabase(db, 'mobility_session', row.id, 'snapshot', row);
  }));
}
export async function mergeMobility(plans: RemoteMobilityPlan[], sessions: MobilitySessionRow[], ownerId: string): Promise<void> {
  const db = await database();
  await serializeProposalSyncTransaction(() => db.withTransactionAsync(async () => {
    for (const row of plans) await mergeMobilityPlan(db, row, ownerId);
    for (const row of sessions) await mergeMobilitySession(db, row, ownerId);
  }));
}
