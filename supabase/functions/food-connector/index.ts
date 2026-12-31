import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@2.6.0';
import { createClient } from 'npm:@supabase/supabase-js@2.115.0';
import { z } from 'npm:zod@4.3.6';
import { CONFIDENCES, MEALS, escapeLike } from '../../../src/nutrition/food.ts';
import { MICRO_COLUMNS } from '../../../src/nutrition/micros.ts';
import { handle } from './handler.ts';
import { Context, EntryRow, FoodStore, MAX_DAYS, MAX_ITEMS, ToolError, Usda, deleteEntry, getFoodLog, logFoods, restoreEntry, searchFoods, updateEntry } from './tools.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const fdcKey = (Deno.env.get('FDC_API_KEY') ?? '').trim();
const log = (fields: Record<string, string | number>) => console.log(JSON.stringify(fields));

/** Runs as the signed-in person, so row-level security applies. It also asks for their rows by owner, because a policy may one day let friends read each other's log. */
function storeFor(owner: string, authorization: string): FoodStore {
  const db = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const must = <T>({ data, error }: { data: T; error: { code?: string } | null }): T => {
    if (error) { log({ event: 'food_connector_database_error', code: error.code ?? 'unknown' }); throw new Error('database_error'); }
    return data;
  };
  const entries = () => db.from('food_log_entries').select('*').eq('owner_id', owner);
  /** Supabase caps one select at 1,000 rows, which would silently shorten a long history. */
  const all = async <T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string } | null }>): Promise<T[]> => {
    const rows: T[] = [];
    for (let start = 0; ; start += 1000) { const next = must(await page(start, start + 999)) ?? []; rows.push(...next); if (next.length < 1000) return rows; }
  };
  return {
    entriesBetween: (from, to) => all<EntryRow>((a, b) => entries().is('deleted_at', null).gte('logged_on', from).lte('logged_on', to).order('created_at').order('id').range(a, b)),
    entry: async id => must(await entries().eq('id', id).maybeSingle()),
    insertEntries: async rows => { must(await db.from('food_log_entries').insert(rows.map(row => ({ ...row, owner_id: owner })))); },
    updateEntry: async (id, expected, patch) => must(await db.from('food_log_entries').update(patch).eq('owner_id', owner).eq('id', id).eq('updated_at', expected).select('*').maybeSingle()),
    entriesNamed: async (words, limit) => must(await words.reduce((query, word) => query.ilike('food_name', `%${escapeLike(word)}%`), entries().is('deleted_at', null)).order('created_at', { ascending: false }).limit(limit)) ?? [],
    myFoods: () => all((a, b) => db.from('foods').select('*').eq('owner_id', owner).eq('archived', false).order('name').order('id').range(a, b)),
    myFood: async id => must(await db.from('foods').select('*').eq('owner_id', owner).eq('id', id).eq('archived', false).maybeSingle()),
    goals: until => all((a, b) => db.from('user_goals').select('id,metric,target,unit,valid_from,created_at').eq('owner_id', owner).eq('domain', 'nutrition').lte('valid_from', until).order('id').range(a, b)),
    regimen: () => all((a, b) => db.from('user_regimen').select('*').eq('owner_id', owner).order('id').range(a, b)),
  };
}

