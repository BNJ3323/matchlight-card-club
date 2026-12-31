import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAppServer } from "../server.mjs";

const running = [];

async function startTestServer() {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-test-"));
  const app = createAppServer({ dbPath: join(directory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const address = app.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  running.push({ ...app, directory });
  return { ...app, baseUrl, directory };
}

afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(app.directory, { recursive: true, force: true });
  }
});

test("the local app reports that Supabase authentication is disabled by default", async () => {
  const { baseUrl } = await startTestServer();
  const response = await fetch(`${baseUrl}/api/auth/config`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { enabled: false, championship: false, market: false, teams: false, friends: false, ranking: false, trades: false, bets: false, gallery: false, realBets: false, discord: false });
});

test("pack opening debits credits and persists the three pulls", async () => {
  const { baseUrl } = await startTestServer();
  const initial = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(initial.credits, 1200);
  assert.equal(initial.collectionCount, 0);

  const response = await fetch(`${baseUrl}/api/packs/open`, { method: "POST" });
  assert.equal(response.status, 201);
  const opened = await response.json();
  assert.equal(opened.cards.length, 3);
  assert.equal(opened.cards.every((card) =>
    /^(pl|l1|es|de|it)-/.test(card.id)
  ), true);
  assert.equal(opened.credits, 1100);

  const [state, collection] = await Promise.all([
    fetch(`${baseUrl}/api/state`).then((result) => result.json()),
    fetch(`${baseUrl}/api/collection`).then((result) => result.json())
  ]);
  assert.equal(state.collectionCount, 3);
  assert.equal(collection.cards.reduce((sum, card) => sum + card.ownedCount, 0), 3);
});

