import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ACCOUNT = "11111111-2222-4333-8444-555555555555";
const MEMBERS = [{ position: 1, accountId: ACCOUNT, name: "Club Test", joinedAt: "2026-12-01T10:00:00Z", hasLineup: true, startersCount: 11, benchCount: 7, strength: 71.2, complete: true }];
const TEAM = { name: "Club Test", formation: "4-3-3", starters: [{ id: "pl-a", name: "A", playerId: "p-a", rating: 70, rarity: "COMMON" }], bench: [null], strength: 71.2, complete: true };

async function start({ email }) {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_league_overview")) return json({ now: new Date().toISOString(), required: 20, league: null, queue: { joined: false, size: 1 }, canJoin: true });
    if (url.endsWith("/rpc/matchlight_card")) {
      return json(JSON.parse(options.body).p_id === "pl-a" ? [{ id: "pl-a", playerId: "p-a", name: "A", nationality: "France", position: "FW", rating: 80, rarity: "RARE", clubId: "c", club: "Club", league: "Ligue 1", edition: "2026/27", pace: 70, shooting: 71, passing: 72, dribbling: 73, defending: 74, physical: 75 }] : []);
    }
    if (url.endsWith("/rpc/matchlight_human_challenge")) return json({ question: "Combien font 3 + 4 ?" });
    if (url.endsWith("/rpc/matchlight_human_pass")) return json(null);
    if (url.endsWith("/rpc/matchlight_human_check")) return json({ ok: JSON.parse(options.body).p_answer === 7 });
    if (url.endsWith("/rpc/matchlight_heartbeat")) return new Response(null, { status: 204 });
    if (url.endsWith("/rpc/matchlight_league_queue_admin")) return json(MEMBERS);
    if (url.endsWith("/rpc/matchlight_league_queue_team")) {
      return json(JSON.parse(options.body).p_account === ACCOUNT ? TEAM : null);
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: {
      STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key",
      SUPABASE_SECRET_KEY: "secret-test-key", SUPABASE_CATALOG_ADMIN_EMAIL: "admin@example.test"
    },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  return { baseUrl, headers: { Cookie: `matchlight_access=${access}` }, calls };
}

test("any signed-in player sees the waiting list and a queued club's team", async () => {
  const { baseUrl, headers, calls } = await start({ email: "joueur@example.test" });
  assert.deepEqual((await (await fetch(`${baseUrl}/api/league/queue`, { headers })).json()).members, MEMBERS);
  const team = await (await fetch(`${baseUrl}/api/league/queue/${ACCOUNT}`, { headers })).json();
  assert.equal(team.name, "Club Test");
  assert.equal(team.starters[0].id, "pl-a");
  assert.equal(team.bench[0], null);
  assert.equal((await fetch(`${baseUrl}/api/league/queue/99999999-2222-4333-8444-555555555555`, { headers })).status, 404);
  const queueCalls = calls.filter((call) => call.url.includes("matchlight_league_queue"));
  assert.ok(queueCalls.length >= 3);
});

test("the waiting list needs a session", async () => {
  const { baseUrl } = await start({ email: "joueur@example.test" });
  assert.equal((await fetch(`${baseUrl}/api/league/queue`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/league/queue/${ACCOUNT}`)).status, 401);
});

test("presence heartbeat needs a session and calls the database", async () => {
  const { baseUrl, headers, calls } = await start({ email: "joueur@example.test" });
  assert.equal((await fetch(`${baseUrl}/api/presence`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/presence`, { method: "POST", headers })).status, 204);
  assert.ok(calls.some((call) => call.url.endsWith("/rpc/matchlight_heartbeat")));
});

test("the human check routes need a session and pass the answer to the database", async () => {
  const { baseUrl, headers } = await start({ email: "joueur@example.test" });
  assert.equal((await fetch(`${baseUrl}/api/human-check`)).status, 401);
  assert.equal((await (await fetch(`${baseUrl}/api/human-check`, { headers })).json()).question, "Combien font 3 + 4 ?");
  const post = (answer) => fetch(`${baseUrl}/api/human-check`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ answer }) });
  assert.deepEqual(await (await post(7)).json(), { ok: true });
  assert.deepEqual(await (await post(8)).json(), { ok: false });
  assert.equal((await post("abc")).status, 400);
  const sendSignals = (signals) => fetch(`${baseUrl}/api/human-check`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ signals }) });
  assert.deepEqual(await (await sendSignals({ trusted: 12, moves: 20, ageMs: 40000, webdriver: false })).json(), { ok: true, silent: true });
  const bot = await (await sendSignals({ trusted: 0, moves: 0, ageMs: 40000, webdriver: false })).json();
  assert.equal(bot.ok, false);
  assert.equal(bot.question, "Combien font 3 + 4 ?");
});

test("a player sheet can be fetched by card id, and an unknown id is a 404", async () => {
  const { baseUrl, headers } = await start({ email: "joueur@example.test" });
  assert.equal((await fetch(`${baseUrl}/api/cards/pl-a`)).status, 401);
  const card = await (await fetch(`${baseUrl}/api/cards/pl-a`, { headers })).json();
  assert.equal(card.name, "A");
  assert.equal(card.stats.pace, 70);
  assert.equal(card.nationality, "France");
  assert.equal((await fetch(`${baseUrl}/api/cards/pl-zzz`, { headers })).status, 404);
});
