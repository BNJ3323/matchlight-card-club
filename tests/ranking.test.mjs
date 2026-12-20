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
    if (url.includes("/rpc/matchlight_heartbeat")) return json(null);
    if (url.includes("/rpc/matchlight_ranking")) return json({ scope: "all", rows: [], me: null, stats: {} });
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
  const headers = { Cookie: `matchlight_access=${access}` };
  return { baseUrl, calls, headers, get: (path) => fetch(`${baseUrl}${path}`, { headers }) };
}

test("the config tells the page that the ranking is available", async () => {
  const { baseUrl } = await start();
  assert.equal((await (await fetch(`${baseUrl}/api/auth/config`)).json()).ranking, true);
});

const rankingCalls = (calls) => calls.filter((call) => call.url.includes("/rpc/matchlight_ranking"));

test("the ranking asks the database for everyone by default and for friends on request", async () => {
  const { get, calls } = await start();
  assert.equal((await get("/api/ranking")).status, 200);
  assert.deepEqual(rankingCalls(calls).at(-1).body, { p_scope: "all" });
  assert.equal((await get("/api/ranking?scope=friends")).status, 200);
  assert.deepEqual(rankingCalls(calls).at(-1).body, { p_scope: "friends" });
  // An unknown scope is the same as "all": answered from the board just fetched.
  assert.equal((await get("/api/ranking?scope=%27%3B--")).status, 200);
  assert.equal(rankingCalls(calls).length, 2);
});

test("the ranking of a player is kept a few seconds and cleared when the player changes something", async () => {
  const { get, calls, baseUrl, headers } = await start();
  await Promise.all([get("/api/ranking"), get("/api/ranking")]);
  await get("/api/ranking");
  assert.equal(rankingCalls(calls).length, 1);
  await fetch(`${baseUrl}/api/presence`, { method: "POST", headers });
  await get("/api/ranking");
  assert.equal(rankingCalls(calls).length, 2);
});