test("five free packs refill one per ten minutes and do not replace credit packs", async () => {
  const { baseUrl, db } = await startTestServer();
  db.prepare("INSERT INTO daily_pack_usage (account_id, day_key, packs_opened) VALUES (?, ?, ?)")
    .run("demo-club", "2000-01-01", 5);

  const initial = await fetch(`${baseUrl}/api/state`).then((response) => response.json());
  assert.equal(initial.dailyPacksLimit, 5);
  assert.equal(initial.dailyPacksRemaining, 5);

  const freeResponses = await Promise.all(Array.from({ length: 6 }, () => fetch(`${baseUrl}/api/packs/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "daily" })
  })));
  const successfulFreePacks = freeResponses.filter((response) => response.status === 201);
  const rejectedFreePack = freeResponses.find((response) => response.status === 409);
  assert.equal(successfulFreePacks.length, 5);
  assert.ok(rejectedFreePack);
  assert.match((await rejectedFreePack.json()).error, /Plus de pack gratuit/);

  const openedFreePacks = await Promise.all(successfulFreePacks.map((response) => response.json()));
  assert.equal(openedFreePacks.every((pack) => pack.source === "daily" && pack.cost === 0 && pack.credits === 1200), true);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM packs WHERE cost = 0").get().count, 5);

  const dailyState = await fetch(`${baseUrl}/api/state`).then((response) => response.json());
  assert.equal(dailyState.dailyPacksRemaining, 0);
  assert.equal(dailyState.credits, 1200);
  assert.equal(dailyState.collectionCount, 15);
  assert.ok(dailyState.nextFreePackInSeconds > 0 && dailyState.nextFreePackInSeconds <= 600);

  db.prepare("UPDATE free_pack_stock SET refilled_at = refilled_at - ? WHERE account_id = 'demo-club'").run(25 * 60_000);
  const refilled = await fetch(`${baseUrl}/api/state`).then((response) => response.json());
  assert.equal(refilled.dailyPacksRemaining, 2);
  db.prepare("UPDATE free_pack_stock SET stock = 0, refilled_at = ? WHERE account_id = 'demo-club'").run(Date.now());

  const paidResponse = await fetch(`${baseUrl}/api/packs/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "paid" })
  });
  assert.equal(paidResponse.status, 201);
  const paidPack = await paidResponse.json();
  assert.equal(paidPack.source, "paid");
  assert.equal(paidPack.cost, 100);
  assert.equal(paidPack.credits, 1100);

  const invalidSource = await fetch(`${baseUrl}/api/packs/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "bonus" })
  });
  assert.equal(invalidSource.status, 400);
});

test("Ligue 1 cards are seeded and can supply packs", async () => {
  const { baseUrl, db } = await startTestServer();
  const counts = db.prepare(`
    SELECT
      SUM(CASE WHEN id LIKE 'pl-%' THEN 1 ELSE 0 END) AS premierLeague,
      SUM(CASE WHEN id LIKE 'l1-%' THEN 1 ELSE 0 END) AS ligue1,
      SUM(CASE WHEN id LIKE 'es-%' THEN 1 ELSE 0 END) AS laLiga
    FROM cards
  `).get();
  assert.equal(counts.premierLeague, 6732);
  assert.equal(counts.ligue1, 6832);
  assert.equal(counts.laLiga, 6325);

  db.exec("DELETE FROM cards WHERE id LIKE 'pl-%' OR id LIKE 'es-%' OR id LIKE 'de-%' OR id LIKE 'it-%'");
  const response = await fetch(`${baseUrl}/api/packs/open`, { method: "POST" });
  assert.equal(response.status, 201);
  const opened = await response.json();
  assert.equal(opened.cards.length, 3);
  assert.equal(opened.cards.every((card) => card.id.startsWith("l1-")), true);
});

test("La Liga cards are seeded and can supply packs", async () => {
  const { baseUrl, db } = await startTestServer();
  const count = db.prepare("SELECT COUNT(*) AS count FROM cards WHERE id LIKE 'es-%' AND edition LIKE 'La Liga - 2026/%'").get().count;
  assert.ok(count > 0);

  db.exec("DELETE FROM cards WHERE id NOT LIKE 'es-%'");
  const response = await fetch(`${baseUrl}/api/packs/open`, { method: "POST" });
  assert.equal(response.status, 201);
  const opened = await response.json();
  assert.equal(opened.cards.length, 3);
  assert.equal(opened.cards.every((card) => card.id.startsWith("es-") && card.league === "La Liga"), true);
});

test("catalog import validates a batch and makes cards available to the pack loop", async () => {
  const { baseUrl } = await startTestServer();
  const validCard = {
    id: "demo-import-card",
    playerId: "demo-import-player",
    name: "Demo Import",
    nationality: "Test Coast",
    position: "CM",
    rating: 71,
    rarity: "RARE",
    clubId: "demo-import-club",
    club: "Demo Import Club",
    league: "Test Circuit",
    edition: "Imported",
    stats: { pace: 60, shooting: 60, passing: 70, dribbling: 65, defending: 55, physical: 62 }
  };
  const imported = await fetch(`${baseUrl}/api/catalog/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards: [validCard] })
  });
  assert.equal(imported.status, 201);
  assert.equal((await imported.json()).imported, 1);

  const invalid = await fetch(`${baseUrl}/api/catalog/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards: [{ ...validCard, id: "invalid-card", rating: 120 }] })
  });
  assert.equal(invalid.status, 400);
  const catalog = await (await fetch(`${baseUrl}/api/catalog`)).json();
  assert.equal(catalog.cards.some((card) => card.id === validCard.id), true);
  assert.equal(catalog.cards.some((card) => card.id === "invalid-card"), false);
});

test("goalkeeper imports and catalog cards use FIFA-style attribute names", async () => {
  const { baseUrl } = await startTestServer();
  const keeper = {
    id: "demo-import-goalkeeper",
    playerId: "demo-import-goalkeeper",
    name: "Demo Keeper",
    nationality: "Test Coast",
    position: "GK",
    rating: 74,
    rarity: "RARE",
    clubId: "demo-import-club",
    club: "Demo Import Club",
    league: "Test Circuit",
    edition: "Imported",
    stats: { diving: 80, handling: 78, kicking: 64, reflexes: 84, speed: 47, positioning: 79 }
  };
  const imported = await fetch(`${baseUrl}/api/catalog/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards: [keeper] })
  });
  assert.equal(imported.status, 201);

  const result = await (await fetch(`${baseUrl}/api/catalog?search=Demo%20Keeper`)).json();
  assert.deepEqual(result.cards[0].stats, keeper.stats);
});

