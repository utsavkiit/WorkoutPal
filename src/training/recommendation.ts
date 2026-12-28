// Recommended reps and weight for each set. The ranges come from the coach's
// weekly plan. The sets already logged pick the starting point inside them, and
// stand in for the ranges when the plan has none.
import type { SetTarget } from "../plans/model";
import type { ExerciseType, WeightUnit } from "../types";

export interface LoggedSet {
  setNumber: number;
  weight: number | null;
  reps: number;
  unit: WeightUnit;
}
/** One finished workout's completed sets of an exercise. */
export interface ExerciseSession {
  sessionId: string;
  endedAt: string;
  sets: LoggedSet[];
}
export interface Range {
  min: number;
  max: number;
}
export interface SetRecommendation {
  weight: number | null;
  weightRange: Range | null;
  reps: number;
  repsRange: Range;
}
export interface ProgressPoint {
  sessionId: string;
  endedAt: string;
  value: number;
}

const FIRST_TIME: SetRecommendation = {
  weight: null,
  weightRange: null,
  reps: 8,
  repsRange: { min: 8, max: 12 },
};
const REP_BANDS: Range[] = [
  { min: 1, max: 3 },
  { min: 4, max: 6 },
  { min: 7, max: 9 },
  { min: 10, max: 12 },
  { min: 13, max: 15 },
  { min: 16, max: 20 },
];
/** How many workouts back the usual rep count is read from, so that one bad day does not lower it. */
const RECENT = 3;
const KG_PER_LB = 0.45359237;
const MAX_WEIGHT = 9999;
const MAX_REPS = 999;

const round = (value: number) => Math.round(value * 100) / 100;

/** One step on the weight buttons. Light weights move less, because 5 lb on a 10 lb dumbbell is half again. */
export function weightStep(weight: number, unit: WeightUnit) {
  if (unit === "kg") return weight < 10 ? 1 : 2.5;
  return weight < 25 ? 2.5 : 5;
}
export function stepWeight(value: string, unit: WeightUnit, direction: -1 | 1) {
  const current = Number(value) || 0;
  const next = current + direction * weightStep(current, unit);
  return String(round(Math.min(MAX_WEIGHT, Math.max(0, next))));
}
export function stepReps(value: string, direction: -1 | 1) {
  return String(Math.min(MAX_REPS, Math.max(1, (Number(value) || 0) + direction)));
}

/** Converted weights are rounded to the nearest half, which is as fine as plates go. */
export function convertWeight(weight: number, from: WeightUnit, to: WeightUnit) {
  if (from === to) return weight;
  const converted = to === "kg" ? weight * KG_PER_LB : weight / KG_PER_LB;
  return Math.round(converted * 2) / 2;
}

function bandFor(reps: number): Range {
  return REP_BANDS.find((band) => reps <= band.max) ?? { min: reps, max: reps + 5 };
}

/** The set with this number, or the last one when that workout had fewer, with
 * every set done at the same weight. Straight sets move together this way, and
 * each step of a pyramid moves on its own. */
function matchingSets(session: ExerciseSession, setNumber: number) {
  const sets = [...session.sets].sort((a, b) => a.setNumber - b.setNumber);
  const match = sets.find((set) => set.setNumber === setNumber) ?? sets[sets.length - 1];
  return sets.filter((set) => set.weight === match.weight && set.unit === match.unit);
}

/**
 * `history` is newest first. All matching sets at the top of the rep range: one
 * step heavier, back at the bottom of the range. Below the range: the same
 * weight, with a step down as the low end. In between: the same weight, one more rep.
 * The rep range is the coach's when there is one, otherwise the band usually trained in.
 */
