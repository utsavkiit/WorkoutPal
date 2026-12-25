import assert from 'node:assert/strict';
import test from 'node:test';
import { weekBarSummary, weekPlates } from './weekBar';

const progress = (names: string[], completedDayIds: string[], nextDayId: string | null) =>
  ({ plan: { days: names.map((name, i) => ({ id: `d${i + 1}`, name })) }, completedDayIds, nextDayId }) as unknown as Parameters<typeof weekPlates>[0];

test('loads a plate for each finished day, in plan order, and marks the next one', () => {
  const plates = weekPlates(progress(['Legs', 'Push', 'Pull', 'Upper'], ['d1', 'd2'], 'd3'));
  assert.deepEqual(plates.map((p) => p.state), ['done', 'done', 'next', 'todo']);
  assert.deepEqual(plates.map((p) => p.label), ['Legs', 'Push', 'Pull', 'Upper']);
  assert.equal(weekBarSummary(plates), '2 of 4 planned days done. Day 3 is next');
});

test('shows days finished out of order where they belong', () => {
  assert.deepEqual(weekPlates(progress(['A', 'B', 'C'], ['d2'], 'd1')).map((p) => p.state), ['next', 'done', 'todo']);
});

test('a finished week has no next day, and long weeks use day numbers', () => {
  const plates = weekPlates(progress(['A', 'B', 'C', 'D', 'E'], ['d1', 'd2', 'd3', 'd4', 'd5'], null));
  assert.deepEqual(plates.map((p) => p.label), ['1', '2', '3', '4', '5']);
  assert.equal(weekBarSummary(plates), '5 of 5 planned days done');
});
