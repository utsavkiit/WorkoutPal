import { bandLevel, buildScale, colorFor, HeatmapMode, metricValue, Scale, Scheme } from './scales';
import { ExerciseBreakdown, MUSCLE_LABELS, MUSCLES, MuscleAnalytics, MuscleId, MuscleStats, UnmappedExercise } from './types';

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

export interface RegionModel { muscle: MuscleId; label: string; level: number; color: string; display: string; accessibilityLabel: string }
export interface Comparison { metric: string; current: number; previous: number; delta: number; text: string }
export interface MuscleDetail {
  muscle: MuscleId; label: string; direct: number; indirect: number; equivalent: number; frequencyDays: number;
  avgRir: number | null; rirSets: number; totalSets: number; rirText: string;
  exercises: ExerciseBreakdown[]; daily: { day: string; sets: number }[]; comparison: Comparison[]; hasInferredExercises: boolean;
}
export interface HeatmapModel {
  mode: HeatmapMode; scale: Scale; regions: Record<MuscleId, RegionModel>; unmapped: UnmappedExercise[];
  isEmpty: boolean; mappingVersion: string; periodLabel: string;
}

function display(mode: HeatmapMode, s: MuscleStats): string {
  if (mode === 'volume') return `${fmt(s.equivalent)} sets`;
  if (mode === 'frequency') return `${s.frequencyDays} ${s.frequencyDays === 1 ? 'day' : 'days'}`;
  return s.avgRir === null ? 'Insufficient data' : `${fmt(s.avgRir)} RIR`;
}
function describe(mode: HeatmapMode, s: MuscleStats): string {
  const name = MUSCLE_LABELS[s.muscle];
  if (mode === 'volume') return `${name}: ${fmt(s.direct)} direct and ${fmt(s.indirect)} indirect sets`;
  if (mode === 'frequency') return `${name}: trained on ${s.frequencyDays} ${s.frequencyDays === 1 ? 'day' : 'days'}`;
  return s.avgRir === null ? `${name}: insufficient RIR data` : `${name}: average ${fmt(s.avgRir)} reps in reserve across ${s.rirSets} of ${s.totalSets} sets`;
}

export function buildHeatmapModel(analytics: MuscleAnalytics, mode: HeatmapMode, scheme: Scheme): HeatmapModel {
  const scale = buildScale(mode, scheme);
  const regions = {} as Record<MuscleId, RegionModel>;
  for (const m of MUSCLES) {
    const s = analytics.muscles[m];
    const level = bandLevel(mode, metricValue(mode, s, analytics.range));
    regions[m] = { muscle: m, label: MUSCLE_LABELS[m], level, color: colorFor(scale, level), display: display(mode, s), accessibilityLabel: describe(mode, s) };
  }
  const { start, end } = analytics.range;
  return { mode, scale, regions, unmapped: analytics.unmapped, isEmpty: analytics.totalSets === 0, mappingVersion: analytics.mappingVersion, periodLabel: start === end ? start : `${start} – ${end}` };
}

function compare(metric: string, current: number, previous: number, unit: string): Comparison {
  const delta = Math.round((current - previous) * 10) / 10;
  const text = delta === 0 ? `No change vs previous period (${fmt(previous)} ${unit})` : `${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))} ${unit} vs previous period (${fmt(previous)})`;
  return { metric, current, previous, delta, text };
}

export function buildMuscleDetail(analytics: MuscleAnalytics, previous: MuscleAnalytics | null, muscle: MuscleId): MuscleDetail {
  const s = analytics.muscles[muscle];
  const p = previous?.muscles[muscle];
  const comparison = p ? [compare('Equivalent sets', s.equivalent, p.equivalent, 'sets'), compare('Days trained', s.frequencyDays, p.frequencyDays, 'days')] : [];
  return {
    muscle, label: MUSCLE_LABELS[muscle], direct: s.direct, indirect: s.indirect, equivalent: s.equivalent, frequencyDays: s.frequencyDays,
    avgRir: s.avgRir, rirSets: s.rirSets, totalSets: s.totalSets,
    rirText: s.avgRir === null ? 'Insufficient data' : `${fmt(s.avgRir)} RIR (${s.rirSets} of ${s.totalSets} sets logged)`,
    exercises: s.exercises, daily: s.daily, comparison, hasInferredExercises: s.exercises.some(e => e.inferred),
  };
}

export interface DistributionBar { label: string; start: string; end: string; sets: number }
/** One bar per day up to 31 days; longer ranges collapse into 7-day buckets so bars stay legible. */
export function distributionBars(daily: readonly { day: string; sets: number }[]): DistributionBar[] {
  if (daily.length <= 31) return daily.map(d => ({ label: d.day.slice(8), start: d.day, end: d.day, sets: d.sets }));
  const bars: DistributionBar[] = [];
  for (let i = 0; i < daily.length; i += 7) {
    const chunk = daily.slice(i, i + 7);
    bars.push({ label: chunk[0].day.slice(5), start: chunk[0].day, end: chunk[chunk.length - 1].day, sets: Math.round(chunk.reduce((n, d) => n + d.sets, 0) * 10) / 10 });
  }
  return bars;
}
