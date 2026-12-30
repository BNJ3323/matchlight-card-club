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
  for (const delta of [0, 1, action.duration - 0.1]) {
    const during = liveState("s", [goal], action.start + delta);
    assert.equal(during.minute, action.minute, "clock frozen");
    assert.equal(during.active.chance.kind, "goal");
  }
  const after = liveState("s", [goal], action.start + action.duration + 1);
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
  assert.equal(liveState("s", [goal], action.start + action.duration * GOAL_LAND).goals.length, 1);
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

const frame = (spec, p) => scene({ minute: 10, side: "home", outcome: "goal", kind: "goal", style: "attack", lane: 0.14, flip: 1, target: 0.55, runner: 1, defender: 6, shot: { u: 0.84, v: 0.5 }, ...spec }, p);
const metres = (a, b) => Math.hypot((a.x - b.x) * 105, (a.y - b.y) * 68);

test("a free kick has a wall 9 metres from the ball and the taker runs up to it", () => {
  const spec = { style: "freekick", shot: { u: 0.76, v: 0.42 } };
  const start = frame(spec, 0.02);
  const ball = start.ball;
  const wall = start.defenders.slice(1, 5);
  for (const player of wall) assert.ok(Math.abs(metres(player, ball) - 9.15) < 2, "wall about 9.15 m away");
  // the wall stands between the ball and the goal
  for (const player of wall) assert.ok(player.x > ball.x);
  const taker = (p) => frame(spec, p).attackers[7 - (1 % 2) * 2];
  assert.ok(metres(taker(0.02), ball) > 4, "the taker starts away from the ball");
  assert.ok(metres(taker(0.5), ball) < 1.5, "and reaches it for the strike");
  assert.deepEqual(frame(spec, 0.3).ball, ball, "the ball stays still until the strike");
});

test("a penalty is taken by one named player: everybody else is outside the area, only the keeper is on the line", () => {
  const spec = { style: "penalty", shot: { u: 0.895, v: 0.5 }, outcome: "saved", target: 0.56 };
  const view = frame(spec, 0.3);
  const areaEdge = 1 - 16.5 / 105;
  const inside = (p) => p.x > areaEdge && p.y > 0.2 && p.y < 0.8;
  const shooter = view.attackers[view.shooter];
  assert.ok(view.attackers.every((p, i) => i === view.shooter || i === 0 || !inside(p)));
  assert.ok(view.defenders.every((p, i) => i === 0 || !inside(p)));
  assert.ok(view.defenders[0].x > 0.95, "keeper on his line");
  assert.ok(Math.abs(view.ball.x - 0.895) < 0.01, "ball on the spot");
  assert.ok(metres(frame(spec, 0.02).attackers[view.shooter], view.ball) > 4, "the taker steps back to take a run-up");
  assert.ok(metres(frame(spec, 0.55).attackers[view.shooter], view.ball) < 1.5);
  assert.ok(shooter);
});

test("passes are credible: the ball always travels with a player or between two team-mates", () => {
  const spec = { style: "attack", shot: { u: 0.84, v: 0.5 } };
  let previous = frame(spec, 0).ball;
  for (let p = 0.02; p <= 0.56; p += 0.02) {
    const view = frame(spec, p);
    // the ball never jumps more than a pass length between two frames
    assert.ok(metres(view.ball, previous) < 25, `ball continuous at ${p}`);
    previous = view.ball;
    const near = Math.min(...view.attackers.map((player) => metres(player, view.ball)));
    if (p < 0.05 || p > 0.56) assert.ok(near < 2, `a player has the ball at ${p}`);
  }
  assert.ok(Math.min(...frame(spec, 0.58).attackers.map((q) => metres(q, frame(spec, 0.58).ball))) < 2, "the shooter has the ball when he strikes");
});

test("the shooter is named from the line-up and set pieces last longer than open play", () => {
  const goal = { minute: 30, side: "home", name: "Dupont" };
  const timeline = buildTimeline("s", [goal]);
  assert.equal(goalChance("s", goal).name, "Dupont");
  const pens = ["a", "b", "c", "d", "e", "f"].flatMap((seed) => buildTimeline(seed, []).filter((a) => a.style === "penalty" || a.style === "freekick" || a.style === "corner"));
  for (const a of pens) assert.ok(a.duration > ACTION_SECONDS);
  assert.ok(timeline.length >= 1);
});

test("a goal shows how it was scored: penalty, free kick, or open play without set pieces", async () => {
  const { goalChance } = await import("../public/chances.js");
  const base = { minute: 33, side: "home", name: "Buteur" };
  assert.equal(goalChance("s", { ...base, kind: "penalty" }).style, "penalty");
  assert.equal(goalChance("s", { ...base, kind: "freekick" }).style, "freekick");
  for (let minute = 1; minute < 60; minute += 1) {
    const style = goalChance("s", { ...base, minute, kind: "open" }).style;
    assert.ok(!["penalty", "freekick"].includes(style), style);
  }
});

