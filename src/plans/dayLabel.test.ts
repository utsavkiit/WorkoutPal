import assert from 'node:assert/strict';
import test from 'node:test';
import { dayLabels } from './dayLabel';

test('long workout names become their focus', () => {
  assert.deepEqual(dayLabels(['Push Day Hypertrophy', 'Pull Day Hypertrophy', 'Leg Day Strength', 'Coach Full Body']), ['Push', 'Pull', 'Legs', 'Full']);
  assert.deepEqual(dayLabels(['Heavy Chest and Triceps', 'Back and Biceps', 'Shoulders + Abs', 'Conditioning Circuit']), ['Chest', 'Back', 'Delts', 'Cardio']);
});

test('keeps the letter or number that tells two days apart', () => {
  assert.deepEqual(dayLabels(['Upper Body A', 'Lower Body A', 'Upper Body B', 'Lower Body 2']), ['Upper A', 'Lower A', 'Upper B', 'Lower 2']);
});

test('keeps the full name when there is room for it', () => {
  assert.deepEqual(dayLabels(['Legs', 'Arms', 'Yoga', 'Mobility Flow']).slice(0, 3), ['Legs', 'Arms', 'Yoga']);
  assert.deepEqual(dayLabels(['Coach Full Body', 'Upper Body A']), ['Coach Full Body', 'Upper Body A']);
});

test('names without a known focus use the first useful word that fits, else the day number', () => {
  assert.deepEqual(dayLabels(['My Bench Focus Session', 'Powerlifting', 'Coach Workout 3', 'The Garage Grind']), ['Bench', '2', '3', 'Garage']);
});

test('five days use only very short names, and longer weeks use numbers', () => {
  assert.deepEqual(dayLabels(['Push Day', 'Pull Day', 'Leg Day', 'Upper Body A', 'Glutes and Hamstrings']), ['Push', 'Pull', 'Legs', 'Upper', '5']);
  assert.deepEqual(dayLabels(['Push', 'Pull', 'Legs', 'Push', 'Pull', 'Legs']), ['1', '2', '3', '4', '5', '6']);
});

test('no label is ever wider than its plate allows', () => {
  const name = 'Shoulders, Glutes and Conditioning Extravaganza A';
  for (const [days, room] of [[1, 18], [2, 18], [3, 11], [4, 7], [5, 5], [7, 1]]) for (const label of dayLabels(Array(days).fill(name))) assert.ok(label.length <= room, `${days} days: ${label}`);
});