test("roster rarity follows each card's rating and goalkeeper stats are semantic", async () => {
  const paths = [
    "../data/premier-league-rosters-2016-2027.json",
    "../data/ligue-1-rosters-2016-2027.json",
    "../data/la-liga-rosters-2016-2027.json",
    "../data/bundesliga-rosters-2016-2027.json",
    "../data/serie-a-rosters-2016-2027.json"
  ];
  const cards = paths.flatMap((path) =>
    JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")).cards
  );
  const rarityCounts = { COMMON: 0, RARE: 0, ELITE: 0 };
  for (const card of cards) {
    assert.equal(card.rarity, card.rating >= 86 ? "ELITE" : card.rating >= 76 ? "RARE" : "COMMON");
    rarityCounts[card.rarity] += 1;
    if (card.position === "GK") {
      assert.deepEqual(Object.keys(card.stats), ["diving", "handling", "kicking", "reflexes", "speed", "positioning"]);
    }
  }
  assert.ok(rarityCounts.COMMON > rarityCounts.RARE);
  assert.ok(rarityCounts.RARE > rarityCounts.ELITE);
  assert.ok(rarityCounts.ELITE > 0);

  const { baseUrl } = await startTestServer();
  const query = new URLSearchParams({ search: "Danijel Subašić" });
  const result = await (await fetch(`${baseUrl}/api/catalog?${query}`)).json();
  const keeper = result.cards.find((card) => card.position === "GK");
  assert.deepEqual(Object.keys(keeper.stats), ["diving", "handling", "kicking", "reflexes", "speed", "positioning"]);
});

test("all five attributed league catalogs expose source metadata and preserve row provenance", async () => {
  const { baseUrl } = await startTestServer();
  const sources = [
    { path: "../data/premier-league-rosters-2016-2027.json", count: 6732 },
    { path: "../data/ligue-1-rosters-2016-2027.json", count: 6832 },
    { path: "../data/la-liga-rosters-2016-2027.json", count: 6325 },
    { path: "../data/bundesliga-rosters-2016-2027.json", count: 6953 },
    { path: "../data/serie-a-rosters-2016-2027.json", count: 7343 }
  ];
  for (const { path, count } of sources) {
    const catalog = JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
    const response = await fetch(`${baseUrl}/api/catalog/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(catalog)
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).imported, count);
  }

  const result = await (await fetch(`${baseUrl}/api/catalog?search=2016%2F17`)).json();
  assert.deepEqual(result.sources.slice(0, 3).map((source) => source.release), [
    "data-1.30.0", "data-1.30.0", "data-1.30.0"
  ]);
  assert.deepEqual(result.sources.slice(3).map((source) => source.competition), ["GER-BL", "ITA-SA"]);
  assert.equal(result.sources[2].competition, "ESP-LL");
  assert.equal(result.cards.length > 0, true);
  assert.equal(typeof result.cards[0].sourceTitle, "string");
  assert.equal(Number.isInteger(result.cards[0].sourceRevision), true);
});

test("the import template is available to the catalogue screen", async () => {
  const { baseUrl } = await startTestServer();
  const response = await fetch(`${baseUrl}/demo-cards.json`);
  assert.equal(response.status, 200);
  const template = await response.json();
  assert.deepEqual(template, { cards: [] });
});

test("legacy fictional starter cards are removed without resetting real club state", async () => {
  const first = await startTestServer();
  const pack = await fetch(`${first.baseUrl}/api/packs/open`, { method: "POST" }).then((response) => response.json());
  const demoCard = {
    id: "lina-sol-spotlight",
    playerId: "lina-sol",
    name: "Lina Sol",
    nationality: "Costa Clara",
    position: "GK",
    rating: 79,
    rarity: "ELITE",
    clubId: "aurora-city",
    club: "Aurora City",
    league: "Northern Lights League",
    edition: "Spotlight",
    stats: { diving: 81, handling: 79, kicking: 64, reflexes: 85, speed: 52, positioning: 80 }
  };
  const imported = await fetch(`${first.baseUrl}/api/catalog/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards: [demoCard] })
  });
  assert.equal(imported.status, 201);
  first.db.prepare("INSERT INTO collection_cards (account_id, card_id, pack_id) VALUES ('demo-club', ?, ?)").run(demoCard.id, pack.packId);
  first.db.prepare("INSERT INTO pack_cards (pack_id, card_id, slot) VALUES (?, ?, 4)").run(pack.packId, demoCard.id);

  const trackedIndex = running.findIndex((app) => app.db === first.db);
  running.splice(trackedIndex, 1);
  await new Promise((resolve) => first.server.close(resolve));
  first.db.close();

  const app = createAppServer({ dbPath: join(first.directory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...app, directory: first.directory });
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const state = await fetch(`${baseUrl}/api/state`).then((response) => response.json());
  assert.equal(state.credits, 1100);
  assert.equal(state.collectionCount, 3);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM cards WHERE player_id = 'lina-sol'").get().count, 0);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM pack_cards WHERE card_id = 'lina-sol-spotlight'").get().count, 0);
});

