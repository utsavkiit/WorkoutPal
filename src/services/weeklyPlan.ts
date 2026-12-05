import {
  getCoachingContext,
  listTrainingPlans,
  storePlanRun,
} from "../data/database";
import { supabase } from "../data/supabase";
import { makeId } from "../data/id";
import { selectPlan } from "../plans/model";
import type { PlanGenerationInput, PlanRun } from "../plans/coaching";

export async function requestWeeklyPlan(retryOf?: string): Promise<PlanRun> {
  const context = await getCoachingContext(new Date(), true);
  if (!context)
    throw new Error(
      "Set your goals and enable Coach with workout-history access first.",
    );
  if (!supabase || !(await supabase.auth.getSession()).data.session)
    throw new Error(
      "Sign in and connect to request a coach plan. Your saved workouts remain available offline.",
    );
  const input: PlanGenerationInput = {
    version: 1,
    context,
    currentPlan: selectPlan(await listTrainingPlans()),
    requestedAt: new Date().toISOString(),
  };
  const { data, error } = await supabase.functions.invoke("coach-plan", {
    body: { id: makeId(), input, ...(retryOf ? { retryOf } : {}) },
  });
  if (error)
    throw new Error(
      "Coach could not finish this request. Your current plan is unchanged. Check Recommendation history after syncing, or try again.",
    );
  const run = data?.run as PlanRun;
  if (!run)
    throw new Error(data?.error ?? "Coach returned no generation record.");
  await storePlanRun(run);
  return run;
}
