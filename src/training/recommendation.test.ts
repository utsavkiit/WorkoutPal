import test from "node:test";
import assert from "node:assert/strict";
import { ExerciseSession, progressPoints, recommendSet, setDefaults, stepReps, stepWeight, targetLabel } from "./recommendation";
import type { WeightUnit } from "../types";

const session = (id: string, sets: [number | null, number][], unit: WeightUnit = "lb"): ExerciseSession => ({
  sessionId: id,
  endedAt: `2026-12-${id}T12:00:00.000Z`,
  sets: sets.map(([weight, reps], index) => ({ setNumber: index + 1, weight, reps, unit })),
});
const bench = (sets: [number | null, number][]) => recommendSet("weighted", [session("20", sets)], 1, "lb");

test("a first workout gets a rep range and no invented weight", () => {
  const first = { weight: null, weightRange: null, reps: 8, repsRange: { min: 8, max: 12 } };
  assert.deepEqual(recommendSet("weighted", [], 1, "lb"), first);
  assert.deepEqual(bench([[0, 10]]), first);
});

test("one step heavier once every matching set reached the top of the range", () => {
  assert.deepEqual(bench([[135, 12], [135, 12], [135, 12]]), {
    weight: 140, weightRange: { min: 135, max: 140 }, reps: 10, repsRange: { min: 10, max: 12 },
  });
  assert.deepEqual(bench([[135, 12], [135, 12], [135, 10]]), {
    weight: 135, weightRange: { min: 135, max: 140 }, reps: 11, repsRange: { min: 10, max: 12 },
  });
});

test("a missed range keeps the weight and offers a step down, without lowering the usual reps", () => {
  const history = [session("22", [[140, 6]]), session("20", [[135, 12]])];
  assert.deepEqual(recommendSet("weighted", history, 1, "lb"), {
    weight: 140, weightRange: { min: 135, max: 140 }, reps: 10, repsRange: { min: 10, max: 12 },
  });
});

test("pyramid sets each follow their own weight, and an extra set follows the last", () => {
  const history = [session("20", [[135, 9], [185, 5], [225, 1]])];
  const at = (set: number) => recommendSet("weighted", history, set, "lb");
  assert.equal(at(1).weight, 140);
  assert.equal(at(2).weight, 185);
  assert.deepEqual(at(3), { weight: 225, weightRange: { min: 225, max: 230 }, reps: 2, repsRange: { min: 1, max: 3 } });
  assert.deepEqual(at(4), at(3));
});

test("history in the other unit is converted, and bodyweight only adds reps", () => {
  assert.deepEqual(recommendSet("weighted", [session("20", [[100, 8]], "kg")], 1, "lb").weightRange, { min: 220.5, max: 225.5 });
  assert.deepEqual(recommendSet("bodyweight", [session("20", [[null, 12], [null, 9]])], 2, "lb"), {
    weight: null, weightRange: null, reps: 10, repsRange: { min: 10, max: 12 },
  });
});

test("later sets follow the weight really used, except in a pyramid", () => {
  const sets = (weight: number, unit: WeightUnit = "lb") => [
    { setNumber: 1, weight, unit, completedAt: "2026-12-28T12:00:00.000Z" },
    { setNumber: 2, weight: null, unit, completedAt: null },
  ];
  assert.equal(setDefaults("weighted", [session("20", [[135, 8], [135, 8]])], sets(145))[1].weight, 145);
  assert.equal(setDefaults("weighted", [], sets(95))[1].weight, 95);
  assert.equal(setDefaults("weighted", [session("20", [[135, 8], [185, 5]])], sets(145))[1].weight, 185);
});

test("minus and plus stay in bounds and move light weights less", () => {
  assert.equal(stepWeight("135", "lb", 1), "140");
  assert.equal(stepWeight("10", "lb", 1), "12.5");
  assert.equal(stepWeight("60", "kg", -1), "57.5");
  assert.equal(stepWeight("", "lb", -1), "0");
  assert.equal(stepWeight("", "lb", 1), "2.5");
  assert.equal(stepReps("8", 1), "9");
  assert.equal(stepReps("1", -1), "1");
  assert.equal(stepReps("999", 1), "999");
});

test("progress takes the best set of each recent workout, oldest first", () => {
  const history = [session("22", [[140, 8], [145, 5]]), session("20", [[135, 12]]), session("18", [[0, 12]])];
  assert.deepEqual(progressPoints("weighted", history, "lb").map((p) => p.value), [135, 145]);
  assert.deepEqual(progressPoints("bodyweight", history, "lb", 2).map((p) => p.value), [12, 8]);
});

test("the coach's ranges win, and logged sets pick the start inside them", () => {
  const target = { reps: { min: 6, max: 8 }, weight: { min: 140, max: 150, unit: "lb" as const } };
  const start = (sets: [number | null, number][], coach: Parameters<typeof setDefaults>[3] = target, unit: WeightUnit = "lb") =>
    setDefaults("weighted", sets.length ? [session("20", sets)] : [], [{ setNumber: 1, weight: null, unit, completedAt: null }], coach)[0];
  const ranges = { weightRange: { min: 140, max: 150 }, repsRange: { min: 6, max: 8 } };
  assert.deepEqual(start([[145, 6]]), { weight: 145, reps: 7, ...ranges });
  assert.deepEqual(start([[100, 12]]), { weight: 140, reps: 6, ...ranges });
  assert.deepEqual(start([[200, 5]]), { weight: 150, reps: 6, ...ranges });
  assert.deepEqual(start([]), { weight: 140, reps: 6, ...ranges });
  assert.deepEqual(start([], { ...target, weight: null }), { weight: null, weightRange: null, reps: 6, repsRange: ranges.repsRange });
  // No coach weight: the log still suggests one.
  assert.equal(start([[135, 7]], { ...target, weight: null }).weight, 135);
  assert.deepEqual(start([], { ...target, weight: { min: 60, max: 70, unit: "kg" } }).weightRange, { min: 132.5, max: 154.5 });
  assert.equal(targetLabel(target), " · 6–8 reps · 140–150 lb");
  assert.equal(targetLabel(), "");
});
