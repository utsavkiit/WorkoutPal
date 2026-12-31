// Medications and supplements the user takes. Nothing is logged per dose: an item is assumed
// taken as set until it is changed or stopped. Pure, so it can be unit tested directly.
import { MAX_CALORIES_PER_SERVING, MAX_GRAMS_PER_SERVING_NUTRIENT, Macros, ZERO_MACROS, isDayKey, roundMacros } from '../nutrition/food.ts';
import { MICRONUTRIENTS, MicroNutrient, Micros, cleanMicros, microErrors, microsFromColumns, scaleMicros } from '../nutrition/micros.ts';

export type RegimenKind = 'medication' | 'supplement';
export const REGIMEN_KINDS: readonly RegimenKind[] = ['supplement', 'medication'];
export const KIND_LABELS: Record<RegimenKind, string> = { supplement: 'Supplement', medication: 'Medication' };

export type Frequency = 'daily' | 'weekdays' | 'interval' | 'as_needed';
export const FREQUENCIES: readonly Frequency[] = ['daily', 'weekdays', 'interval', 'as_needed'];
export const FREQUENCY_LABELS: Record<Frequency, string> = { daily: 'Every day', weekdays: 'Certain days', interval: 'Every few days', as_needed: 'As needed' };

export const DOSE_UNITS: readonly string[] = ['mg', 'mcg', 'g', 'IU', 'mL', 'tablet', 'capsule', 'softgel', 'scoop', 'drop', 'puff', 'unit'];
const COUNTED_UNITS = new Set(['tablet', 'capsule', 'softgel', 'scoop', 'drop', 'puff', 'unit']);
/** Sunday first, matching Date.getDay and the weekly review day. */
export const WEEKDAY_LABELS: readonly string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Calories and macros a dose can have. Columns match the food log. */
export const MACRO_FIELDS: readonly { key: keyof Macros; column: string; label: string; unit: string; max: number }[] = [
  { key: 'calories', column: 'calories', label: 'Calories', unit: 'kcal', max: MAX_CALORIES_PER_SERVING }, { key: 'proteinG', column: 'protein_g', label: 'Protein', unit: 'g', max: MAX_GRAMS_PER_SERVING_NUTRIENT },
  { key: 'carbsG', column: 'carbs_g', label: 'Carbs', unit: 'g', max: MAX_GRAMS_PER_SERVING_NUTRIENT }, { key: 'fatG', column: 'fat_g', label: 'Fat', unit: 'g', max: MAX_GRAMS_PER_SERVING_NUTRIENT },
];

export interface RegimenDetails {
  kind: RegimenKind;
  name: string;
  /** Amount in one dose. */
  doseAmount: number;
  doseUnit: string;
  frequency: Frequency;
  /** Doses on each day it is taken. */
  timesPerDay: number;
  /** Days of the week, 0 is Sunday. Only for `weekdays`. */
  weekdays: number[];
  /** Days between doses. Only for `interval`. */
  intervalDays: number | null;
  note: string | null;
  /** Nutrients in one dose. Only for supplements; a missing nutrient is unknown. */
  nutrients: Micros;
  /** Calories and macros in one dose. Only for supplements; a missing one counts as nothing. */
  macros: Partial<Macros>;
}

/** One version of an item. A later version of the same item supersedes it from its validFrom day on. */
export interface RegimenVersion extends RegimenDetails {
  id: string;
  /** Stays the same across every version of an item. */
  itemId: string;
  /** The day an `interval` schedule counts from. */
  intervalFrom: string | null;
  /** False once the item is stopped. */
  active: boolean;
  validFrom: string;
  createdAt: string;
}

/** The synced shape. SQLite keeps weekdays and nutrients as JSON text and active as 0 or 1. */
export interface UserRegimenRow {
  id: string; owner_id: string | null; item_id: string; kind: RegimenKind; name: string; dose_amount: number; dose_unit: string;
  frequency: Frequency; times_per_day: number; weekdays: number[]; interval_days: number | null; interval_from: string | null;
  note: string | null; /** Per dose, keyed by the food log's nutrient columns. */ nutrients: Record<string, number>;
  active: boolean; valid_from: string; created_at: string;
}
export const toRegimenVersion = (row: UserRegimenRow): RegimenVersion => ({
  id: row.id, itemId: row.item_id, kind: row.kind, name: row.name, doseAmount: row.dose_amount, doseUnit: row.dose_unit, frequency: row.frequency, timesPerDay: row.times_per_day,
  weekdays: row.weekdays, intervalDays: row.interval_days, intervalFrom: row.interval_from, note: row.note, nutrients: microsFromColumns(row.nutrients),
  macros: Object.fromEntries(MACRO_FIELDS.flatMap(({ key, column }) => (typeof row.nutrients[column] === 'number' ? [[key, row.nutrients[column]]] : []))), active: row.active, validFrom: row.valid_from, createdAt: row.created_at,
});

