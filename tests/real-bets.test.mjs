import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";
import {
  MAX_STAKE, buildMatchRows, createRealMatchSync, fetchRealMatches, matchOdds, matchProbabilities, validateBet
} from "../real-bets.mjs";

const table = [
  { team: { id: 1 }, playedGames: 10, goalsFor: 30, goalsAgainst: 8 },
  { team: { id: 2 }, playedGames: 10, goalsFor: 8, goalsAgainst: 30 },
  { team: { id: 3 }, playedGames: 10, goalsFor: 15, goalsAgainst: 15 },
  { team: { id: 4 }, playedGames: 10, goalsFor: 15, goalsAgainst: 15 }
];

test("probabilities add up to one and the strong home side is the favourite", () => {
  const p = matchProbabilities(table, 1, 2);
  assert.ok(Math.abs(p.home + p.draw + p.away - 1) < 1e-9);
  assert.ok(p.home > 0.7 && p.away < 0.1);
  const even = matchProbabilities(table, 3, 4);
  assert.ok(even.home > even.away, "home advantage");
});

test("odds keep a margin, stay in range and favour the underdog's price", () => {
  const strong = matchOdds(table, 1, 2);
  assert.ok(strong.home < strong.draw && strong.draw <= strong.away);
  assert.equal(strong.home, 1.1, "a near-certain win is capped at the minimum odds");
  for (const value of Object.values(strong)) assert.ok(value >= 1.1 && value <= 15);
  const p = matchProbabilities(table, 3, 4);
  const even = matchOdds(table, 3, 4);
  assert.ok(1 / even.home + 1 / even.draw + 1 / even.away > 1.04, "the margin is built in");
  assert.ok(p.home > 0);
  // unknown teams (no standings yet) get a balanced price instead of an error
  const unknown = matchOdds([], 7, 8);
  assert.ok(unknown.home > 1.5 && unknown.away > 1.5);
});

test("match rows read names, kick-off, score and odds from the API payload", () => {
  const rows = buildMatchRows({ code: "FL1", name: "Ligue 1" }, {
    matches: [
      { id: 10, utcDate: "2026-12-20T20:00:00Z", status: "TIMED", homeTeam: { id: 1, shortName: "PSG", name: "Paris Saint-Germain FC" }, awayTeam: { id: 2, name: "Brest" }, score: { fullTime: { home: null, away: null } } },
      { id: 11, utcDate: "2026-12-14T20:00:00Z", status: "FINISHED", homeTeam: { id: 3, name: "Lens" }, awayTeam: { id: 4, name: "Nice" }, score: { fullTime: { home: 2, away: 1 } } },
      { id: 12, status: "TIMED" }
    ]
  }, { standings: [{ type: "TOTAL", table }] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].home, "PSG");
  assert.equal(rows[0].away, "Brest");
  assert.equal(rows[0].homeGoals, null);
  assert.equal(rows[1].homeGoals, 2);
  assert.equal(rows[0].competition, "FL1");
  assert.ok(rows[0].oddsHome < rows[0].oddsAway);
});

function fakeApi({ failOn } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, token: options.headers["X-Auth-Token"] });
    if (failOn && url.includes(failOn)) return new Response("{}", { status: 429 });
    const code = url.match(/competitions\/(\w+)\//)[1];
    if (url.includes("/standings")) return Response.json({ standings: [{ type: "TOTAL", table }] });
    return Response.json({ matches: [{ id: { FL1: 1, PD: 2, PL: 3, BL1: 4, SA: 5 }[code], utcDate: "2026-12-20T20:00:00Z", status: "TIMED", homeTeam: { id: 1, name: "H" }, awayTeam: { id: 2, name: "A" }, score: {} }] });
  };
  return { calls, fetchImpl };
}

test("the sync reads the five leagues with the token and one broken league does not stop the others", async () => {
  const ok = fakeApi();
  const rows = await fetchRealMatches({ token: "t0ken", fetchImpl: ok.fetchImpl, now: Date.parse("2026-12-17T12:00:00Z") });
  assert.deepEqual(rows.map((r) => r.competition), ["FL1", "PD", "PL", "BL1", "SA"]);
  assert.equal(ok.calls.length, 10);
  assert.ok(ok.calls.every((call) => call.token === "t0ken"));
  assert.ok(ok.calls[0].url.includes("dateFrom=2026-12-15&dateTo=2026-12-25"));

  const errors = [];
  const partial = fakeApi({ failOn: "/PD/" });
  const some = await fetchRealMatches({ token: "x", fetchImpl: partial.fetchImpl, onError: (e) => errors.push(e.message) });
  assert.deepEqual(some.map((r) => r.competition), ["FL1", "PL", "BL1", "SA"]);
  assert.equal(errors.length, 1);
});

test("the sync runs at most once per interval and shares a running sync", async () => {
  let clock = 1_000_000;
  const stored = [];
  const api = fakeApi();
  const sync = createRealMatchSync({ token: "x", fetchImpl: api.fetchImpl, store: async (rows) => stored.push(rows.length), now: () => clock, log: () => {} });
  await Promise.all([sync.ensureFresh(), sync.ensureFresh()]);
  assert.equal(stored.length, 1);
  clock += 5 * 60_000;
  await sync.ensureFresh();
  assert.equal(stored.length, 1, "still fresh");
  clock += 6 * 60_000;
  await sync.ensureFresh();
  assert.equal(stored.length, 2);
  assert.equal(createRealMatchSync({ token: "", store: async () => {} }).enabled, false);
});

