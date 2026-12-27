// The vitamins, minerals and other nutrients tracked beside calories and macros.
// Shared by the app, the food-brands Edge Function (Deno) and scripts/build-usda-foods.mjs,
// so keep it free of imports. Adding a nutrient here also needs Supabase columns
// and a regenerated src/data/usdaFoods.json, whose values follow this order.

export type MicroKey =
  | 'fiberG' | 'sugarG' | 'addedSugarG' | 'saturatedFatG' | 'omega3G' | 'cholesterolMg'
  | 'sodiumMg' | 'potassiumMg' | 'calciumMg' | 'magnesiumMg' | 'ironMg' | 'zincMg' | 'seleniumMcg'
  | 'vitaminAMcg' | 'vitaminCMg' | 'vitaminDMcg' | 'vitaminEMg' | 'vitaminKMcg' | 'vitaminB6Mg' | 'folateMcg' | 'vitaminB12Mcg';

/** A missing nutrient is unknown, which is not the same as zero. */
export type Micros = Partial<Record<MicroKey, number>>;

export type MicroGroup = 'general' | 'minerals' | 'vitamins';
export const MICRO_GROUP_LABELS: Record<MicroGroup, string> = { general: 'Fiber, fats and sugars', minerals: 'Minerals', vitamins: 'Vitamins' };

export interface MicroNutrient {
  key: MicroKey;
  /** Column in SQLite and Supabase. */
  column: string;
  label: string;
  unit: 'g' | 'mg' | 'mcg';
  group: MicroGroup;
  /** FDA Daily Value for adults (21 CFR 101.9). Null where the FDA sets none. */
  dailyValue: number | null;
  /** The Daily Value is a ceiling to stay under, not a goal to reach. */
  limit?: true;
  /** Highest believable amount in one serving; catches a value typed in the wrong unit. */
  max: number;
}

/** Order here is display order, and the order of the values in src/data/usdaFoods.json. */
export const MICRONUTRIENTS: readonly MicroNutrient[] = [
  { key: 'fiberG', column: 'fiber_g', label: 'Fiber', unit: 'g', group: 'general', dailyValue: 28, max: 1000 },
  { key: 'omega3G', column: 'omega3_g', label: 'Omega-3', unit: 'g', group: 'general', dailyValue: null, max: 1000 },
  { key: 'saturatedFatG', column: 'saturated_fat_g', label: 'Saturated fat', unit: 'g', group: 'general', dailyValue: 20, limit: true, max: 1000 },
  { key: 'cholesterolMg', column: 'cholesterol_mg', label: 'Cholesterol', unit: 'mg', group: 'general', dailyValue: 300, limit: true, max: 50000 },
  { key: 'sugarG', column: 'sugar_g', label: 'Total sugar', unit: 'g', group: 'general', dailyValue: null, max: 1000 },
  { key: 'addedSugarG', column: 'added_sugar_g', label: 'Added sugar', unit: 'g', group: 'general', dailyValue: 50, limit: true, max: 1000 },
  { key: 'sodiumMg', column: 'sodium_mg', label: 'Sodium', unit: 'mg', group: 'minerals', dailyValue: 2300, limit: true, max: 500000 },
  { key: 'potassiumMg', column: 'potassium_mg', label: 'Potassium', unit: 'mg', group: 'minerals', dailyValue: 4700, max: 500000 },
  { key: 'calciumMg', column: 'calcium_mg', label: 'Calcium', unit: 'mg', group: 'minerals', dailyValue: 1300, max: 500000 },
  { key: 'magnesiumMg', column: 'magnesium_mg', label: 'Magnesium', unit: 'mg', group: 'minerals', dailyValue: 420, max: 500000 },
  { key: 'ironMg', column: 'iron_mg', label: 'Iron', unit: 'mg', group: 'minerals', dailyValue: 18, max: 50000 },
  { key: 'zincMg', column: 'zinc_mg', label: 'Zinc', unit: 'mg', group: 'minerals', dailyValue: 11, max: 50000 },
  { key: 'seleniumMcg', column: 'selenium_mcg', label: 'Selenium', unit: 'mcg', group: 'minerals', dailyValue: 55, max: 500000 },
  { key: 'vitaminAMcg', column: 'vitamin_a_mcg', label: 'Vitamin A', unit: 'mcg', group: 'vitamins', dailyValue: 900, max: 500000 },
  { key: 'vitaminCMg', column: 'vitamin_c_mg', label: 'Vitamin C', unit: 'mg', group: 'vitamins', dailyValue: 90, max: 500000 },
  { key: 'vitaminDMcg', column: 'vitamin_d_mcg', label: 'Vitamin D', unit: 'mcg', group: 'vitamins', dailyValue: 20, max: 50000 },
  { key: 'vitaminEMg', column: 'vitamin_e_mg', label: 'Vitamin E', unit: 'mg', group: 'vitamins', dailyValue: 15, max: 50000 },
  { key: 'vitaminKMcg', column: 'vitamin_k_mcg', label: 'Vitamin K', unit: 'mcg', group: 'vitamins', dailyValue: 120, max: 500000 },
  { key: 'vitaminB6Mg', column: 'vitamin_b6_mg', label: 'Vitamin B6', unit: 'mg', group: 'vitamins', dailyValue: 1.7, max: 50000 },
  { key: 'folateMcg', column: 'folate_mcg', label: 'Folate', unit: 'mcg', group: 'vitamins', dailyValue: 400, max: 500000 },
  { key: 'vitaminB12Mcg', column: 'vitamin_b12_mcg', label: 'Vitamin B12', unit: 'mcg', group: 'vitamins', dailyValue: 2.4, max: 50000 },
];

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** Builds a Micros from a lookup, leaving out anything that is not a usable amount. */
function collect(read: (nutrient: MicroNutrient) => unknown): Micros {
  const out: Micros = {};
  for (const nutrient of MICRONUTRIENTS) { const value = read(nutrient); if (isAmount(value)) out[nutrient.key] = round3(value); }
  return out;
}

