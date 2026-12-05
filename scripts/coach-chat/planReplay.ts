import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { PlanRun } from "../../src/plans/coaching";

async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string) => {
    const at = args.indexOf(flag);
    return at < 0 ? undefined : args[at + 1];
  };
  if (!args[0] || args.includes("--help")) {
    console.log(
      "Usage: npm run coach:plan:replay -- <run-id> [--model model] [--provider provider] [--prompt-file path]",
    );
    return;
  }
  const session = JSON.parse(readFileSync(".coach-lab/session.json", "utf8"));
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key || !session.access_token)
    throw new Error("Configure the project and run coach:lab:auth first.");
  const headers = {
    authorization: `Bearer ${session.access_token}`,
    apikey: key,
    "content-type": "application/json",
  };
  const originalResponse = await fetch(
    `${base}/rest/v1/coach_plan_runs?id=eq.${encodeURIComponent(args[0])}&select=payload`,
    { headers },
  );
  if (!originalResponse.ok)
    throw new Error("Could not read the owned original run.");
  const original = (await originalResponse.json())[0]?.payload as
    | PlanRun
    | undefined;
  if (!original) throw new Error("Generation not found.");
  const promptFile = value("--prompt-file");
  const response = await fetch(`${base}/functions/v1/coach-plan`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      id: randomUUID(),
      replayOf: original.id,
      model: value("--model"),
      provider: value("--provider"),
      ...(promptFile ? { systemPrompt: readFileSync(promptFile, "utf8") } : {}),
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.run)
    throw new Error(result.error ?? `Replay failed (${response.status})`);
  const run = result.run as PlanRun;
  console.log(
    JSON.stringify(
      {
        originalId: original.id,
        replayId: run.id,
        status: run.status,
        originalModel: original.returnedModel ?? original.requestedModel,
        replayModel: run.returnedModel ?? run.requestedModel,
        validationErrors: run.validationErrors,
        error: run.error,
        changed:
          JSON.stringify(original.proposal) !== JSON.stringify(run.proposal),
        before: original.proposal,
        after: run.proposal,
      },
      null,
      2,
    ),
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
