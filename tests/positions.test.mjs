import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POSITIONS, positionGroup } from "../card-domain.mjs";
import { positionLabel, positionName, POSITION_ORDER } from "../public/positions.js";

const rosters = ["premier-league", "ligue-1", "la-liga", "bundesliga", "serie-a"].flatMap((league) =>
  JSON.parse(readFileSync(new URL(`../data/${league}-rosters-2016-2027.json`, import.meta.url), "utf8")).cards);
const icons = JSON.parse(readFileSync(new URL("../data/icons-catalog.json", import.meta.url), "utf8")).cards;

test("position codes have a French label", () => {
  assert.equal(positionLabel("ST"), "BU");
  assert.equal(positionLabel("RB"), "DD");
  assert.equal(positionLabel("CDM"), "MDC");
  assert.equal(positionLabel("GK"), "GB");
  assert.equal(positionLabel("FW"), "ATT");
  assert.equal(positionName("CB"), "Défenseur central");
  for (const code of POSITION_ORDER) assert.ok(POSITIONS.has(code), code);
});

test("every card has a real position and one position per player", () => {
  const byPlayer = new Map();
  for (const card of [...rosters, ...icons]) {
    assert.ok(POSITIONS.has(card.position), `${card.id}: ${card.position}`);
    assert.ok(!["DF", "MF", "FW"].includes(card.position), card.id);
    const seen = byPlayer.get(card.playerId);
    if (seen) assert.equal(seen, card.position, card.playerId);
    byPlayer.set(card.playerId, card.position);
  }
});

test("positions map back to their line", () => {
  assert.equal(positionGroup("CB"), "DF");
  assert.equal(positionGroup("CDM"), "MF");
  assert.equal(positionGroup("RW"), "FW");
  assert.equal(positionGroup("GK"), "GK");
});
