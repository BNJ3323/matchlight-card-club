import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const LISTING = "aaaaaaaa-2222-4333-8444-555555555555";

async function start() {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_market_browse")) return json({ total: 1, items: [{ listingId: LISTING, price: 300, card: { id: "pl-a", name: "A" } }] });
    if (url.endsWith("/rpc/matchlight_market_filters")) return json({ nations: [], leagues: [], clubs: [] });
    if (url.endsWith("/rpc/matchlight_market_list")) return json({ listingId: LISTING, copiesLeft: 1 });
    if (url.endsWith("/rpc/matchlight_market_buy")) return json({ listingId: LISTING, price: 300, credits: 4700, card: { id: "pl-a", name: "A" } });
    if (url.endsWith("/rpc/matchlight_market_cancel")) return json({ listingId: LISTING });
    if (url.endsWith("/rpc/matchlight_quick_sell")) return json({ sold: 1, earned: 25, credits: 825, copiesLeft: 1 });
    if (url.endsWith("/rpc/matchlight_market_mine")) return json({ active: [], sold: [] });
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key" },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  return { baseUrl, headers: { Cookie: `matchlight_access=${access}`, "Content-Type": "application/json" }, calls };
}

test("the market is advertised and can be browsed with sanitised filters", async () => {
  const { baseUrl, headers, calls } = await start();
  assert.equal((await (await fetch(`${baseUrl}/api/auth/config`)).json()).market, true);
  const result = await (await fetch(`${baseUrl}/api/market?q=mbappe&position=XX&rarity=ICONIC&sort=drop&limit=999&offset=-4`, { headers })).json();
  assert.equal(result.total, 1);
  const call = calls.find((entry) => entry.url.endsWith("/rpc/matchlight_market_browse")).body;
  assert.deepEqual(call, {
    p_search: "mbappe", p_position: "", p_rarity: "ICONIC", p_sort: "recent", p_limit: 50, p_offset: 0,
    p_nation: "", p_league: "", p_club: "", p_min_price: null, p_max_price: null, p_seller: ""
  });
});

test("the search menu filters by country, league, club and price, and ignores bad prices", async () => {
  const { baseUrl, headers, calls } = await start();
  await fetch(`${baseUrl}/api/market?nation=France&league=Ligue%201&club=AS%20Monaco%20FC&minPrice=200&maxPrice=abc`, { headers });
  const call = calls.find((entry) => entry.url.endsWith("/rpc/matchlight_market_browse")).body;
  assert.deepEqual([call.p_nation, call.p_league, call.p_club, call.p_min_price, call.p_max_price], ["France", "Ligue 1", "AS Monaco FC", 200, null]);
  assert.equal((await fetch(`${baseUrl}/api/market/filters`, { headers })).status, 200);
  assert.ok(calls.some((entry) => entry.url.endsWith("/rpc/matchlight_market_filters")));
});

test("listing, buying and withdrawing go through the database functions", async () => {
  const { baseUrl, headers, calls } = await start();
  const post = (path, body) => fetch(`${baseUrl}/api/market/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await post("list", { cardId: "pl-a", price: 300 })).status, 201);
  assert.equal((await post("buy", { listingId: LISTING })).status, 200);
  assert.equal((await post("cancel", { listingId: LISTING })).status, 200);
  assert.deepEqual(calls.find((entry) => entry.url.endsWith("/rpc/matchlight_market_list")).body, { p_card_id: "pl-a", p_price: 300 });
  assert.equal((await (await fetch(`${baseUrl}/api/market/mine`, { headers })).json()).active.length, 0);
});

test("the market refuses invalid prices and listing ids", async () => {
  const { baseUrl, headers, calls } = await start();
  const post = (path, body) => fetch(`${baseUrl}/api/market/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  for (const price of [0, -5, 1.5, "abc", 10_000_001, null]) {
    assert.equal((await post("list", { cardId: "pl-a", price })).status, 400, `price ${price}`);
  }
  assert.equal((await post("buy", { listingId: "nope" })).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/market`, {})).status, 401);
  assert.equal(calls.filter((entry) => entry.url.includes("matchlight_market")).length, 0);
});

test("quick sale is reachable on the Supabase server", async () => {
  const { baseUrl, headers, calls } = await start();
  const answer = await fetch(`${baseUrl}/api/cards/quick-sell`, { method: "POST", headers, body: JSON.stringify({ cardId: "pl-a", count: 1 }) });
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { sold: 1, earned: 25, credits: 825, copiesLeft: 1 });
  assert.deepEqual(calls.find((entry) => entry.url.endsWith("/rpc/matchlight_quick_sell")).body, { p_card_id: "pl-a", p_count: 1 });
});
