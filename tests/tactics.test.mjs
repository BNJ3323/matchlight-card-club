import { test } from "node:test";
import assert from "node:assert/strict";
import { formationLabel, profileOf, tacticsOf, wideShare } from "../public/tactics.js";
import { buildTimeline, goalChance, planActions } from "../public/chances.js";
import { matchStats } from "../public/match-stats.js";

const team = (positions) => positions.map((position, i) => ({ name: `P${i}`, position }));
const BACK4_433 = team(["GK", "LB", "CB", "CB", "RB", "CM", "CM", "CM", "LW", "ST", "RW"]);
const BACK3_352 = team(["GK", "CB", "CB", "CB", "LM", "CM", "CDM", "CM", "RM", "ST", "ST"]);
const BACK4_442 = team(["GK", "LB", "CB", "CB", "RB", "LM", "CM", "CM", "RM", "ST", "ST"]);
const BACK4_4231 = team(["GK", "LB", "CB", "CB", "RB", "CDM", "CDM", "LW", "CAM", "RW", "ST"]);

test("the profile and the formation are read from the positions of the starters", () => {
  assert.equal(formationLabel(profileOf(BACK4_433)), "4-3-3");
  assert.equal(formationLabel(profileOf(BACK3_352)), "3-5-2");
  assert.equal(profileOf(BACK3_352).fullbacks, 0);
  assert.equal(profileOf(BACK4_442).strikers, 2);
  assert.equal(formationLabel(profileOf([])), "");
  assert.deepEqual(tacticsOf(undefined).home, profileOf([]));
});

test("three at the back open the flanks, two strikers attack through the middle", () => {
  const neutral = wideShare(profileOf(BACK4_442), profileOf(BACK4_442));
  assert.ok(wideShare(profileOf(BACK4_442), profileOf(BACK3_352)) > neutral + 0.15, "a back three is attacked on the wings");
  assert.ok(wideShare(profileOf(BACK4_433), profileOf(BACK4_442)) > neutral, "wingers go wide");
  assert.ok(wideShare(profileOf(BACK3_352), profileOf(BACK4_433)) < wideShare(profileOf(BACK4_433), profileOf(BACK4_433)), "two strikers attack through the middle");
  assert.ok(wideShare(profileOf(BACK4_433), profileOf(BACK4_4231)) > wideShare(profileOf(BACK4_433), profileOf(BACK4_433)), "defensive midfielders push the play wide");
  assert.equal(wideShare(undefined, undefined), 0.35);
});

function crossShare(attacker, defender) {
  const tactics = { home: profileOf(attacker), away: profileOf(defender) };
  let crosses = 0;
  let total = 0;
  for (let i = 0; i < 400; i += 1) {
    for (const action of planActions(`seed-${i}`, tactics)) {
      if (action.side !== "home" || action.kind !== "miss" || action.style === "freekick" || action.style === "corner" || action.style === "penalty") continue;
      total += 1;
      if (action.style === "cross") crosses += 1;
    }
  }
  return crosses / total;
}

test("the replay really sends more attacks down the wings against a back three", () => {
  const against3 = crossShare(BACK4_442, BACK3_352);
  const against4 = crossShare(BACK4_442, BACK4_442);
  assert.ok(against3 > against4 + 0.1, `${against3} vs ${against4}`);
  assert.ok(crossShare(BACK3_352, BACK4_442) < crossShare(BACK4_433, BACK4_442), "two strikers: fewer crosses");
});

test("goals in open play follow the tactics, and old calls without tactics are unchanged", () => {
  const tactics = { home: profileOf(BACK4_442), away: profileOf(BACK3_352) };
  const styles = (t) => Array.from({ length: 300 }, (_, i) => goalChance(`g${i}`, { minute: 20, side: "home", name: "X", kind: "open" }, t).style);
  const wide = (t) => styles(t).filter((style) => style === "cross").length;
  assert.ok(wide(tactics) > wide({ home: profileOf(BACK4_442), away: profileOf(BACK4_442) }));
  assert.deepEqual(buildTimeline("s", [], []), buildTimeline("s", [], [], undefined));
});

test("the statistics show the crosses and the formations", () => {
  const tactics = { home: profileOf(BACK4_442), away: profileOf(BACK3_352) };
  const stats = matchStats("seed", [], [], 200, tactics);
  assert.equal(stats.formation.home, "4-4-2");
  assert.equal(stats.formation.away, "3-5-2");
  assert.ok(stats.crosses.home + stats.crosses.away >= 0);
});

test("the chosen takers are found by name in a saved line-up", async () => {
  const { roleNamesOf } = await import("../public/tactics.js");
  const starters = [{ id: "a", name: "Keeper" }, { id: "b", name: "Taker One" }, { id: "c", name: "Taker Two" }];
  assert.deepEqual(roleNamesOf({ starters, roles: { captain: "a", freeKick: "b", penalty: "c" } }), { captain: "Keeper", freeKick: "Taker One", penalty: "Taker Two" });
  assert.deepEqual(roleNamesOf({ starters, roles: { penalty: "gone" } }), {});
  assert.deepEqual(roleNamesOf(undefined), {});
});
