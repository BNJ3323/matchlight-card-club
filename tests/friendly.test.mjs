import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const FRIEND_ID = "6b1d6c42-1f0e-4b9a-9d57-0c3a2f6f1a11";
const TEAM_ID = "9a1d6c42-1f0e-4b9a-9d57-0c3a2f6f1a22";

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.includes("/rpc/matchlight_friendly")) return json({ id: 7, status: "pending" });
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
  return { send, calls, baseUrl };
}

test("friendly matches can be listed, challenged, accepted, declined, cancelled and read", async () => {
  const { send, calls } = await start();
  const last = () => calls.at(-1);

  assert.equal((await send("/api/friendly", "GET")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_friendly_list"));

  assert.equal((await send("/api/friendly/challenge", "POST", { friendId: FRIEND_ID, teamId: TEAM_ID })).status, 201);
  assert.deepEqual(last().body, { p_friendship: FRIEND_ID, p_team: TEAM_ID });

  assert.equal((await send("/api/friendly/7/accept", "POST", { teamId: TEAM_ID })).status, 200);
  assert.deepEqual(last().body, { p_id: 7, p_accept: true, p_team: TEAM_ID });

  assert.equal((await send("/api/friendly/7/decline", "POST", {})).status, 200);
  assert.deepEqual(last().body, { p_id: 7, p_accept: false, p_team: null });

  assert.equal((await send("/api/friendly/7", "DELETE")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_friendly_cancel"));

  assert.equal((await send("/api/friendly/7", "GET")).status, 200);
  assert.deepEqual(last().body, { p_id: 7 });
});

test("friendly matches reject malformed requests before reaching the database", async () => {
  const { send, calls } = await start();
  const before = calls.length;
  assert.equal((await send("/api/friendly/challenge", "POST", { friendId: "nope", teamId: TEAM_ID })).status, 400);
  assert.equal((await send("/api/friendly/challenge", "POST", { friendId: FRIEND_ID })).status, 400);
  assert.equal((await send("/api/friendly/7/accept", "POST", {})).status, 400);
  assert.equal((await send("/api/friendly/abc", "GET")).status, 404);
  assert.equal(calls.slice(before).filter((call) => call.url.includes("/rpc/")).length, 0);
});
