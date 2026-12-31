import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pullFoodRows } from './foodSync';

let online = true;
let rejectWrites = false;
let queue: any[] = [];
const uploaded: any[] = [];
const merged: any[] = [];
const client = {
  from(table: string) {
    const query: any = {
      select: () => query, eq: () => query, order: () => query, limit: () => query,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      range: () => Promise.resolve({ data: table === 'food_log_entries' ? uploaded.map(p => p.payload) : [], error: null }),
      upsert: async (payload: any, options: any) => {
        if (rejectWrites) return { error: { message: 'network lost' } };
        uploaded.push({ table, payload, options }); return { error: null };
      },
      then: (resolve: any) => Promise.resolve({ data: [], error: null }).then(resolve),
    };
    return query;
  },
};
(globalThis as any).__foodSyncMocks = {
  network: { getNetworkStateAsync: async () => ({ isConnected: online }) },
  cloud: { supabase: client },
  database: {
    attachLocalOwner: async () => {}, mergeWorkoutDeletions: async () => {}, mergeRemoteData: async () => {}, mergeFeedRemoteData: async () => {},
    getOutbox: async (owner: string) => queue.filter(i => JSON.parse(i.payload).owner_id === owner).slice(0, 50),
    completeOutbox: async (id: string) => { queue = queue.filter(i => i.id !== id); },
    failOutbox: async (id: string) => { queue.find(i => i.id === id).attempts++; },
    mergeFoodRemoteData: async (...args: any[]) => { merged.push(args); }, mergeUserGoals: async () => {}, mergeUserRegimen: async () => {}, mergeMobility: async () => {},
  },
};
registerHooks({
  resolve(specifier, context, next) {
    const kind = specifier === 'expo-network' ? 'network' : context.parentURL?.includes('/sync.ts') && specifier === './supabase' ? 'cloud' : context.parentURL?.includes('/sync.ts') && specifier === './database' ? 'database' : null;
    return kind ? { url: `food-sync-mock:${kind}`, shortCircuit: true } : next(specifier, context);
  },
  load(url, context, next) {
    return url.startsWith('food-sync-mock:') ? { format: 'commonjs', source: `module.exports=globalThis.__foodSyncMocks.${url.split(':')[1]}`, shortCircuit: true } : next(url, context);
  },
});

test('production sync preserves offline writes, retries errors, drains upgrade batches, and restores food history', async () => {
  const { pushPending } = await import('./sync');
  queue = Array.from({ length: 121 }, (_, i) => ({ id: String(i), entity_id: String(i), entity: 'food_log_entry', operation: 'snapshot', attempts: 0, payload: JSON.stringify({ id: String(i), owner_id: i === 120 ? 'other' : 'owner', deleted_at: i === 0 ? '2026-12-25T12:00:00Z' : null }) }));
  const session = { user: { id: 'owner' } } as any;
  online = false;
  assert.equal(await pushPending(session), 'offline');
  assert.equal(queue.length, 121);
  online = true; rejectWrites = true;
  assert.equal(await pushPending(session), 'error');
  assert.equal(queue.length, 121);
  assert.equal(queue[0].attempts, 1);
  rejectWrites = false;
  assert.equal(await pushPending(session), 'idle');
  assert.equal(uploaded.length, 120, 'more than 50 existing meals backfill in one sync');
  assert.equal(queue.length, 1, 'other account snapshot stays queued');
  assert.ok(uploaded.every(i => i.table === 'food_log_entries' && i.payload.owner_id === 'owner'));
  assert.ok(uploaded[0].payload.deleted_at, 'soft deletion is uploaded');
  assert.equal(merged[0][1].length, 120);
  assert.equal(await pushPending(session), 'idle');
  assert.equal(uploaded.length, 120, 'successful writes are not sent again');
});

test('goals and regimen upload as inserts, so a replay never needs permission to change history', async () => {
  const { pushPending } = await import('./sync');
  const before = uploaded.length;
  queue = ['owner', 'other'].map(owner => ({ id: `goal-${owner}`, entity_id: owner, entity: 'user_goal', operation: 'insert', attempts: 0, payload: JSON.stringify({ id: owner, owner_id: owner, target: 2200 }) }));
  assert.equal(await pushPending({ user: { id: 'owner' } } as any), 'idle');
  assert.deepEqual(uploaded.slice(before).map(u => [u.table, u.payload.id, u.options.ignoreDuplicates]), [['user_goals', 'owner', true]]);
  queue = ['owner', 'other'].map(owner => ({ id: `regimen-${owner}`, entity_id: owner, entity: 'user_regimen', operation: 'insert', attempts: 0, payload: JSON.stringify({ id: owner, owner_id: owner }) }));
  assert.equal(await pushPending({ user: { id: 'owner' } } as any), 'idle');
  assert.deepEqual(uploaded.slice(before + 1).map(u => [u.table, u.payload.id, u.options.ignoreDuplicates]), [['user_regimen', 'owner', true]]);
});

test('mobility sessions upload to their own table, and another account\'s stay queued', async () => {
  const { pushPending } = await import('./sync');
  const before = uploaded.length;
  queue = ['owner', 'other'].map(owner => ({ id: `mobility-${owner}`, entity_id: owner, entity: 'mobility_session', operation: 'snapshot', attempts: 0, payload: JSON.stringify({ id: owner, owner_id: owner, moves: [] }) }));
  assert.equal(await pushPending({ user: { id: 'owner' } } as any), 'idle');
  assert.deepEqual(uploaded.slice(before).map(u => [u.table, u.payload.id, u.options.onConflict]), [['mobility_sessions', 'owner', 'id']]);
  assert.equal(queue.length, 1);
});

test('food history pull paginates and propagates page failures without a partial merge', async () => {
  let calls = 0;
  let failed = false;
  const query: any = { select: () => query, eq: () => query, order: () => query,
    range: async (start: number, end: number) => {
      calls++; assert.equal(end - start, 499);
      if (failed && start === 500) return { error: new Error('page unavailable') };
      return { error: null, data: Array.from({ length: start === 0 ? 500 : 3 }, (_, i) => ({ id: String(start + i) })) };
    } };
  const paged = { from: () => query } as any;
  assert.equal((await pullFoodRows(paged, 'food_log_entry', 'owner')).length, 503);
  assert.equal(calls, 2);
  failed = true;
  await assert.rejects(pullFoodRows(paged, 'food_log_entry', 'owner'), /page unavailable/);
});
