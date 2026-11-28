// THROWAWAY CC-001 spike (WP-033). Plain-Deno entrypoint for the same code path
// that index.ts serves in the edge runtime. Start mock_upstream.ts first.
//
// deno run --allow-net --allow-env --allow-read --allow-sys \
//   --config supabase/functions/_spike-cc001/deno.json supabase/functions/_spike-cc001/run.ts
import { runSpike } from './spike.ts';

const result = await runSpike(Deno.env.get('SPIKE_MOCK_BASE') ?? 'http://127.0.0.1:8787');
console.log(JSON.stringify(result, null, 2));
Deno.exit(result.ok ? 0 : 1);