const positive = (value: number, max: number) => Number.isFinite(value) && value > 0 && value <= max;
const whole = (value: number | null, min: number, max: number) => value !== null && Number.isInteger(value) && value >= min && value <= max;

export function regimenErrors(input: RegimenDetails): string[] {
  const errors: string[] = [];
  const name = input.name.trim();
  if (!name) errors.push('Enter a name.');
  else if (name.length > 120) errors.push('The name must be 120 characters or fewer.');
  if (!positive(input.doseAmount, 1_000_000)) errors.push('Enter the amount you take each time, such as 5.');
  if (!input.doseUnit.trim() || input.doseUnit.length > 20) errors.push('Choose a unit for the dose.');
  if (!FREQUENCIES.includes(input.frequency)) errors.push('Choose how often you take it.');
  if (input.frequency !== 'as_needed' && !whole(input.timesPerDay, 1, 24)) errors.push('Times a day must be a whole number from 1 to 24.');
  if (input.frequency === 'weekdays' && (!input.weekdays.length || input.weekdays.some(day => !whole(day, 0, 6)))) errors.push('Choose at least one day of the week.');
  if (input.frequency === 'interval' && !whole(input.intervalDays, 2, 365)) errors.push('Days between doses must be a whole number from 2 to 365.');
  if ((input.note ?? '').trim().length > 300) errors.push('The note must be 300 characters or fewer.');
  if (input.kind === 'supplement') {
    for (const { key, label, unit, max } of MACRO_FIELDS) { const value = input.macros[key]; if (value !== undefined && !(Number.isFinite(value) && value >= 0 && value <= max)) errors.push(`${label} must be between 0 and ${max} ${unit}.`); }
    errors.push(...microErrors(input.nutrients));
  }
  return errors;
}

/** Drops whatever does not belong to the chosen type and frequency, so equal items compare equal. */
export function cleanRegimen(input: RegimenDetails): RegimenDetails {
  return {
    kind: input.kind, name: input.name.trim(), doseAmount: input.doseAmount, doseUnit: input.doseUnit.trim(), frequency: input.frequency,
    timesPerDay: input.frequency === 'as_needed' ? 1 : input.timesPerDay,
    weekdays: input.frequency === 'weekdays' ? [...new Set(input.weekdays)].sort((a, b) => a - b) : [],
    intervalDays: input.frequency === 'interval' ? input.intervalDays : null,
    note: input.note?.trim() || null,
    nutrients: input.kind === 'supplement' ? cleanMicros(input.nutrients) : {},
    macros: input.kind === 'supplement' ? Object.fromEntries(MACRO_FIELDS.flatMap(({ key }) => (input.macros[key] === undefined ? [] : [[key, input.macros[key]]]))) : {},
  };
}

const details = ({ kind, name, doseAmount, doseUnit, frequency, timesPerDay, weekdays, intervalDays, note, nutrients, macros }: RegimenDetails) =>
  JSON.stringify([kind, name, doseAmount, doseUnit, frequency, timesPerDay, weekdays, intervalDays, note, MICRONUTRIENTS.map(({ key }) => nutrients[key] ?? null), MACRO_FIELDS.map(({ key }) => macros[key] ?? null)]);
export const sameRegimen = (a: RegimenDetails, b: RegimenDetails) => details(a) === details(b);

