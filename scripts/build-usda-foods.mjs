#!/usr/bin/env node
// Builds src/data/usdaFoods.json from the USDA FoodData Central "SR Legacy"
// CSV release (public domain / CC0). The app ships the generated file so the
// food catalog works offline; this script only needs to run when refreshing it.
//
//   node scripts/build-usda-foods.mjs                 # downloads the release to a temp dir
//   node scripts/build-usda-foods.mjs --source <dir>  # uses an already extracted release
//
// Needs Node 22.18+ (it imports the TypeScript nutrient list directly).
//
// Output rows are compact tuples (see UsdaFoodRow in src/nutrition/food.ts):
//   [fdcId, name, category, servingLabel, servingGrams, kcal, protein, carbs, fat, micros]
// micros follows MICRONUTRIENTS order in src/nutrition/micros.ts; null means USDA has no value.
// Nutrients are scaled to the serving, not per 100 g.
import { execFileSync } from 'node:child_process';
import { createReadStream, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { microColumnValues, microsFromFdc } from '../src/nutrition/micros.ts';

const RELEASE_URL = 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip';
const ENERGY_IDS = [1008, 2047, 2048]; // Energy, then Atwater general/specific factors
const PROTEIN = 1003, FAT = 1004, CARBS = 1005;
const EXCLUDED_CATEGORIES = new Set(['Baby Foods', 'American Indian/Alaska Native Foods', 'Quality Control Materials', 'Branded Food Products Database']);
const EXCLUDED_NAME = /USDA Commodity|NFS\b/i;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'usdaFoods.json');

function parseCsvLine(line) {
  const cells = []; let cell = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) { if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true; else if (ch === ',') { cells.push(cell); cell = ''; } else cell += ch;
  }
  cells.push(cell); return cells;
}
async function readCsv(dir, file, onRow) {
  const lines = createInterface({ input: createReadStream(join(dir, file)), crlfDelay: Infinity });
  let header = null;
  for await (const line of lines) {
    if (!line) continue;
    const cells = parseCsvLine(line);
    if (!header) { header = cells; continue; }
    onRow(Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ''])));
  }
}

const sourceFlag = process.argv.indexOf('--source');
let dir;
if (sourceFlag > -1) dir = process.argv[sourceFlag + 1];
else {
  dir = mkdtempSync(join(tmpdir(), 'usda-sr-legacy-'));
  const zip = join(dir, 'release.zip');
  const response = await fetch(RELEASE_URL);
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
  execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  dir = join(dir, 'FoodData_Central_sr_legacy_food_csv_2018-04');
}

const categories = new Map(); const units = new Map(); const foods = new Map(); const portions = new Map(); const nutrients = new Map();
await readCsv(dir, 'food_category.csv', r => categories.set(r.id, r.description));
await readCsv(dir, 'measure_unit.csv', r => units.set(r.id, r.name));
await readCsv(dir, 'food.csv', r => {
  const category = categories.get(r.food_category_id) ?? '';
  if (EXCLUDED_CATEGORIES.has(category) || EXCLUDED_NAME.test(r.description)) return;
  const name = r.description.replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/i, '').trim();
  foods.set(r.fdc_id, { fdc: Number(r.fdc_id), name, category });
});
await readCsv(dir, 'food_portion.csv', r => {
  const grams = Number(r.gram_weight); const amount = Number(r.amount);
  if (!foods.has(r.fdc_id) || !(grams >= 5 && grams <= 1000) || !(amount > 0)) return;
  const unit = units.get(r.measure_unit_id); const text = [unit && unit !== 'undetermined' ? unit : '', r.portion_description, r.modifier].map(s => s.trim()).filter(Boolean).join(' ');
  if (!text) return;
  const seq = Number(r.seq_num) || 999; const existing = portions.get(r.fdc_id);
  if (!existing || seq < existing.seq) portions.set(r.fdc_id, { seq, amount, grams, text });
});
await readCsv(dir, 'food_nutrient.csv', r => {
  if (!foods.has(r.fdc_id)) return;
  const id = Number(r.nutrient_id); if (r.amount === '' || !Number.isFinite(Number(r.amount))) return;
  const entry = nutrients.get(r.fdc_id) ?? {}; entry[id] = Number(r.amount); nutrients.set(r.fdc_id, entry);
});

const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
// Three significant digits is finer than the source data and keeps the bundled file small.
const compact = value => (value === null ? null : value >= 1000 ? Math.round(value) : Number(value.toPrecision(3)));
/** Trailing unknowns are dropped to save space; readers treat missing and null alike. */
const microTuple = (n, factor) => {
  const micros = microsFromFdc(new Map(Object.entries(n).map(([id, amount]) => [Number(id), amount * factor])));
  const values = microColumnValues(micros).map(compact);
  while (values.length && values.at(-1) === null) values.pop();
  return values;
};
const rows = [];
for (const food of foods.values()) {
  const n = nutrients.get(String(food.fdc)); if (!n) continue;
  const energy = ENERGY_IDS.map(id => n[id]).find(v => Number.isFinite(v));
  if (!Number.isFinite(energy) || ![PROTEIN, FAT, CARBS].every(id => Number.isFinite(n[id]))) continue;
  const portion = portions.get(String(food.fdc));
  const grams = portion ? portion.grams : 100; const factor = grams / 100;
  const label = portion ? `${Number.isInteger(portion.amount) ? portion.amount : round(portion.amount, 2)} ${portion.text} (${round(grams, 1)} g)` : '100 g';
  rows.push([food.fdc, food.name, food.category, label, round(grams, 1), round(energy * factor, 1), round(n[PROTEIN] * factor, 1), round(n[CARBS] * factor, 1), round(n[FAT] * factor, 1), microTuple(n, factor)]);
}
rows.sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0]);
writeFileSync(out, `${JSON.stringify(rows)}\n`);
console.log(`Wrote ${rows.length} USDA foods to ${out}`);
