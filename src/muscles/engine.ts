import { eachDay, localDay } from './dates';
import { CompletedSet, DayRange, ExerciseBreakdown, ExerciseMuscleMapper, MUSCLES, MuscleAnalytics, MuscleId, MuscleStats, UnmappedExercise } from './types';

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Deterministic aggregation of completed sets into per-muscle analytics. Pure; no I/O. */
export function computeMuscleAnalytics(sets: readonly CompletedSet[], mapper: ExerciseMuscleMapper, range: DayRange, timeZone: string): MuscleAnalytics {
  const days = eachDay(range);
  const acc = {} as Record<MuscleId, { direct: number; indirect: number; days: Set<string>; rir: number[]; total: number; ex: Map<string, ExerciseBreakdown>; daily: Map<string, number> }>;
  for (const m of MUSCLES) acc[m] = { direct: 0, indirect: 0, days: new Set(), rir: [], total: 0, ex: new Map(), daily: new Map() };
  const unmapped = new Map<string, UnmappedExercise>();
  let totalSets = 0;

  for (const set of sets) {
    const day = localDay(set.performedAt, timeZone);
    if (day < range.start || day > range.end) continue;
    totalSets++;
    const mapping = mapper.resolve({ id: set.exerciseId, name: set.exerciseName, muscleGroup: set.muscleGroup });
    if (mapping.status === 'unmapped') {
      const u = unmapped.get(set.exerciseId) ?? { exerciseId: set.exerciseId, name: set.exerciseName, sets: 0 };
      u.sets++; unmapped.set(set.exerciseId, u); continue;
    }
    for (const c of mapping.contributions) {
      const a = acc[c.muscle];
      if (c.role === 'primary') a.direct += c.weight; else a.indirect += c.weight;
      a.days.add(day); a.total++;
      a.daily.set(day, (a.daily.get(day) ?? 0) + c.weight);
      if (typeof set.rir === 'number' && Number.isFinite(set.rir) && set.rir >= 0) a.rir.push(set.rir);
      const e = a.ex.get(set.exerciseId) ?? { exerciseId: set.exerciseId, name: set.exerciseName, sets: 0, direct: 0, indirect: 0, inferred: mapping.source === 'inferred' };
      e.sets++; if (c.role === 'primary') e.direct += c.weight; else e.indirect += c.weight;
      a.ex.set(set.exerciseId, e);
    }
  }

  const muscles = {} as Record<MuscleId, MuscleStats>;
  for (const m of MUSCLES) {
    const a = acc[m];
    muscles[m] = {
      muscle: m, direct: round(a.direct), indirect: round(a.indirect), equivalent: round(a.direct + a.indirect),
      frequencyDays: a.days.size,
      avgRir: a.rir.length ? round(a.rir.reduce((x, y) => x + y, 0) / a.rir.length) : null,
      rirSets: a.rir.length, totalSets: a.total,
      exercises: [...a.ex.values()].map(e => ({ ...e, direct: round(e.direct), indirect: round(e.indirect) })).sort((x, y) => (y.direct + y.indirect) - (x.direct + x.indirect) || x.name.localeCompare(y.name)),
      daily: days.map(day => ({ day, sets: round(a.daily.get(day) ?? 0) })),
    };
  }
  return { range, timeZone, mappingVersion: mapper.version, muscles, unmapped: [...unmapped.values()].sort((x, y) => y.sets - x.sets || x.name.localeCompare(y.name)), totalSets };
}
