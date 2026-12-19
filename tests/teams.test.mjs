import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const TEAM_ID = "6b1d6c42-1f0e-4b9a-9d57-0c3a2f6f1a11";
const lineup = () => ({ formation: "4-3-3", starters: Array(11).fill(null), bench: Array(7).fill(null) });

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.includes("/rpc/matchlight_team")) return json({ id: TEAM_ID, name: "Ma ligue", isLeague: true, ...lineup() });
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

test("the config tells the page that several teams are available", async () => {
  const { baseUrl } = await start();
  const config = await (await fetch(`${baseUrl}/api/auth/config`)).json();
  assert.equal(config.teams, true);
});

test("teams can be created, saved, renamed, set for the league and deleted", async () => {
  const { send, calls } = await start();
  const last = () => calls.at(-1);

  assert.equal((await send("/api/teams", "GET")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_teams"));

  assert.equal((await send("/api/teams", "POST", { name: "  Mon 4-3-3  ", copyFrom: TEAM_ID })).status, 201);
  assert.deepEqual(last().body, { p_name: "Mon 4-3-3", p_copy: TEAM_ID });

  assert.equal((await send(`/api/teams/${TEAM_ID}`, "PUT", lineup())).status, 200);
  assert.equal(last().body.p_id, TEAM_ID);
  assert.equal(last().body.p_formation, "4-3-3");

  assert.equal((await send(`/api/teams/${TEAM_ID}/rename`, "POST", { name: "Défense 5" })).status, 200);
  assert.deepEqual(last().body, { p_id: TEAM_ID, p_name: "Défense 5" });

  assert.equal((await send(`/api/teams/${TEAM_ID}/roles`, "PUT", { captain: "pl-2020-21-joueur-a", freeKick: null, penalty: "pl-2020-21-joueur-b" })).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_team_roles_save"));
  assert.deepEqual(last().body, { p_id: TEAM_ID, p_captain: "pl-2020-21-joueur-a", p_free_kick: null, p_penalty: "pl-2020-21-joueur-b" });

  assert.equal((await send(`/api/teams/${TEAM_ID}/league`, "POST", {})).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_team_use_league"));

  assert.equal((await send(`/api/teams/${TEAM_ID}`, "DELETE")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_team_delete"));
});

test("bad team requests are refused before reaching the database", async () => {
  const { send, calls } = await start();
  const checks = [
    send("/api/teams", "POST", { name: "" }),
    send("/api/teams", "POST", { name: "x".repeat(31) }),
    send("/api/teams", "POST", { name: "ok", copyFrom: "pas-un-uuid" }),
    send(`/api/teams/${TEAM_ID}/rename`, "POST", { name: "   " }),
    send(`/api/teams/${TEAM_ID}`, "PUT", { formation: "9-9-9", starters: [], bench: [] }),
    send(`/api/teams/${TEAM_ID}/roles`, "PUT", { captain: "pas un id !" }),
    send(`/api/teams/${TEAM_ID}/roles`, "PUT", [])
  ];
  for (const response of await Promise.all(checks)) assert.equal(response.status, 400);
  assert.equal((await send("/api/teams/pas-un-uuid", "DELETE")).status, 404);
  assert.equal(calls.filter((call) => call.url.includes("/rpc/")).length, 0);
});
