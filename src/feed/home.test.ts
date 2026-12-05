import test from "node:test";
import assert from "node:assert/strict";
import { isFirstUseHome } from "./home";

test("first-use onboarding only when there is no plan, feed, or workout history", () => {
  assert.equal(isFirstUseHome({ feedCount: 0, recentCount: 0, hasPlan: false }), true);
});

test("a returning user with any signal never sees first-use onboarding", () => {
  assert.equal(isFirstUseHome({ feedCount: 1, recentCount: 0, hasPlan: false }), false);
  assert.equal(isFirstUseHome({ feedCount: 0, recentCount: 1, hasPlan: false }), false);
  assert.equal(isFirstUseHome({ feedCount: 0, recentCount: 0, hasPlan: true }), false);
});

test("unresolved plan lookup does not flash onboarding over real content", () => {
  assert.equal(isFirstUseHome({ feedCount: 0, recentCount: 0, hasPlan: null }), false);
});
