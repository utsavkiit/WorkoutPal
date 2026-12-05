import { planGenerationOptions } from "./planGeneration.ts";

Deno.test("weekly plan reserves output for the final proposal and preserves legacy replay options", () => {
  const parameters = {maxOutputTokens: 16384, reasoningEffort: "low"};
  const options = planGenerationOptions("openrouter", parameters);
  if (options.providerOptions?.openai.reasoningEffort !== "low" || options.maxOutputTokens !== 16384) throw new Error("Missing generation limits");
  if (planGenerationOptions("openrouter", {maxOutputTokens:8192}).providerOptions) throw new Error("Legacy replay must not gain new parameters");
  if (planGenerationOptions("anthropic", parameters).providerOptions) throw new Error("Provider-specific options leaked");
});
