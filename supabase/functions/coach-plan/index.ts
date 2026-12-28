import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import {
  authenticatedClient,
  respond,
} from "../_shared/coachRuntime.ts";
import { generatePlanText, getPlanModelConfig } from "../_shared/planGeneration.ts";
import {
  PLAN_SYSTEM_PROMPT,
  PLAN_PROMPT_VERSION,
  proposalErrors,
  planModelInput,
} from "../../../src/plans/coaching.ts";
import type {
  PlanRun,
  PlanGenerationInput,
} from "../../../src/plans/coaching.ts";

const uuid = (s: unknown) =>
  typeof s === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
Deno.serve(async (request) => {
  if (request.method !== "POST")
    return respond({ error: "POST required" }, 405);
  try {
    const { client, user } = await authenticatedClient(request);
    const profile = await client
      .from("coaching_profiles")
      .select("payload")
      .order("effective_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (profile.error) throw profile.error;
    if (
      !profile.data?.payload?.consent?.coachingEnabled ||
      !profile.data.payload.consent.shareWorkoutHistory
    )
      return respond(
        { error: "Coach and workout-history consent required" },
        403,
      );
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 250_000)
      return respond({ error: "Request too large" }, 413);
    const body = JSON.parse(raw);
    if (!uuid(body.id))
      return respond({ error: "A client-generated run ID is required" }, 400);
    const prior = await client
      .from("coach_plan_runs")
      .select("payload")
      .eq("id", body.id)
      .maybeSingle();
    if (prior.error) throw prior.error;
    if (prior.data) return respond({ run: prior.data.payload });
    let input: PlanGenerationInput = body.input;
    let source: PlanRun | null = null;
    if (body.replayOf || body.retryOf) {
      const result = await client
        .from("coach_plan_runs")
        .select("payload")
        .eq("id", body.replayOf ?? body.retryOf)
        .single();
      if (result.error)
        return respond({ error: "Original generation not found" }, 404);
      source = result.data.payload;
      if (
        !source?.messages?.length ||
        (source.status === "processing" &&
          Date.now() - Date.parse(source.createdAt) < 15 * 60_000)
      )
        return respond({ error: "Original run is still processing" }, 422);
      if (body.retryOf && source.status === "succeeded")
        return respond(
          { error: "A completed run does not need retrying" },
          409,
        );
      input = source.input;
    }
    if (
      !input ||
      input.version !== 1 ||
      !input.context?.exerciseCatalog?.length ||
      !input.context?.profile?.constraints ||
      !Array.isArray(input.context.evidenceWorkouts) ||
      !input.context.profile.consent.shareWorkoutHistory
    )
      return respond({ error: "Invalid captured coaching context" }, 400);
    if (
      !source &&
      (input.context.profile.id !== profile.data.payload.id ||
        input.context.profile.revision !== profile.data.payload.revision)
    )
      return respond(
        { error: "Sync your latest goals before generating a plan" },
        409,
      );
    if (
      (body.model !== undefined &&
        (typeof body.model !== "string" || body.model.length > 150)) ||
      (body.systemPrompt !== undefined &&
        (typeof body.systemPrompt !== "string" ||
          body.systemPrompt.length > 12000))
    )
      return respond({ error: "Invalid replay overrides" }, 400);
    const override = source
      ? {
          provider: body.provider ?? source.provider,
          model: body.model ?? source.requestedModel,
        }
      : undefined;
    const config = getPlanModelConfig(override);
    const messages = source
      ? structuredClone(source.messages)
      : [
          { role: "system", content: PLAN_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(planModelInput(input)) },
        ];
    if (body.replayOf && body.systemPrompt)
      messages[0] = { role: "system", content: String(body.systemPrompt) };
    const parameters = source?.parameters ?? {maxRetries:0,maxOutputTokens:16384,reasoningEffort:"low"};
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify({
          messages,
          provider: config.provider,
          model: config.model,
          parameters,
          tools: [],
        }),
      ),
    );
    const inputHash = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const run: PlanRun = {
      version: 1,
      id: body.id,
      requestId: source?.requestId ?? body.id,
      replayOf: body.replayOf ? (source?.id ?? null) : null,
      createdAt: new Date().toISOString(),
      completedAt: null,
      status: "processing",
      input,
      provider: config.provider,
      requestedModel: config.model,
      returnedModel: null,
      modelVersionUnavailableReason:
        "Provider has not returned a model identifier.",
      promptVersion: body.systemPrompt
        ? "replay-custom"
        : (source?.promptVersion ?? PLAN_PROMPT_VERSION),
      messages,
      parameters,
      tools: [],
      toolCalls: [],
      rawResponse: null,
      proposal: null,
      validationErrors: [],
      error: null,
      providerRequestId: null,
      usage: null,
      inputHash,
      codeVersion: Deno.env.get("DENO_DEPLOYMENT_ID") ?? "local-development",
      outputSchemaVersion: 1,
    };
    Object.assign(run, {
      runtimeVersions: {
        ai: "7.0.183",
        anthropic: "4.0.110",
        openai: "4.0.125",
        supabase: "2.115.0",
      },
    });
    const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
    const secret = keys
      ? (Object.values(JSON.parse(keys))[0] as string)
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!secret) throw new Error("Generation storage is not configured");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secret, {
      auth: { persistSession: false },
    });
    const inserted = await admin
      .from("coach_plan_runs")
      .insert({ id: run.id, owner_id: user.id, payload: run });
    if (inserted.error) {
      if (inserted.error.code === "23505") {
        const existing = await client
          .from("coach_plan_runs")
          .select("payload")
          .eq("id", run.id)
          .single();
        return respond({ run: existing.data?.payload });
      }
      throw inserted.error;
    }
    try {
      const result = await generatePlanText(messages, override, parameters);
      Object.assign(run, result);
      run.modelVersionUnavailableReason =
        "Provider model identifier recorded; an immutable weight revision is not exposed.";
      if (!result.text.trim()) throw new Error('The model returned no plan. Retry generation; your current plan is unchanged.');
      const cleaned = result.text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/```$/, "")
        .trim();
      const parsed = JSON.parse(cleaned);
      run.validationErrors = proposalErrors(
        parsed,
        input,
        run.promptVersion === PLAN_PROMPT_VERSION,
      );
      if (run.validationErrors.length)
        throw new Error(
          "The generated plan did not pass validation. Your current plan is unchanged.",
        );
      run.proposal = parsed;
      run.status = "succeeded";
    } catch (error) {
      // Preserve API failure evidence without persisting authorization headers.
      if (error && typeof error === "object") {
        const apiError = error as {
          responseBody?: unknown;
          requestBodyValues?: unknown;
          statusCode?: unknown;
        };
        if (apiError.responseBody !== undefined)
          run.rawResponse = apiError.responseBody;
        if (apiError.requestBodyValues !== undefined)
          run.wireRequest = apiError.requestBodyValues;
        if (apiError.statusCode !== undefined)
          Object.assign(run, { providerStatusCode: apiError.statusCode });
      }
      run.status = "failed";
      run.error =
        error instanceof Error ? error.message : "Plan generation failed";
    }
    run.completedAt = new Date().toISOString();
    const saved = await admin
      .from("coach_plan_runs")
      .update({ payload: run })
      .eq("id", run.id)
      .eq("owner_id", user.id);
    if (saved.error) throw saved.error;
    return respond({ run });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("coach-plan failed", error);
    return respond(
      {
        error:
          "Plan generation could not complete. Your current plan is unchanged.",
      },
      500,
    );
  }
});
