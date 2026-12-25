import { BrandedFood, normalizeBrandQuery, parseBrandedSearch, validateBrandedFoods } from '../nutrition/brandedFoods';
import { BRAND_SEARCH_FIXTURE } from '../nutrition/brandedFixtures';
import { supabase } from '../data/supabase';

/** Looks up US packaged foods in USDA's Branded data through the food-brands Edge Function. Throws a message fit for the screen. */
export async function searchBrandedFoods(raw: string): Promise<BrandedFood[]> {
  const query = normalizeBrandQuery(raw);
  if (!query) return [];
  if (process.env.EXPO_PUBLIC_E2E_FIXTURES === '1') {
    if (query === 'offline test') throw new Error('Brand search needs a connection.');
    return parseBrandedSearch(BRAND_SEARCH_FIXTURE, query);
  }
  if (!supabase) throw new Error('Sign in from Settings to search brands.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in from Settings to search brands.');
  const { data, error } = await supabase.functions.invoke('food-brands', { body: { query } });
  if (error) {
    const response = (error as { context?: unknown }).context;
    if (!(response instanceof Response)) throw new Error('Brand search needs a connection.');
    console.warn('[food] brand search failed:', response.status);
    if (response.status === 401) throw new Error('Sign in from Settings to search brands.');
    if (response.status === 429) throw new Error('Too many brand searches right now. Try again later.');
    throw new Error('Brand search is unavailable right now.');
  }
  return validateBrandedFoods(data);
}
