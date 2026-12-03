import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";
import { formatCountdown, readinessMessage } from "../public/league-domain.js";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
    app.db?.close();
  }
});

async function startCloud(fetchImpl) {
  const app = createAppServer({
    env: { STORAGE_MODE: "supabase", SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "pub" },
    fetchImpl
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push(app);
  return `http://127.0.0.1:${app.server.address().port}`;
}

const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email: "club@example.test" };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

test("the countdown and the readiness message read naturally", () => {
  assert.equal(formatCountdown(-5), "en cours");
  assert.equal(formatCountdown(30 * 1000), "dans 1 min");
  assert.equal(formatCountdown(95 * 60_000), "dans 1 h 35");
  assert.equal(formatCountdown((2 * 1440 + 5 * 60) * 60_000), "dans 2 j 5 h");
  assert.deepEqual(readinessMessage({ startersCount: 8, benchCount: 0, complete: false }).ok, false);
  assert.match(readinessMessage({ startersCount: 10, complete: false }).text, /Il manque 1 titulaire :/);
  assert.match(readinessMessage({ startersCount: 11, complete: false }).text, /gardien/);
  const withoutBench = readinessMessage({ startersCount: 11, benchCount: 5, complete: true });
  assert.equal(withoutBench.ok, true);
  assert.match(withoutBench.text, /2 remplaçants/);
});

test("the championship is offered only with accounts, and local mode has no league routes", async () => {
  const cloud = await startCloud(async () => json({}));
  assert.equal((await (await fetch(`${cloud}/api/auth/config`)).json()).championship, true);
  const app = createAppServer({ dbPath: ":memory:" });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push(app);
  const local = `http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await (await fetch(`${local}/api/auth/config`)).json()).championship, false);
  assert.equal((await fetch(`${local}/api/league`)).status, 404);
});

test("league routes call the database functions as the signed-in user and add photos to frozen teams", async () => {
  const calls = [];
  const card = { id: "c1", playerId: "p1", name: "Gabe Keeper", position: "GK", rating: 80, rarity: "RARE" };
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.includes("/rest/v1/rpc/")) {
      const name = url.split("/rpc/")[1];
      calls.push({ name, auth: options.headers.Authorization, body: options.body });
      if (name === "matchlight_league_overview") {
        return json({ now: "2026-12-03T10:00:00Z", league: { id: "l" }, nextMatch: { myLineup: null, opponentLineup: { formation: "4-3-3", starters: [card, null], bench: [null] } } });
      }
      if (name === "matchlight_player_images") return json([{ player_id: "p1", image_path: "p1.png" }]);
      if (name === "matchlight_card_images") return json([]);
      if (name === "matchlight_league_join") return json(null);
      if (name === "matchlight_league_match") return json({ id: 7, homeLineup: null, awayLineup: { starters: [card], bench: [] } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const base = await startCloud(fetchImpl);
  const cookie = { Cookie: "matchlight_access=tok; matchlight_refresh=ref" };
  const overview = await (await fetch(`${base}/api/league`, { headers: cookie })).json();
  const starters = overview.nextMatch.opponentLineup.starters;
  assert.match(starters[0].imageUrl, /player-images\/p1\.png$/);
  assert.equal(starters[1], null);
  assert.equal(overview.nextMatch.myLineup, null);

  assert.equal((await fetch(`${base}/api/league/join`, { method: "POST", headers: cookie, body: "{}" })).status, 200);
  const detail = await (await fetch(`${base}/api/league/matches/7`, { headers: cookie })).json();
  assert.match(detail.awayLineup.starters[0].imageUrl, /p1\.png$/);
  assert.equal((await fetch(`${base}/api/league/matches/abc`, { headers: cookie })).status, 404);
  assert.equal((await fetch(`${base}/api/league`)).status, 401);
  assert.ok(calls.filter((c) => c.name.startsWith("matchlight_league")).every((c) => c.auth === "Bearer tok"));
  assert.deepEqual(JSON.parse(calls.find((c) => c.name === "matchlight_league_match").body), { p_match_id: 7 });
});

test("a refused lineup save because of the freeze surfaces as a conflict with the message", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth/v1/user")) return json(user);
    if (url.endsWith("/rpc/matchlight_save_lineup")) {
      return json({ code: "P0001", message: "Ton équipe est verrouillée jusqu’à ton prochain match." }, 400);
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const base = await startCloud(fetchImpl);
  const response = await fetch(`${base}/api/lineup`, {
    method: "PUT",
    headers: { Cookie: "matchlight_access=tok; matchlight_refresh=ref", "Content-Type": "application/json" },
    body: JSON.stringify({ formation: "4-3-3", starters: Array(11).fill(null), bench: Array(7).fill(null) })
  });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /verrouillée/);
});
