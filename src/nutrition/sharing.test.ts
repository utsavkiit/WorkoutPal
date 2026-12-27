import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFriendName, formatInviteCode, isInviteCode, parseShare, splitQuantity } from './sharing';

test('a split never loses or invents food', () => {
  assert.deepEqual(splitQuantity(1, 50), { mine: 0.5, theirs: 0.5 });
  assert.deepEqual(splitQuantity(3, 30), { mine: 0.9, theirs: 2.1 });
  for (const quantity of [0.3333, 1, 2.5, 7.7777]) for (const share of [1, 33, 50, 67, 99]) {
    const parts = splitQuantity(quantity, share)!;
    assert.equal(Math.round((parts.mine + parts.theirs) * 10000), Math.round(quantity * 10000));
  }
  assert.equal(splitQuantity(0.0001, 50), null, 'nobody can be logged an empty amount');
});

test('shares must leave something for each person', () => {
  assert.equal(parseShare(' 60 '), 60);
  for (const raw of ['', '0', '100', '-5', '33.3', 'half']) assert.equal(parseShare(raw), null);
});

test('invite codes can be typed with or without dashes', () => {
  assert.equal(formatInviteCode('A1B2C3D4E5F6'), 'A1B2-C3D4-E5F6');
  assert.ok(isInviteCode('a1b2-c3d4 e5f6'));
  assert.ok(!isInviteCode('A1B2-C3D4'));
  assert.equal(cleanFriendName('  Priya   S '), 'Priya S');
});
