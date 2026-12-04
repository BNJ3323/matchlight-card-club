import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppServer } from "../server.mjs";
import { normalizeSearchText, parseCatalogSearch } from "../card-domain.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db?.close();
    if (app.directory) rmSync(app.directory, { recursive: true, force: true });
  }
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("the search query is validated and clamped", () => {
  const query = parseCatalogSearch(new URLSearchParams({
    q: `  ${"x".repeat(200)}  `, position: "XX", rarity: "ICONIC", league: "Nope", min: "-4", max: "250", sort: "drop", limit: "9999", offset: "-3"
  }));
  assert.equal(query.search.length, 80);
  assert.equal(query.position, null);
  assert.equal(query.rarity, "ICONIC");
  assert.equal(query.league, null);
  assert.equal(query.minRating, 0);
  assert.equal(query.maxRating, 99);
  assert.equal(query.sort, "rating-desc");
  assert.equal(query.limit, 100);
  assert.equal(query.offset, 0);
  assert.equal(parseCatalogSearch(new URLSearchParams("min=&limit=abc")).minRating, null);
  assert.equal(parseCatalogSearch(new URLSearchParams("limit=abc")).limit, 50);
  assert.equal(normalizeSearchText("  Kylian MBAPPÉ "), "  kylian mbappe ");
});

test("the local catalogue search pages, filters and ignores accents", async () => {
  const directory = mkdtempSync(join(tmpdir(), "matchlight-search-"));
  const app = createAppServer({ dbPath: join(directory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push({ ...app, directory });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const get = async (query) => (await fetch(`${base}/api/catalog/search?${query}`)).json();

  const all = await get("limit=10");
  assert.equal(all.cards.length, 10);
  assert.ok(all.total > 1000);
  assert.ok(all.cards[0].rating >= all.cards[9].rating);
  const second = await get("limit=10&offset=10");
  assert.notEqual(second.cards[0].id, all.cards[0].id);
  assert.equal(second.total, all.total);

  const plain = await get("q=mbappe");
  const accented = await get(`q=${encodeURIComponent("MBAPPÉ")}`);
  assert.ok(plain.total > 0);
  assert.equal(plain.total, accented.total);
  assert.ok(plain.cards.every((card) => /mbapp/i.test(card.name.normalize("NFD").replace(/\p{M}/gu, ""))));

  const league = await get("league=Ligue%201&min=80&max=85&sort=rating-asc&limit=50");
  assert.ok(league.cards.length > 0);
  assert.ok(league.cards.every((card) => card.rating >= 80 && card.rating <= 85 && card.league === "Ligue 1"));
  assert.ok(league.cards[0].rating <= league.cards.at(-1).rating);

  const words = await get("q=paris%20mbappe");
  assert.ok(words.total > 0 && words.total <= plain.total);
  assert.equal((await get("q=zzzzqqqq")).total, 0);
  assert.equal((await get("q=100%25_x")).total, 0);
});

test("the Supabase catalogue search calls the database function with sanitised arguments", async () => {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url.endsWith("/auth/v1/token?grant_type=password")) return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_player_images") || url.endsWith("/rpc/matchlight_card_images")) return json([]);
    if (url.endsWith("/rpc/matchlight_catalog_search")) {
      return json([{ id: "pl-1", playerId: "p1", name: "Kylian Mbappé", nationality: "France", position: "FW", rating: 93, rarity: "ELITE", clubId: "c1", club: "Paris", league: "Ligue 1", edition: "2022/23", total: 15 }]);
    }
    throw new Error(`Unexpected Supabase request: ${url}`);
  };
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "public-test-key", SUPABASE_SECRET_KEY: "secret-test-key" },
    fetchImpl
  });
  running.push(app);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await fetch(`${base}/api/catalog/search`)).status, 401);
  const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: "example-password" }) });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const result = await (await fetch(`${base}/api/catalog/search?q=mbappe&position=XX&rarity=ELITE&league=La%20Liga&min=80&sort=drop&limit=999&offset=-1`, { headers: { Cookie: `matchlight_access=${access}` } })).json();
  assert.equal(result.total, 15);
  assert.equal(result.cards[0].name, "Kylian Mbappé");
  assert.deepEqual(calls.find((entry) => entry.url.endsWith("/rpc/matchlight_catalog_search")).body, {
    p_search: "mbappe", p_position: null, p_rarity: "ELITE", p_league: "La Liga", p_min_rating: 80, p_max_rating: null,
    p_sort: "rating-desc", p_limit: 100, p_offset: 0
  });
});
