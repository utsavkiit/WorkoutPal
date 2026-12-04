import { useEffect, useMemo, useState } from 'react';
import { computeMuscleAnalytics } from './engine';
import { isValidDay, PeriodKind, previousRange, resolvePeriod } from './dates';
import { createWorkoutHistoryRepository, WorkoutHistoryRepository } from './historyRepository';
import { defaultMapper } from './mapping';
import { buildHeatmapModel, buildMuscleDetail } from './model';
import { HeatmapMode, Scheme } from './scales';
import { CompletedSet, DayRange, ExerciseMuscleMapper, MuscleId } from './types';

export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** MuscleHeatmapViewModel: owns mode/period/selection state; everything it returns is derived from pure functions. */
export function useMuscleHeatmap(opts: { scheme: Scheme; refreshKey?: number; repository?: WorkoutHistoryRepository; mapper?: ExerciseMuscleMapper; now?: Date; timeZone?: string }) {
  const { scheme, refreshKey = 0, mapper = defaultMapper } = opts;
  const timeZone = opts.timeZone ?? deviceTimeZone();
  const [sets, setSets] = useState<CompletedSet[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<HeatmapMode>('volume');
  const [period, setPeriod] = useState<PeriodKind>('this_week');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [selected, setSelected] = useState<MuscleId | null>(null);

  useEffect(() => {
    let live = true;
    (opts.repository ?? createWorkoutHistoryRepository()).completedSets().then(s => { if (live) { setSets(s); setError(null); } }, e => { if (live) setError(String(e?.message ?? e)); });
    return () => { live = false; };
  }, [refreshKey, opts.repository]);

  const customError = period !== 'custom' ? null : !isValidDay(customStart) || !isValidDay(customEnd) ? 'Enter dates as YYYY-MM-DD.' : customStart > customEnd ? 'Start must be on or before end.' : null;
  const range: DayRange | null = useMemo(() => {
    if (period === 'custom') return customError ? null : { start: customStart, end: customEnd };
    return resolvePeriod(period, opts.now ?? new Date(), timeZone);
  }, [period, customStart, customEnd, customError, timeZone, opts.now, refreshKey]);

  const analytics = useMemo(() => (sets && range ? computeMuscleAnalytics(sets, mapper, range, timeZone) : null), [sets, range, mapper, timeZone]);
  const previous = useMemo(() => (sets && range ? computeMuscleAnalytics(sets, mapper, previousRange(range), timeZone) : null), [sets, range, mapper, timeZone]);
  const model = useMemo(() => (analytics ? buildHeatmapModel(analytics, mode, scheme) : null), [analytics, mode, scheme]);
  const detail = useMemo(() => (analytics && selected ? buildMuscleDetail(analytics, previous, selected) : null), [analytics, previous, selected]);

  return { loading: sets === null && !error, error, mode, setMode, period, setPeriod, customStart, setCustomStart, customEnd, setCustomEnd, customError, range, timeZone, model, detail, selected, select: setSelected };
}
