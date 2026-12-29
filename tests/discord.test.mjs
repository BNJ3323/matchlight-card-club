import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const FRIEND = "6b1d6c42-1f0e-4b9a-9d57-0c3a2f6f1a11";

async function start({ linked = false, discord = true } = {}) {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const state = { linked, calls: [], posts: [], league: [] };
  const fetchImpl = async (url, options = {}) => {
    const body = options.body && typeof options.body === "string" && options.body.startsWith("{") ? JSON.parse(options.body) : options.body;
    state.calls.push({ url, body });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_discord_status")) return json({ linked: state.linked, username: state.linked ? "kuko" : null });
    if (url.endsWith("/rpc/matchlight_discord_link")) { state.linked = true; return json({ linked: true }); }
    if (url.endsWith("/rpc/matchlight_discord_friendly")) return json({ status: "pending", challengerName: "Kuko", challengerDiscord: "111111111111111111", opponentName: "Pandora", opponentDiscord: "222222222222222222" });
    if (url.endsWith("/rpc/matchlight_friendly_challenge")) return json({ id: 9, status: "pending" });
    if (url === "https://discord.com/api/v10/oauth2/token") return json({ access_token: "discord-token" });
    if (url === "https://discord.com/api/v10/users/@me") return json({ id: "111111111111111111", username: "kuko", global_name: "Kuko" });
    if (url === "https://discord.test/hook") { state.posts.push(body); return new Response(null, { status: 204 }); }
    if (url === "https://discord.test/league") { state.league.push(body); return new Response(null, { status: 204 }); }
    if (url.endsWith("/rpc/matchlight_discord_due_league")) return json([{ round: 3, homeName: "Kuko", homeDiscord: "111111111111111111", awayName: "Pandora", awayDiscord: "222222222222222222" }]);
    throw new Error(`Unexpected request: ${url}`);
  };
  const app = createAppServer({
    env: {
      STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key",
      ...(discord ? { DISCORD_CLIENT_ID: "client", DISCORD_CLIENT_SECRET: "secret", DISCORD_WEBHOOK_PINGS: "https://discord.test/hook", DISCORD_WEBHOOK_LEAGUE: "https://discord.test/league", PUBLIC_URL: "http://127.0.0.1" } : {})
    },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" }) });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const cookie = `matchlight_access=${access}`;
  const send = (path, method = "GET", body, moreCookies = "") => fetch(`${baseUrl}${path}`, {
    method, redirect: "manual", headers: { Cookie: `${cookie}${moreCookies}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { baseUrl, state, send, cookie, app };
}

test("the config says whether Discord is required", async () => {
  assert.equal((await (await fetch(`${(await start()).baseUrl}/api/auth/config`)).json()).discord, true);
  assert.equal((await (await fetch(`${(await start({ discord: false })).baseUrl}/api/auth/config`)).json()).discord, false);
});

test("an account without Discord can play: linking is optional", async () => {
  const { send } = await start();
  // The requests go through to the game (the mock has no game data, hence not a 200), never a 403.
  assert.notEqual((await send("/api/state")).status, 403);
  assert.notEqual((await send("/api/friendly")).status, 403);
  const status = await send("/api/discord/status");
  assert.deepEqual(await status.json(), { enabled: true, linked: false, username: null });
});

test("linking goes through Discord OAuth, checks the state and stores the Discord id", async () => {
  const { send, state } = await start();
  const login = await send("/api/discord/login");
  assert.equal(login.status, 302);
  const location = new URL(login.headers.get("location"));
  assert.equal(location.origin + location.pathname, "https://discord.com/oauth2/authorize");
  assert.equal(location.searchParams.get("scope"), "identify");
  assert.equal(location.searchParams.get("redirect_uri"), "http://127.0.0.1/api/discord/callback");
  const stateValue = location.searchParams.get("state");
  const stateCookie = `; matchlight_discord_state=${stateValue}`;

  assert.equal((await send("/api/discord/callback?code=abc&state=nope", "GET", undefined, stateCookie)).headers.get("location"), "/?discord=error");
  assert.equal((await send(`/api/discord/callback?code=abc&state=${stateValue}`)).headers.get("location"), "/?discord=error");
  assert.equal(state.linked, false);

  const done = await send(`/api/discord/callback?code=abc&state=${stateValue}`, "GET", undefined, stateCookie);
  assert.equal(done.headers.get("location"), "/?discord=linked");
  const link = state.calls.find((call) => call.url.endsWith("/rpc/matchlight_discord_link"));
  assert.deepEqual(link.body, { p_discord_id: "111111111111111111", p_username: "Kuko" });
  assert.equal(state.linked, true);
});

test("a linked account plays normally and a challenge pings the friend in the channel", async () => {
  const { send, state } = await start({ linked: true });
  assert.deepEqual(await (await send("/api/discord/status")).json(), { enabled: true, linked: true, username: "kuko" });
  const challenge = await send("/api/friendly/challenge", "POST", { friendId: FRIEND, teamId: FRIEND });
  assert.equal(challenge.status, 201);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(state.posts.length, 1);
  assert.match(state.posts[0].content, /<@222222222222222222>.*Kuko/);
  assert.deepEqual(state.posts[0].allowed_mentions, { users: ["222222222222222222"] });
});

test("without Discord keys nothing is required", async () => {
  const { send } = await start({ discord: false });
  assert.notEqual((await send("/api/friendly")).status, 403);
  assert.equal((await send("/api/discord/status")).status, 404);
});

test("league kick-offs go to their own channel, friendlies to the other", async () => {
  const { app, state } = await start({ linked: true });
  const { createDiscord } = await import("../discord.mjs");
  const discord = createDiscord({
    env: { DISCORD_CLIENT_ID: "c", DISCORD_CLIENT_SECRET: "s", DISCORD_WEBHOOK_PINGS: "https://discord.test/hook", DISCORD_WEBHOOK_LEAGUE: "https://discord.test/league" },
    supabaseUrl: "https://example.supabase.co", anonKey: "k", serviceRoleKey: "s",
    fetchImpl: async (url, options = {}) => {
      if (url.endsWith("/rpc/matchlight_discord_due_league")) return json([{ round: 3, homeName: "Kuko", homeDiscord: "111111111111111111", awayName: "Pandora", awayDiscord: "222222222222222222" }]);
      state.league.push({ url, body: JSON.parse(options.body) });
      return new Response(null, { status: 204 });
    }
  });
  void app;
  await discord.announceLeague();
  assert.equal(state.league.length, 1);
  assert.equal(state.league[0].url, "https://discord.test/league");
  assert.match(state.league[0].body.content, /Journée 3.*<@111111111111111111>.*<@222222222222222222>/);
  assert.equal(state.posts.length, 0);
});
