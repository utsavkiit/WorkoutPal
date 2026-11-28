// THROWAWAY CC-001 spike (WP-033). Not production code; do not import elsewhere.
//
// Local stand-in for the Anthropic Messages API, the OpenAI Responses API and
// the Langfuse OTLP ingestion endpoint, so the spike exercises the real
// provider packages and the real OTLP exporter over HTTP without any keys.
//
// Run: deno run --allow-net supabase/functions/_spike-cc001/mock_upstream.ts [port]

const port = Number(Deno.args[0] ?? 8787);
const captured: { otlp: unknown[]; llm: { provider: string; body: unknown }[] } = { otlp: [], llm: [] };

const toolCallId = 'call_spike_1';
const replyText = 'Your last bench session topped out at 80 kg x 5.';

// deno-lint-ignore no-explicit-any
function hasToolResult(provider: 'anthropic' | 'openai', body: any): boolean {
  if (provider === 'anthropic') {
    return (body.messages ?? []).some((m: any) =>
      Array.isArray(m.content) && m.content.some((c: any) => c.type === 'tool_result')
    );
  }
  return (body.input ?? []).some((i: any) => i.type === 'function_call_output');
}

// The "always" scenario keeps requesting the tool, proving the step limit stops the loop.
function anthropicResponse(final: boolean) {
  return {
    id: `msg_spike_${crypto.randomUUID()}`,
    type: 'message',
    role: 'assistant',
    model: 'mock-claude',
    content: final
      ? [{ type: 'text', text: replyText }]
      : [{ type: 'tool_use', id: `${toolCallId}_${crypto.randomUUID()}`, name: 'get_exercise_history', input: { exercise: 'Bench Press' } }],
    stop_reason: final ? 'end_turn' : 'tool_use',
    stop_sequence: null,
    usage: { input_tokens: 42, output_tokens: 7 },
  };
}

function openaiResponse(final: boolean) {
  return {
    id: `resp_spike_${crypto.randomUUID()}`,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: 'completed',
    model: 'mock-gpt',
    incomplete_details: null,
    output: final
      ? [{
        type: 'message',
        id: 'msg_spike_1',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: replyText, annotations: [] }],
      }]
      : [{
        type: 'function_call',
        id: `fc_spike_${crypto.randomUUID()}`,
        call_id: `${toolCallId}_${crypto.randomUUID()}`,
        name: 'get_exercise_history',
        arguments: JSON.stringify({ exercise: 'Bench Press' }),
        status: 'completed',
      }],
    usage: {
      input_tokens: 42,
      output_tokens: 7,
      total_tokens: 49,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens_details: { reasoning_tokens: 0 },
    },
  };
}

Deno.serve({ port, hostname: '0.0.0.0' }, async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === '/_captured') return Response.json(captured);
  if (req.method === 'POST' && url.pathname === '/_reset') {
    captured.otlp = [];
    captured.llm = [];
    return Response.json({ ok: true });
  }
  const always = url.pathname.includes('/always/');
  if (req.method === 'POST' && url.pathname.endsWith('/v1/messages')) {
    const body = await req.json();
    captured.llm.push({ provider: 'anthropic', body });
    return Response.json(anthropicResponse(!always && hasToolResult('anthropic', body)));
  }
  if (req.method === 'POST' && url.pathname.endsWith('/v1/responses')) {
    const body = await req.json();
    captured.llm.push({ provider: 'openai', body });
    return Response.json(openaiResponse(!always && hasToolResult('openai', body)));
  }
  if (req.method === 'POST' && url.pathname === '/api/public/otel/v1/traces') {
    const type = req.headers.get('content-type') ?? '';
    const auth = req.headers.get('authorization') ?? '';
    const encoding = req.headers.get('content-encoding') ?? '';
    const stream = encoding === 'gzip' ? req.body!.pipeThrough(new DecompressionStream('gzip')) : req.body!;
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const body = type.includes('json') ? JSON.parse(new TextDecoder().decode(raw)) : { protobufBytes: raw.length };
    captured.otlp.push({ contentType: type, encoding, basicAuth: auth.startsWith('Basic '), body });
    return Response.json({ partialSuccess: {} });
  }
  return new Response(`mock_upstream: no route for ${req.method} ${url.pathname}`, { status: 404 });
});