export const scaleMicros = (micros: Micros, factor: number): Micros => collect(({ key }) => { const value = micros[key]; return value === undefined ? undefined : value * factor; });
/** Keeps only known nutrients with usable amounts; for data that crossed a network or file boundary. */
export const cleanMicros = (raw: unknown): Micros => (raw && typeof raw === 'object' ? collect(({ key }) => (raw as Record<string, unknown>)[key]) : {});
export const microsFromTuple = (values: readonly (number | null)[]): Micros => collect(nutrient => values[MICRONUTRIENTS.indexOf(nutrient)]);

/** Database columns, in MICRONUTRIENTS order. */
export const MICRO_COLUMNS: readonly string[] = MICRONUTRIENTS.map(n => n.column);
export const microColumnValues = (micros: Micros): (number | null)[] => MICRONUTRIENTS.map(n => micros[n.key] ?? null);
export const microsFromColumns = (row: object): Micros => collect(({ column }) => (row as Record<string, unknown>)[column]);

/**
 * Reads FoodData Central amounts (keyed by nutrient id, per 100 g or 100 ml) into our nutrients.
 * Vitamin D is converted from IU, which is exact. Vitamin A in IU is left unknown, because the
 * conversion depends on whether it came from retinol or beta-carotene.
 */
export function microsFromFdc(amounts: ReadonlyMap<number, number>): Micros {
  const get = (...ids: number[]) => { for (const id of ids) { const value = amounts.get(id); if (value !== undefined) return value; } return undefined; };
  // ALA (the exact isomer when measured, otherwise total 18:3), EPA, DPA and DHA.
  const omega3 = [get(1404, 1270), get(1278), get(1280), get(1272)].filter((v): v is number => v !== undefined);
  const vitaminDIu = get(1110);
  return cleanMicros({
    fiberG: get(1079), sugarG: get(2000, 1063), addedSugarG: get(1235), saturatedFatG: get(1258), cholesterolMg: get(1253),
    omega3G: omega3.length ? omega3.reduce((a, b) => a + b, 0) : undefined,
    sodiumMg: get(1093), potassiumMg: get(1092), calciumMg: get(1087), magnesiumMg: get(1090), ironMg: get(1089), zincMg: get(1095), seleniumMcg: get(1103),
    vitaminAMcg: get(1106), vitaminCMg: get(1162), vitaminDMcg: get(1114) ?? (vitaminDIu === undefined ? undefined : vitaminDIu / 40),
    vitaminEMg: get(1109), vitaminKMcg: get(1185), vitaminB6Mg: get(1175), folateMcg: get(1190, 1177), vitaminB12Mcg: get(1178),
  });
}

export interface MicroTotal { nutrient: MicroNutrient; amount: number; /** Entries that report this nutrient. */ known: number; /** Entries counted. */ of: number; /** Part of the amount assumed taken from supplements. */ supplements?: number }

/** Day totals for the nutrients at least one live entry or supplement reports. `known < of` means the true total is higher or equal. */
export function totalMicros(entries: readonly { micros: Micros; deletedAt?: string | null }[], supplements: Micros = {}): MicroTotal[] {
  const live = entries.filter(e => !e.deletedAt);
  return MICRONUTRIENTS.flatMap(nutrient => {
    const values = live.map(e => e.micros[nutrient.key]).filter((v): v is number => v !== undefined); const extra = supplements[nutrient.key];
    if (!values.length && extra === undefined) return [];
    return [{ nutrient, amount: round3(values.reduce((a, b) => a + b, extra ?? 0)), known: values.length, of: live.length, ...(extra === undefined ? {} : { supplements: extra }) }];
  });
}


export interface LoggedMicros { foodId: string; foodName: string; micros: Micros; deletedAt?: string | null }
export interface MicroSources { /** Foods that supply the nutrient, largest first. */ foods: { foodId: string; name: string; amount: number }[]; /** Names of foods whose amount is unknown. */ unknown: string[] }

/** Where a day's total for one nutrient came from. A food logged more than once is one row; foods with a reported zero are left out. */
export function microSources(entries: readonly LoggedMicros[], key: MicroKey): MicroSources {
  const foods = new Map<string, MicroSources['foods'][number]>(); const unknown = new Map<string, string>();
  for (const { foodId, foodName, micros, deletedAt } of entries) {
    if (deletedAt) continue;
    const value = micros[key];
    if (value === undefined) unknown.set(foodId, foodName);
    else if (value > 0) foods.set(foodId, { foodId, name: foodName, amount: round3((foods.get(foodId)?.amount ?? 0) + value) });
  }
  return { foods: [...foods.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)), unknown: [...unknown.values()] };
}

/** A food's share of the total, such as "40%" or "<1%". */
export function formatShare(amount: number, total: number): string {
  const percent = total > 0 ? (amount / total) * 100 : 0;
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;
}

/** Small amounts keep enough digits to be useful: 0.04 g omega-3, 2.4 mcg B12, 1840 mg sodium. */
export function formatMicro(value: number): string {
  if (value >= 100) return String(Math.round(value));
  if (value >= 1) return String(Math.round(value * 10) / 10);
  return String(Math.round(value * 100) / 100);
}

/** Problems with nutrients the user typed for one serving. */
export function microErrors(micros: Micros): string[] {
  return MICRONUTRIENTS.flatMap(({ key, label, unit, max }) => {
    const value = micros[key];
    return value === undefined || (isAmount(value) && value <= max) ? [] : [`${label} must be between 0 and ${max} ${unit}.`];
  });
}