export function recommendSet(
  type: ExerciseType,
  history: ExerciseSession[],
  setNumber: number,
  unit: WeightUnit,
  coachReps?: Range,
): SetRecommendation {
  const weighted = type === "weighted";
  const sessions = history
    .map((session) => ({
      ...session,
      sets: session.sets.filter((set) => set.reps > 0 && (!weighted || (set.weight ?? 0) > 0)),
    }))
    .filter((session) => session.sets.length)
    .slice(0, RECENT);
  if (!sessions.length)
    return coachReps ? { ...FIRST_TIME, reps: coachReps.min, repsRange: coachReps } : FIRST_TIME;
  const groups = sessions.map((session) => matchingSets(session, setNumber));
  const usual = Math.max(...groups.flat().map((set) => set.reps));
  const lowest = Math.min(...groups[0].map((set) => set.reps));
  if (!weighted) {
    const reps = Math.min(MAX_REPS, lowest + 1);
    return { weight: null, weightRange: null, reps, repsRange: bandFor(Math.max(reps, usual)) };
  }
  const repsRange = coachReps ?? bandFor(usual);
  const last = convertWeight(groups[0][0].weight!, groups[0][0].unit, unit);
  const step = weightStep(last, unit);
  if (lowest < repsRange.min)
    return {
      weight: last,
      weightRange: { min: round(Math.max(0, last - step)), max: last },
      reps: repsRange.min,
      repsRange,
    };
  const heavier = round(last + step);
  const ready = lowest >= repsRange.max;
  return {
    weight: ready ? heavier : last,
    weightRange: { min: last, max: heavier },
    reps: ready ? repsRange.min : lowest + 1,
    repsRange,
  };
}

/** Keeps a recommendation inside the coach's ranges. */
export function applyTarget(
  own: SetRecommendation,
  target: SetTarget,
  unit: WeightUnit,
): SetRecommendation {
  const { reps: repsRange, weight } = target;
  const reps = Math.min(repsRange.max, Math.max(repsRange.min, own.reps));
  if (!weight) return { ...own, repsRange, reps };
  const weightRange = {
    min: convertWeight(weight.min, weight.unit, unit),
    max: convertWeight(weight.max, weight.unit, unit),
  };
  // Heavier than the log alone suggests: start at the bottom of the rep range.
  if (own.weight === null || own.weight < weightRange.min)
    return { weight: weightRange.min, weightRange, reps: repsRange.min, repsRange };
  return { weight: Math.min(weightRange.max, own.weight), weightRange, reps, repsRange };
}

/** What each open set starts at. A set planned at the same weight as the one just done follows the weight really used. */
export function setDefaults(
  type: ExerciseType,
  history: ExerciseSession[],
  sets: { setNumber: number; weight: number | null; unit: WeightUnit; completedAt: string | null }[],
  target?: SetTarget,
): SetRecommendation[] {
  const planned = sets.map((set) => {
    const own = recommendSet(type, history, set.setNumber, set.unit, target?.reps);
    return target ? applyTarget(own, target, set.unit) : own;
  });
  return planned.map((item, index) => {
    for (let before = index - 1; before >= 0; before -= 1) {
      if (!sets[before].completedAt) continue;
      return planned[before].weight === item.weight && type === "weighted"
        ? { ...item, weight: sets[before].weight }
        : item;
    }
    return item;
  });
}

export function rangeLabel(range: Range, unit: string) {
  return `${range.min === range.max ? range.min : `${range.min}–${range.max}`} ${unit}`;
}

/** Such as " · 8–10 reps · 135–145 lb", or nothing for a plan without targets. */
export function targetLabel(target?: SetTarget) {
  if (!target) return "";
  const weight = target.weight ? ` · ${rangeLabel(target.weight, target.weight.unit)}` : "";
  return ` · ${rangeLabel(target.reps, "reps")}${weight}`;
}

/** Best set of each of the last workouts, oldest first: the heaviest, or the most reps without weight. */
export function progressPoints(
  type: ExerciseType,
  history: ExerciseSession[],
  unit: WeightUnit,
  limit = 6,
): ProgressPoint[] {
  return history
    .map(({ sessionId, endedAt, sets }) => ({
      sessionId,
      endedAt,
      value: Math.max(
        0,
        ...sets.map((set) =>
          type === "weighted" ? convertWeight(set.weight ?? 0, set.unit, unit) : set.reps,
        ),
      ),
    }))
    .filter((point) => point.value > 0)
    .slice(0, limit)
    .reverse();
}
