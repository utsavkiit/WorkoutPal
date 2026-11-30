# THROWAWAY — CC-001 spike (WP-033)

Compatibility-only spike from `docs/AI_COACH_CHAT_PLAN.html` §5. This is **not production code**:
it is not registered in `supabase/config.toml`, must never be deployed, and nothing in the app or
`coaching-agent` imports it. The leading underscore follows the `_shared` convention for
non-function directories. Delete it once CC-008/CC-009 have their own tests.

There are no keys here. `spike.ts` uses inert placeholder strings, and all HTTP goes to `mock_upstream.ts`, a local
stand-in for the Anthropic Messages API, the OpenAI Responses API and Langfuse's OTLP endpoint
(`/api/public/otel/v1/traces`). The real provider packages and the real OTLP exporter run over
HTTP and see the same request/response shapes as the live services.

## Run

```sh
cd supabase/functions/_spike-cc001
deno run --allow-net mock_upstream.ts 8787 &
deno run --no-prompt --allow-net --allow-env --allow-sys=hostname run.ts   # exits 0 when all checks pass
# or the edge-style handler:
SPIKE_MOCK_BASE=http://127.0.0.1:8787 deno run --no-prompt --allow-net --allow-env --allow-sys=hostname index.ts
curl -X POST localhost:8000
```

## Result (2026-11-28, Deno 2.9.8, macOS arm64): 7/7 checks pass

The same 7/7 result came from `run.ts` and from two HTTP calls to `index.ts` (cold and warm isolate):

1. `@ai-sdk/anthropic` 4.0.110: `generateText` + `tool()` (zod 4 `inputSchema`) + `stopWhen: isStepCount(4)` → tool call, tool result, final text in 2 steps.
2. `@ai-sdk/openai` 4.0.125, default Responses API: same.
3. `stopWhen: isStepCount(2)` stops a model that keeps calling tools (`finishReason: tool-calls`, 2 steps).
4–6. Each turn's trace is exported through `LangfuseSpanProcessor` → OTLP/HTTP (gzip JSON, Basic auth). It has the root span
   `startActiveObservation`, then `invoke_agent`, `step N`, `chat <model>` and `execute_tool get_exercise_history` spans
   with `gen_ai.*` usage/tool attributes, `user.id`, `session.id`, `langfuse.trace.tags` and
   `langfuse.trace.metadata.*` (via `propagateAttributes`). All of this is exported by `processor.forceFlush()` before returning.
7. Every OTLP request used Basic auth + JSON.

## Findings that matter for CC-008/CC-009

- `ai` is **v7**. `experimental_telemetry` is deprecated in favour of `telemetry: { functionId, integrations }`,
  with `new OpenTelemetry({ tracer })` from **`@ai-sdk/otel`** (a separate package). Use `isStepCount(n)` for the step limit.
  There is no `metadata` field any more: set the Langfuse user, session, tags and metadata with
  `propagateAttributes()` from `@langfuse/tracing` inside `startActiveObservation()`.
- OTel in Deno needs `BasicTracerProvider` from `@opentelemetry/sdk-trace-base` 2.x (not the Node SDK), plus
  `AsyncLocalStorageContextManager` from `@opentelemetry/context-async-hooks` 2.x registered globally. Without it,
  context does not cross `await` and the spans are not nested. `@langfuse/otel` 6.1.1 needs OTel core/sdk 2.x and
  exporter `<0.300.0`. Do not mix in OTel 3.x.
- Initialize tracing once per isolate (module-level guard) and `await processor.forceFlush()` per request.
- `import 'ai'` loads `@ai-sdk/gateway` → `@vercel/oidc`, which calls `os.hostname()` at module load and needs
  `--allow-sys=hostname` in Deno. Whether the Supabase edge runtime allows this is **unverified**. It is the first
  thing to check on the first real `supabase functions serve`.
- Deno's default 24 h minimum-dependency-age policy blocked `ai@7.0.184` (published <24 h earlier). The pins in
  `deno.json`/`deno.lock` are the newest releases older than that. Keep the policy on.

## Not verified (needs Docker, keys or login)

- The actual Supabase edge runtime. `supabase functions serve` does not need a login, but it needs a Docker
  daemon and the local stack (`ServeLocalDbInspectError: Cannot connect to the Docker daemon`). On this
  headless Mac mini, a Colima VZ VM never booted, so the VM was deleted. The edge runtime's `os.hostname`
  behaviour, bundling of these npm imports and `EdgeRuntime.waitUntil` remain unverified.
- Live Anthropic/OpenAI calls (real tool-use behaviour, token/cost accounting, Anthropic `cacheControl`).
- Live Langfuse ingestion: that real keys are accepted, how the spans render as trace/generation/tool observations,
  and whether cost is computed for real model ids.
