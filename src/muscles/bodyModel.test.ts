import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY } from './assets/bodyModel';
import { MUSCLES } from './types';

test('every muscle has at least one addressable region, and each region has path data', () => {
  const seen = new Set([...BODY.front.regions, ...BODY.back.regions].map(r => r.muscle));
  for (const m of MUSCLES) assert.ok(seen.has(m), `missing ${m}`);
  for (const side of ['front', 'back'] as const) for (const r of BODY[side].regions) { assert.ok(r.paths.length > 0); for (const p of r.paths) assert.match(p.d, /^M/); }
});
test('front deltoid split produces two clipped halves per shoulder', () => {
  const find = (m: string) => BODY.front.regions.find(r => r.muscle === m)!;
  assert.equal(find('delt_front').paths.length, 2); assert.equal(find('delt_lateral').paths.length, 2);
  assert.ok(find('delt_front').paths.every(p => p.clip));
});
test('back lats and upper back are split from the source upper-back', () => {
  const find = (m: string) => BODY.back.regions.find(r => r.muscle === m)!;
  assert.equal(find('lats').paths.length, 2); assert.equal(find('upper_back').paths.length, 4);
});
