import { daysBetween } from './dates';
import { DayRange, MuscleStats } from './types';

export type HeatmapMode = 'volume' | 'frequency' | 'intensity';
export type Scheme = 'light' | 'dark';
export interface Band { level: number; label: string; color: string }
export interface Scale { mode: HeatmapMode; title: string; unit: string; note: string; none: { label: string; color: string }; bands: Band[] }

const NEUTRAL = { light: '#C6CBC4', dark: '#3B403A' };
const palettes = {
  volume: { light: ['#FFE585', '#FFA24A', '#EE4B3F', '#9E0F22'], dark: ['#FFE066', '#FF9A3D', '#FF5A4F', '#C81E36'] },
  frequency: { light: ['#BDE3F3', '#76C1E6', '#3A93D2', '#1B58A8'], dark: ['#9BD3EE', '#5AAEE0', '#3A86D8', '#2C5FC4'] },
  intensity: { light: ['#E2D3F7', '#BEA0EE', '#9565DB', '#65279F'], dark: ['#CDB6F2', '#A683E8', '#8450D6', '#6A2DB8'] },
} as const;

/** Lower bounds of each band, in "per week" units for volume/frequency and RIR (descending) for intensity. */
export const VOLUME_BOUNDS = [0.0001, 5, 10, 16] as const;      // 1-4, 5-9, 10-15, 16+ equivalent sets
export const FREQUENCY_BOUNDS = [0.0001, 2, 3, 4] as const;     // 1, 2, 3, 4+ days
export const INTENSITY_RIR_BOUNDS = [Infinity, 3, 2, 1] as const; // >=3, 2-3, 1-2, <1 average RIR

export function buildScale(mode: HeatmapMode, scheme: Scheme): Scale {
  const none = { label: mode === 'intensity' ? 'Insufficient data' : 'None', color: NEUTRAL[scheme] };
  const p = palettes[mode][scheme];
  const bands = (labels: string[]): Band[] => labels.map((label, i) => ({ level: i + 1, label, color: p[i] }));
  if (mode === 'volume') return { mode, title: 'Weekly volume', unit: 'equivalent sets', note: 'Bands compare weekly averages. Secondary muscles count 0.5 per set (an estimate). Bands are descriptive, not targets.', none, bands: bands(['1–4', '5–9', '10–15', '16+']) };
  if (mode === 'frequency') return { mode, title: 'Training frequency', unit: 'days per week', note: 'Distinct days with any work for the muscle, direct or indirect.', none, bands: bands(['1 day', '2 days', '3 days', '4+ days']) };
  return { mode, title: 'Effort (RIR)', unit: 'average reps in reserve', note: 'Lower RIR means higher effort. Only sets with a recorded RIR count; no estimate is made otherwise.', none, bands: bands(['3+ RIR', '2–3', '1–2', '<1 RIR']) };
}

export const weeksIn = (range: DayRange) => (daysBetween(range.start, range.end) + 1) / 7;

/** The single number that drives both the color band and the displayed value for a muscle. null = no data. */
export function metricValue(mode: HeatmapMode, s: MuscleStats, range: DayRange): number | null {
  if (mode === 'intensity') return s.avgRir;
  const perWeek = Math.max(weeksIn(range), 1); // never inflate a partial week
  return mode === 'volume' ? s.equivalent / perWeek : s.frequencyDays / perWeek;
}

/** 0 = no data/none, 1..4 = band level. */
export function bandLevel(mode: HeatmapMode, value: number | null): number {
  if (value === null || (mode !== 'intensity' && value <= 0)) return 0;
  if (mode === 'intensity') { const b = INTENSITY_RIR_BOUNDS; return value >= b[1] ? 1 : value >= b[2] ? 2 : value >= b[3] ? 3 : 4; }
  const b = mode === 'volume' ? VOLUME_BOUNDS : FREQUENCY_BOUNDS;
  let level = 0; b.forEach((lo, i) => { if (value >= lo) level = i + 1; });
  return level;
}
export const colorFor = (scale: Scale, level: number) => (level === 0 ? scale.none.color : scale.bands[level - 1].color);
