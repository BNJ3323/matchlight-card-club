import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];

async function startCloudServer(fetchImpl, extraEnv = {}) {
  const app = createAppServer({
    env: {
      STORAGE_MODE: "supabase",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "public-test-key",
      ...extraEnv
    },
    fetchImpl
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  running.push(app);
  return { ...app, baseUrl };
}

afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test("Supabase login stores tokens only in HttpOnly cookies and session verifies them", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "club@example.test" };
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return new Response(JSON.stringify({
        access_token: "access-test-token",
        refresh_token: "refresh-test-token",
        expires_in: 3600,
        user
      }), { status: 200 });
    }
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify(user), { status: 200 });
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  assert.equal(login.status, 200);
  const loginPayload = await login.json();
  assert.deepEqual(loginPayload, { authenticated: true });
  assert.doesNotMatch(JSON.stringify(loginPayload), /access-test-token|refresh-test-token/);
  const cookies = login.headers.get("set-cookie");
  assert.match(cookies, /HttpOnly/);
  assert.match(cookies, /SameSite=Lax/);
  const access = cookies.match(/matchlight_access=([^;,]+)/)[1];
  const refresh = cookies.match(/matchlight_refresh=([^;,]+)/)[1];
  const session = await fetch(`${baseUrl}/api/auth/session`, {
    headers: { Cookie: `matchlight_access=${access}; matchlight_refresh=${refresh}` }
  });
  assert.deepEqual(await session.json(), { authenticated: true });

  const unauthenticated = await fetch(`${baseUrl}/api/state`);
  assert.equal(unauthenticated.status, 401);
});