/** The version in force for each item on a day, including stopped ones. `versions` may be in any order. */
export function regimenOn(versions: readonly RegimenVersion[], day: string): RegimenVersion[] {
  const latest = new Map<string, RegimenVersion>();
  for (const version of [...versions].sort(compareVersions)) if (version.validFrom <= day) latest.set(version.itemId, version);
  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name) || a.itemId.localeCompare(b.itemId));
}
export const compareVersions = (a: RegimenVersion, b: RegimenVersion) =>
  (a.validFrom < b.validFrom ? -1 : a.validFrom > b.validFrom ? 1 : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export interface RegimenPeriod extends RegimenVersion { /** First day it no longer applied; null while in force. */ validTo: string | null }

/** An item's versions, newest first. One replaced on the day it began never applied, so it is left out. */
export function regimenHistory(versions: readonly RegimenVersion[], itemId: string): RegimenPeriod[] {
  const own = versions.filter(version => version.itemId === itemId).sort(compareVersions);
  return own.map((version, index) => ({ ...version, validTo: own[index + 1]?.validFrom ?? null })).filter(version => version.validTo !== version.validFrom).reverse();
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** Whether a scheduled dose falls on the day. As-needed items never do, because nothing says they were taken. */
export function isDueOn(item: RegimenVersion, day: string): boolean {
  if (!item.active || !isDayKey(day) || item.validFrom > day) return false;
  if (item.frequency === 'daily') return true;
  if (item.frequency === 'weekdays') return item.weekdays.includes(new Date(`${day}T00:00:00Z`).getUTCDay());
  if (item.frequency === 'interval') { const since = dayNumber(day) - dayNumber(item.intervalFrom ?? item.validFrom); return since >= 0 && !!item.intervalDays && since % item.intervalDays === 0; }
  return false;
}

/** Supplements assumed taken on a day. */
export const supplementsOn = (versions: readonly RegimenVersion[], day: string) => regimenOn(versions, day).filter(item => item.kind === 'supplement' && isDueOn(item, day));

/** Calories and macros assumed taken from supplements on a day. */
export function supplementMacros(versions: readonly RegimenVersion[], day: string): Macros {
  const total = { ...ZERO_MACROS };
  for (const item of supplementsOn(versions, day)) for (const { key } of MACRO_FIELDS) total[key] += (item.macros[key] ?? 0) * item.timesPerDay;
  return roundMacros(total);
}

/** Vitamins, minerals and more assumed taken from supplements on a day. */
export function supplementMicros(versions: readonly RegimenVersion[], day: string): Micros {
  const total: Micros = {};
  for (const item of supplementsOn(versions, day)) {
    const taken = scaleMicros(item.nutrients, item.timesPerDay);
    for (const { key } of MICRONUTRIENTS) { const amount = taken[key]; if (amount !== undefined) total[key] = (total[key] ?? 0) + amount; }
  }
  return cleanMicros(total);
}

export const formatDose = ({ doseAmount, doseUnit }: Pick<RegimenDetails, 'doseAmount' | 'doseUnit'>) =>
  `${doseAmount} ${COUNTED_UNITS.has(doseUnit) && doseAmount !== 1 ? `${doseUnit}s` : doseUnit}`;

export function formatFrequency(item: Pick<RegimenDetails, 'frequency' | 'timesPerDay' | 'weekdays' | 'intervalDays'>): string {
  if (item.frequency === 'as_needed') return 'as needed';
  const times = item.timesPerDay === 1 ? '' : item.timesPerDay === 2 ? 'twice' : `${item.timesPerDay} times`;
  if (item.frequency === 'daily') return times ? `${times} a day` : 'every day';
  const days = item.frequency === 'weekdays' ? item.weekdays.map(day => WEEKDAY_LABELS[day]).join(', ') : item.intervalDays === 2 ? 'every other day' : `every ${item.intervalDays} days`;
  return times ? `${times} a day, ${days}` : days;
}
export const formatRegimen = (item: RegimenDetails) => `${formatDose(item)}, ${formatFrequency(item)}`;

const IN_MCG: Record<string, number> = { mcg: 1, mg: 1000, g: 1_000_000 };
/** Offered as a shortcut when the name is a single tracked vitamin or mineral, so its dose need not be typed twice. */
export function nutrientFromDose({ name, doseAmount, doseUnit }: Pick<RegimenDetails, 'name' | 'doseAmount' | 'doseUnit'>): { nutrient: MicroNutrient; amount: number } | null {
  if (!positive(doseAmount, 1_000_000)) return null;
  // "Vitamin D3" and "K2" are forms of the same nutrient.
  const text = name.toLowerCase().replace(/\b(vitamin\s+)?([dk])[23]\b/g, 'vitamin $2');
  const found = MICRONUTRIENTS.filter(({ group, label, key }) => (group !== 'general') && key !== 'sodiumMg' && new RegExp(`\\b${label.toLowerCase()}\\b`).test(text));
  if (found.length !== 1) return null;
  const [nutrient] = found;
  const mcg = doseUnit === 'IU' && nutrient.key === 'vitaminDMcg' ? doseAmount / 40 : IN_MCG[doseUnit] ? doseAmount * IN_MCG[doseUnit] : null;
  if (mcg === null) return null;
  const amount = Math.round((mcg / IN_MCG[nutrient.unit]) * 1000) / 1000;
  return amount > 0 && amount <= nutrient.max ? { nutrient, amount } : null;
}
