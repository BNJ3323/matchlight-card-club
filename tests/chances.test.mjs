import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANCE_SECONDS, GOAL_LAND, activeChance, goalChance, planMisses, scene, visibleGoals } from "../public/chances.js";

test("near-misses are deterministic, spread out and inside the match", () => {
  const first = planMisses("league:7:A:B");
  assert.deepEqual(first, planMisses("league:7:A:B"));
  assert.notDeepEqual(first, planMisses("league:8:A:B"));
  assert.ok(first.length >= 3 && first.length <= 6);
  first.forEach((chance, i) => {
    assert.ok(chance.minute >= 4 && chance.minute + CHANCE_SECONDS <= 90);
    assert.notEqual(chance.outcome, "goal");
    if (i) assert.ok(chance.minute - first[i - 1].minute >= 8);
  });
});

test("a goal is played as a goal and wins over a near-miss", () => {
  const miss = planMisses("s")[0];
  const goal = { minute: miss.minute, side: "home", name: "Dupont" };
  assert.equal(goalChance("s", goal).outcome, "goal");
  assert.equal(activeChance("s", [goal], miss.minute + 1).chance.outcome, "goal");
  assert.equal(activeChance("s", [], miss.minute + 1).chance.outcome, miss.outcome);
  assert.equal(activeChance("s", [], miss.minute - 1), null);
});

test("the score only counts a goal once the ball reaches the net", () => {
  const events = [{ minute: 30, side: "home", name: "X" }];
  assert.equal(visibleGoals(events, 30).length, 0);
  assert.equal(visibleGoals(events, 30 + CHANCE_SECONDS * GOAL_LAND).length, 1);
});

test("every frame of every action stays on screen with 5 attackers, 5 defenders and a keeper", () => {
  const chances = [...planMisses("a"), ...planMisses("b"), goalChance("a", { minute: 10, side: "away", name: "Y" })];
  for (const chance of chances) {
    for (let p = 0; p <= 1; p += 0.05) {
      const view = scene(chance, p);
      assert.equal(view.attackers.length, 5);
      assert.equal(view.defenders.length, 5);
      for (const point of [...view.attackers, ...view.defenders, view.keeper, view.ball]) {
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
        assert.ok(point.x >= 0 && point.x <= 1 && point.y >= -0.12 && point.y <= 1);
      }
    }
  }
});
