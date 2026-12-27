import { FoodSyncRow, foodSyncTable, pullFoodRows, pullOwnedRows } from './foodSync';
import { FriendshipRow, friendFromRow } from './friendStore';
import { FRIEND_LOG_DAYS, Friend } from '../nutrition/sharing';
import { localDayKey, shiftDay } from '../nutrition/food';
import * as Network from 'expo-network';
import { Session } from '@supabase/supabase-js';
import { attachLocalOwner, mergeFoodRemoteData, mergeFriendFoodEntries, mergeFriends, mergeUserGoals, completeOutbox, failOutbox, getOutbox, mergeFeedRemoteData, mergeRemoteData, mergeWorkoutDeletions } from './database';
import { supabase } from './supabase';
import { Routine, WorkoutSession } from '../types';
import { UserGoalRow } from './goalStore';
import { RemoteFeedCardRow } from './feedStore';
import { CoachingCheckInV1, CoachingProfileV1 } from '../coaching/goals';
import { StoredCoachReviewV1 } from '../coaching/reviews';
import { CoachingGenerationRequestV1 } from '../coaching/workflow';
import { CoachReviewFeedbackV1 } from '../coaching/feedback';
import { isJwtIssuedAtFuture, retryJwtIssuedAtFuture } from './syncRetry';

const exerciseRow = (e: any, ownerId: string) => ({ id: e.id, owner_id: ownerId, name: e.name, muscle_group: e.muscleGroup, equipment: e.equipment, type: e.type, is_custom: true, archived: false, updated_at: e.updated_at });
const errorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  try { return JSON.stringify(error); } catch { return String(error); }
};

// Drain upgrades spanning multiple batches, but attempt each failed item only once per sync.
async function* pendingOutbox(ownerId: string) {
  const attempted = new Set<string>();
  while (true) {
    const batch = (await getOutbox(ownerId)).filter(item => !attempted.has(item.id));
    if (!batch.length) return;
    for (const item of batch) {
      attempted.add(item.id);
      yield item;
    }
  }
}

