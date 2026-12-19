import test from "node:test";
import assert from "node:assert/strict";
import { matchStats, liveTabsMarkup } from "../public/match-stats.js";

const goals = [
  { minute: 12, side: "home", name: "A" }, { minute: 40, side: "home", name: "B" }, { minute: 70, side: "away", name: "C" }
];
const incidents = [
  { minute: 20, side: "away", type: "yellow", name: "D", position: "CB" },
  { minute: 50, side: "home", type: "red", name: "E", position: "CB" },
  { minute: 60, side: "away", type: "injury", name: "F", position: "CM", sub: { name: "G" } }
];

test("the statistics are the same for everybody and grow during the match", () => {
  const seed = "league:1:A:B";
  assert.deepEqual(matchStats(seed, goals, incidents, 120), matchStats(seed, goals, incidents, 120));
  const early = matchStats(seed, goals, incidents, 0);
  const late = matchStats(seed, goals, incidents, 200);
  for (const key of ["shots", "fouls"]) {
    assert.ok(late[key].home >= early[key].home && late[key].away >= early[key].away, key);
  }
  assert.deepEqual(early.possession, { home: 50, away: 50 });
});

test("goals, cards and substitutions are counted from the real incidents", () => {
  const stats = matchStats("league:2:A:B", goals, incidents, 200);
  assert.ok(stats.shots.home >= 2 && stats.shots.away >= 1);
  assert.ok(stats.onTarget.home >= 2 && stats.onTarget.home <= stats.shots.home);
  assert.deepEqual(stats.yellows, { home: 0, away: 1 });
  assert.deepEqual(stats.reds, { home: 1, away: 0 });
  assert.deepEqual(stats.substitutions, { home: 0, away: 1 });
  assert.equal(stats.possession.home + stats.possession.away, 100);
  assert.ok(stats.possession.home >= 30 && stats.possession.home <= 70);
});

test("the tab bar marks the active tab", () => {
  assert.match(liveTabsMarkup("stats"), /aria-selected="true"[^>]*data-live-tab="stats"/);
  assert.match(liveTabsMarkup("facts"), /aria-selected="true"[^>]*data-live-tab="facts"/);
});
