import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const FRIEND_ID = "6b1d6c42-1f0e-4b9a-9d57-0c3a2f6f1a11";

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.includes("/rpc/matchlight_friend")) return json({ friends: [], incoming: [], outgoing: [], status: "pending", name: "Zerty" });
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
  return { baseUrl, send, calls };
}

test("the config tells the page that friends are available", async () => {
  const { baseUrl } = await start();
  assert.equal((await (await fetch(`${baseUrl}/api/auth/config`)).json()).friends, true);
});

test("friends can be listed, asked by pseudo, accepted, declined and removed", async () => {
  const { send, calls } = await start();
  const last = () => calls.at(-1);

  assert.equal((await send("/api/friends", "GET")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_friends"));

  assert.equal((await send("/api/friends/request", "POST", { name: "  Zerty " })).status, 201);
  assert.deepEqual(last().body, { p_name: "Zerty" });

  assert.equal((await send(`/api/friends/${FRIEND_ID}/accept`, "POST", {})).status, 200);
  assert.deepEqual(last().body, { p_id: FRIEND_ID, p_accept: true });

  assert.equal((await send(`/api/friends/${FRIEND_ID}/decline`, "POST", {})).status, 200);
  assert.deepEqual(last().body, { p_id: FRIEND_ID, p_accept: false });

  assert.equal((await send(`/api/friends/${FRIEND_ID}`, "DELETE")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_friend_remove"));
});

test("bad friend requests are refused before reaching the database", async () => {
  const { send, calls } = await start();
  for (const body of [{ name: "" }, { name: "ab" }, { name: "x".repeat(21) }, { name: 42 }, {}]) {
    assert.equal((await send("/api/friends/request", "POST", body)).status, 400);
  }
  assert.equal((await send("/api/friends/pas-un-uuid", "DELETE")).status, 404);
  assert.equal((await send(`/api/friends/${FRIEND_ID}/maybe`, "POST", {})).status, 404);
  assert.equal(calls.filter((call) => call.url.includes("/rpc/")).length, 0);
});

test("the friends tables are private and only the signed-in functions are exposed", () => {
  const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER TABLE friendships ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE friendships FROM anon, authenticated/);
  for (const fn of ["matchlight_friends()", "matchlight_friend_request(text)", "matchlight_friend_respond(uuid, boolean)", "matchlight_friend_remove(uuid)"]) {
    assert.ok(sql.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO authenticated`), `${fn} is granted to signed-in players`);
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated`), `${fn} is revoked from the public`);
  }
});
