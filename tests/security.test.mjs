import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppServer } from "../server.mjs";
import { createRateLimiter, isSameOrigin, securityHeaders } from "../security.mjs";

const running = [];
const USER = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test", email_confirmed_at: "2026-01-01T00:00:00Z" };

async function listen(app) {
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push(app);
  return `http://127.0.0.1:${app.server.address().port}`;
}

async function startLocal() {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-security-"));
  const app = createAppServer({ dbPath: join(directory, "test.sqlite") });
  app.directory = directory;
  return { ...app, baseUrl: await listen(app) };
}

function cloudFetch({ loginStatus = 200, user = USER } = {}) {
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  return async (url) => {
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return loginStatus === 200
        ? json({ access_token: "access-token", refresh_token: "refresh-token", expires_in: 3600, user })
        : json({ error_description: "Invalid login credentials" }, 400);
    }
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/auth/v1/settings")) return json({ external: { google: true } });
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
}

async function startCloud({ fetchImpl = cloudFetch(), env = {} } = {}) {
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "pub", ...env },
    fetchImpl
  });
  return { ...app, baseUrl: await listen(app) };
}

const login = (baseUrl, email = USER.email, password = "example-password") => fetch(`${baseUrl}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password })
});

afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db?.close();
    if (app.directory) rmSync(app.directory, { recursive: true, force: true });
  }
});

test("a malformed address answers 400 and the server keeps running", async () => {
  const { baseUrl } = await startLocal();
  const bad = await fetch(`${baseUrl}/%E0%A4%A`);
  assert.equal(bad.status, 400);
  assert.equal((await fetch(`${baseUrl}/%00`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/auth/config`)).status, 200);
});

test("pages and API answers carry the security headers", async () => {
  const { baseUrl } = await startLocal();
  for (const path of ["/", "/app.js", "/api/auth/config", "/nope"]) {
    const response = await fetch(`${baseUrl}${path}`);
    const csp = response.headers.get("content-security-policy");
    assert.ok(csp.includes("script-src 'self'"), `${path} CSP`);
    assert.ok(csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'") && csp.includes("base-uri 'none'"));
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.ok(response.headers.get("permissions-policy").includes("camera=()"));
    assert.equal(response.headers.get("strict-transport-security"), null, "no HSTS over plain http");
  }
  const behindProxy = await fetch(`${baseUrl}/`, { headers: { "X-Forwarded-Proto": "https" } });
  assert.ok(behindProxy.headers.get("strict-transport-security").includes("max-age="));
  assert.ok(securityHeaders({ supabaseUrl: "https://abc.supabase.co" })["Content-Security-Policy"].includes("img-src 'self' data: blob: https://abc.supabase.co"));
});

test("writes from another origin are refused, same-origin and header-less ones pass", async () => {
  const { baseUrl } = await startLocal();
  const post = (headers) => fetch(`${baseUrl}/api/packs/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ source: "daily" })
  });
  assert.equal((await post({ Origin: "https://evil.example" })).status, 403);
  assert.equal((await post({ Origin: "null" })).status, 403);
  const host = new URL(baseUrl).host;
  assert.equal((await post({ Origin: `http://${host}` })).status, 201);
  assert.equal((await post({})).status, 201);
  assert.equal(isSameOrigin({ headers: { origin: "https://a.example", host: "a.example" } }), true);
  assert.equal(isSameOrigin({ headers: { origin: "https://a.example", host: "b.example" } }), false);
});

test("an oversized JSON body is refused, but the catalogue import keeps its larger limit", async () => {
  const { baseUrl } = await startLocal();
  const huge = JSON.stringify({ formation: "4-3-3", starters: [], bench: [], pad: "x".repeat(1_200_000) });
  const lineup = await fetch(`${baseUrl}/api/lineup`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: huge });
  assert.equal(lineup.status, 413);
  const importResponse = await fetch(`${baseUrl}/api/catalog/import`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cards: [], pad: "x".repeat(1_200_000) })
  });
  assert.notEqual(importResponse.status, 413);
});

test("repeated failed sign-ins for one address are slowed down and a success clears the count", async () => {
  const failing = await startCloud({ fetchImpl: cloudFetch({ loginStatus: 400 }) });
  for (let attempt = 0; attempt < 10; attempt += 1) assert.equal((await login(failing.baseUrl)).status, 401);
  const blocked = await login(failing.baseUrl);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.equal((await login(failing.baseUrl, "autre@example.test")).status, 401, "other addresses are unaffected");

  const working = await startCloud();
  for (let attempt = 0; attempt < 25; attempt += 1) assert.equal((await login(working.baseUrl)).status, 200);
});

test("the API budget is counted per signed-in account", async () => {
  const { baseUrl } = await startCloud();
  const cookie = (await login(baseUrl)).headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  let limited = 0;
  for (let request = 0; request < 250; request += 1) {
    const response = await fetch(`${baseUrl}/api/inconnue`, { headers: { cookie } });
    if (response.status === 429) limited += 1;
    else assert.equal(response.status, 404);
  }
  assert.equal(limited, 10);
});

test("the Google redirect uses the configured public address, not forged headers", async () => {
  const forged = { "X-Forwarded-Host": "evil.example", "X-Forwarded-Proto": "https" };
  const configured = await startCloud({ env: { PUBLIC_URL: "https://matchlight.example/chemin" } });
  const withConfig = await fetch(`${configured.baseUrl}/api/auth/google`, { redirect: "manual", headers: forged });
  assert.equal(new URL(withConfig.headers.get("location")).searchParams.get("redirect_to"), "https://matchlight.example/api/auth/callback");
  assert.throws(() => createAppServer({ env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "pub", PUBLIC_URL: "pas une url" } }), /PUBLIC_URL/);
});

test("the catalogue admin must have a confirmed e-mail address", async () => {
  const env = { SUPABASE_CATALOG_ADMIN_EMAIL: "admin@example.test", SUPABASE_SECRET_KEY: "secret-test-key" };
  const fetchWith = (user) => async (url, options) => {
    if (url.endsWith("/rest/v1/rpc/matchlight_state")) return new Response(JSON.stringify({ credits: 1, collectionCount: 0, catalogCount: 0, dailyPacksRemaining: 5, dailyPacksLimit: 5 }), { status: 200 });
    return cloudFetch({ user })(url, options);
  };
  for (const [confirmedAt, expected] of [["2026-01-01T00:00:00Z", true], [undefined, false]]) {
    const user = { id: USER.id, email: "admin@example.test", ...(confirmedAt ? { email_confirmed_at: confirmedAt } : {}) };
    const { baseUrl } = await startCloud({ fetchImpl: fetchWith(user), env });
    const cookie = (await login(baseUrl, user.email)).headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const state = await (await fetch(`${baseUrl}/api/state`, { headers: { cookie } })).json();
    assert.equal(state.canImportCatalog, expected);
    const attempt = await fetch(`${baseUrl}/api/catalog/import`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ cards: [] }) });
    assert.equal(attempt.status === 403, !expected);
  }
});

test("the rate limiter counts per key, expires its window and can be reset", () => {
  let time = 0;
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => time });
  assert.equal(limiter.hit("a").limited, false);
  assert.equal(limiter.hit("a").limited, false);
  assert.equal(limiter.hit("a").limited, true);
  assert.equal(limiter.hit("b").limited, false);
  limiter.reset("a");
  assert.equal(limiter.hit("a").limited, false);
  time = 5000;
  assert.equal(limiter.hit("c").limited, false);
  assert.equal(limiter.size, 1, "expired buckets are swept");
});
