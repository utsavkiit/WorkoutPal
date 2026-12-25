import { handle } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

Deno.serve((request) => handle(request, {
  apiKey: (Deno.env.get('FDC_API_KEY') ?? '').trim(),
  // verify_jwt also admits the public anon key, so ask Auth for a real user.
  userId: async (authorization) => {
    const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, authorization }, signal: AbortSignal.timeout(5_000) });
    if (response.status >= 500) throw new Error('auth_unavailable');
    if (!response.ok) { await response.body?.cancel(); return null; }
    return (await response.json())?.id ?? null;
  },
  fetch,
  log: (fields) => console.log(JSON.stringify(fields)),
}));
