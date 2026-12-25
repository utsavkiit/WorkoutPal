import { BRAND_PAGE_SIZE, normalizeBrandQuery, parseBrandedSearch } from '../../../src/nutrition/brandedFoods.ts';

export interface Deps {
  apiKey: string;
  /** Resolves the caller's user id from their bearer token, or null when it is not a signed-in user. */
  userId: (authorization: string) => Promise<string | null>;
  fetch: typeof fetch;
  log: (fields: Record<string, string | number>) => void;
}

const URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Looks up branded foods for a signed-in user. Never logs the search text, the user, or the key. */
export async function handle(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return respond({ error: 'POST required.' }, 405);
  try {
    const authorization = request.headers.get('authorization');
    if (!authorization || !(await deps.userId(authorization))) return respond({ error: 'Sign in to search brands.' }, 401);
    const raw = await request.text();
    if (raw.length > 2000) return respond({ error: 'Request too large.' }, 413);
    let body: { query?: unknown } | null = null;
    try { body = JSON.parse(raw); } catch { /* handled as an invalid query */ }
    const query = normalizeBrandQuery(body?.query);
    if (!query) return respond({ error: 'Enter 3 to 100 characters.' }, 400);
    if (!deps.apiKey) { deps.log({ event: 'food_brands_key_missing' }); return respond({ error: 'Brand search is not set up yet.' }, 503); }

    const upstream = await deps.fetch(URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': deps.apiKey },
      body: JSON.stringify({ query, dataType: ['Branded'], pageSize: BRAND_PAGE_SIZE, requireAllWords: true }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!upstream.ok) {
      await upstream.body?.cancel();
      deps.log({ event: 'food_brands_upstream_error', status: upstream.status });
      return upstream.status === 429 ? respond({ error: 'Too many brand searches right now. Try again later.' }, 429) : respond({ error: 'USDA brand search is unavailable.' }, 502);
    }
    return respond({ foods: parseBrandedSearch(await upstream.json(), query) });
  } catch (error) {
    deps.log({ event: 'food_brands_failed', kind: error instanceof Error ? error.name : 'unknown' });
    return respond({ error: 'USDA brand search is unavailable.' }, 502);
  }
}
