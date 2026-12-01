import { getCoachModelConfig } from './coachRuntime.ts';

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
