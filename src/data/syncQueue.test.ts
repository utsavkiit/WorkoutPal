import test from 'node:test';
import assert from 'node:assert/strict';
import { createSyncQueue } from './syncQueue';

test('a save during sync gets one serialized follow-up using the latest request', async () => {
  const request = createSyncQueue();
  let finish!: () => void;
  const hold = new Promise<void>(resolve => { finish = resolve; });
  const seen: string[] = [];
  const first = request(async () => { seen.push('first'); await hold; seen.push('first done'); });
  const second = request(async () => { seen.push('superseded'); });
  const third = request(async () => { seen.push('latest'); });
  assert.equal(first, second);
  assert.equal(first, third);
  assert.deepEqual(seen, ['first']);
  finish();
  await third;
  assert.deepEqual(seen, ['first', 'first done', 'latest']);
});

test('a failed sync releases the queue so network recovery can retry', async () => {
  const request = createSyncQueue();
  await assert.rejects(request(async () => { throw new Error('offline'); }), /offline/);
  let retried = false;
  await request(async () => { retried = true; });
  assert.equal(retried, true);
});