test("missed penalties are rare enough for a 90% conversion", () => {
  let misses = 0;
  let missedPenalties = 0;
  for (let i = 0; i < 3000; i += 1) {
    for (const action of planActions(`pen-${i}`)) {
      if (action.kind !== "miss") continue;
      misses += 1;
      if (action.style === "penalty") missedPenalties += 1;
    }
  }
  // About 7% of ~3 goals per match are penalties (0.21 a match); 90% conversion means ~0.023 missed ones a match.
  assert.ok(missedPenalties / 3000 < 0.04, `${missedPenalties} missed penalties in 3000 matches`);
  assert.ok(missedPenalties > 0 && misses > 0);
});

test("a goal from a corner looks like one, and no other open-play goal does", () => {
  const corner = goalChance("s", { minute: 30, side: "home", name: "Scorer", kind: "open", corner: true, assistName: "Taker" });
  assert.equal(corner.style, "corner");
  assert.equal(corner.assist, "Taker");
  for (let minute = 1; minute <= 90; minute += 1) {
    assert.notEqual(goalChance("s", { minute, side: "away", name: "Scorer", kind: "open" }).style, "corner", `minute ${minute}`);
  }
});

test("no defender follows the ball once the shot is taken", async () => {
  for (const kind of ["open", "freekick", "penalty"]) for (const minute of [7, 33, 58, 81]) {
    const chance = goalChance("seed", { minute, side: "home", name: "H", kind });
    const at = (progress) => scene(chance, progress).defenders.slice(1);
    const early = at(0.8), late = at(0.99);
    const moved = early.map((p, i) => Math.hypot(p.x - late[i].x, p.y - late[i].y));
    assert.ok(Math.max(...moved) < 0.05, `${kind} ${minute}: a defender moved ${Math.max(...moved)} after the strike`);
  }
});

test("changes made by hand are listed but never played as pitch actions", () => {
  const sub = { minute: 40, side: "home", type: "sub", cardId: "a", name: "Out", position: "CM", sub: { id: "b", name: "In", position: "CM" } };
  const plain = buildTimeline("seed", [], []);
  const withSub = buildTimeline("seed", [], [sub]);
  assert.equal(withSub.filter((action) => action.kind === "incident").length, 0);
  assert.equal(withSub.length, plain.length);
});

// ---- the pitch shows the real line-ups ----
const named = (positions) => positions.map((position, i) => ({ name: `${position}${i}`, position }));
const THREE_FOUR_ONE_TWO = named(["GK", "CB", "CB", "CB", "LM", "CM", "CM", "RM", "CAM", "ST", "ST"]);
const FOUR_THREE_THREE = named(["GK", "LB", "CB", "CB", "RB", "CM", "CM", "CM", "LW", "ST", "RW"]);
const attack = () => planActions("squads").find((a) => a.kind === "goal" || a.outcome === "off") || goalChance("squads", { minute: 20, side: "home", name: "X" });

test("a side that plays with three defenders shows three defenders on the pitch", () => {
  const chance = { ...goalChance("s", { minute: 5, side: "home", name: "H" }) };
  const view = scene(chance, 0.05, { home: THREE_FOUR_ONE_TWO, away: FOUR_THREE_THREE });
  const back = (dots) => dots.filter((d) => d.x > 0.12 && d.x < 0.3).length;
  assert.equal(view.attackers.length, 11);
  assert.equal(back(view.attackers), 3);
  // the opponent keeps its four defenders in its own half
  assert.equal(view.defenders.filter((d) => d.x > 0.72 && d.x < 0.9).length, 4);
});

test("a player sent off leaves the pitch: ten dots, never eleven", () => {
  const tenMen = THREE_FOUR_ONE_TWO.filter((player) => player.name !== "CM5");
  for (const side of ["home", "away"]) {
    const chance = { ...goalChance("s", { minute: 70, side, name: "H" }) };
    const view = scene(chance, 0.6, { home: tenMen, away: FOUR_THREE_THREE });
    assert.equal(view.attackers.length, side === "home" ? 10 : 11);
    assert.equal(view.defenders.length, side === "home" ? 11 : 10);
    for (const point of [...view.attackers, ...view.defenders]) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
  }
});

test("every action of every formation keeps the ball carrier and the highlight on real dots", () => {
  const squads = { home: THREE_FOUR_ONE_TWO, away: named(["GK", "CB", "CB", "LB", "RB", "CDM", "CM", "CM", "CM", "ST", "ST"]) };
  for (const chance of [...planActions("a"), ...planActions("b"), goalChance("a", { minute: 10, side: "away", name: "Y" })]) {
    for (let p = 0; p <= 1; p += 0.1) {
      const view = scene(chance, p, squads);
      assert.ok(view.shooter >= 0 && view.shooter < view.attackers.length, "shooter is a dot");
      if (view.highlight?.team === "def") assert.ok(view.highlight.index >= 0 && view.highlight.index < view.defenders.length);
    }
  }
});

test("a card for a named player is shown on that player", () => {
  const incident = { minute: 30, side: "home", type: "red", name: "ST9", position: "ST", cardId: "r" };
  const chance = buildTimeline("a", [], [incident]).find((a) => a.kind === "incident");
  const view = scene(chance, 0.5, { home: THREE_FOUR_ONE_TWO, away: FOUR_THREE_THREE });
  assert.equal(view.attackers.length, 11);
  assert.equal(view.attackerNames[view.highlight.index], "ST9");
});
