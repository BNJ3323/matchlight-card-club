import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANCE_SECONDS, GOAL_LAND, buildTimeline, goalChance, liveState, planMisses, scene } from "../public/chances.js";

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

test("the clock stops during an action and the match still lasts 90 minutes", () => {
  const goal = { minute: 30, side: "home", name: "Dupont" };
  const timeline = buildTimeline("s", [goal]);
  const action = timeline.find((a) => a.kind === "goal");
  const before = liveState("s", [goal], action.start - 0.1);
  assert.equal(before.active, null);
  for (const delta of [0, 1, 4.9]) {
    const during = liveState("s", [goal], action.start + delta);
    assert.equal(during.minute, action.minute, "clock frozen");
    assert.equal(during.active.chance.kind, "goal");
  }
  const after = liveState("s", [goal], action.start + CHANCE_SECONDS + 1);
  assert.equal(after.minute, action.minute + 1);
  const end = liveState("s", [goal], 90 + timeline.length * CHANCE_SECONDS + 1);
  assert.ok(end.over);
  assert.equal(end.minute, 90);
});

test("two actions never share a minute, even two goals in the same minute", () => {
  const goals = [{ minute: 40, side: "home", name: "A" }, { minute: 40, side: "away", name: "B" }, { minute: 41, side: "home", name: "C" }];
  const minutes = buildTimeline("seed-x", goals).map((a) => a.minute);
  assert.equal(new Set(minutes).size, minutes.length);
  assert.equal(buildTimeline("seed-x", goals).filter((a) => a.kind === "goal").length, 3);
  for (let i = 1; i < minutes.length; i += 1) assert.ok(minutes[i] > minutes[i - 1]);
});

test("the score only counts a goal once the ball reaches the net", () => {
  const goal = { minute: 30, side: "home", name: "X" };
  const action = buildTimeline("s", [goal]).find((a) => a.kind === "goal");
  assert.equal(liveState("s", [goal], action.start + 1).goals.length, 0);
  assert.equal(liveState("s", [goal], action.start + CHANCE_SECONDS * GOAL_LAND).goals.length, 1);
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
