import { CoachingContextV1 } from './context';
import { BuildChatRequestResult, ChatMessageV1, buildChatRequest } from './chat';

export interface CoachLabCase {
  id: string;
  category: string;
  input: string;
  hard: Record<string, unknown>;
}

export function buildCoachLabRequest(testCase: CoachLabCase, now: string, makeId: () => string): BuildChatRequestResult {
  const sessionId = makeId();
  const message: ChatMessageV1 = {
    id: makeId(),
    sessionId,
    role: 'user',
    origin: 'user',
    trigger: 'coach_lab',
    text: testCase.input,
    createdAt: now,
    traceId: null,
    memoryOpIds: [],
    sendStatus: 'pending',
  };
  const context: CoachingContextV1 = {
    contextVersion: 1,
    contentTrust: 'workoutpal_structured_data_with_untrusted_user_text',
    generationKey: `coach-lab:${testCase.id}`,
    generatedAt: now,
    profile: {
      schemaVersion: 1,
      id: 'coach-lab-profile',
      revision: 1,
      effectiveAt: now,
      updatedAt: now,
      goals: [],
      constraints: { availableDaysPerWeek: 3, sessionMinutes: 45, equipment: ['dumbbells'], considerations: null },
      preferences: { preferredExerciseIds: [], avoidedExerciseIds: [] },
      consent: { coachingEnabled: true, shareWorkoutHistory: false, includeCheckIns: false, consentedAt: now, revokedAt: null },
      weeklyReview: { enabled: false, dayOfWeek: 0, timezone: 'UTC', notificationEnabled: false },
    },
    currentRoutine: null,
    metrics: {
      metricsVersion: 1,
      period: { startDate: now.slice(0, 10), endDate: now.slice(0, 10), previousStartDate: now.slice(0, 10), previousEndDate: now.slice(0, 10), timezone: 'UTC' },
      completedSessions: 0,
      previousCompletedSessions: 0,
      workingSets: 0,
      previousWorkingSets: 0,
      durationMinutes: 0,
      previousDurationMinutes: 0,
      workoutIds: [],
      previousWorkoutIds: [],
      latestWorkoutId: null,
      exercises: [],
      previousExercises: [],
      coverage: { firstWorkoutDate: null, lastWorkoutDate: null, totalCompletedWorkouts: 0, comparableExerciseCount: 0, hasExplicitSchedule: false, hasGoalBaseline: false },
      recommendedKind: 'continuity_check_in',
    },
    evidenceWorkouts: [],
    recentCheckIns: [],
    priorReviewDecision: null,
    memories: [],
    recentEpisodes: [],
    truncation: { workoutsOmitted: 0, checkInsOmitted: 0 },
  };
  return buildChatRequest({
    sessionId,
    replyId: makeId(),
    messages: [message],
    context,
    memories: [],
    summaries: [],
    memoryEpisodes: [],
    factEvidence: [],
    now,
  });
}