test("a bet needs a match, a result and a stake between 1 and the maximum", () => {
  assert.deepEqual(validateBet({ matchId: 5, pick: "H", stake: 100 }), { matchId: 5, pick: "H", stake: 100 });
  assert.equal(MAX_STAKE, 1000);
  for (const bad of [{}, { matchId: 5, pick: "X", stake: 10 }, { matchId: 5, pick: "H", stake: 0 }, { matchId: 5, pick: "H", stake: 1001 }, { matchId: 5, pick: "H", stake: 1.5 }, { matchId: -1, pick: "H", stake: 10 }]) {
    assert.throws(() => validateBet(bad), (error) => error.status === 400);
  }
});

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function start({ token = "t0ken" } = {}) {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const football = fakeApi();
  const fetchImpl = async (url, options = {}) => {
    if (url.startsWith("https://api.football-data.org")) return football.fetchImpl(url, options);
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null, headers: options.headers });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.includes("/rpc/matchlight_real_sync")) return json({ matches: 3, settled: 0 });
    if (url.includes("/rpc/matchlight_bets_list")) return json({ credits: 500, maxStake: 1000, matches: [], bets: [] });
    if (url.includes("/rpc/matchlight_league_substitute")) return json({ minute: 41, out: "A", in: "B" });
    if (url.includes("/rpc/matchlight_league_bets_list")) return json({ credits: 500, maxStake: 1000, matches: [], bets: [] });
    if (url.includes("/rpc/matchlight_league_bet_cancel") || url.includes("/rpc/matchlight_bet_cancel")) return json({ credits: 600, refunded: 100 });
    if (url.includes("/rpc/matchlight_league_bet_place")) return json({ id: 2, odds: 3.2, stake: 50, credits: 450 });
    if (url.includes("/rpc/matchlight_bet_place")) return json({ id: 1, odds: 2.1, stake: 100, credits: 400 });
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key", FOOTBALL_DATA_TOKEN: token },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" }) });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const headers = { Cookie: `matchlight_access=${access}`, "Content-Type": "application/json" };
  const send = (path, method, body) => fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { baseUrl, calls, send, football };
}

test("real-match bets are offered only when the football token is set", async () => {
  const config = await (await fetch(`${(await start()).baseUrl}/api/auth/config`)).json();
  assert.equal(config.bets, true);
  assert.equal(config.realBets, true);
  const off = await start({ token: "" });
  const offConfig = await (await fetch(`${off.baseUrl}/api/auth/config`)).json();
  assert.equal(offConfig.bets, true, "league bets need no outside data");
  assert.equal(offConfig.realBets, false);
  assert.equal((await off.send("/api/bets", "GET")).status, 404);
});

test("league bets are listed and placed through the database, with the odds the player saw", async () => {
  const { send, calls } = await start({ token: "" });
  assert.equal((await send("/api/league-bets", "GET")).status, 200);
  const placed = await send("/api/league-bets", "POST", { matchId: 7, pick: "A", stake: 50, odds: 3.2 });
  assert.equal(placed.status, 201);
  const call = calls.find((c) => c.url.includes("/rpc/matchlight_league_bet_place"));
  assert.deepEqual(call.body, { p_match: 7, p_pick: "A", p_stake: 50, p_expected: 3.2 });
  assert.equal((await send("/api/league-bets", "POST", { matchId: 7, pick: "X", stake: 50 })).status, 400);
});

test("listing bets refreshes the matches first, with the service role, then reads the player's view", async () => {
  const { send, calls, football } = await start();
  assert.equal((await send("/api/bets", "GET")).status, 200);
  assert.equal(football.calls.length, 10);
  const sync = calls.find((call) => call.url.includes("/rpc/matchlight_real_sync"));
  assert.equal(sync.body.p_matches.length, 5);
  assert.ok(calls.some((call) => call.url.includes("/rpc/matchlight_bets_list")));
  await send("/api/bets", "GET");
  assert.equal(football.calls.length, 10, "second visit uses the stored matches");
});

test("placing a bet sends only the match, the result and the stake to the database", async () => {
  const { send, calls } = await start();
  const res = await send("/api/bets", "POST", { matchId: 77, pick: "D", stake: 100, odds: 99 });
  assert.equal(res.status, 201);
  const call = calls.find((c) => c.url.includes("/rpc/matchlight_bet_place"));
  assert.deepEqual(call.body, { p_match: 77, p_pick: "D", p_stake: 100 });
  assert.equal((await send("/api/bets", "POST", { matchId: 77, pick: "D", stake: 5000 })).status, 400);
});

test("a live change goes to the database with the ids of the two players", async () => {
  const { send, calls } = await start({ token: "" });
  assert.equal((await send("/api/league/substitute", "POST", { matchId: 5, out: "card-a", in: "card-b" })).status, 200);
  const call = calls.find((c) => c.url.includes("/rpc/matchlight_league_substitute"));
  assert.deepEqual(call.body, { p_match: 5, p_out: "card-a", p_in: "card-b" });
  assert.equal((await send("/api/league/substitute", "POST", { matchId: 5, out: "card-a" })).status, 400);
});

test("a bet can be cancelled from the Paris tab, and the list says how long the player still can", async () => {
  const { send, calls } = await start();
  assert.equal((await send("/api/bets/cancel", "POST", { id: 12 })).status, 200);
  assert.deepEqual(calls.find((c) => c.url.includes("/rpc/matchlight_bet_cancel")).body, { p_bet: 12 });
  assert.equal((await send("/api/league-bets/cancel", "POST", { id: 3 })).status, 200);
  assert.deepEqual(calls.find((c) => c.url.includes("/rpc/matchlight_league_bet_cancel")).body, { p_bet: 3 });
  assert.equal((await send("/api/bets/cancel", "POST", { id: "x" })).status, 400);
});
