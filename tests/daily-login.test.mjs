import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppServer, createDatabase, localDailyClaim, localDailyStatus } from "../server.mjs";
import { LOGIN_REWARDS, nextLoginDay } from "../daily-login.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db?.close();
    if (app.directory) rmSync(app.directory, { recursive: true, force: true });
  }
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("the reward table is 50, 100, 100, 250, 250, 250, 500 and matches the database", () => {
  assert.deepEqual(LOGIN_REWARDS, [50, 100, 100, 250, 250, 250, 500]);
  const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  const sql = schema.match(/matchlight_login_reward[\s\S]*?ARRAY\[([\d,\s]+)\]/)[1].split(",").map((value) => Number(value.trim()));
  assert.deepEqual(sql, LOGIN_REWARDS);
});

test("the streak advances daily, restarts after 7 days and after a missed day", () => {
  assert.deepEqual(nextLoginDay({}, "2026-12-04", "2026-12-03"), { day: 1, claimedToday: false });
  assert.deepEqual(nextLoginDay({ lastClaim: "2026-12-03", streak: 3 }, "2026-12-04", "2026-12-03"), { day: 4, claimedToday: false });
  assert.deepEqual(nextLoginDay({ lastClaim: "2026-12-03", streak: 7 }, "2026-12-04", "2026-12-03"), { day: 1, claimedToday: false });
  assert.deepEqual(nextLoginDay({ lastClaim: "2026-12-04", streak: 5 }, "2026-12-04", "2026-12-03"), { day: 5, claimedToday: true });
  assert.deepEqual(nextLoginDay({ lastClaim: "2026-12-02", streak: 5 }, "2026-12-04", "2026-12-03"), { day: 1, claimedToday: false });
});

test("the local reward pays once a day and follows the whole week", () => {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-daily-"));
  const db = createDatabase(join(directory, "t.sqlite"));
  try {
    let credits = db.prepare("SELECT credits FROM wallets").get().credits;
    for (let i = 0; i < 8; i += 1) {
      const now = new Date(2026, 11, 1 + i, 10);
      const result = localDailyClaim(db, now);
      assert.equal(result.claimed, true);
      assert.equal(result.day, (i % 7) + 1);
      assert.equal(result.reward, LOGIN_REWARDS[i % 7]);
      credits += result.reward;
      assert.equal(result.credits, credits);
      const again = localDailyClaim(db, new Date(2026, 11, 1 + i, 22));
      assert.deepEqual([again.claimed, again.reward, again.credits], [false, 0, credits]);
    }
    const missed = localDailyStatus(db, new Date(2026, 11, 12, 9));
    assert.equal(missed.day, 1);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the local API exposes the reward status and the claim", async () => {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-daily-"));
  const app = createAppServer({ dbPath: join(directory, "t.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...app, directory });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const status = await (await fetch(`${base}/api/daily`)).json();
  assert.deepEqual([status.day, status.claimedToday, status.reward], [1, false, 50]);
  const claim = await (await fetch(`${base}/api/daily/claim`, { method: "POST" })).json();
  assert.deepEqual([claim.claimed, claim.reward, claim.credits], [true, 50, 1250]);
  assert.equal((await (await fetch(`${base}/api/daily`)).json()).claimedToday, true);
  assert.equal((await (await fetch(`${base}/api/daily/claim`, { method: "POST" })).json()).claimed, false);
});

test("the Supabase routes need a session and call the database functions", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(url);
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_daily_status")) return json({ day: 2, claimedToday: false, reward: 100, rewards: LOGIN_REWARDS });
    if (url.endsWith("/rpc/matchlight_daily_claim")) return json({ claimed: true, day: 2, reward: 100, credits: 1300 });
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key" },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await fetch(`${base}/api/daily`)).status, 401);
  assert.equal((await fetch(`${base}/api/daily/claim`, { method: "POST" })).status, 401);
  const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" }) });
  const headers = { Cookie: `matchlight_access=${login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1]}`, "Content-Type": "application/json" };
  assert.equal((await (await fetch(`${base}/api/daily`, { headers })).json()).reward, 100);
  const claim = await (await fetch(`${base}/api/daily/claim`, { method: "POST", headers, body: "{}" })).json();
  assert.equal(claim.credits, 1300);
  assert.equal(calls.filter((url) => url.includes("matchlight_daily")).length, 2);
});
