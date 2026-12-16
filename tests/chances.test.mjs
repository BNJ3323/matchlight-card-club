import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTION_SECONDS, GOAL_LAND, INCIDENT_SECONDS, STOPPAGE_BUDGET, buildTimeline, goalChance, liveState, matchElapsed, planActions, planMisses, scene } from "../public/chances.js";

test("extra actions are deterministic, spread out and mix attacks with defensive plays", () => {
  const first = planActions("league:7:A:B");
  assert.deepEqual(first, planActions("league:7:A:B"));
  assert.notDeepEqual(first, planActions("league:8:A:B"));
  assert.ok(planMisses("league:7:A:B").length >= 5, "more offensive actions than before");
  assert.ok(first.some((a) => a.kind === "defense"), "defensive actions are shown too");
  first.forEach((action, i) => {
    assert.ok(action.minute >= 3 && action.minute <= 85);
    assert.notEqual(action.outcome, "goal");
    if (i) assert.ok(action.minute - first[i - 1].minute >= 4);
  });
});

test("the clock stops during an action and the match still lasts 90 minutes", () => {
  const goal = { minute: 30, side: "home", name: "Dupont" };
  const timeline = buildTimeline("s", [goal]);
  const action = timeline.find((a) => a.kind === "goal");
  const before = liveState("s", [goal], action.start - 0.1);
  assert.equal(before.active, null);
  assert.ok(before.upcoming, "the next action is known so the pitch can open just before");
  for (const delta of [0, 1, ACTION_SECONDS - 0.1]) {
    const during = liveState("s", [goal], action.start + delta);
    assert.equal(during.minute, action.minute, "clock frozen");
    assert.equal(during.active.chance.kind, "goal");
  }
  const after = liveState("s", [goal], action.start + ACTION_SECONDS + 1);
  assert.equal(after.minute, action.minute + 1);
  assert.ok(after.recent);
  const total = timeline.reduce((sum, a) => sum + a.duration, 0);
  assert.ok(liveState("s", [goal], 90 + total + 1).over);
  assert.equal(liveState("s", [goal], 90 + total + 1).minute, 90);
});

test("the whole match, actions included, always ends before the 200 seconds window", () => {
  const goals = Array.from({ length: 8 }, (_, i) => ({ minute: 10 + i * 9, side: i % 2 ? "away" : "home", name: `G${i}` }));
  const incidents = [
    ...Array.from({ length: 6 }, (_, i) => ({ minute: 5 + i * 13, side: "home", type: "yellow", name: `Y${i}`, position: "CM", cardId: `y${i}` })),
    { minute: 50, side: "away", type: "red", name: "R", position: "CB", cardId: "r" },
    { minute: 60, side: "home", type: "injury", name: "I", position: "ST", cardId: "i", sub: { name: "S" } }
  ];
  for (const seed of ["a", "b", "c", "d"]) {
    const timeline = buildTimeline(seed, goals, incidents);
    const last = timeline[timeline.length - 1];
    assert.ok(last.start + last.duration <= 90 + STOPPAGE_BUDGET + 40);
    assert.equal(timeline.filter((a) => a.kind === "goal").length, goals.length, "goals are never dropped");
    assert.equal(timeline.filter((a) => a.kind === "incident").length, incidents.length, "incidents are never dropped");
  }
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
  assert.equal(liveState("s", [goal], action.start + ACTION_SECONDS * GOAL_LAND).goals.length, 1);
});

test("cards and injuries are played as short actions and listed once shown", () => {
  const incident = { minute: 20, side: "away", type: "yellow", name: "Martin", position: "CM", cardId: "c1" };
  const action = buildTimeline("s", [], [incident]).find((a) => a.kind === "incident");
  assert.equal(action.duration, INCIDENT_SECONDS);
  assert.equal(liveState("s", [], action.start - 0.5, [incident]).incidents.length, 0);
  const during = liveState("s", [], action.start + 1, [incident]);
  assert.equal(during.active.chance.outcome, "yellow");
  assert.equal(during.incidents.length, 1);
  assert.equal(liveState("s", [], action.start + 1, [incident]).minute, 20, "clock frozen while the referee acts");
});

test("every frame of every action stays on the pitch with 11 players a side", () => {
  const incident = { minute: 30, side: "home", type: "injury", name: "Paul", position: "ST", cardId: "i", sub: { name: "S" } };
  const chances = [
    ...planActions("a"), ...planActions("b"),
    goalChance("a", { minute: 10, side: "away", name: "Y" }), goalChance("b", { minute: 11, side: "home", name: "Z" }),
    buildTimeline("a", [], [incident]).find((a) => a.kind === "incident")
  ];
  for (const chance of chances) {
    for (let p = 0; p <= 1; p += 0.05) {
      const view = scene(chance, p);
      assert.equal(view.attackers.length, 11);
      assert.equal(view.defenders.length, 11);
      for (const point of [...view.attackers, ...view.defenders, view.ball]) {
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
        assert.ok(point.x >= -0.06 && point.x <= 1.06 && point.y >= -0.05 && point.y <= 1.05, JSON.stringify([chance.style, chance.outcome, p, point]));
      }
    }
  }
});

test("the defender who stops an attack is highlighted", () => {
  const defense = planActions("many").find((a) => a.kind === "defense");
  assert.ok(defense);
  const view = scene(defense, 0.8);
  assert.equal(view.highlight.team, "def");
  assert.ok(view.highlight.label);
});

test("the home side attacks to the right and the away side to the left", () => {
  const home = scene({ ...goalChance("s", { minute: 5, side: "home", name: "H" }) }, 0.8);
  const away = scene({ ...goalChance("s", { minute: 5, side: "away", name: "A" }) }, 0.8);
  assert.ok(home.ball.x > 0.7);
  assert.ok(away.ball.x < 0.3);
});

test("a pause freezes the match for everybody and it then goes on", () => {
  const info = { elapsed: 40, now: "2026-12-16T12:00:00.000Z", receivedAt: 1_000_000, pause: { active: true, endsAt: "2026-12-16T12:00:30.000Z" } };
  assert.equal(matchElapsed(info, 1_000_000 + 10_000), 40);
  assert.equal(matchElapsed(info, 1_000_000 + 30_000), 40);
  assert.equal(matchElapsed(info, 1_000_000 + 35_000), 45);
  assert.equal(matchElapsed({ elapsed: 12, receivedAt: 5_000, pause: { active: false } }, 8_000), 15);
});
