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
    if (url.endsWith("/rpc/matchlight_cup_overview")) return json({ cup: null, open: [] });
    if (url.endsWith("/rpc/matchlight_cup_create")) return json({ id: "11111111-1111-4111-8111-111111111111" });
    if (url.includes("/rpc/matchlight_cup_join") || url.includes("/rpc/matchlight_cup_leave") || url.includes("/rpc/matchlight_cup_watch")) return json({ ok: true });
    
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

test("the cup overview is served to signed-in players", async () => {
  const { send, calls } = await start();
  const response = await send("/api/cup", "GET");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { cup: null, open: [] });
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_cup_overview"));
});

test("a cup is created with a valid name, joined by id, left and watched", async () => {
  const { send, calls } = await start();
  assert.equal((await send("/api/cup", "POST", { name: "  Coupe des amis  " })).status, 200);
  assert.deepEqual(calls.at(-1).body, { p_name: "Coupe des amis" });
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal((await send(`/api/cup/${id}/join`, "POST")).status, 200);
  assert.deepEqual(calls.at(-1).body, { p_cup: id });
  assert.equal((await send("/api/cup/leave", "POST")).status, 200);
  assert.ok(calls.at(-1).url.endsWith("/rpc/matchlight_cup_leave"));
  assert.equal((await send("/api/cup/watch/42", "GET")).status, 200);
  assert.deepEqual(calls.at(-1).body, { p_match_id: 42 });
});

test("bad cup requests never reach the database", async () => {
  const { send, calls } = await start();
  const before = calls.length;
  assert.equal((await send("/api/cup", "POST", { name: "ab" })).status, 400);
  assert.equal((await send("/api/cup", "POST", {})).status, 400);
  assert.notEqual((await send("/api/cup/not-an-id/join", "POST")).status, 200);
  assert.notEqual((await send("/api/cup/watch/abc", "GET")).status, 200);
  assert.equal(calls.slice(before).filter((call) => call.url.includes("/rpc/")).length, 0);
});