export async function pushPending(session: Session) {
  if (!supabase) return 'offline' as const;
  const client = supabase;
  const network = await Network.getNetworkStateAsync();
  if (!network.isConnected) return 'offline' as const;
  await attachLocalOwner(session.user.id);
  const deletions = await retryJwtIssuedAtFuture(
    async () => client.from('workout_deletions').select('id').eq('owner_id', session.user.id),
    result => result.error,
  );
  if (deletions.error) {
    console.warn('[sync] deletion reconciliation failed:', deletions.error.message);
    return 'error' as const;
  }
  await mergeWorkoutDeletions((deletions.data ?? []).map(row => row.id));
  let failed = false;
  // Before uploading, so meals for someone who has since disconnected are dropped instead of failing forever.
  let friends: Friend[] = [];
  try { friends = await pullFriends(session); } catch (error) { failed = true; console.error('[sync] friends pull failed:', errorMessage(error)); }
  for await (const item of pendingOutbox(session.user.id)) {
    try {
      const payload = JSON.parse(item.payload);
      if (item.entity === 'user_goal') {
        if (payload.owner_id !== session.user.id) continue;
        // Goals are append-only, so a replay of one already uploaded is ignored.
        const { error } = await client.from('user_goals').upsert(payload, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      } else if (item.entity === 'food' || item.entity === 'food_log_entry') {
        // Never relabel another account's queued data as the current user.
        if (payload.owner_id !== session.user.id) continue;
        const { error } = await client.from(foodSyncTable(item.entity)).upsert(payload, { onConflict: 'id' });
        if (error) throw error;
      } else if (item.entity === 'friend_food_log_entry') {
        if (payload.added_by !== session.user.id) continue;
        const { error } = await client.from(foodSyncTable(item.entity)).upsert(payload, { onConflict: 'id' });
        if (error) throw error;
      } else if (item.entity === 'training_plan') {
        const {error} = await supabase.from('training_plans').upsert({id:payload.id,owner_id:session.user.id,payload},{onConflict:'id',ignoreDuplicates:true}); if(error)throw error;
      } else if(item.entity === 'coach_plan_adoption') {
        const {error}=await supabase.rpc('adopt_training_plan',{p_plan:payload.plan,p_decision:payload.decision});if(error)throw error;
      } else if (item.entity === 'exercise') {
        const { error } = await supabase.from('exercises').upsert(exerciseRow(payload, session.user.id)); if (error) throw error;
      } else if (item.entity === 'preference') {
        const { error } = await supabase.from('user_preferences').upsert({ user_id: session.user.id, ...payload }); if (error) throw error;
      } else if (item.entity === 'routine' && item.operation === 'delete') {
        const { error } = await supabase.from('routines').update({ archived: true, updated_at: payload.updated_at }).eq('id', item.entity_id).eq('owner_id', session.user.id); if (error) throw error;
      } else if (item.entity === 'routine') {
        const routine = payload as Routine;
        const { error } = await supabase.from('routines').upsert({ id: routine.id, owner_id: session.user.id, name: routine.name, created_at: routine.createdAt, updated_at: routine.updatedAt, archived: routine.archived }); if (error) throw error;
        const remove = await supabase.from('routine_exercises').delete().eq('routine_id', routine.id); if (remove.error) throw remove.error;
        if (routine.exercises.length) {
          const result = await supabase.from('routine_exercises').insert(routine.exercises.map((e) => ({ id: e.id, routine_id: routine.id, exercise_id: e.exerciseId, sort_order: e.sortOrder, set_count: e.setCount, updated_at: routine.updatedAt })));
          if (result.error) throw result.error;
        }
      } else if (item.entity === 'workout' && item.operation === 'delete') {
        const { error } = await supabase.rpc('delete_training_workout',{p_id:item.entity_id}); if (error) throw error;
      } else if (item.entity === 'workout_exercise' && item.operation === 'delete') {
        const { error } = await supabase.from('workout_exercises').delete().eq('id', item.entity_id); if (error) throw error;
      } else if (item.entity === 'workout_set' && item.operation === 'delete') {
        const { error } = await supabase.from('workout_sets').delete().eq('id', item.entity_id); if (error) throw error;
      } else if (item.entity === 'workout') {
        const workout = payload as WorkoutSession;
        const result = await supabase.from('workout_sessions').upsert({ id: workout.id, owner_id: session.user.id, routine_id: workout.routineId, name: workout.name, status: workout.status, started_at: workout.startedAt, ended_at: workout.endedAt, updated_at: workout.updatedAt, plan_assignment:workout.planAssignment??null }); if (result.error) throw result.error;
        for (const exercise of workout.exercises) {
          const exerciseResult = await supabase.from('workout_exercises').upsert({ id: exercise.id, session_id: workout.id, exercise_id: exercise.exerciseId, exercise_name: exercise.exerciseName, exercise_type: exercise.exerciseType, sort_order: exercise.sortOrder, updated_at: workout.updatedAt }); if (exerciseResult.error) throw exerciseResult.error;
          if (exercise.sets.length) {
            const setResult = await supabase.from('workout_sets').upsert(exercise.sets.map((set) => ({ id: set.id, workout_exercise_id: exercise.id, set_number: set.setNumber, weight: set.weight, reps: set.reps, unit: set.unit, completed_at: set.completedAt, updated_at: set.updatedAt }))); if (setResult.error) throw setResult.error;
          }
        }
      } else if (item.entity === 'coaching_profile') {
        const profile = payload as CoachingProfileV1;
        const { error } = await supabase.from('coaching_profiles').upsert({
          profile_id: profile.id,
          revision: profile.revision,
          owner_id: session.user.id,
          schema_version: profile.schemaVersion,
          payload: profile,
          effective_at: profile.effectiveAt,
          updated_at: profile.updatedAt,
        }, { onConflict: 'profile_id,revision', ignoreDuplicates: true });
        if (error) throw error;
      } else if (item.entity === 'coaching_check_in') {
        const checkIn = payload as CoachingCheckInV1;
        const { error } = await supabase.from('coaching_check_ins').upsert({
          id: checkIn.id,
          owner_id: session.user.id,
          profile_id: checkIn.profileId,
          profile_revision: checkIn.profileRevision,
          schema_version: checkIn.schemaVersion,
          payload: checkIn,
          created_at: checkIn.createdAt,
          updated_at: checkIn.updatedAt,
        }, { onConflict: 'id' });
        if (error) throw error;
      } else if (item.entity === 'coach_review') {
        const record = payload as StoredCoachReviewV1;
        const { error } = await supabase.from('coach_reviews').upsert({
          id: record.id,
          owner_id: session.user.id,
          generation_key: record.generationKey,
          storage_version: record.storageVersion,
          contract_version: record.review.contractVersion,
          profile_id: record.profileId,
          profile_revision: record.profileRevision,
          context_version: record.contextVersion,
          period_start: record.review.periodStart,
          period_end: record.review.periodEnd,
          latest_workout_id: record.review.latestWorkoutId,
          payload: record,
          published_at: record.publishedAt,
        }, { onConflict: 'owner_id,generation_key', ignoreDuplicates: true });
        if (error) throw error;
      } else if (item.entity === 'coach_review_archive') {
        const { error } = await supabase.from('coach_reviews').update({ archived_at: payload.archived_at }).eq('id', item.entity_id).eq('owner_id', session.user.id);
        if (error) throw error;
      } else if (item.entity === 'coaching_request') {
        const request = payload as CoachingGenerationRequestV1;
        const { error } = await supabase.from('coaching_generation_requests').upsert({
          id: request.id,
          owner_id: session.user.id,
          generation_key: request.generationKey,
          request_version: request.requestVersion,
          context_version: request.context.contextVersion,
          profile_id: request.context.profile.id,
          profile_revision: request.context.profile.revision,
          period_start: request.context.metrics.period.startDate,
          period_end: request.context.metrics.period.endDate,
          context: request.context,
          status: 'pending',
          attempts: 0,
          requested_at: request.requestedAt,
          updated_at: request.updatedAt,
        }, { onConflict: 'owner_id,generation_key', ignoreDuplicates: true });
        if (error) throw error;
      } else if (item.entity === 'coaching_request_retry') {
        const { error } = await supabase.from('coaching_generation_requests').update({ status: 'pending', next_attempt_at: null, last_error: null, updated_at: payload.updated_at }).eq('id', item.entity_id).eq('owner_id', session.user.id).neq('status', 'ready');
        if (error) throw error;
      } else if(item.entity==='coach_review_feedback'){
        const feedback=payload as CoachReviewFeedbackV1;
        const {error}=await supabase.from('coach_review_feedback').upsert({id:feedback.id,owner_id:session.user.id,review_id:feedback.reviewId,profile_id:feedback.profileId,profile_revision:feedback.profileRevision,feedback_version:feedback.feedbackVersion,payload:feedback,created_at:feedback.createdAt,updated_at:feedback.updatedAt},{onConflict:'owner_id,review_id'});
        if(error)throw error;
      } else if(item.entity==='coach_proposal_decision'){
        const {error}=await supabase.from('coach_routine_proposals').update({status:payload.status,applied_routine_id:payload.applied_routine_id,decided_at:payload.decided_at}).eq('id',item.entity_id).eq('owner_id',session.user.id).eq('status','pending');
        if(error)throw error;
      } else if (item.entity === 'coach_memory') {
        const { error } = item.operation === 'delete'
          ? await supabase.from('coach_memories').delete().eq('id', item.entity_id).eq('owner_id', session.user.id)
          : await supabase.from('coach_memories').upsert({ id: payload.id, owner_id: session.user.id, payload, status: payload.status, created_at: payload.createdAt, updated_at: payload.updatedAt });
        if (error) throw error;
      } else if (item.entity === 'coach_session_summary') {
        const { error } = item.operation === 'delete' ? await supabase.from('coach_session_summaries').delete().eq('id',item.entity_id).eq('owner_id',session.user.id) : await supabase.from('coach_session_summaries').upsert({ id: payload.id, owner_id: session.user.id, payload, ended_at: payload.endedAt, updated_at: payload.updatedAt }); if (error) throw error;
      } else if (item.entity === 'coach_chat_session') {
        const { error } = item.operation === 'delete'
          ? await supabase.from('coach_chat_sessions').delete().eq('id', item.entity_id).eq('owner_id', session.user.id)
          : payload.startedAt ? await supabase.from('coach_chat_sessions').upsert({ id: payload.id, owner_id: session.user.id, started_at: payload.startedAt, ended_at: payload.endedAt, consolidated_at: payload.consolidatedAt, updated_at: payload.updatedAt })
          : await supabase.from('coach_chat_sessions').update({ ended_at: payload.endedAt, consolidated_at: payload.consolidatedAt, updated_at: payload.updatedAt }).eq('id',item.entity_id).eq('owner_id',session.user.id);
        if (error) throw error;
      } else if (item.entity === 'coach_chat_message') {
        const { error } = await supabase.from('coach_chat_messages').upsert({ id: payload.id, owner_id: session.user.id, session_id: payload.sessionId, role: payload.role, origin: payload.origin, trigger: payload.trigger, text: payload.text, trace_id: payload.traceId, memory_op_ids: payload.memoryOpIds, reply_id: payload.replyId, send_status: payload.sendStatus, created_at: payload.createdAt, updated_at: payload.createdAt }); if (error) throw error;
      } else if (item.entity === 'coach_memory_episode') {
        const { error } = await supabase.from('coach_memory_episodes').upsert({ id: payload.id, owner_id: session.user.id, session_id: payload.sessionId, payload, salience: payload.salience, created_at: payload.createdAt, consolidated_at: payload.consolidatedAt, archived_at: payload.archivedAt }); if (error) throw error;
      } else if (item.entity === 'coach_memory_candidate') {
        const { error } = await supabase.from('coach_memory_candidates').upsert({ id: payload.id, owner_id: session.user.id, payload, status: payload.status, created_at: payload.createdAt, updated_at: payload.updatedAt }); if (error) throw error;
      } else if (item.entity === 'coach_fact_evidence') {
        const { error } = await supabase.from('coach_fact_evidence').upsert({ fact_id: payload.factId, episode_id: payload.episodeId, candidate_id: payload.candidateId, owner_id: session.user.id, created_at: payload.createdAt }); if (error) throw error;
      } else if (item.entity === 'coach_chat_history') {
        const { error } = await supabase.from('coach_chat_sessions').delete().eq('owner_id', session.user.id); if (error) throw error;
      } else if(item.entity==='coach_data_delete'){
        const {error}=await supabase.rpc('delete_my_coaching_data');
        if(error)throw error;
      } else if (item.entity === 'feed_card_feedback' && item.operation === 'delete') {
        const { error } = await supabase.from('fitness_feed_feedback').delete().eq('card_id', item.entity_id).eq('owner_id', session.user.id); if (error) throw error;
      } else if (item.entity === 'feed_card_feedback') {
        const feedback = payload as { feedbackVersion: number; cardId: string; usefulness: 'not_useful'; createdAt: string; updatedAt: string };
        const { error } = await supabase.from('fitness_feed_feedback').upsert({ card_id: feedback.cardId, owner_id: session.user.id, usefulness: feedback.usefulness, payload: feedback, created_at: feedback.createdAt, updated_at: feedback.updatedAt }, { onConflict: 'card_id' }); if (error) throw error;
      }
      await completeOutbox(item.id);
    } catch (error) {
      failed = true;
      const message = errorMessage(error);
      if (isJwtIssuedAtFuture(error)) console.warn(`[sync] ${item.entity} ${item.operation} deferred because Supabase JWT validation is temporarily behind`);
      else console.error(`[sync] ${item.entity} ${item.operation} failed:`, message);
      await failOutbox(item.id, message);
    }
  }
  if (!failed) {
    const pull = () => Promise.all([
      client.from('exercises').select('*').eq('owner_id',session.user.id),
      client.from('routines').select('*,routine_exercises(*)').eq('owner_id',session.user.id),
      client.from('workout_sessions').select('*,workout_exercises(*,workout_sets(*))').eq('owner_id',session.user.id).eq('status','completed'),
      client.from('user_preferences').select('*').eq('user_id',session.user.id).maybeSingle(),
      client.from('coaching_profiles').select('*').eq('owner_id',session.user.id).order('effective_at', { ascending: false }),
      client.from('coaching_check_ins').select('*').eq('owner_id',session.user.id).order('created_at', { ascending: false }),
      client.from('coach_reviews').select('*').eq('owner_id',session.user.id).order('period_end', { ascending: false }),
      client.from('coaching_generation_requests').select('*').eq('owner_id',session.user.id).order('requested_at', { ascending: false }),
      client.from('coach_review_feedback').select('*').eq('owner_id',session.user.id).order('updated_at',{ascending:false}),
      client.from('coach_routine_proposals').select('*').eq('owner_id',session.user.id).order('published_at',{ascending:false}),
      client.from('coach_memories').select('*').eq('owner_id',session.user.id).order('updated_at',{ascending:false}),
      client.from('coach_session_summaries').select('*').eq('owner_id',session.user.id).order('ended_at',{ascending:false}),
      client.from('coach_chat_sessions').select('*').eq('owner_id',session.user.id).order('started_at',{ascending:false}),
      client.from('coach_chat_messages').select('*').eq('owner_id',session.user.id).order('created_at',{ascending:false}).limit(200),
      client.from('coach_memory_episodes').select('*').eq('owner_id',session.user.id).order('created_at',{ascending:false}),
      client.from('coach_memory_candidates').select('*').eq('owner_id',session.user.id).order('updated_at',{ascending:false}),
      client.from('coach_fact_evidence').select('*').eq('owner_id',session.user.id),
      client.from('training_plans').select('*').eq('owner_id',session.user.id),
      client.from('coach_plan_runs').select('*').eq('owner_id',session.user.id),
      client.from('coach_plan_decisions').select('*').eq('owner_id',session.user.id),
      client.from('workout_deletions').select('*').eq('owner_id',session.user.id),
      client.from('fitness_feed_cards').select('*').eq('owner_id',session.user.id).order('published_at',{ascending:false}).limit(500),
      client.from('fitness_feed_feedback').select('*').eq('owner_id',session.user.id),
    ]);
    const pullErrorFor = ([exercises,routines,workouts,preference,coachingProfiles,coachingCheckIns,coachReviews,coachingRequests,coachFeedback,coachProposals,coachMemories,coachSummaries,coachSessions,coachMessages,coachMemoryEpisodes,coachMemoryCandidates,coachFactEvidence,trainingPlans,planRuns,planDecisions,workoutDeletions,feedCards,feedFeedback]: Awaited<ReturnType<typeof pull>>) => exercises.error??routines.error??workouts.error??preference.error??coachingProfiles.error??coachingCheckIns.error??coachReviews.error??coachingRequests.error??coachFeedback.error??coachProposals.error??coachMemories.error??coachSummaries.error??coachSessions.error??coachMessages.error??coachMemoryEpisodes.error??coachMemoryCandidates.error??coachFactEvidence.error??trainingPlans.error??planRuns.error??planDecisions.error??workoutDeletions.error??feedCards.error??feedFeedback.error;
    const [exercises,routines,workouts,preference,coachingProfiles,coachingCheckIns,coachReviews,coachingRequests,coachFeedback,coachProposals,coachMemories,coachSummaries,coachSessions,coachMessages,coachMemoryEpisodes,coachMemoryCandidates,coachFactEvidence,trainingPlans,planRuns,planDecisions,workoutDeletions,feedCards,feedFeedback]=await retryJwtIssuedAtFuture(
      pull,
      pullErrorFor,
      { onRetry: (attempt, delayMs) => console.info(`[sync] Supabase JWT validation is temporarily behind; retrying pull ${attempt} after ${delayMs}ms`) },
    );
    const pullError=exercises.error??routines.error??workouts.error??preference.error??coachingProfiles.error??coachingCheckIns.error??coachReviews.error??coachingRequests.error??coachFeedback.error??coachProposals.error??coachMemories.error??coachSummaries.error??coachSessions.error??coachMessages.error??coachMemoryEpisodes.error??coachMemoryCandidates.error??coachFactEvidence.error??trainingPlans.error??planRuns.error??planDecisions.error??workoutDeletions.error??feedCards.error??feedFeedback.error;
    if (pullError) {
      failed=true;
      if (isJwtIssuedAtFuture(pullError)) console.warn('[sync] pull deferred because Supabase JWT validation is temporarily behind');
      else console.error('[sync] pull failed:', pullError.message);
    } else {
      try {
        await mergeRemoteData({exercises:exercises.data??[],routines:routines.data??[],workouts:workouts.data??[],preference:preference.data,coachingProfiles:coachingProfiles.data??[],coachingCheckIns:coachingCheckIns.data??[],coachReviews:coachReviews.data??[],coachingRequests:coachingRequests.data??[],coachFeedback:coachFeedback.data??[],coachProposals:coachProposals.data??[],coachMemories:coachMemories.data??[],coachSummaries:coachSummaries.data??[],coachSessions:coachSessions.data??[],coachMessages:coachMessages.data??[],coachMemoryEpisodes:coachMemoryEpisodes.data??[],coachMemoryCandidates:coachMemoryCandidates.data??[],coachFactEvidence:coachFactEvidence.data??[],trainingPlans:trainingPlans.data??[],planRuns:planRuns.data??[],planDecisions:planDecisions.data??[],workoutDeletions:workoutDeletions.data??[],feedCards:feedCards.data??[],feedFeedback:feedFeedback.data??[]});
      } catch (error) {
        failed=true;
        console.error('[sync] merge failed:', errorMessage(error));
      }
      if (!failed) console.info('[sync] Supabase push and pull completed', {
        workouts: workouts.data?.length ?? 0,
        workoutExercises: (workouts.data ?? []).reduce((total, workout) => total + (workout.workout_exercises?.length ?? 0), 0),
        workoutSets: (workouts.data ?? []).reduce((total, workout) => total + (workout.workout_exercises ?? []).reduce((exerciseTotal: number, exercise: any) => exerciseTotal + (exercise.workout_sets?.length ?? 0), 0), 0),
      });
    }
  }
  if (!failed) {
    try {
      const [foods, entries] = await Promise.all([pullFoodRows(client, 'food', session.user.id), pullFoodRows(client, 'food_log_entry', session.user.id)]);
      await mergeFoodRemoteData(foods, entries, session.user.id);
    } catch (error) { failed = true; console.error('[sync] food pull failed:', errorMessage(error)); }
    try {
      await mergeUserGoals(await pullOwnedRows<UserGoalRow>(client, 'user_goals', session.user.id), session.user.id);
    } catch (error) { failed = true; console.error('[sync] goals pull failed:', errorMessage(error)); }
  }
  if (!failed) {
    try { await pullFriendFood(session, friends); } catch (error) { failed = true; console.error('[sync] friend food pull failed:', errorMessage(error)); }
  }
  return failed ? 'error' as const : 'idle' as const;
}

/** Refreshes who the user is connected to. A server without the friends tables simply has no friends. */
async function pullFriends(session: Session): Promise<Friend[]> {
  const { data, error } = await supabase!.from('friendships').select('*');
  if (error && error.code !== 'PGRST205' && error.code !== '42P01') throw error;
  const friends = ((data ?? []) as FriendshipRow[]).map(row => friendFromRow(row, session.user.id));
  await mergeFriends(friends, session.user.id);
  return friends;
}

async function pullFriendFood(session: Session, friends: Friend[]) {
  const oldestDay = shiftDay(localDayKey(), -FRIEND_LOG_DAYS);
  for (const friend of friends) await mergeFriendFoodEntries(await pullOwnedRows<FoodSyncRow>(supabase!, 'food_log_entries', friend.id, oldestDay), friend.id, oldestDay);
}

/** Loads friends and their recent meals without a full sync, for the Friends screen and a friend's day. */
export async function refreshFriends(session: Session): Promise<void> {
  if (!supabase) return;
  await pullFriendFood(session, await pullFriends(session));
}

// Feed cards are published by an external agent at arbitrary times, so a full
// sync that only runs on launch/foreground would leave them invisible while the
// app stays open. This bounded pull refreshes only the feed mirror.
export async function pullFeed(session: Session) {
  if (!supabase) return 'offline' as const;
  const client = supabase;
  const network = await Network.getNetworkStateAsync();
  if (!network.isConnected) return 'offline' as const;
  const pull = () => Promise.all([
    client.from('fitness_feed_cards').select('*').eq('owner_id', session.user.id).order('published_at', { ascending: false }).limit(500),
    client.from('fitness_feed_feedback').select('*').eq('owner_id', session.user.id),
  ]);
  const [cards, feedback] = await retryJwtIssuedAtFuture(pull, ([cardResult, feedbackResult]) => cardResult.error ?? feedbackResult.error);
  const error = cards.error ?? feedback.error;
  if (error) {
    console.warn('[feed] pull failed:', error.message);
    return 'error' as const;
  }
  await mergeFeedRemoteData({
    cards: (cards.data ?? []) as RemoteFeedCardRow[],
    feedback: feedback.data ?? [],
  });
  return 'idle' as const;
}
