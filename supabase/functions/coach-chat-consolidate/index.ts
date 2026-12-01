import { authenticatedClient, flushLangfuse, requireConsent, respond, runConsolidationModel } from '../_shared/coachRuntime.ts';
Deno.serve(async (request) => {
  if (request.method !== 'POST') return respond({ error: 'POST required.' }, 405);
  try { const { client, user } = await authenticatedClient(request); await requireConsent(client); const body = await request.json(); if (!body?.sessionId || !Array.isArray(body.messages) || body.messages.filter((m:any)=>m.role==='user').length < 2) return respond({ error: 'Invalid consolidation request.' }, 400); const output = await runConsolidationModel(body); await flushLangfuse({traceId:output.traceId,userId:user.id,sessionId:body.sessionId,kind:'consolidation',input:body,output}); return respond(output); }
  catch (error) { if (error instanceof Response) return error; return respond({ error: error instanceof Error ? error.message : 'Consolidation failed.' }, 500); }
});