test("Supabase signup reports email confirmation without issuing a session", async () => {
  const fetchImpl = async (url) => {
    assert.ok(url.endsWith("/auth/v1/signup"));
    return new Response(JSON.stringify({ user: { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4" } }), { status: 200 });
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "club@example.test", password: "example-password" })
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { authenticated: false, confirmationRequired: true });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("Supabase state uses the authenticated Data API without a database URL", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "club@example.test" };
  let stateCall;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return new Response(JSON.stringify({
        access_token: "access-test-token",
        refresh_token: "refresh-test-token",
        expires_in: 3600,
        user
      }), { status: 200 });
    }
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify(user), { status: 200 });
    if (url.endsWith("/rest/v1/rpc/matchlight_state")) {
      stateCall = { headers: options.headers, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({
        credits: 1200,
        collectionCount: 48,
        catalogCount: 34185,
        dailyPacksRemaining: 5,
        dailyPacksLimit: 5
      }), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  const cookies = login.headers.get("set-cookie");
  const access = cookies.match(/matchlight_access=([^;,]+)/)[1];
  const stateResponse = await fetch(`${baseUrl}/api/state`, {
    headers: { Cookie: `matchlight_access=${access}` }
  });

  assert.equal(stateResponse.status, 200);
  assert.deepEqual(await stateResponse.json(), {
    credits: 1200,
    collectionCount: 48,
    catalogCount: 34185,
    dailyPacksRemaining: 5,
    dailyPacksLimit: 5,
    canImportCatalog: false
  });
  assert.equal(stateCall.headers.apikey, "public-test-key");
  assert.equal(stateCall.headers.Authorization, "Bearer access-test-token");
  assert.match(stateCall.body.p_day_key, /^\d{4}-\d{2}-\d{2}$/);
});

test("catalog import uses the server-only role key and remains email-gated", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "admin@example.test", email_confirmed_at: "2026-01-01T00:00:00Z" };
  let importCall;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return new Response(JSON.stringify({
        access_token: "access-test-token",
        refresh_token: "refresh-test-token",
        expires_in: 3600,
        user
      }), { status: 200 });
    }
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify(user), { status: 200 });
    if (url.endsWith("/rest/v1/rpc/matchlight_import_catalog")) {
      importCall = { headers: options.headers, body: JSON.parse(options.body) };
      return new Response("1", { status: 200 });
    }
    if (url.endsWith("/rest/v1/rpc/matchlight_state")) {
      return new Response(JSON.stringify({
        credits: 1200,
        collectionCount: 0,
        catalogCount: 1,
        dailyPacksRemaining: 5,
        dailyPacksLimit: 5
      }), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl, {
    SUPABASE_SECRET_KEY: "sb_secret_test-key",
    SUPABASE_CATALOG_ADMIN_EMAIL: user.email
  });
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const card = {
    id: "api-import-card",
    playerId: "api-import-player",
    name: "API Import",
    nationality: "Test Coast",
    position: "CM",
    rating: 71,
    rarity: "RARE",
    clubId: "api-import-club",
    club: "API Import Club",
    league: "Test Circuit",
    edition: "Imported",
    stats: { pace: 60, shooting: 60, passing: 70, dribbling: 65, defending: 55, physical: 62 }
  };
  const response = await fetch(`${baseUrl}/api/catalog/import`, {
    method: "POST",
    headers: {
      Cookie: `matchlight_access=${access}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ cards: [card] })
  });

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { imported: 1, catalogCount: 1 });
  assert.equal(importCall.headers.apikey, "sb_secret_test-key");
  assert.equal(importCall.headers.Authorization, undefined);
  assert.equal(importCall.body.p_cards[0].player_id, card.playerId);
});

test("Google sign-in redirects to Supabase with PKCE and exchanges the code into cookies", async () => {
  let exchanged;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/settings")) {
      return new Response(JSON.stringify({ external: { google: true } }), { status: 200 });
    }
    if (url.endsWith("/auth/v1/token?grant_type=pkce")) {
      exchanged = JSON.parse(options.body);
      return new Response(JSON.stringify({
        access_token: "google-access", refresh_token: "google-refresh", expires_in: 3600, user: { id: "u1" }
      }), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const start = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
  assert.equal(start.status, 302);
  const target = new URL(start.headers.get("location"));
  assert.equal(target.origin + target.pathname, "https://example.supabase.co/auth/v1/authorize");
  assert.equal(target.searchParams.get("provider"), "google");
  assert.equal(target.searchParams.get("code_challenge_method"), "s256");
  assert.equal(target.searchParams.get("redirect_to"), `${baseUrl}/api/auth/callback`);
  const verifierCookie = start.headers.get("set-cookie");
  assert.match(verifierCookie, /HttpOnly/);
  const verifier = verifierCookie.match(/matchlight_pkce=([^;]+)/)[1];

  const callback = await fetch(`${baseUrl}/api/auth/callback?code=abc`, {
    redirect: "manual",
    headers: { Cookie: `matchlight_pkce=${verifier}` }
  });
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get("location"), "/");
  assert.deepEqual(exchanged, { auth_code: "abc", code_verifier: verifier });
  const cookies = callback.headers.get("set-cookie");
  assert.match(cookies, /matchlight_access=google-access/);
  assert.match(cookies, /matchlight_refresh=google-refresh/);
});

test("Google sign-in reports a disabled provider and bad callbacks without creating a session", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth/v1/settings")) {
      return new Response(JSON.stringify({ external: { google: false } }), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const disabled = await fetch(`${baseUrl}/api/auth/google`, { redirect: "manual" });
  assert.match(disabled.headers.get("location"), /^\/\?auth_error=/);
  const noVerifier = await fetch(`${baseUrl}/api/auth/callback?code=abc`, { redirect: "manual" });
  assert.match(noVerifier.headers.get("location"), /^\/\?auth_error=/);
  assert.doesNotMatch(noVerifier.headers.get("set-cookie") || "", /matchlight_access=[^;]/);
  const denied = await fetch(`${baseUrl}/api/auth/callback?error=access_denied`, { redirect: "manual" });
  assert.match(denied.headers.get("location"), /^\/\?auth_error=/);
});

test("Supabase signup refuses throwaway and alias addresses before calling Supabase", async () => {
  let calls = 0;
  const { baseUrl } = await startCloudServer(async () => { calls += 1; return new Response("{}", { status: 200 }); });
  for (const email of ["tricheur@mailinator.com", "moi+2@gmail.com"]) {
    const response = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "example-password" })
    });
    assert.equal(response.status, 400, email);
    assert.match((await response.json()).error, /pas acceptée/);
  }
  assert.equal(calls, 0);
});

test("parallel requests with an expired access token share one refresh and keep the session", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "club@example.test" };
  let refreshes = 0;
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ msg: "expired" }), { status: 401 });
    if (url.endsWith("/auth/v1/token?grant_type=refresh_token")) {
      refreshes += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
      // Supabase rotates the token: a second use of the same one would end the session.
      if (refreshes > 1) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      return new Response(JSON.stringify({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600, user }), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const ask = () => fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: "matchlight_access=old-access; matchlight_refresh=old-refresh" } });
  const answers = await Promise.all([ask(), ask(), ask(), ask()]);
  for (const answer of answers) assert.deepEqual(await answer.json(), { authenticated: true });
  assert.equal(refreshes, 1);
});

test("a busy Supabase never logs the player out", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth/v1/user")) return new Response("{}", { status: 429 });
    if (url.endsWith("/auth/v1/token?grant_type=refresh_token")) return new Response("{}", { status: 429 });
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const { baseUrl } = await startCloudServer(fetchImpl);
  const answer = await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: "matchlight_access=a; matchlight_refresh=r" } });
  assert.equal(answer.status, 502);
  assert.doesNotMatch(answer.headers.get("set-cookie") || "", /Max-Age=0/);
});
