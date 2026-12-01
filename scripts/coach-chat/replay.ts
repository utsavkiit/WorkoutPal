import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { groupReplayObservations, LangfuseObservation, normalizeReplayTraceId } from '../../src/coaching/langfuseReplay';

const args = process.argv.slice(2);
const value = (flag: string) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

async function main() {
  if (args.includes('--help') || !args.length) {
    console.log('Usage: npm run coach:replay -- <traceId> | --session <sessionId> [--rolling] [--prompt chat-v2] [--model model] [--provider provider]');
    return;
  }

  const session = value('--session');
  const selector: Record<string, string> = session ? { sessionId: session } : { traceId: normalizeReplayTraceId(args[0]) };
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const authPath = resolve('.coach-lab/session.json');
  let observations: LangfuseObservation[];

  if (supabaseUrl && publishableKey && existsSync(authPath)) {
    const stored = JSON.parse(readFileSync(authPath, 'utf8')) as { access_token?: string };
    if (!stored.access_token) throw new Error('Coach lab authentication is missing. Re-run coach:lab:auth.');
    const token = JSON.parse(Buffer.from(stored.access_token.split('.')[1], 'base64url').toString('utf8')) as { exp?: number };
    if (!token.exp || token.exp * 1000 <= Date.now()) throw new Error('Coach lab authentication expired. Open WorkoutPal, then re-run coach:lab:auth.');
    const response = await fetch(`${supabaseUrl}/functions/v1/coach-chat-replay`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${stored.access_token}`,
        apikey: publishableKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(selector),
    });
    const output = await response.json() as { observations?: LangfuseObservation[]; error?: string };
    if (!response.ok) throw new Error(output.error ?? `Replay proxy failed (${response.status}).`);
    observations = output.observations ?? [];
  } else {
    const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
    const secretKey = process.env.LANGFUSE_SECRET_KEY;
    const host = process.env.LANGFUSE_BASE_URL ?? 'https://cloud.langfuse.com';
    if (!publicKey || !secretKey) throw new Error('Run coach:lab:auth or provide LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY.');
    const auth = `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString('base64')}`;
    const query = new URLSearchParams({
      limit: '1000',
      fields: 'basic,time,io,metadata,model,usage,metrics,trace_context',
      ...selector,
    });
    observations = [];
    let cursor: string | undefined;
    do {
      if (cursor) query.set('cursor', cursor);
      const response = await fetch(`${host}/api/public/v2/observations?${query}`, { headers: { authorization: auth } });
      if (!response.ok) throw new Error(`Langfuse ${response.status}`);
      const page = await response.json() as { data?: LangfuseObservation[]; meta?: { cursor?: string } };
      observations.push(...(page.data ?? []));
      cursor = page.meta?.cursor;
    } while (cursor);
  }

  const traces = groupReplayObservations(observations);
  if (!traces.length) throw new Error('No Langfuse observations matched that trace or session.');
  console.log(JSON.stringify({
    mode: args.includes('--rolling') ? 'rolling' : 'pinned',
    prompt: value('--prompt') ?? 'recorded',
    model: value('--model') ?? 'recorded',
    provider: value('--provider') ?? 'recorded',
    traces,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
