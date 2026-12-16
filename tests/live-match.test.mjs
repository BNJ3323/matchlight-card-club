import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const body = (name) => {
  const start = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  return sql.slice(start, sql.indexOf("$function$;", sql.indexOf("$function$", start) + 10));
};

test("a match lasts 200 seconds of play, pauses excluded: it is only played once the live window is over", () => {
  const tick = body("matchlight_league_tick");
  assert.equal((tick.match(/matchlight_league_elapsed\(league_matches\) >= 200/g) || []).length, 2);
  assert.ok(!/status = 'locked' AND kickoff_at <= now\(\)/.test(tick));
  assert.match(tick, /matchlight_league_events\(v_match\.id, v_match\.home_lineup, v_match\.away_lineup\)/);
  assert.match(tick, /events = v_events/);
});

test("the live view never reveals goals that have not been reached", () => {
  const live = body("matchlight_league_live");
  assert.match(live, /\(e ->> 'minute'\)::integer <= v_minute/);
  assert.match(live, /matchlight_league_elapsed\(m\) < 200/);
  assert.match(live, /'incidents'/);
  assert.ok(!live.includes("home_score"), "the live function does not read the final score");
});

test("goals are drawn from a seeded hash so the live view and the result agree", () => {
  const events = body("matchlight_league_events");
  assert.ok(!events.includes("random()"), "no unseeded randomness");
  assert.match(events, /IMMUTABLE/);
});

test("the live endpoint forwards to the database function", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(url);
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_league_live")) return json({ live: false, now: "2026-12-12T14:00:00Z" });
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
  const response = await fetch(`${baseUrl}/api/league/live`, { headers: { Cookie: `matchlight_access=${access}` } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { live: false, now: "2026-12-12T14:00:00Z" });
  assert.ok(calls.some((url) => url.endsWith("/rpc/matchlight_league_live")));
});