/** USDA receives the search text or food number, never who asked. */
const usda: Usda = {
  search: async (query, dataType) => {
    const response = await fetch('https://api.nal.usda.gov/fdc/v1/foods/search', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': fdcKey },
      body: JSON.stringify({ query, dataType: [dataType], pageSize: 25, requireAllWords: true }), signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) { await response.body?.cancel(); log({ event: 'food_connector_usda_error', status: response.status }); throw new Error('usda_error'); }
    return await response.json();
  },
  food: async fdcId => {
    const response = await fetch(`https://api.nal.usda.gov/fdc/v1/food/${fdcId}`, { headers: { 'x-api-key': fdcKey }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (!response.ok) { await response.body?.cancel(); log({ event: 'food_connector_usda_error', status: response.status }); throw new Error('usda_error'); }
    return await response.json();
  },
};

const INSTRUCTIONS = `This is the signed-in person's own WorkoutPal food log.
- Dates are their local calendar days. Work out "today" from their local time, not UTC, and ask if you cannot tell.
- To log food, call search_foods first and prefer a food_ref from it with servings or grams, because its nutrition is looked up. If nothing fits, such as a homemade or restaurant dish, log an estimate and say that you estimated it.
- Set confidence honestly: high for a labelled or weighed food, medium for a fair estimate such as a restaurant meal, low for a rough guess.
- Nutrients that are missing are unknown, not zero.
- Before changing or deleting an entry, read the log to get its id. If more than one entry fits what they said, ask which one.
- If log_foods fails or times out, read the log before trying again, so nothing is logged twice.`;

const day = z.string().describe('Local calendar day, YYYY-MM-DD');
const meal = z.enum(MEALS as [string, ...string[]]);
const confidence = z.enum(CONFIDENCES as [string, ...string[]]).describe('high: labelled or weighed. medium: a fair estimate, like a restaurant meal. low: a rough guess.');
const amount = z.number().min(0);
const nutrients = z.partialRecord(z.enum(MICRO_COLUMNS as [string, ...string[]]), amount).describe('Vitamins, minerals and more, only where known');
const id = z.string().describe('The entry id from get_food_log');

function serverFor(context: Context): McpServer {
  const server = new McpServer({ name: 'workoutpal-food', title: 'WorkoutPal food log', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  const tool = (name: string, title: string, description: string, shape: z.ZodRawShape, annotations: Record<string, boolean>, run: (context: Context, input: any) => Promise<unknown>) =>
    server.registerTool(name, { title, description, inputSchema: z.object(shape), annotations: { openWorldHint: false, ...annotations } }, async (input: unknown) => {
      try { return { content: [{ type: 'text' as const, text: JSON.stringify(await run(context, input)) }] }; }
      catch (error) {
        if (!(error instanceof ToolError)) log({ event: 'food_connector_tool_failed', tool: name, kind: error instanceof Error ? error.name : 'unknown' });
        return { isError: true, content: [{ type: 'text' as const, text: error instanceof ToolError ? error.message : 'The food log could not be reached. Read the log before trying again.' }] };
      }
    });

  tool('get_food_log', 'Read food log', `Meals, daily totals and daily goals for one day or a range of up to ${MAX_DAYS} days. Totals include scheduled supplements up to today, like the app.`,
    { from: day, to: day.optional().describe('Last day; leave out for one day'), today: day.describe("The person's local date today"), include_nutrients: z.boolean().optional().describe('Also total vitamins, minerals, fiber, sugar and more') }, { readOnlyHint: true }, getFoodLog);
  tool('search_foods', 'Search foods', 'Finds foods to log: their own saved foods, things they logged before, USDA generic foods and US brands. Nutrition is for the serving shown.',
    { query: z.string().describe('Food or brand name, such as "greek yogurt"') }, { readOnlyHint: true, openWorldHint: true }, searchFoods);
  tool('log_foods', 'Log food', `Adds up to ${MAX_ITEMS} foods to one day. All are saved, or none.`, {
    date: day,
    items: z.array(z.object({
      meal, confidence,
      food_ref: z.string().optional().describe('From search_foods, or entry:<id> to repeat an entry from the log'),
      servings: z.number().positive().optional().describe('With food_ref: number of servings'), grams: z.number().positive().optional().describe('With food_ref: weight eaten, instead of servings'),
      name: z.string().optional().describe('Without food_ref: what it was'), amount: z.string().optional().describe('Without food_ref: how much in words, such as "2 rotis"'),
      calories: amount.optional().describe('Without food_ref: for the whole amount, as are all the numbers below'), protein_g: amount.optional(), carbs_g: amount.optional(), fat_g: amount.optional(), nutrients: nutrients.optional(),
    })).min(1).max(MAX_ITEMS),
  }, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, logFoods);
  tool('update_food_entry', 'Correct a food entry', 'Changes one entry. Changing servings or grams rescales its nutrition. Any calories, macros or nutrients given are for the whole amount.', {
    id, name: z.string().optional(), meal: meal.optional(), date: day.optional().describe('Move it to this day, YYYY-MM-DD'), confidence: confidence.optional(),
    servings: z.number().positive().optional(), grams: z.number().positive().optional(), amount: z.string().optional().describe('New wording of the amount, for estimated entries only'),
    calories: amount.optional(), protein_g: amount.optional(), carbs_g: amount.optional(), fat_g: amount.optional(), nutrients: nutrients.optional(),
  }, { readOnlyHint: false, destructiveHint: true, idempotentHint: true }, updateEntry);
  tool('delete_food_entry', 'Delete a food entry', 'Removes one entry from the log. restore_food_entry undoes it.', { id }, { readOnlyHint: false, destructiveHint: true, idempotentHint: true }, deleteEntry);
  tool('restore_food_entry', 'Restore a food entry', 'Brings back an entry that was deleted.', { id }, { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, restoreEntry);
  return server;
}

Deno.serve((request) => handle(request, {
  projectUrl: (Deno.env.get('CONNECTOR_PROJECT_URL') ?? url).replace(/\/+$/, ''),
  // The public anon key is also a valid JWT, so ask Auth for a real user.
  userId: async (authorization) => {
    const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, authorization }, signal: AbortSignal.timeout(5_000) });
    if (response.status >= 500) throw new Error('auth_unavailable');
    if (!response.ok) { await response.body?.cancel(); return null; }
    return (await response.json())?.id ?? null;
  },
  mcp: (incoming, user) => createMcpHandler(() => serverFor({ store: storeFor(user.id, user.authorization), usda, now: () => new Date(), newId: () => crypto.randomUUID() })).fetch(incoming),
  log,
}));
