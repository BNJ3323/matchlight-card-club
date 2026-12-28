import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppServer, pullPackCards } from "../server.mjs";
import { PACK_TYPES, findPackType, ULTIMATE_ODDS, pickUltimateBracket } from "../public/pack-types.js";

const running = [];
let currentDb = null;

async function startTestServer() {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-packs-"));
  const app = createAppServer({ dbPath: join(directory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  currentDb = app.db;
  running.push({ ...app, directory });
  return { ...app, baseUrl };
}

afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(app.directory, { recursive: true, force: true });
  }
});

// These tests open dozens of packs in a row: reset the human-check counter so it does not get in the way.
const open = (baseUrl, body) => {
  currentDb.prepare("UPDATE human_checks SET packs_since_check = 0").run();
  return openRaw(baseUrl, body);
};
const openRaw = (baseUrl, body) => fetch(`${baseUrl}/api/packs/open`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

const LEAGUE_BY_PACK = { laliga: "La Liga", "premier-league": "Premier League", "ligue-1": "Ligue 1", bundesliga: "Bundesliga", "serie-a": "Serie A" };

test("each league pack holds three different players from that league only", async () => {
  const { baseUrl, db } = await startTestServer();
  db.prepare("UPDATE wallets SET credits = 100000").run();
  for (const [packId, league] of Object.entries(LEAGUE_BY_PACK)) {
    for (let round = 0; round < 8; round += 1) {
      const response = await open(baseUrl, { source: "paid", pack: packId });
      assert.equal(response.status, 201);
      const pack = await response.json();
      assert.equal(pack.pack, packId);
      assert.equal(pack.cost, 450);
      assert.equal(pack.cards.length, 3);
      assert.ok(pack.cards.every((card) => card.league === league), `${packId} must only hold ${league}`);
      assert.equal(new Set(pack.cards.map((card) => card.playerId)).size, 3);
    }
  }
});

test("the Ultimate pack holds ten different players, its best card rated 76 or more", async () => {
  const { baseUrl, db } = await startTestServer();
  db.prepare("UPDATE wallets SET credits = 100000").run();
  const leagues = new Set();
  for (let round = 0; round < 15; round += 1) {
    const response = await open(baseUrl, { source: "paid", pack: "ultimate" });
    assert.equal(response.status, 201);
    const pack = await response.json();
    assert.equal(pack.cost, 1000);
    assert.equal(pack.cards.length, 10);
    assert.equal(new Set(pack.cards.map((card) => card.playerId)).size, 10);
    const best = Math.max(...pack.cards.map((card) => card.rating));
    assert.ok(best >= 76);
    assert.ok(ULTIMATE_ODDS.some((bracket) => best >= bracket.min && best <= bracket.max), `best card ${best} sits in a bracket`);
    pack.cards.forEach((card) => leagues.add(card.league));
  }
  assert.equal(leagues.size, 5, "an Ultimate pack draws from every championship");
});

test("the Ultimate odds are 15 % for 85+, 25 % for 80-84 and 60 % for 76-79", () => {
  assert.equal(ULTIMATE_ODDS.reduce((sum, bracket) => sum + bracket.chance, 0), 100);
  const count = new Map();
  for (let roll = 0; roll < 100; roll += 0.5) {
    const bracket = pickUltimateBracket(roll);
    count.set(bracket.min, (count.get(bracket.min) || 0) + 0.5);
  }
  assert.deepEqual([count.get(85), count.get(80), count.get(76)], [15, 25, 60]);
});

test("the Icône pack costs 10 000 credits and gives one Iconique legend, other packs never do", async () => {
  const { baseUrl, db } = await startTestServer();
  db.prepare("UPDATE wallets SET credits = 500000").run();
  assert.equal(findPackType("icon").cost, 10000);
  assert.equal(findPackType("icon").size, 1);
  for (let round = 0; round < 6; round += 1) {
    const response = await open(baseUrl, { source: "paid", pack: "icon" });
    assert.equal(response.status, 201);
    const pack = await response.json();
    assert.equal(pack.cost, 10000);
    assert.equal(pack.cards.length, 1);
    assert.equal(pack.cards[0].rarity, "ICONIC");
    assert.equal(pack.cards[0].club, "Icône");
    assert.ok(pack.cards[0].id.startsWith("ic-"));
  }
  for (const id of ["standard", "laliga", "premier-league", "ligue-1", "bundesliga", "serie-a", "ultimate"]) {
    for (let round = 0; round < 6; round += 1) {
      const pack = await (await open(baseUrl, { source: "paid", pack: id })).json();
      assert.ok(pack.cards.every((card) => card.rarity !== "ICONIC"), `${id} never holds an Icône`);
    }
  }
  assert.equal((await open(baseUrl, { source: "daily", pack: "icon" })).status, 400);
});

test("the Icônes extension holds every legend once, as Iconique cards of the club Icône", () => {
  const { cards } = JSON.parse(readFileSync(new URL("../data/icons-catalog.json", import.meta.url), "utf8"));
  assert.ok(cards.length >= 120);
  assert.equal(new Set(cards.map((card) => card.playerId)).size, cards.length);
  assert.ok(cards.every((card) => card.rarity === "ICONIC" && card.club === "Icône" && card.id.startsWith("ic-")));
  for (const name of ["Pelé", "Diego Maradona", "Zinedine Zidane", "Lev Yashin"]) assert.ok(cards.some((card) => card.name === name), name);
});

test("a pack is debited at its own price, recorded, and refused when credits fall short", async () => {
  const { baseUrl, db } = await startTestServer();
  const first = await (await open(baseUrl, { source: "paid", pack: "ultimate" })).json();
  assert.equal(first.credits, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM collection_cards").get().n, 10);
  assert.equal(db.prepare("SELECT pack_type FROM packs WHERE id = ?").get(first.packId).pack_type, "ultimate");

  const refused = await open(baseUrl, { source: "paid", pack: "laliga" });
  assert.equal(refused.status, 409);
  const state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(state.credits, 200);
  assert.equal(state.collectionCount, 10);
});

test("only the standard pack is free, and unknown packs are rejected", async () => {
  const { baseUrl } = await startTestServer();
  assert.equal((await open(baseUrl, { source: "daily", pack: "ultimate" })).status, 400);
  assert.equal((await open(baseUrl, { source: "paid", pack: "galactique" })).status, 400);
  const daily = await open(baseUrl, { source: "daily", pack: "standard" });
  assert.equal(daily.status, 201);
  assert.equal((await daily.json()).cards.length, 3);
});

test("the SQL function charges and sizes packs exactly like the shared catalogue", () => {
  const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  const fn = sql.slice(sql.indexOf("FUNCTION public.matchlight_open_pack("), sql.indexOf("FUNCTION public.matchlight_import_catalog("));
  assert.match(fn, /WHEN 'standard' THEN 100/);
  assert.match(fn, /WHEN 'ultimate' THEN 1000/);
  assert.match(fn, /ELSE 450/);
  assert.match(fn, /WHEN 'ultimate' THEN 10 WHEN 'icon' THEN 1 ELSE 3/);
  assert.match(fn, /WHEN 'icon' THEN 10000/);
  assert.match(fn, /WHEN 'icon' THEN ARRAY\['ic-%'\]/);
  let threshold = 0;
  const lines = ULTIMATE_ODDS.slice(0, -1).map((bracket) => {
    threshold += bracket.chance;
    return `v_roll < ${threshold} THEN v_min_rating := ${bracket.min}; v_max_rating := ${bracket.max};`;
  });
  for (const line of lines) assert.ok(fn.replace(/\s+/g, " ").includes(line), `SQL odds: ${line}`);
  const last = ULTIMATE_ODDS.at(-1);
  assert.ok(fn.includes(`v_min_rating := ${last.min}; v_max_rating := ${last.max};`));
  for (const pack of PACK_TYPES) assert.ok(fn.includes(`'${pack.id}'`), `${pack.id} is known to the SQL function`);
  assert.equal(findPackType("standard").cost, 100);
  assert.equal(findPackType("laliga").cost, 450);
  assert.equal(findPackType("ultimate").cost, 1000);
});

test("an Icon can slip into any other pack, in place of its last card, and nothing else changes", async () => {
  const { db } = await startTestServer();
  const iconCount = db.prepare("SELECT COUNT(*) AS n FROM cards WHERE id LIKE 'ic-%'").get().n;
  assert.ok(iconCount > 0);
  for (const pack of PACK_TYPES) {
    const normal = pullPackCards(db, pack, () => 0.5);
    assert.equal(normal.length, pack.size);
    assert.equal(normal.filter((card) => card.id.startsWith("ic-")).length, pack.id === "icon" ? pack.size : 0, `${pack.id} without luck`);
    const lucky = pullPackCards(db, pack, () => 0);
    assert.equal(lucky.length, pack.size, `${pack.id} keeps its size`);
    if (pack.id === "icon") continue;
    assert.equal(lucky.filter((card) => card.id.startsWith("ic-")).length, 1, `${pack.id} gets one Icon`);
    assert.ok(lucky.at(-1).id.startsWith("ic-"), `${pack.id}: it replaces the last card`);
  }
});