test("a legacy SQLite database retains wallet and collection while roster columns migrate", async () => {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-legacy-"));
  const dbPath = join(directory, "legacy.sqlite");
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE players (id TEXT PRIMARY KEY, name TEXT NOT NULL, nationality TEXT NOT NULL);
    CREATE TABLE clubs (id TEXT PRIMARY KEY, name TEXT NOT NULL, league TEXT NOT NULL);
    CREATE TABLE cards (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id),
      club_id TEXT NOT NULL REFERENCES clubs(id),
      edition TEXT NOT NULL,
      position TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 40 AND 99),
      rarity TEXT NOT NULL CHECK (rarity IN ('COMMON', 'RARE', 'ELITE')),
      pace INTEGER NOT NULL CHECK (pace BETWEEN 0 AND 99),
      shooting INTEGER NOT NULL CHECK (shooting BETWEEN 0 AND 99),
      passing INTEGER NOT NULL CHECK (passing BETWEEN 0 AND 99),
      dribbling INTEGER NOT NULL CHECK (dribbling BETWEEN 0 AND 99),
      defending INTEGER NOT NULL CHECK (defending BETWEEN 0 AND 99),
      physical INTEGER NOT NULL CHECK (physical BETWEEN 0 AND 99),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE wallets (account_id TEXT PRIMARY KEY REFERENCES accounts(id), credits INTEGER NOT NULL CHECK (credits >= 0));
    CREATE TABLE packs (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), cost INTEGER NOT NULL, opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE pack_cards (pack_id TEXT NOT NULL REFERENCES packs(id), card_id TEXT NOT NULL REFERENCES cards(id), slot INTEGER NOT NULL, PRIMARY KEY (pack_id, slot));
    CREATE TABLE collection_cards (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL REFERENCES accounts(id), card_id TEXT NOT NULL REFERENCES cards(id), pack_id TEXT REFERENCES packs(id), acquired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO players VALUES ('legacy-player', 'Legacy Player', 'Test');
    INSERT INTO clubs VALUES ('legacy-club', 'Legacy Club', 'Test League');
    INSERT INTO cards (id, player_id, club_id, edition, position, rating, rarity, pace, shooting, passing, dribbling, defending, physical)
      VALUES ('legacy-card', 'legacy-player', 'legacy-club', 'Legacy', 'CM', 70, 'COMMON', 60, 60, 60, 60, 60, 60);
    INSERT INTO accounts VALUES ('demo-club', 'Demo Club');
    INSERT INTO wallets VALUES ('demo-club', 500);
    INSERT INTO collection_cards (account_id, card_id) VALUES ('demo-club', 'legacy-card');
  `);
  legacyDb.close();

  const app = createAppServer({ dbPath });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...app, directory });
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const [state, collection] = await Promise.all([
    fetch(`${baseUrl}/api/state`).then((response) => response.json()),
    fetch(`${baseUrl}/api/collection`).then((response) => response.json())
  ]);
  assert.equal(state.credits, 500);
  assert.equal(state.collectionCount, 1);
  assert.equal(collection.cards.some((card) => card.id === "legacy-card"), true);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM cards WHERE source_title IS NOT NULL").get().count, 34185);
  // A database built before the Icônes extension accepts the new rarity once reopened.
  assert.ok(app.db.prepare("SELECT COUNT(*) AS count FROM cards WHERE rarity = 'ICONIC'").get().count >= 120);
});

test("roster profile upgrades refresh card data without resetting the wallet or collection", async () => {
  const first = await startTestServer();
  await fetch(`${first.baseUrl}/api/packs/open`, { method: "POST" });
  const keeper = first.db.prepare("SELECT id FROM cards WHERE id LIKE 'l1-%' AND position = 'GK' LIMIT 1").get();
  first.db.prepare("UPDATE cards SET rarity = 'COMMON', pace = 30 WHERE id = ?").run(keeper.id);
  first.db.prepare("DELETE FROM roster_catalog_versions WHERE prefix = 'l1'").run();

  const trackedIndex = running.findIndex((app) => app.db === first.db);
  running.splice(trackedIndex, 1);
  await new Promise((resolve) => first.server.close(resolve));
  first.db.close();

  const app = createAppServer({ dbPath: join(first.directory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...app, directory: first.directory });
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const [state, collection] = await Promise.all([
    fetch(`${baseUrl}/api/state`).then((response) => response.json()),
    fetch(`${baseUrl}/api/collection`).then((response) => response.json())
  ]);
  const sourceCard = JSON.parse(readFileSync(new URL("../data/ligue-1-rosters-2016-2027.json", import.meta.url), "utf8"))
    .cards.find((card) => card.id === keeper.id);
  const refreshed = app.db.prepare("SELECT rarity, pace FROM cards WHERE id = ?").get(keeper.id);
  assert.equal(state.credits, 1100);
  assert.equal(state.collectionCount, 3);
  assert.equal(collection.cards.reduce((sum, card) => sum + card.ownedCount, 0), 3);
  assert.equal(refreshed.rarity, sourceCard.rarity);
  assert.equal(refreshed.pace, sourceCard.stats.speed);
});

test("wallet and collection survive reopening the SQLite database", async () => {
  const first = await startTestServer();
  await fetch(`${first.baseUrl}/api/packs/open`, { method: "POST" });

  const trackedIndex = running.findIndex((app) => app.db === first.db);
  running.splice(trackedIndex, 1);
  await new Promise((resolve) => first.server.close(resolve));
  first.db.close();

  const reopened = createAppServer({ dbPath: join(first.directory, "test.sqlite") });
  await new Promise((resolve) => reopened.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...reopened, directory: first.directory });
  const baseUrl = `http://127.0.0.1:${reopened.server.address().port}`;
  const [state, collection] = await Promise.all([
    fetch(`${baseUrl}/api/state`).then((response) => response.json()),
    fetch(`${baseUrl}/api/collection`).then((response) => response.json())
  ]);
  assert.equal(state.credits, 1100);
  assert.equal(state.collectionCount, 3);
  assert.equal(collection.cards.reduce((sum, card) => sum + card.ownedCount, 0), 3);
});

