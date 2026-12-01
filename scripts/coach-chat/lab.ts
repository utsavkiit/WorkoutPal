import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import cases from '../../evals/coach-chat/cases/core.json';
import { deterministicGrade } from '../../evals/coach-chat/graders';
import { buildCoachLabRequest, CoachLabCase } from '../../src/coaching/lab';
import { validateChatResponse } from '../../src/coaching/chat';

const args = process.argv.slice(2);
const value = (flag: string) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : undefined; };
const has = (flag: string) => args.includes(flag);
if (has('--help')) {
  console.log('Usage: npm run coach:lab -- [--text "message" | --case id | --all] [--repeat N] [--json]');
  process.exit(0);
}

async function main() {
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !publishableKey) throw new Error('EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY are required.');

const authPath = resolve('.coach-lab/session.json');
const stored = JSON.parse(readFileSync(authPath, 'utf8')) as { access_token?: string; expires_at?: number };
if (!stored.access_token) throw new Error('Coach lab authentication is missing. Re-run coach:lab:auth.');
const tokenPayload = JSON.parse(Buffer.from(stored.access_token.split('.')[1], 'base64url').toString('utf8')) as { exp?: number };
if (!tokenPayload.exp || tokenPayload.exp * 1000 <= Date.now()) {
  throw new Error('Coach lab authentication expired. Open WorkoutPal, then re-run coach:lab:auth.');
}

const requestedCase = value('--case');
const text = value('--text');
const selected: CoachLabCase[] = has('--all')
  ? cases as CoachLabCase[]
  : requestedCase
    ? (cases as CoachLabCase[]).filter((item) => item.id === requestedCase)
    : [{ id: 'ad-hoc', category: 'smoke', input: text ?? 'Please remember that I prefer morning workouts.', hard: text ? {} : { memoryCategory: 'preference' } }];
if (!selected.length) throw new Error(`Unknown Coach eval case: ${requestedCase}`);
const repeat = Math.max(1, Number(value('--repeat') ?? 1));
const results: unknown[] = [];

for (let run = 1; run <= repeat; run += 1) {
  for (const testCase of selected) {
    const built = buildCoachLabRequest(testCase, new Date().toISOString(), () => crypto.randomUUID());
    if (!built.ok) throw new Error(built.errors.join(' '));
    const serialized = JSON.stringify(built.value);
    const startedAt = performance.now();
    const response = await fetch(`${url}/functions/v1/coach-chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${stored.access_token}`,
        apikey: publishableKey,
        'content-type': 'application/json',
        'x-workoutpal-coach-lab': '1',
      },
      body: serialized,
    });
    const raw = await response.text();
    let output: any;
    try { output = JSON.parse(raw); } catch { output = { error: raw || `HTTP ${response.status}` }; }
    const contract = response.ok ? validateChatResponse(output, [], []) : null;
    const grade = response.ok ? deterministicGrade(testCase, output) : { pass: false, failures: [`http:${response.status}`] };
    if (contract && !contract.ok) {
      grade.pass = false;
      grade.failures.push(...contract.errors.map((error) => `contract:${error}`));
    }
    const result = {
      caseId: testCase.id,
      request: built.value,
      run,
      status: response.status,
      elapsedMs: Math.round(performance.now() - startedAt),
      requestBytes: Buffer.byteLength(serialized),
      traceId: output.traceId ?? null,
      reply: output.reply ?? null,
      memoryOps: output.memoryOps ?? [],
      threadOps: output.threadOps ?? [],
      diagnostics: output.diagnostics ?? null,
      contractValid: contract?.ok ?? false,
      grade,
      error: output.error ?? null,
    };
    results.push(result);
    if (!has('--json')) {
      console.log(`\n[${response.ok ? 'HTTP ' + response.status : 'ERROR ' + response.status}] ${testCase.id} · ${result.elapsedMs} ms · ${result.requestBytes} bytes`);
      if (result.traceId) console.log(`trace: ${result.traceId}`);
      if (result.diagnostics?.traceDelivery) console.log(`trace delivery: ${result.diagnostics.traceDelivery.ok ? 'OK' : `FAILED (${result.diagnostics.traceDelivery.status ?? 'network'})`}`);
      if (result.diagnostics?.traceRetrieval) console.log(`trace retrieval: ${result.diagnostics.traceRetrieval.ok ? `OK (${result.diagnostics.traceRetrieval.attempts} attempt${result.diagnostics.traceRetrieval.attempts === 1 ? '' : 's'})` : `FAILED (${result.diagnostics.traceRetrieval.status ?? 'network'})`}`);
      if (result.reply) console.log(`reply: ${result.reply}`);
      console.log(`memoryOps: ${JSON.stringify(result.memoryOps)}`);
      console.log(`threadOps: ${JSON.stringify(result.threadOps)}`);
      console.log(`grade: ${grade.pass ? 'PASS' : `FAIL (${grade.failures.join(', ')})`}`);
      if (result.error) console.log(`error: ${result.error}`);
    }
  }
}

mkdirSync(resolve('.coach-lab/runs'), { recursive: true });
const stamp = new Date().toISOString().replaceAll(':', '-');
const artifact = resolve(`.coach-lab/runs/${stamp}.json`);
writeFileSync(artifact, JSON.stringify({ createdAt: new Date().toISOString(), results }, null, 2));
if (has('--json')) console.log(JSON.stringify({ artifact, results }, null, 2));
else console.log(`\nSaved run: ${artifact}`);
if ((results as any[]).some((item) => item.status < 200 || item.status >= 300 || !item.grade.pass)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
