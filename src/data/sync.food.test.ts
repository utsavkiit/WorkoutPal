import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pullFoodRows } from './foodSync';

let online = true;
let rejectWrites = false;
let queue: any[] = [];
const uploaded: any[] = [];
const merged: any[] = [];
const friendSyncs: any[] = [];
const friendMeals: any[] = [];
let friendships: any = { data: [], error: null };
const client = {
  from(table: string) {
    const query: any = {
      select: () => query, eq: () => query, gte: () => query, order: () => query, limit: () => query,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      range: () => Promise.resolve({ data: table === 'food_log_entries' ? uploaded.map(p => p.payload) : [], error: null }),
      upsert: async (payload: any, options: any) => {
        if (rejectWrites) return { error: { message: 'network lost' } };
        uploaded.push({ table, payload, options }); return { error: null };
      },
      then: (resolve: any) => Promise.resolve(table === 'friendships' ? friendships : { data: [], error: null }).then(resolve),
    };
    return query;
  },
};
(globalThis as any).__foodSyncMocks = {
  network: { getNetworkStateAsync: async () => ({ isConnected: online }) },
  cloud: { supabase: client },
  database: {
    attachLocalOwner: async () => {}, mergeWorkoutDeletions: async () => {}, mergeRemoteData: async () => {}, mergeFeedRemoteData: async () => {},
    getOutbox: async (owner: string) => queue.filter(i => { const p = JSON.parse(i.payload); return (i.entity === 'friend_food_log_entry' ? p.added_by : p.owner_id) === owner; }).slice(0, 50),
    completeOutbox: async (id: string) => { queue = queue.filter(i => i.id !== id); },
    failOutbox: async (id: string) => { queue.find(i => i.id === id).attempts++; },
    mergeFoodRemoteData: async (...args: any[]) => { merged.push(args); }, mergeUserGoals: async () => {},
    mergeFriends: async (friends: any[]) => { friendSyncs.push(friends); if (!friends.length) queue = queue.filter(i => i.entity !== 'friend_food_log_entry'); }, mergeFriendFoodEntries: async (...args: any[]) => { friendMeals.push(args); },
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

test('goals upload as inserts, so a replay never needs permission to change history', async () => {
  const { pushPending } = await import('./sync');
  const before = uploaded.length;
  queue = ['owner', 'other'].map(owner => ({ id: `goal-${owner}`, entity_id: owner, entity: 'user_goal', operation: 'insert', attempts: 0, payload: JSON.stringify({ id: owner, owner_id: owner, target: 2200 }) }));
  assert.equal(await pushPending({ user: { id: 'owner' } } as any), 'idle');
  assert.deepEqual(uploaded.slice(before).map(u => [u.table, u.payload.id, u.options.ignoreDuplicates]), [['user_goals', 'owner', true]]);
});

test('meals for a friend upload to their log, and are dropped once the friend has disconnected', async () => {
  const { pushPending } = await import('./sync');
  const session = { user: { id: 'owner' } } as any;
  const meal = () => [{ id: 'shared', entity_id: 'shared', entity: 'friend_food_log_entry', operation: 'snapshot', attempts: 0, payload: JSON.stringify({ id: 'shared', owner_id: 'priya', added_by: 'owner' }) }];
  friendships = { data: [{ user_a: 'owner', user_b: 'priya', name_a: 'Utsav', name_b: 'Priya' }], error: null };
  queue = meal(); let before = uploaded.length;
  assert.equal(await pushPending(session), 'idle');
  assert.deepEqual(uploaded.slice(before).map(u => [u.table, u.payload.owner_id]), [['food_log_entries', 'priya']]);
  assert.deepEqual(friendSyncs.at(-1), [{ id: 'priya', name: 'Priya', myName: 'Utsav' }]);
  assert.equal(friendMeals.at(-1)[1], 'priya');
  friendships = { data: [], error: null };
  queue = meal(); before = uploaded.length;
  assert.equal(await pushPending(session), 'idle', 'a disconnect never leaves sync failing');
  assert.deepEqual([uploaded.length, queue.length], [before, 0]);
  // A server without the tables yet must not break the rest of sync; a real failure must keep the friends.
  friendships = { data: null, error: { code: 'PGRST205', message: 'missing' } };
  assert.equal(await pushPending(session), 'idle');
  const syncs = friendSyncs.length;
  friendships = { data: null, error: { code: '500', message: 'down' } };
  assert.equal(await pushPending(session), 'error');
  assert.equal(friendSyncs.length, syncs);
  friendships = { data: [], error: null };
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