test("after ten packs a human check is required before the next one", async () => {
  const { baseUrl, db } = await startTestServer();
  const open = () => fetch(`${baseUrl}/api/packs/open`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "daily" }) });
  const post = (answer) => fetch(`${baseUrl}/api/human-check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer }) }).then((response) => response.json());

  assert.equal((await fetch(`${baseUrl}/api/state`).then((response) => response.json())).packsUntilHumanCheck, 10);
  assert.equal((await open()).status, 201);
  assert.equal((await fetch(`${baseUrl}/api/state`).then((response) => response.json())).packsUntilHumanCheck, 9);

  db.prepare("UPDATE human_checks SET packs_since_check = 10 WHERE account_id = 'demo-club'").run();
  assert.equal((await fetch(`${baseUrl}/api/state`).then((response) => response.json())).humanCheckRequired, true);
  const blocked = await open();
  assert.equal(blocked.status, 409);
  assert.match((await blocked.json()).error, /HUMAN_CHECK_REQUIRED/);

  const challenge = await fetch(`${baseUrl}/api/human-check`).then((response) => response.json());
  assert.match(challenge.question, /^Combien font \d \+ \d \?$/);
  const { a, b } = db.prepare("SELECT a, b FROM human_checks WHERE account_id = 'demo-club'").get();
  const wrong = await post(a + b + 1);
  assert.equal(wrong.ok, false);
  assert.ok(wrong.question);
  assert.equal((await open()).status, 409);

  const row = db.prepare("SELECT a, b FROM human_checks WHERE account_id = 'demo-club'").get();
  assert.deepEqual(await post(row.a + row.b), { ok: true });
  assert.equal((await open()).status, 201);
  assert.equal((await fetch(`${baseUrl}/api/state`).then((response) => response.json())).humanCheckRequired, false);

  // Real clicks seen by the page pass the check silently; a bot without any gets the question.
  const sendSignals = (signals) => fetch(`${baseUrl}/api/human-check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signals }) }).then((response) => response.json());
  db.prepare("UPDATE human_checks SET packs_since_check = 10 WHERE account_id = 'demo-club'").run();
  const bot = await sendSignals({ trusted: 0, moves: 0, ageMs: 60000, webdriver: false });
  assert.equal(bot.ok, false);
  assert.ok(bot.question);
  assert.equal((await sendSignals({ trusted: 40, moves: 30, ageMs: 60000, webdriver: true })).ok, false);
  assert.deepEqual(await sendSignals({ trusted: 40, moves: 30, ageMs: 60000, webdriver: false }), { ok: true, silent: true });
  assert.equal((await open()).status, 201);
});

