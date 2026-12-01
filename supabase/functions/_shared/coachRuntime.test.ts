import { getCoachModelConfig, normalizeCoachOutput } from './coachRuntime.ts';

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
