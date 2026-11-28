// THROWAWAY CC-001 spike (WP-033). Edge-runtime entrypoint; not registered in
// supabase/config.toml and never deployed. Serve locally only, with
// SPIKE_MOCK_BASE pointing at a running mock_upstream.ts.
import { runSpike } from './spike.ts';

Deno.serve(async () => {
  try {
    const result = await runSpike(Deno.env.get('SPIKE_MOCK_BASE') ?? 'http://host.docker.internal:8787');
    return Response.json(result, { status: result.ok ? 200 : 500 });
  } catch (error) {
    return Response.json({ ok: false, error: String((error as Error)?.stack ?? error) }, { status: 500 });
  }
});
