import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppServer } from "../server.mjs";
import { FORMATIONS, emptyLineup, normalizeLineup } from "../lineup-domain.mjs";
import { autoLineup, formationSlots, placeCard, swapSlots, regroupLineup, removeCard, findCard } from "../public/team.js";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db?.close();
    if (app.directory) rmSync(app.directory, { recursive: true, force: true });
  }
});

async function startLocal() {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-lineup-"));
  const app = createAppServer({ dbPath: join(directory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...app, directory });
  return { ...app, baseUrl: `http://127.0.0.1:${app.server.address().port}` };
}

const put = (baseUrl, body) => fetch(`${baseUrl}/api/lineup`, {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
});

function own(db, cardIds) {
  const insert = db.prepare("INSERT INTO collection_cards (account_id, card_id) VALUES ('demo-club', ?)");
  for (const id of cardIds) insert.run(id);
}

function sampleCards(db, count) {
  return db.prepare("SELECT id, player_id AS playerId FROM cards GROUP BY player_id ORDER BY id LIMIT ?").all(count);
}

test("every formation has 11 slots and the server knows the same formations as the page", () => {
  const page = readFileSync(new URL("../public/team.js", import.meta.url), "utf8");
  for (const name of FORMATIONS) {
    assert.equal(formationSlots(name).length, 11, name);
    assert.ok(page.includes(`"${name}"`), `${name} missing from team.js`);
    assert.equal(formationSlots(name).filter((slot) => slot.group === "GK").length, 1, name);
  }
});

test("lineup payloads are validated for shape", () => {
  const ok = { ...emptyLineup() };
  assert.deepEqual(normalizeLineup(ok), ok);
  assert.throws(() => normalizeLineup({ ...ok, formation: "9-9-9" }), /Formation/);
  assert.throws(() => normalizeLineup({ ...ok, starters: ok.starters.slice(1) }), /11/);
  assert.throws(() => normalizeLineup({ ...ok, bench: [...ok.bench, null] }), /7/);
  assert.throws(() => normalizeLineup({ ...ok, starters: ["bad id!", ...ok.starters.slice(1)] }), /invalide/);
  const twice = [...ok.starters];
  twice[0] = "a-card"; twice[1] = "a-card";
  assert.throws(() => normalizeLineup({ ...ok, starters: twice }), /un seul emplacement/);
  assert.throws(() => normalizeLineup(null), /objet/);
});

test("the local team starts empty and keeps what was saved", async () => {
  const { baseUrl, db } = await startLocal();
  assert.deepEqual(await (await fetch(`${baseUrl}/api/lineup`)).json(), emptyLineup());
  const cards = sampleCards(db, 12);
  own(db, cards.map((card) => card.id));
  const lineup = emptyLineup();
  lineup.formation = "4-4-2";
  lineup.starters = cards.slice(0, 11).map((card) => card.id);
  lineup.bench[2] = cards[11].id;
  const saved = await put(baseUrl, lineup);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), lineup);
  assert.deepEqual(await (await fetch(`${baseUrl}/api/lineup`)).json(), lineup);
  // Saving again replaces the previous team.
  const second = { ...emptyLineup(), formation: "3-5-2" };
  assert.equal((await put(baseUrl, second)).status, 200);
  assert.deepEqual(await (await fetch(`${baseUrl}/api/lineup`)).json(), second);
});

