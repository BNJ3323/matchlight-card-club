import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAppServer } from "../server.mjs";
import { CHALLENGES } from "../public/challenges.js";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("the challenges ask for 5, 11 or 22 cards and the SQL function applies the same rules", () => {
  assert.deepEqual(CHALLENGES.map((c) => [c.id, c.need, c.from, c.to, c.min, c.max]), [
    ["foundation", 11, "COMMON", "RARE", 75, 80],
    ["foundation-plus", 22, "COMMON", "RARE", 0, 99],
    ["rare", 11, "RARE", "ELITE", 86, 90],
    ["rare-plus", 22, "RARE", "ELITE", 0, 99],
    ["projector", 5, "ELITE", "ELITE", 0, 99],
    ["projector-plus", 11, "ELITE", "ELITE", 89, 99],
    ["icon", 5, "ELITE", "ICONIC", 0, 99]
  ]);
  const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  const fn = sql.slice(sql.lastIndexOf("CREATE OR REPLACE FUNCTION public.matchlight_challenge_submit"));
  for (const c of CHALLENGES) {
    const row = new RegExp(`'${c.id}',\\s+${c.need},\\s+'${c.from}',\\s+'${c.to}',\\s+${c.min},\\s+${c.max},\\s+${c.giveMin || 0}\\)`);
    assert.match(fn, row, `${c.id} matches the SQL`);
  }
});

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_challenge_submit")) return json({ packId: "p", cards: [{ id: "pl-x", rarity: "RARE" }] });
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
  return { baseUrl, headers: { Cookie: `matchlight_access=${access}`, "Content-Type": "application/json" }, calls };
}

test("submitting a challenge forwards the cards to the database function", async () => {
  const { baseUrl, headers, calls } = await start();
  const cards = Array.from({ length: 11 }, (_, i) => `pl-c${i}`);
  const ok = await fetch(`${baseUrl}/api/challenges/submit`, { method: "POST", headers, body: JSON.stringify({ challenge: "foundation", cards }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.at(-1).body, { p_challenge: "foundation", p_cards: cards, p_times: 1 });
  const many = Array.from({ length: 33 }, (_, i) => `pl-c${i}`);
  const triple = await fetch(`${baseUrl}/api/challenges/submit`, { method: "POST", headers, body: JSON.stringify({ challenge: "foundation", cards: many, times: 3 }) });
  assert.equal(triple.status, 200);
  assert.deepEqual(calls.at(-1).body, { p_challenge: "foundation", p_cards: many, p_times: 3 });
});

test("bad challenge requests are refused before reaching the database", async () => {
  const { baseUrl, headers, calls } = await start();
  for (const body of [
    { challenge: "nope", cards: [] },
    { challenge: "rare", cards: Array(23).fill("pl-a") },
    { challenge: "rare", cards: [42] },
    { challenge: "rare" },
    { challenge: "rare", cards: ["pl-a"], times: 11 },
    { challenge: "rare", cards: Array(23).fill("pl-a"), times: 1 }
  ]) {
    const response = await fetch(`${baseUrl}/api/challenges/submit`, { method: "POST", headers, body: JSON.stringify(body) });
    assert.equal(response.status, 400);
  }
  assert.equal(calls.filter((call) => call.url.includes("/rpc/")).length, 0);
});
