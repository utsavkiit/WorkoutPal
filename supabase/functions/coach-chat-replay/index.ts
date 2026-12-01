import { authenticatedClient, langfuseBasicAuth, normalizeLangfuseTraceId, respond } from '../_shared/coachRuntime.ts';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return respond({ error: 'POST required.' }, 405);
  try {
    const { user } = await authenticatedClient(request);
    const body = await request.json() as { traceId?: string; sessionId?: string };
    if (Boolean(body.traceId) === Boolean(body.sessionId)) return respond({ error: 'Pass exactly one traceId or sessionId.' }, 400);
    if (body.sessionId && (body.sessionId.length > 200 || !/^[\x20-\x7E]+$/.test(body.sessionId))) return respond({ error: 'Invalid sessionId.' }, 400);

    const publicKey = Deno.env.get('LANGFUSE_PUBLIC_KEY');
    const secretKey = Deno.env.get('LANGFUSE_SECRET_KEY');
    const host = Deno.env.get('LANGFUSE_BASE_URL') ?? 'https://cloud.langfuse.com';
    if (!publicKey || !secretKey) return respond({ error: 'Langfuse is not configured.' }, 503);

    const query = new URLSearchParams({
      limit: '100',
      fields: 'basic,time,io,metadata,model,usage,metrics,trace_context',
      userId: user.id,
      ...(body.traceId ? { traceId: normalizeLangfuseTraceId(body.traceId) } : { sessionId: body.sessionId! }),
    });
    const observations: unknown[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      if (cursor) query.set('cursor', cursor);
      const response = await fetch(`${host}/api/public/v2/observations?${query}`, {
        headers: { authorization: langfuseBasicAuth(publicKey, secretKey) },
      });
      if (!response.ok) return respond({ error: `Langfuse replay failed (${response.status}).` }, 502);
      const page = await response.json() as { data?: Array<{ userId?: string | null }>; meta?: { cursor?: string } };
      observations.push(...(page.data ?? []).filter((observation) => observation.userId === user.id));
      cursor = page.meta?.cursor;
      pages += 1;
    } while (cursor && pages < 10);
    if (cursor) return respond({ error: 'Replay result exceeded the page limit.' }, 413);
    return respond({ observations });
  } catch (error) {
    if (error instanceof Response) return error;
    return respond({ error: error instanceof Error ? error.message : 'Replay failed.' }, 500);
  }
});