test("the local team only accepts owned cards, once each, one card per player", async () => {
  const { baseUrl, db } = await startLocal();
  const [owned, stranger] = sampleCards(db, 2);
  own(db, [owned.id]);
  const unowned = emptyLineup();
  unowned.starters[0] = stranger.id;
  const refusedUnowned = await put(baseUrl, unowned);
  assert.equal(refusedUnowned.status, 409);
  assert.match((await refusedUnowned.json()).error, /possèdes/);

  const twoSeasons = db.prepare(`
    SELECT player_id AS playerId FROM cards GROUP BY player_id HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  const [first, second] = db.prepare("SELECT id FROM cards WHERE player_id = ? LIMIT 2").all(twoSeasons.playerId);
  own(db, [first.id, second.id]);
  const sameLineup = emptyLineup();
  sameLineup.starters[0] = first.id;
  sameLineup.bench[0] = second.id;
  const refusedPlayer = await put(baseUrl, sameLineup);
  assert.equal(refusedPlayer.status, 409);
  assert.match((await refusedPlayer.json()).error, /une fois/);

  const sameCard = emptyLineup();
  sameCard.starters[0] = owned.id;
  sameCard.starters[1] = owned.id;
  assert.equal((await put(baseUrl, sameCard)).status, 400);
  assert.equal((await put(baseUrl, { ...emptyLineup(), formation: "1-1-1" })).status, 400);
  // Nothing invalid was stored.
  assert.deepEqual(await (await fetch(`${baseUrl}/api/lineup`)).json(), emptyLineup());
});

test("placing a card swaps it with the slot's occupant", () => {
  let lineup = emptyLineup();
  lineup = placeCard(lineup, "starters", 0, "a");
  lineup = placeCard(lineup, "bench", 0, "b");
  const swapped = placeCard(lineup, "starters", 0, "b");
  assert.equal(swapped.starters[0], "b");
  assert.equal(swapped.bench[0], "a");
  assert.deepEqual(findCard(swapped, "a"), { zone: "bench", index: 0 });
  assert.equal(lineup.starters[0], "a", "the original lineup is not mutated");
  const replaced = placeCard(lineup, "starters", 0, "c");
  assert.equal(findCard(replaced, "a"), null);
  assert.equal(removeCard(replaced, "starters", 0).starters[0], null);
});

test("changing formation keeps each card in its line and never drops a card", () => {
  const start = emptyLineup();
  const slots = formationSlots(start.formation);
  start.starters = slots.map((slot, index) => `${slot.group}-${index}`);
  const next = regroupLineup(start, "5-3-2");
  const after = formationSlots("5-3-2");
  next.starters.forEach((id, index) => {
    if (id) assert.equal(id.split("-")[0], after[index].group);
  });
  const all = [...next.starters, ...next.bench].filter(Boolean);
  assert.equal(new Set(all).size, all.length);
  // 4-3-3 has 3 forwards and 5-3-2 only 2: the third one goes to the bench.
  assert.equal(all.length, 11);
  assert.equal(next.bench.filter(Boolean).length, 1);
  assert.equal(next.starters.filter(Boolean).length, 10);
  assert.equal(next.starters.filter((id, index) => id === null && after[index].group === "DF").length, 1);
});

// --- Supabase mode (mocked Data API) ---------------------------------------------------
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

async function startSupabase(handle) {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "someone@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body });
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    }
    if (url.endsWith("/auth/v1/user")) return json(user);
    const answer = handle(url, options);
    if (answer) return answer;
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key" },
    fetchImpl
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push(app);
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const headers = { Cookie: `matchlight_access=${access}`, "Content-Type": "application/json" };
  return { baseUrl, calls, headers };
}

const rpcCalls = (calls, name) => calls.filter((call) => call.url.endsWith(`/rest/v1/rpc/${name}`));

test("Supabase mode returns an empty team before one is saved, then the saved team", async () => {
  let stored = null;
  const { baseUrl, headers } = await startSupabase((url) => {
    if (url.endsWith("/rest/v1/rpc/matchlight_lineup")) return json(stored);
  });
  assert.deepEqual(await (await fetch(`${baseUrl}/api/lineup`, { headers })).json(), emptyLineup());
  stored = { ...emptyLineup(), formation: "3-4-3" };
  assert.deepEqual(await (await fetch(`${baseUrl}/api/lineup`, { headers })).json(), stored);
});

test("Supabase mode checks the shape, then lets the database enforce ownership", async () => {
  const lineup = emptyLineup();
  lineup.starters[0] = "some-card";
  const { baseUrl, calls, headers } = await startSupabase((url, options) => {
    if (url.endsWith("/rest/v1/rpc/matchlight_lineup")) return json({});
    if (url.endsWith("/rest/v1/rpc/matchlight_card_positions")) return json([]);
    if (url.endsWith("/rest/v1/rpc/matchlight_save_lineup")) {
      const body = JSON.parse(options.body);
      if (body.p_starters[0] === "foreign-card") {
        return json({ code: "P0001", message: "Tu ne possèdes pas toutes ces cartes." }, 400);
      }
      return json({ formation: body.p_formation, starters: body.p_starters, bench: body.p_bench });
    }
  });
  const bad = await fetch(`${baseUrl}/api/lineup`, { method: "PUT", headers, body: JSON.stringify({ ...lineup, formation: "0-0-0" }) });
  assert.equal(bad.status, 400);
  assert.equal(rpcCalls(calls, "matchlight_save_lineup").length, 0);

  const ok = await fetch(`${baseUrl}/api/lineup`, { method: "PUT", headers, body: JSON.stringify(lineup) });
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(rpcCalls(calls, "matchlight_save_lineup")[0].body), {
    p_formation: "4-3-3", p_starters: lineup.starters, p_bench: lineup.bench
  });

  const foreign = { ...lineup, starters: ["foreign-card", ...lineup.starters.slice(1)] };
  const refused = await fetch(`${baseUrl}/api/lineup`, { method: "PUT", headers, body: JSON.stringify(foreign) });
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /possèdes/);
});

test("autoLineup puts the best card of each position group in each slot, one card per player", () => {
  const card = (id, playerId, position, rating) => ({ id, playerId, name: id, position, rating });
  const cards = [
    card("gk1", "p-gk1", "GK", 80), card("gk2", "p-gk2", "GK", 70),
    card("df1", "p-df1", "DF", 90), card("df1b", "p-df1", "DF", 85), card("df2", "p-df2", "DF", 75), card("df3", "p-df3", "DF", 74),
    card("df4", "p-df4", "DF", 73), card("df5", "p-df5", "DF", 60),
    card("mf1", "p-mf1", "MF", 88), card("mf2", "p-mf2", "MF", 77), card("mf3", "p-mf3", "MF", 76),
    card("fw1", "p-fw1", "FW", 91), card("fw2", "p-fw2", "FW", 79), card("fw3", "p-fw3", "FW", 78), card("fw4", "p-fw4", "FW", 50)
  ];
  const lineup = autoLineup(cards, "4-3-3");
  const slots = formationSlots("4-3-3");
  assert.equal(lineup.starters.length, 11);
  assert.equal(lineup.starters[0], "gk1");
  const byId = new Map(cards.map((entry) => [entry.id, entry]));
  lineup.starters.forEach((id, index) => assert.equal({ GK: "GK", DF: "DF", MF: "MF", FW: "FW" }[byId.get(id).position], slots[index].group));
  assert.deepEqual(lineup.starters.slice(1, 5), ["df1", "df2", "df3", "df4"]);
  assert.equal(lineup.bench[0], "gk2");
  const all = [...lineup.starters, ...lineup.bench].filter(Boolean);
  assert.equal(new Set(all).size, all.length);
  assert.equal(new Set(all.map((id) => byId.get(id).playerId)).size, all.length);
  assert.equal(autoLineup([], "4-3-3").starters.every((id) => id === null), true);
});

test("4-2-4 is an available formation with four forwards", () => {
  assert.ok(FORMATIONS.includes("4-2-4"));
  const slots = formationSlots("4-2-4");
  assert.deepEqual(slots.map((slot) => slot.label), ["GB", "DG", "DC", "DC", "DD", "MC", "MC", "AG", "BU", "BU", "AD"]);
  assert.equal(slots.filter((slot) => slot.group === "FW").length, 4);
});

test("swapSlots échange deux cases, même vides, sans modifier l'original", () => {
  const base = { formation: "4-4-2", starters: ["a", "b", ...Array(9).fill(null)], bench: ["c", ...Array(6).fill(null)] };
  const swapped = swapSlots(base, { zone: "starters", index: 0 }, { zone: "bench", index: 0 });
  assert.equal(swapped.starters[0], "c");
  assert.equal(swapped.bench[0], "a");
  const toEmpty = swapSlots(base, { zone: "starters", index: 1 }, { zone: "starters", index: 5 });
  assert.equal(toEmpty.starters[1], null);
  assert.equal(toEmpty.starters[5], "b");
  assert.equal(base.starters[0], "a");
});

test("Supabase mode refuses un joueur placé à un poste qu'il ne joue pas, mais tolère les cases inchangées", async () => {
  const lineup = emptyLineup(); // 4-3-3 : la case 9 est le buteur (BU)
  lineup.starters[9] = "winger-card";
  let saved = {};
  const { baseUrl, calls, headers } = await startSupabase((url, options) => {
    if (url.endsWith("/rest/v1/rpc/matchlight_lineup")) return json(saved);
    if (url.endsWith("/rest/v1/rpc/matchlight_card_positions")) return json([{ id: "winger-card", player_id: "p-w", position: "RW" }]);
    if (url.endsWith("/rest/v1/rpc/matchlight_save_lineup")) return json({ ok: true });
  });
  const refused = await fetch(`${baseUrl}/api/lineup`, { method: "PUT", headers, body: JSON.stringify(lineup) });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /poste/);
  assert.equal(rpcCalls(calls, "matchlight_save_lineup").length, 0);
  saved = { formation: "4-3-3", starters: lineup.starters, bench: lineup.bench };
  const tolerated = await fetch(`${baseUrl}/api/lineup`, { method: "PUT", headers, body: JSON.stringify(lineup) });
  assert.equal(tolerated.status, 200);
});

test("roles held by a player who left the starting eleven are dropped", async () => {
  const { cleanRoles } = await import("../public/team.js");
  assert.deepEqual(cleanRoles({ captain: "a", freeKick: "b", penalty: "zz" }, ["a", "b", "c"]), { captain: "a", freeKick: "b" });
  assert.deepEqual(cleanRoles(undefined, ["a"]), {});
});
