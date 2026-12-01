import { buildLangfuseOtlpPayload, getCoachModelConfig, normalizeCoachOutput, normalizeLangfuseTraceId, verifyLangfuseTrace } from './coachRuntime.ts';

function environment(values: Record<string, string>) {
  return (name: string) => values[name];
}

Deno.test('configures OpenRouter with its free model and compatible endpoint defaults', () => {
  const config = getCoachModelConfig(environment({ COACH_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'test-key' }));
  if (config.provider !== 'openrouter') throw new Error('Expected OpenRouter provider.');
  if (config.model !== 'openrouter/free') throw new Error(`Unexpected model: ${config.model}`);
  if (config.baseURL !== 'https://openrouter.ai/api/v1') throw new Error(`Unexpected base URL: ${config.baseURL}`);
});

Deno.test('rejects an unsupported provider instead of silently using Anthropic', () => {
  let message = '';
  try {
    getCoachModelConfig(environment({ COACH_PROVIDER: 'unknown' }));
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (message !== 'Unsupported COACH_PROVIDER: unknown') throw new Error(`Unexpected error: ${message}`);
});

Deno.test('normalizes the structured Coach operation contract', () => {
  const output = normalizeCoachOutput({
    reply: 'I will remember that.',
    memoryOps: [{ type: 'save', category: 'preference', text: 'Prefers morning workouts', id: null, reviewAfter: null }],
    threadOps: [],
  });
  const operation = output.memoryOps[0];
  if (operation.type !== 'save' || operation.category !== 'preference') throw new Error('Expected normalized save operation.');
  if ('id' in operation) throw new Error('Unused nullable fields should not reach the app contract.');
});

Deno.test('turns a hallucinated update into a valid save and normalizes its review date', () => {
  const output = normalizeCoachOutput({
    reply: 'I will remember that.',
    memoryOps: [{ type: 'update', category: 'preference', text: 'Prefers morning workouts', id: 'invented', reviewAfter: '2026-12-01T12:00:00Z' }],
    threadOps: [{ type: 'resolve_thread', summaryId: 'invented', threadId: 'invented' }],
  }, { memories: { included: [] }, episodes: { openThreads: [] } });
  const operation = output.memoryOps[0];
  if (operation.type !== 'save' || operation.reviewAfter !== null) throw new Error('Expected a valid save with a normalized review date.');
  if (output.threadOps.length) throw new Error('Unknown threads must not reach the app contract.');
});

Deno.test('builds a Langfuse v4 OTLP trace with stable trace metadata', () => {
  const payload = buildLangfuseOtlpPayload({
    traceId: '23b033f4-9c6f-47a8-8806-922b1710070d',
    userId: 'user-1',
    sessionId: 'session-1',
    kind: 'coach-chat',
    input: { text: 'hello' },
    output: { reply: 'hi' },
  }, 1_700_000_000_000);
  const span = payload.resourceSpans[0].scopeSpans[0].spans[0];
  if (span.traceId !== '23b033f49c6f47a88806922b1710070d') throw new Error(`Unexpected trace ID: ${span.traceId}`);
  if (span.startTimeUnixNano !== '1700000000000000000') throw new Error(`Unexpected timestamp: ${span.startTimeUnixNano}`);
  const attributes = new Map(span.attributes.map((attribute) => [attribute.key, attribute.value]));
  const stringAttribute = (key: string) => {
    const value = attributes.get(key);
    return value && 'stringValue' in value ? value.stringValue : undefined;
  };
  if (stringAttribute('langfuse.user.id') !== 'user-1') throw new Error('Expected a Langfuse user ID.');
  if (stringAttribute('langfuse.session.id') !== 'session-1') throw new Error('Expected a Langfuse session ID.');
  if (stringAttribute('langfuse.observation.output') !== '{"reply":"hi"}') throw new Error('Expected serialized output.');
});

Deno.test('rejects malformed OTLP trace IDs', () => {
  let message = '';
  try {
    normalizeLangfuseTraceId('not-a-trace');
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (message !== 'Trace ID must contain 32 hexadecimal characters.') throw new Error(`Unexpected error: ${message}`);
});

Deno.test('verifies a freshly ingested trace through Observations v2', async () => {
  const urls: string[] = [];
  const responses = [[], [{ id: 'observation-1' }]];
  const result = await verifyLangfuseTrace('23b033f4-9c6f-47a8-8806-922b1710070d', {
    publicKey: 'pk-lf-test',
    secretKey: 'sk-lf-test',
    host: 'https://us.cloud.langfuse.com',
    fetcher: ((input) => {
      urls.push(String(input));
      return Promise.resolve(new Response(JSON.stringify({ data: responses.shift() }), { status: 200 }));
    }) as typeof fetch,
    wait: () => Promise.resolve(),
  });
  if (!result.ok || result.attempts !== 2) throw new Error(`Unexpected verification result: ${JSON.stringify(result)}`);
  if (!urls[0].includes('/api/public/v2/observations?traceId=23b033f49c6f47a88806922b1710070d')) throw new Error(`Unexpected URL: ${urls[0]}`);
});
