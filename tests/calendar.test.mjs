import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_league_calendar")) return json({ league: true, rounds: [] });
    if (url.includes("/rpc/matchlight_league_live_now") || url.includes("/rpc/matchlight_league_watch")) return json({ live: false, matches: [] });
    if (url.includes("/rpc/matchlight_match_pause")) return json({ ok: true });
    if (url.includes("/rpc/matchlight_account_delete")) return json({ deleted: true });
    if (url.includes("/rpc/matchlight_dm_list")) return json({ messages: [] });
    if (url.includes("/rpc/matchlight_dm_send")) return json({ id: 1 });
    if (url.includes("/rpc/matchlight_pack_announce")) return json(true);
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key" },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" }) });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const headers = { Cookie: `matchlight_access=${access}`, "Content-Type": "application/json" };
  const send = (path, method, body) => fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { baseUrl, calls, send };
}

test("the calendar of the league is served to signed-in players", async () => {
  const { send, calls } = await start();
  const response = await send("/api/league/calendar", "GET");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { league: true, rounds: [] });
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_league_calendar"));
});

test("any live match of my league can be listed and followed", async () => {
  const { send, calls } = await start();
  assert.equal((await send("/api/league/live-now", "GET")).status, 200);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_league_live_now"));
  assert.equal((await send("/api/league/watch/42", "GET")).status, 200);
  assert.deepEqual(calls.at(-1).body, { p_match_id: 42 });
  const before = calls.length;
  assert.notEqual((await send("/api/league/watch/abc", "GET")).status, 200);
  assert.equal(calls.slice(before).filter((call) => call.url.includes("/rpc/")).length, 0);
});

test("a player can pause and resume a live match, and bad requests never reach the database", async () => {
  const { send, calls } = await start();
  assert.equal((await send("/api/match/pause", "POST", { kind: "league", id: 42, action: "pause" })).status, 200);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_match_pause"));
  assert.deepEqual(calls.at(-1).body, { p_kind: "league", p_id: 42, p_action: "pause" });
  assert.equal((await send("/api/match/pause", "POST", { kind: "friendly", id: 7, action: "resume" })).status, 200);
  assert.deepEqual(calls.at(-1).body, { p_kind: "friendly", p_id: 7, p_action: "resume" });
  const before = calls.length;
  for (const body of [{ kind: "cup", id: 1, action: "pause" }, { kind: "league", id: 1, action: "stop" }, { kind: "league", id: "x", action: "pause" }, {}]) {
    assert.equal((await send("/api/match/pause", "POST", body)).status, 400);
  }
  assert.equal(calls.slice(before).filter((call) => call.url.includes("/rpc/")).length, 0);
});

test("deleting the account needs the typed confirmation", async () => {
  const { send, calls } = await start();
  const before = calls.length;
  assert.equal((await send("/api/account/delete", "POST", { confirm: "oui" })).status, 400);
  assert.equal((await send("/api/account/delete", "POST", {})).status, 400);
  assert.equal(calls.slice(before).filter((call) => call.url.includes("/rpc/")).length, 0);
  assert.equal((await send("/api/account/delete", "POST", { confirm: "SUPPRIMER" })).status, 200);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_account_delete"));
  assert.deepEqual(calls.at(-1).body, { p_confirm: "SUPPRIMER" });
});

test("private messages are listed and sent through the database", async () => {
  const { send, calls } = await start();
  const friendship = "11111111-1111-4111-8111-111111111111";
  assert.equal((await send(`/api/friends/${friendship}/messages?after=7`, "GET")).status, 200);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_dm_list"));
  assert.deepEqual(calls.at(-1).body, { p_friendship: friendship, p_after: 7 });
  const posted = await send(`/api/friends/${friendship}/messages`, "POST", { body: "salut" });
  assert.equal(posted.status, 201);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_dm_send"));
  assert.deepEqual(calls.at(-1).body, { p_friendship: friendship, p_body: "salut" });
  assert.equal((await send(`/api/friends/${friendship}/messages`, "POST", { body: 3 })).status, 400);
  assert.equal((await send("/api/friends/pas-un-id/messages", "GET")).status, 404);
});

test("a big pull is announced through the database once the card is turned over", async () => {
  const { send, calls } = await start();
  const pack = "22222222-2222-4222-8222-222222222222";
  const ok = await send("/api/packs/announce", "POST", { packId: pack, cardId: "pl-2024-25-haaland" });
  assert.equal(ok.status, 200);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_pack_announce"));
  assert.deepEqual(calls.at(-1).body, { p_pack: pack, p_card: "pl-2024-25-haaland" });
  assert.equal((await send("/api/packs/announce", "POST", { packId: "nope", cardId: "x" })).status, 400);
});