const QUICK_BY_RATING = { 95: 3000, 94: 2000, 93: 1000, 92: 900, 91: 800, 90: 700, 89: 650, 88: 600, 87: 550, 86: 500 };

test("quick sale pays a fixed price by rarity, keeps the card of the team and prices Projecteur and Icons by rating", async () => {
  const { baseUrl, db } = await startTestServer();
  const sell = (cardId, count) => fetch(`${baseUrl}/api/cards/quick-sell`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cardId, count }) });
  const credits = () => db.prepare("SELECT credits FROM wallets WHERE account_id = 'demo-club'").get().credits;
  const give = (rarity, copies) => {
    const card = db.prepare("SELECT id FROM cards WHERE rarity = ? LIMIT 1").get(rarity);
    for (let i = 0; i < copies; i += 1) db.prepare("INSERT INTO collection_cards (account_id, card_id) VALUES ('demo-club', ?)").run(card.id);
    return card.id;
  };
  const before = credits();
  const common = give("COMMON", 3);
  const rare = give("RARE", 1);
  const eliteRow = db.prepare("SELECT id, rating FROM cards WHERE rarity = 'ELITE' ORDER BY rating LIMIT 1").get();
  db.prepare("INSERT INTO collection_cards (account_id, card_id) VALUES ('demo-club', ?)").run(eliteRow.id);
  const elite = eliteRow.id;
  assert.equal(await (await sell(common, 2)).json().then((r) => r.earned), 50);
  assert.equal((await (await sell(rare, 1)).json()).earned, 150);
  assert.equal((await (await sell(elite, 1)).json()).earned, QUICK_BY_RATING[eliteRow.rating]);
  assert.equal(credits(), before + 50 + 150 + QUICK_BY_RATING[eliteRow.rating]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM collection_cards WHERE card_id = ?").get(common).n, 1);

  // Nothing left to sell, an unknown card and a bad count are refused.
  assert.equal((await sell(rare, 1)).status, 409);
  assert.equal((await sell("nope", 1)).status, 409);
  assert.equal((await sell(common, 0)).status, 400);

  // The last copy of a card that is in the team stays.
  const lineup = await fetch(`${baseUrl}/api/lineup`).then((r) => r.json());
  db.prepare("INSERT OR REPLACE INTO lineups (account_id, formation, starters, bench, updated_at) VALUES ('demo-club', ?, ?, ?, CURRENT_TIMESTAMP)")
    .run(lineup.formation, JSON.stringify([common, ...lineup.starters.slice(1)]), JSON.stringify(lineup.bench));
  assert.equal((await sell(common, 1)).status, 409);

  const icon = db.prepare("SELECT id FROM cards WHERE rarity = 'ICONIC' LIMIT 1").get();
  if (icon) {
    db.prepare("INSERT INTO collection_cards (account_id, card_id) VALUES ('demo-club', ?)").run(icon.id);
    const iconRow = db.prepare("SELECT rating FROM cards WHERE id = ?").get(icon.id);
    assert.equal((await (await sell(icon.id, 1)).json()).earned, QUICK_BY_RATING[iconRow.rating]);
  }
  // Galerie cards are still never bought back.
  const gallery = db.prepare("SELECT id FROM cards WHERE rarity = 'GALLERY' LIMIT 1").get();
  if (gallery) {
    db.prepare("INSERT INTO collection_cards (account_id, card_id) VALUES ('demo-club', ?)").run(gallery.id);
    assert.equal((await sell(gallery.id, 1)).status, 409);
  }
});

test("quick sale prices follow the rating grid for Projecteur and Iconique", async () => {
  const { quickSellPrice } = await import("../public/quick-sell.js");
  const grid = { 95: 3000, 94: 2000, 93: 1000, 92: 900, 91: 800, 90: 700, 89: 650, 88: 600, 87: 550, 86: 500 };
  for (const [rating, price] of Object.entries(grid)) {
    assert.equal(quickSellPrice("ELITE", Number(rating)), price);
    assert.equal(quickSellPrice("ICONIC", Number(rating)), price);
  }
  assert.equal(quickSellPrice("RARE", 80), 150);
  assert.equal(quickSellPrice("COMMON", 60), 25);
  assert.equal(quickSellPrice("GALLERY", 86), 0);
});
