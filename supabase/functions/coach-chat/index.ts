import { authenticatedClient, flushLangfuse, requireConsent, respond, runCoachModel, verifyLangfuseTrace } from '../_shared/coachRuntime.ts';

Deno.serve(async (request) => {
  const startedAt = Date.now();
  const labMode = request.headers.get('x-workoutpal-coach-lab') === '1';
  if (request.method !== 'POST') return respond({ error: 'POST required.' }, 405);
  const length = Number(request.headers.get('content-length') ?? 0); if (length > 65536) return respond({ error: 'Request is too large.' }, 413);
  try {
    const { client, user } = await authenticatedClient(request); await requireConsent(client);
    const body = await request.json();
    if (!body?.sessionId || !body?.replyId || !Array.isArray(body.messages) || body.messages.length > 20 || JSON.stringify(body).length > 65536) return respond({ error: 'Invalid or oversized chat request.' }, 400);
    const output = await runCoachModel(client, body);
    const userMessage = [...body.messages].reverse().find((message:any) => message.role === 'user');
    if (userMessage && !labMode) {
      await client.from('coach_chat_sessions').upsert({ id: body.sessionId, owner_id: user.id, started_at: body.messages[0]?.createdAt ?? new Date().toISOString(), updated_at: new Date().toISOString() });
      const rows = [
        { id: userMessage.id, owner_id: user.id, session_id: body.sessionId, role: 'user', origin: userMessage.origin ?? 'user', trigger: userMessage.trigger, text: userMessage.text, trace_id: null, memory_op_ids: [], reply_id: body.replyId, send_status: 'sent', created_at: userMessage.createdAt, updated_at: new Date().toISOString() },
        { id: body.replyId, owner_id: user.id, session_id: body.sessionId, role: 'assistant', origin: 'coach', trigger: null, text: output.reply, trace_id: output.traceId, memory_op_ids: [], reply_id: null, send_status: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      ];
      const { error } = await client.from('coach_chat_messages').upsert(rows); if (error) console.error('message recovery upsert failed', error.message);
    }
    const traceDelivery = await flushLangfuse({ traceId: output.traceId, userId: user.id, sessionId: body.sessionId, kind: 'coach-chat', input: body, output });
    const traceRetrieval = labMode && traceDelivery.ok ? await verifyLangfuseTrace(output.traceId) : null;
    return respond({
      reply: output.reply,
      memoryOps: output.memoryOps ?? [],
      threadOps: output.threadOps ?? [],
      traceId: output.traceId,
      ...(labMode ? { diagnostics: { elapsedMs: Date.now() - startedAt, usage: output.usage ?? null, persisted: false, traceDelivery, traceRetrieval } } : {}),
    });
  } catch (error) { if (error instanceof Response) return error; console.error(error); return respond({ error: error instanceof Error ? error.message : 'Coach failed.' }, 500); }
});
