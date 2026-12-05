import { generateText } from "npm:ai@7.0.183";
import { createAnthropic } from "npm:@ai-sdk/anthropic@4.0.110";
import { createOpenAI } from "npm:@ai-sdk/openai@4.0.125";
import { getCoachModelConfig } from "./coachRuntime.ts";

export function getPlanModelConfig(override?: {provider?:string;model?:string}) {
  return getCoachModelConfig(name => {
    if(name==='COACH_PROVIDER') return override?.provider ?? Deno.env.get('COACH_PLAN_PROVIDER') ?? Deno.env.get(name);
    if(name==='COACH_MODEL') return override?.model ?? Deno.env.get('COACH_PLAN_MODEL') ?? Deno.env.get(name);
    return Deno.env.get(name);
  });
}

export function planGenerationOptions(provider: string, parameters: Record<string, unknown>) {
  return {
    ...(typeof parameters.maxOutputTokens === 'number' ? {maxOutputTokens: parameters.maxOutputTokens} : {}),
    ...((provider === 'openrouter' || provider === 'openai') && parameters.reasoningEffort === 'low'
      ? {providerOptions: {openai: {reasoningEffort: 'low'}}} : {}),
  };
}

export async function generatePlanText(
  messages: { role: string; content: string }[],
  override?: { provider?: string; model?: string },
  parameters: Record<string, unknown> = {},
) {
  const config = getPlanModelConfig(override);
  const model =
    config.provider === "anthropic"
      ? createAnthropic({ apiKey: config.apiKey })(config.model)
      : createOpenAI({
          apiKey: config.apiKey,
          ...(config.provider === "openrouter"
            ? { baseURL: config.baseURL }
            : {}),
        })(config.model);
  const result = await generateText({
    model,
    system: messages.find((m) => m.role === "system")!.content,
    prompt: messages.find((m) => m.role === "user")!.content,
    maxRetries: 0,
    ...planGenerationOptions(config.provider, parameters),
    include: {requestBody:true,responseBody:true},
  });
  return {
    text: result.text,
    finishReason: result.finishReason,
    providerMetadata: result.providerMetadata,
    warnings: result.warnings,
    returnedModel: result.response.modelId ?? null,
    providerRequestId: result.response.id ?? null,
    rawResponse: result.response.body ?? result.text,
    wireRequest: result.request.body ?? null,
    usage: result.usage,
  };
}
