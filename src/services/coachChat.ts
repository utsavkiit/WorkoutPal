import { buildChatRequest, currentSessionId, preparePendingTurn, validateChatResponse } from '../coaching/chat';
import { makeId } from '../data/id';
import { applyCoachChatResponse, applyCoachConsolidation, getCoachingContext, listCoachChatMessages, listCoachFactEvidence, listCoachMemories, listCoachMemoryEpisodes, listCoachSessionSummaries, listUnconsolidatedCoachSessions, markCoachMessageFailed, recordCoachConsolidationFailure, savePendingCoachTurn } from '../data/database';
import { supabase } from '../data/supabase';

async function coachFunctionError(error: unknown) {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json() as { error?: unknown };
      if (typeof body.error === 'string' && body.error.trim()) return new Error(body.error);
    } catch {
      // Fall through to the SDK error when the response is not JSON.
    }
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function sendCoachMessage(text: string, forceNewSession = false) {
  const createdAt = new Date().toISOString(); const messages = await listCoachChatMessages(200); const sessionId = forceNewSession ? makeId() : currentSessionId(messages.at(-1) ?? null, createdAt, makeId);
  const turn = preparePendingTurn({ sessionId, text: text.trim(), createdAt, makeMessageId: makeId, makeReplyId: makeId }); await savePendingCoachTurn(turn);
  try {
    const [context, memories, summaries, nextMessages, memoryEpisodes, factEvidence] = await Promise.all([getCoachingContext(), listCoachMemories(), listCoachSessionSummaries(), listCoachChatMessages(200), listCoachMemoryEpisodes(), listCoachFactEvidence()]); if (!context) throw new Error('Enable Coach before chatting.');
    const request = buildChatRequest({ sessionId, replyId: turn.replyId, messages: nextMessages, context, memories, summaries, memoryEpisodes, factEvidence, now: createdAt }); if (!request.ok) throw new Error(request.errors.join(' '));
    let raw: unknown;
    if (process.env.EXPO_PUBLIC_E2E_FIXTURES === '1') raw = { reply: 'I saved that preference for your next workout.', memoryOps: [{ type: 'save', category: 'preference', text: text.trim() }], threadOps: [], traceId: 'e2e-trace' };
    else { if (!supabase) throw new Error('Sign in and connect to use Coach chat.'); const result = await supabase.functions.invoke('coach-chat', { body: request.value }); if (result.error) throw await coachFunctionError(result.error); raw = result.data; }
    const response = validateChatResponse(raw, memories, summaries); if (!response.ok) throw new Error(response.errors.join(' '));
    await applyCoachChatResponse({ userMessageId: turn.userMessage.id, replyId: turn.replyId, sessionId, response: response.value }); return response.value;
  } catch (error) { await markCoachMessageFailed(turn.userMessage.id); throw error; }
}

export async function sendCoachFeedback(traceId: string, value: 1 | -1, comment?: string) { if (!supabase || traceId === 'e2e-trace') return; const result = await supabase.functions.invoke('coach-chat-feedback', { body: { traceId, value, comment } }); if (result.error) throw result.error; }

export async function consolidateEndedCoachSessions(force = false) {
  const [sessions, memories, summaries] = await Promise.all([listUnconsolidatedCoachSessions(), listCoachMemories(), listCoachSessionSummaries()]);
  for (const session of sessions) {
    const idle = session.lastMessageAt ? Date.now() - Date.parse(session.lastMessageAt) > 30 * 60 * 1000 : false;
    if ((!force && !idle) || session.messages.filter((message) => message.role === 'user').length < 2) continue;
    try {
      let data: any;
      if (process.env.EXPO_PUBLIC_E2E_FIXTURES === '1') { const at = new Date().toISOString(); data = { memoryOps: [], threadOps: [], summary: { id: makeId(), startedAt: session.messages[0].createdAt, endedAt: session.messages.at(-1)!.createdAt, summary: 'A coaching conversation.', topics: ['training'], openThreads: [], updatedAt: at } }; }
      else { if (!supabase) continue; const result = await supabase.functions.invoke('coach-chat-consolidate', { body: { sessionId: session.id, messages: session.messages, memories, episodesIndex: summaries } }); if (result.error) throw result.error; data = result.data; }
      await applyCoachConsolidation({ sessionId: session.id, memoryOps: data.memoryOps ?? [], summary: data.summary, threadOps: data.threadOps ?? [] });
    } catch (error) { await recordCoachConsolidationFailure(session.id, error instanceof Error ? error.message : String(error)); }
  }
}
