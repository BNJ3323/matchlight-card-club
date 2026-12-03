import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) await new Promise((resolve) => app.server.close(resolve));
});

const json = (body, headers = {}) => new Response(JSON.stringify(body), {
  status: 200, headers: { "Content-Type": "application/json", ...headers }
});

const row = (index) => ({
  id: `es-card-${String(index).padStart(5, "0")}`, playerId: `p-${index}`, name: `Joueur ${index}`, nationality: "Testland",
  position: "CM", rating: 70, rarity: "COMMON", clubId: "c", club: "Club", league: "La Liga", edition: "2026/27",
  pace: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60, physical: 60, ownedCount: 1
});

// A Data API that cuts every answer at `maxRows`, like the hosted one does (1000 by default).
async function start({ total, maxRows, withCount = true, ignoreOffset = false }) {
  const all = Array.from({ length: total }, (_, index) => row(index));
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "joueur@example.test" };
  const pages = [];
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    }
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rest/v1/rpc/matchlight_player_images") || url.endsWith("/rest/v1/rpc/matchlight_card_images")) return json([]);
    if (url.split("?")[0].endsWith("/rest/v1/rpc/matchlight_collection")) {
      // Like PostgREST on a POST call: limit/offset in the query string count, a Range header does not.
      const query = new URL(url).searchParams;
      const limit = query.has("limit") ? Number(query.get("limit")) : Infinity;
      const from = ignoreOffset ? 0 : Number(query.get("offset") || 0);
      pages.push(`${from}+${limit}`);
      const page = all.slice(from, from + Math.min(limit, maxRows));
      return json(page, withCount && query.has("limit") ? { "Content-Range": `${from}-${from + page.length - 1}/${total}` } : {});
    }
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
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  return { baseUrl, headers: { Cookie: `matchlight_access=${access}` }, pages };
}

test("a collection larger than the Data API row cap is returned whole", async () => {
  const { baseUrl, headers, pages } = await start({ total: 2450, maxRows: 1000 });
  const { cards } = await (await fetch(`${baseUrl}/api/collection`, { headers })).json();
  assert.equal(cards.length, 2450);
  assert.equal(new Set(cards.map((card) => card.id)).size, 2450, "no card is repeated");
  assert.equal(cards[0].id, "es-card-00000");
  assert.equal(cards.at(-1).id, "es-card-02449");
  assert.deepEqual(pages, ["0+1000", "1000+1000", "2000+1000"]);
});

test("pages follow a lower row cap than the page size", async () => {
  const { baseUrl, headers } = await start({ total: 1300, maxRows: 500 });
  const { cards } = await (await fetch(`${baseUrl}/api/collection`, { headers })).json();
  assert.equal(cards.length, 1300);
  assert.equal(new Set(cards.map((card) => card.id)).size, 1300);
});

test("a small collection takes a single request", async () => {
  const { baseUrl, headers, pages } = await start({ total: 37, maxRows: 1000 });
  const { cards } = await (await fetch(`${baseUrl}/api/collection`, { headers })).json();
  assert.equal(cards.length, 37);
  assert.deepEqual(pages, ["0+1000"]);
});

test("a card is never listed twice, even if the Data API serves a page again", async () => {
  const { baseUrl, headers } = await start({ total: 2450, maxRows: 1000, ignoreOffset: true });
  const { cards } = await (await fetch(`${baseUrl}/api/collection`, { headers })).json();
  assert.equal(new Set(cards.map((card) => card.id)).size, cards.length);
});
