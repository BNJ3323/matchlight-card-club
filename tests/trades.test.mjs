import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const PARTNER_ID = "6b1d6c42-1f0e-4b9a-9d57-0c3a2f6f1a11";

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.includes("/rpc/matchlight_trade") || url.includes("/rpc/matchlight_trade_partner")) return json({ id: 5, status: "pending", cards: [] });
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

test("the config tells the page that trades are available", async () => {
  const { baseUrl } = await start();
  assert.equal((await (await fetch(`${baseUrl}/api/auth/config`)).json()).trades, true);
});

test("trades can be listed, proposed, answered, cancelled and a league member's cards read", async () => {
  const { send, calls } = await start();
  const last = () => calls.at(-1);
  const offer = [{ cardId: "c1", quantity: 1 }];
  const ask = [{ cardId: "c2", quantity: 2 }];

  assert.equal((await send("/api/trades", "GET")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_trades"));

  assert.equal((await send("/api/trades", "POST", { partnerId: PARTNER_ID, offer, ask })).status, 201);
  assert.deepEqual(last().body, { p_account: PARTNER_ID, p_offer: offer, p_ask: ask });

  assert.equal((await send("/api/trades/partners", "GET")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_trade_partners"));

  assert.equal((await send(`/api/trades/partner/${PARTNER_ID}/cards`, "GET")).status, 200);
  assert.deepEqual(last().body, { p_account: PARTNER_ID });

  assert.equal((await send("/api/trades/5/accept", "POST", {})).status, 200);
  assert.deepEqual(last().body, { p_id: 5, p_accept: true });
  assert.equal((await send("/api/trades/5/decline", "POST", {})).status, 200);
  assert.deepEqual(last().body, { p_id: 5, p_accept: false });
  assert.equal((await send("/api/trades/5", "DELETE")).status, 200);
  assert.ok(last().url.endsWith("/rpc/matchlight_trade_cancel"));
});

test("trades reject malformed requests before reaching the database", async () => {
  const { send, calls } = await start();
  const before = calls.length;
  assert.equal((await send("/api/trades", "POST", { partnerId: "nope", offer: [], ask: [] })).status, 400);
  assert.equal((await send("/api/trades", "POST", { partnerId: PARTNER_ID, offer: "x", ask: [] })).status, 400);
  assert.equal((await send("/api/trades/abc", "DELETE")).status, 404);
  assert.equal((await send("/api/trades/partner/nope/cards", "GET")).status, 404);
  assert.equal(calls.slice(before).filter((call) => call.url.includes("/rpc/")).length, 0);
});
