import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

const SECRET = "sb_secret_test-key";
const PUBLIC_PREFIX = "https://example.supabase.co/storage/v1/object/public/player-images/";
const OBJECT_PREFIX = "https://example.supabase.co/storage/v1/object/player-images/";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(16, 7)]);
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const running = [];
afterEach(async () => {
  for (const app of running.splice(0)) {
    await new Promise((resolve) => app.server.close(resolve));
  }
});

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

function cardRow(playerId, id = `${playerId}-card`) {
  return {
    id, playerId, name: "Test Player", nationality: "Testland", position: "CM", rating: 70,
    rarity: "COMMON", clubId: "test-club", club: "Test Club", league: "Test League", edition: "2026/27",
    pace: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60, physical: 60, ownedCount: 1
  };
}

// `handle(url, options)` answers the Supabase calls a test cares about and
// returns undefined for anything else, which then fails the test loudly.
async function start({ email = "admin@example.test", env = {}, handle = () => undefined } = {}) {
  const user = { id: "3e51e08a-518e-4d27-9482-ff95db7e2bb4", email, email_confirmed_at: "2026-01-01T00:00:00Z" };
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method || "GET", headers: options.headers || {}, body: options.body });
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      return json({ access_token: "access-test-token", refresh_token: "refresh-test-token", expires_in: 3600, user });
    }
    if (url.endsWith("/auth/v1/user")) return json(user);
    const answer = handle(url.split("?")[0], options);
    if (answer) return answer;
    throw new Error(`Unexpected Supabase request: ${options.method || "GET"} ${url}`);
  };
  const app = createAppServer({
    env: {
      STORAGE_MODE: "supabase",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "public-test-key",
      SUPABASE_SECRET_KEY: SECRET,
      SUPABASE_CATALOG_ADMIN_EMAIL: "admin@example.test",
      ...env
    },
    fetchImpl
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  running.push(app);
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "example-password" })
  });
  const access = login.headers.get("set-cookie").match(/matchlight_access=([^;,]+)/)[1];
  const headers = (extra = {}) => ({ Cookie: `matchlight_access=${access}`, ...extra });
  return { baseUrl, calls, headers };
}

const storageCalls = (calls) => calls.filter((call) => call.url.includes("/storage/v1/"));
const rpcCalls = (calls, name) => calls.filter((call) => call.url.endsWith(`/rest/v1/rpc/${name}`));

test("an admin uploads a photo to Storage with the secret key, links it and removes the old file", async () => {
  const previousPath = "pl-test-1/11111111-1111-4111-8111-111111111111.jpg";
  const { baseUrl, calls, headers } = await start({
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && ["POST", "DELETE"].includes(options.method)) return json({ Key: "ok" });
      if (url.endsWith("/rest/v1/rpc/matchlight_set_player_image")) return json(previousPath);
    }
  });

  const response = await fetch(`${baseUrl}/api/players/pl-test-1/image`, {
    method: "PUT",
    headers: headers({ "Content-Type": "application/octet-stream" }),
    body: PNG
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.playerId, "pl-test-1");
  assert.match(payload.imageUrl, new RegExp(`^${PUBLIC_PREFIX}pl-test-1/${UUID}\\.png$`));

  const [upload, removal] = storageCalls(calls);
  assert.equal(upload.method, "POST");
  assert.ok(upload.url.startsWith(`${OBJECT_PREFIX}pl-test-1/`));
  assert.equal(upload.headers.apikey, SECRET);
  assert.equal(upload.headers.Authorization, undefined);
  // The type comes from the file's bytes, not from the declared Content-Type.
  assert.equal(upload.headers["Content-Type"], "image/png");
  assert.equal(upload.headers["x-upsert"], "false");
  assert.ok(Buffer.from(upload.body).equals(PNG));

  const [link] = rpcCalls(calls, "matchlight_set_player_image");
  assert.equal(link.headers.apikey, SECRET);
  assert.deepEqual(JSON.parse(link.body), {
    p_player_id: "pl-test-1",
    p_image_path: payload.imageUrl.slice(PUBLIC_PREFIX.length)
  });

  assert.equal(removal.method, "DELETE");
  assert.equal(removal.url, `${OBJECT_PREFIX}${previousPath}`);
});

test("JPEG and WebP files are accepted and legacy JWT service keys also send Authorization", async () => {
  const legacyKey = "eyJ.legacy.service-role";
  const { baseUrl, calls, headers } = await start({
    env: { SUPABASE_SECRET_KEY: legacyKey },
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && options.method === "POST") return json({ Key: "ok" });
      if (url.endsWith("/rest/v1/rpc/matchlight_set_player_image")) return json(null);
    }
  });
  for (const [bytes, extension] of [[JPEG, "jpg"], [WEBP, "webp"]]) {
    const response = await fetch(`${baseUrl}/api/players/pl-test-2/image`, {
      method: "PUT", headers: headers({ "Content-Type": "image/whatever" }), body: bytes
    });
    assert.equal(response.status, 200);
    assert.match((await response.json()).imageUrl, new RegExp(`\\.${extension}$`));
  }
  const [upload] = storageCalls(calls);
  assert.equal(upload.headers.apikey, legacyKey);
  assert.equal(upload.headers.Authorization, `Bearer ${legacyKey}`);
  // Nothing was linked before, so nothing is deleted.
  assert.equal(storageCalls(calls).filter((call) => call.method === "DELETE").length, 0);
});

test("only the admin account can change photos, and nothing reaches Storage otherwise", async () => {
  const { baseUrl, calls, headers } = await start({ email: "someone@example.test" });
  const put = await fetch(`${baseUrl}/api/players/pl-test-1/image`, {
    method: "PUT", headers: headers({ "Content-Type": "image/png" }), body: PNG
  });
  const del = await fetch(`${baseUrl}/api/players/pl-test-1/image`, { method: "DELETE", headers: headers() });
  assert.equal(put.status, 403);
  assert.equal(del.status, 403);
  assert.equal(storageCalls(calls).length, 0);
  assert.equal(rpcCalls(calls, "matchlight_set_player_image").length, 0);
});

test("photo management reports a missing server secret key", async () => {
  const { baseUrl, calls, headers } = await start({ env: { SUPABASE_SECRET_KEY: "" } });
  const response = await fetch(`${baseUrl}/api/players/pl-test-1/image`, {
    method: "PUT", headers: headers({ "Content-Type": "image/png" }), body: PNG
  });
  assert.equal(response.status, 503);
  assert.equal(storageCalls(calls).length, 0);
});

test("invalid uploads are refused before Storage is contacted", async () => {
  const { baseUrl, calls, headers } = await start();
  const put = (path, body, type = "image/png") => fetch(`${baseUrl}${path}`, {
    method: "PUT", headers: headers({ "Content-Type": type }), body
  });

  // Declared as PNG, but the bytes are text (and SVG is never accepted).
  assert.equal((await put("/api/players/pl-test-1/image", "not an image")).status, 415);
  assert.equal((await put("/api/players/pl-test-1/image", "<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml")).status, 415);
  assert.equal((await put("/api/players/pl-test-1/image", Buffer.alloc(0))).status, 415);
  // Over the 2 MB limit.
  const oversized = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  assert.equal((await put("/api/players/pl-test-1/image", oversized)).status, 413);
  // Player ids are restricted to letters, digits and hyphens.
  assert.equal((await put("/api/players/bad%20id!/image", PNG)).status, 400);
  assert.equal((await put("/api/players/%E0%A4%A/image", PNG)).status, 400);

  assert.equal(storageCalls(calls).length, 0);
  assert.equal(rpcCalls(calls, "matchlight_set_player_image").length, 0);
});

test("the uploaded file is removed again when linking it to the player fails", async () => {
  const { baseUrl, calls, headers } = await start({
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && ["POST", "DELETE"].includes(options.method)) return json({ Key: "ok" });
      if (url.endsWith("/rest/v1/rpc/matchlight_set_player_image")) {
        return json({ code: "22023", message: "Unknown player." }, 400);
      }
    }
  });
  const response = await fetch(`${baseUrl}/api/players/no-such-player/image`, {
    method: "PUT", headers: headers({ "Content-Type": "image/png" }), body: PNG
  });
  assert.equal(response.status, 400);
  const [upload, cleanup] = storageCalls(calls);
  assert.equal(upload.method, "POST");
  assert.equal(cleanup.method, "DELETE");
  assert.equal(cleanup.url, upload.url);
});

test("a failed Storage upload is reported and never linked", async () => {
  const { baseUrl, calls, headers } = await start({
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && options.method === "POST") return json({ message: "boom" }, 500);
    }
  });
  const response = await fetch(`${baseUrl}/api/players/pl-test-1/image`, {
    method: "PUT", headers: headers({ "Content-Type": "image/png" }), body: PNG
  });
  assert.equal(response.status, 502);
  assert.equal(rpcCalls(calls, "matchlight_set_player_image").length, 0);
});

test("removing a photo unlinks the player and deletes the stored file", async () => {
  const previousPath = "pl-test-1/22222222-2222-4222-8222-222222222222.png";
  const { baseUrl, calls, headers } = await start({
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && options.method === "DELETE") return json({ message: "Successfully deleted" });
      if (url.endsWith("/rest/v1/rpc/matchlight_set_player_image")) return json(previousPath);
    }
  });
  const response = await fetch(`${baseUrl}/api/players/pl-test-1/image`, { method: "DELETE", headers: headers() });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { playerId: "pl-test-1", imageUrl: null });
  assert.deepEqual(JSON.parse(rpcCalls(calls, "matchlight_set_player_image")[0].body), {
    p_player_id: "pl-test-1", p_image_path: null
  });
  const [removal] = storageCalls(calls);
  assert.equal(removal.method, "DELETE");
  assert.equal(removal.url, `${OBJECT_PREFIX}${previousPath}`);
});

test("catalog, collection and opened packs carry the photo URL of each player", async () => {
  const imagePath = "p-with-photo/33333333-3333-4333-8333-333333333333.webp";
  const { baseUrl, headers } = await start({
    handle: (url) => {
      if (url.endsWith("/rest/v1/rpc/matchlight_player_images")) {
        return json([{ player_id: "p-with-photo", image_path: imagePath }]);
      }
      if (url.endsWith("/rest/v1/rpc/matchlight_card_images")) return json([]);
      if (url.endsWith("/rest/v1/rpc/matchlight_catalog")) {
        return json([cardRow("p-with-photo"), cardRow("p-without-photo")]);
      }
      if (url.endsWith("/rest/v1/rpc/matchlight_collection")) return json([cardRow("p-with-photo")]);
      if (url.endsWith("/rest/v1/rpc/matchlight_open_pack")) {
        return json({
          packId: "pack-1", credits: 850, source: "paid", cost: 350, dailyPacksRemaining: 5, dailyPacksLimit: 5,
          cards: [
            { id: "c1", playerId: "p-with-photo", name: "A", rarity: "COMMON" },
            { id: "c2", playerId: "p-without-photo", name: "B", rarity: "COMMON" }
          ]
        });
      }
    }
  });
  const expected = `${PUBLIC_PREFIX}${imagePath}`;

  const catalog = await (await fetch(`${baseUrl}/api/catalog`, { headers: headers() })).json();
  assert.equal(catalog.cards[0].imageUrl, expected);
  assert.equal("imageUrl" in catalog.cards[1], false);

  const collection = await (await fetch(`${baseUrl}/api/collection`, { headers: headers() })).json();
  assert.equal(collection.cards[0].imageUrl, expected);
  assert.equal(collection.cards[0].ownedCount, 1);

  const pack = await (await fetch(`${baseUrl}/api/packs/open`, {
    method: "POST", headers: headers({ "Content-Type": "application/json" }), body: "{}"
  })).json();
  assert.equal(pack.cards[0].imageUrl, expected);
  assert.equal("imageUrl" in pack.cards[1], false);
});

test("the game keeps working with initials when the photo lookup is unavailable", async () => {
  const { baseUrl, headers } = await start({
    handle: (url) => {
      if (url.endsWith("/rest/v1/rpc/matchlight_player_images")) {
        return json({ code: "PGRST202", message: "Could not find the function" }, 404);
      }
      if (url.endsWith("/rest/v1/rpc/matchlight_catalog")) return json([cardRow("p-1")]);
    }
  });
  const response = await fetch(`${baseUrl}/api/catalog`, { headers: headers() });
  assert.equal(response.status, 200);
  const catalog = await response.json();
  assert.equal(catalog.cards.length, 1);
  assert.equal("imageUrl" in catalog.cards[0], false);
});

const MBAPPE_2017 = "l1-2017-18-kylian-mbapp-fecf72084c56ea8f";
const MBAPPE_2025 = "es-2025-26-kylian-mbappe-ca8e70b97a8856";

test("an admin uploads a photo for one season (one card) without touching the player's photo", async () => {
  const previousPath = `cards/${MBAPPE_2017}/44444444-4444-4444-8444-444444444444.jpg`;
  const { baseUrl, calls, headers } = await start({
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && ["POST", "DELETE"].includes(options.method)) return json({ Key: "ok" });
      if (url.endsWith("/rest/v1/rpc/matchlight_set_card_image")) return json(previousPath);
    }
  });
  const response = await fetch(`${baseUrl}/api/cards/${MBAPPE_2017}/image`, {
    method: "PUT", headers: headers({ "Content-Type": "image/png" }), body: PNG
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.cardId, MBAPPE_2017);
  assert.equal("playerId" in payload, false);
  assert.match(payload.imageUrl, new RegExp(`^${PUBLIC_PREFIX}cards/${MBAPPE_2017}/${UUID}\\.png$`));

  const [upload, removal] = storageCalls(calls);
  assert.ok(upload.url.startsWith(`${OBJECT_PREFIX}cards/${MBAPPE_2017}/`));
  assert.deepEqual(JSON.parse(rpcCalls(calls, "matchlight_set_card_image")[0].body), {
    p_card_id: MBAPPE_2017,
    p_image_path: payload.imageUrl.slice(PUBLIC_PREFIX.length)
  });
  assert.equal(rpcCalls(calls, "matchlight_set_player_image").length, 0);
  assert.equal(removal.method, "DELETE");
  assert.equal(removal.url, `${OBJECT_PREFIX}${previousPath}`);
});

test("season photos are admin-only, validate the card id and can be removed", async () => {
  const outsider = await start({ email: "someone@example.test" });
  const put = await fetch(`${outsider.baseUrl}/api/cards/${MBAPPE_2017}/image`, {
    method: "PUT", headers: outsider.headers({ "Content-Type": "image/png" }), body: PNG
  });
  const del = await fetch(`${outsider.baseUrl}/api/cards/${MBAPPE_2017}/image`, { method: "DELETE", headers: outsider.headers() });
  assert.equal(put.status, 403);
  assert.equal(del.status, 403);
  assert.equal(storageCalls(outsider.calls).length, 0);
  assert.equal(rpcCalls(outsider.calls, "matchlight_set_card_image").length, 0);

  const previousPath = `cards/${MBAPPE_2025}/55555555-5555-4555-8555-555555555555.webp`;
  const admin = await start({
    handle: (url, options) => {
      if (url.startsWith(OBJECT_PREFIX) && options.method === "DELETE") return json({ message: "Successfully deleted" });
      if (url.endsWith("/rest/v1/rpc/matchlight_set_card_image")) return json(previousPath);
    }
  });
  const invalid = await fetch(`${admin.baseUrl}/api/cards/bad%20id!/image`, {
    method: "PUT", headers: admin.headers({ "Content-Type": "image/png" }), body: PNG
  });
  assert.equal(invalid.status, 400);
  assert.equal(storageCalls(admin.calls).length, 0);

  const removed = await fetch(`${admin.baseUrl}/api/cards/${MBAPPE_2025}/image`, { method: "DELETE", headers: admin.headers() });
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { cardId: MBAPPE_2025, imageUrl: null });
  assert.deepEqual(JSON.parse(rpcCalls(admin.calls, "matchlight_set_card_image")[0].body), {
    p_card_id: MBAPPE_2025, p_image_path: null
  });
  assert.equal(storageCalls(admin.calls)[0].url, `${OBJECT_PREFIX}${previousPath}`);
});

test("a season photo wins over the player's shared photo, which stays the default for other seasons", async () => {
  const shared = "pl-mbappe/66666666-6666-4666-8666-666666666666.png";
  const season = `cards/${MBAPPE_2017}/77777777-7777-4777-8777-777777777777.jpg`;
  const soloSeason = "cards/solo-card/88888888-8888-4888-8888-888888888888.webp";
  const rows = [
    cardRow("pl-mbappe", MBAPPE_2017),
    cardRow("pl-mbappe", MBAPPE_2025),
    cardRow("pl-solo", "solo-card"),
    cardRow("pl-none", "plain-card")
  ];
  const { baseUrl, headers } = await start({
    handle: (url) => {
      if (url.endsWith("/rest/v1/rpc/matchlight_player_images")) return json([{ player_id: "pl-mbappe", image_path: shared }]);
      if (url.endsWith("/rest/v1/rpc/matchlight_card_images")) {
        return json([
          { card_id: MBAPPE_2017, image_path: season },
          { card_id: "solo-card", image_path: soloSeason }
        ]);
      }
      if (url.endsWith("/rest/v1/rpc/matchlight_catalog") || url.endsWith("/rest/v1/rpc/matchlight_collection")) return json(rows);
      if (url.endsWith("/rest/v1/rpc/matchlight_open_pack")) {
        return json({
          packId: "pack-1", credits: 850, source: "paid", cost: 350, dailyPacksRemaining: 5, dailyPacksLimit: 5,
          cards: rows.map((row) => ({ id: row.id, playerId: row.playerId, name: row.name, rarity: "COMMON" }))
        });
      }
    }
  });

  const assertPhotos = (cards) => {
    const byId = Object.fromEntries(cards.map((card) => [card.id, card]));
    // The 2017/18 card has its own photo; the shared one is still reported next to it.
    assert.equal(byId[MBAPPE_2017].imageUrl, `${PUBLIC_PREFIX}${season}`);
    assert.equal(byId[MBAPPE_2017].cardImageUrl, `${PUBLIC_PREFIX}${season}`);
    assert.equal(byId[MBAPPE_2017].playerImageUrl, `${PUBLIC_PREFIX}${shared}`);
    // The 2025/26 card has none of its own, so it shows the player's shared photo.
    assert.equal(byId[MBAPPE_2025].imageUrl, `${PUBLIC_PREFIX}${shared}`);
    assert.equal("cardImageUrl" in byId[MBAPPE_2025], false);
    assert.equal(byId[MBAPPE_2025].playerImageUrl, `${PUBLIC_PREFIX}${shared}`);
    assert.notEqual(byId[MBAPPE_2017].imageUrl, byId[MBAPPE_2025].imageUrl);
    // A season photo alone, and a card without any photo.
    assert.equal(byId["solo-card"].imageUrl, `${PUBLIC_PREFIX}${soloSeason}`);
    assert.equal("playerImageUrl" in byId["solo-card"], false);
    assert.equal("imageUrl" in byId["plain-card"], false);
  };

  assertPhotos((await (await fetch(`${baseUrl}/api/catalog`, { headers: headers() })).json()).cards);
  assertPhotos((await (await fetch(`${baseUrl}/api/collection`, { headers: headers() })).json()).cards);
  assertPhotos((await (await fetch(`${baseUrl}/api/packs/open`, {
    method: "POST", headers: headers({ "Content-Type": "application/json" }), body: "{}"
  })).json()).cards);
});

test("photos still show when only one of the two photo lookups fails", async () => {
  const shared = "pl-1/99999999-9999-4999-8999-999999999999.png";
  const season = `cards/card-1/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png`;
  const lookup = (failing) => async () => {
    const { baseUrl, headers } = await start({
      handle: (url) => {
        const failed = url.endsWith(`/rest/v1/rpc/${failing}`);
        if (url.endsWith("/rest/v1/rpc/matchlight_player_images")) {
          return failed ? json({ code: "PGRST202" }, 404) : json([{ player_id: "pl-1", image_path: shared }]);
        }
        if (url.endsWith("/rest/v1/rpc/matchlight_card_images")) {
          return failed ? json({ code: "PGRST202" }, 404) : json([{ card_id: "card-1", image_path: season }]);
        }
        if (url.endsWith("/rest/v1/rpc/matchlight_catalog")) return json([cardRow("pl-1", "card-1"), cardRow("pl-1", "card-2")]);
      }
    });
    const response = await fetch(`${baseUrl}/api/catalog`, { headers: headers() });
    assert.equal(response.status, 200);
    return Object.fromEntries((await response.json()).cards.map((card) => [card.id, card]));
  };

  const withoutSeasonPhotos = await lookup("matchlight_card_images")();
  assert.equal(withoutSeasonPhotos["card-1"].imageUrl, `${PUBLIC_PREFIX}${shared}`);
  const withoutPlayerPhotos = await lookup("matchlight_player_images")();
  assert.equal(withoutPlayerPhotos["card-1"].imageUrl, `${PUBLIC_PREFIX}${season}`);
  assert.equal("imageUrl" in withoutPlayerPhotos["card-2"], false);
});

test("only the admin with a server key is told it can manage photos", async () => {
  const state = { credits: 1200, collectionCount: 0, catalogCount: 1, dailyPacksRemaining: 5, dailyPacksLimit: 5 };
  const handle = (url) => (url.endsWith("/rest/v1/rpc/matchlight_state") ? json(state) : undefined);
  const read = async (options) => {
    const { baseUrl, headers } = await start({ ...options, handle });
    return (await fetch(`${baseUrl}/api/state`, { headers: headers() })).json();
  };
  assert.equal((await read({})).canManageImages, true);
  assert.equal((await read({ email: "someone@example.test" })).canManageImages, false);
  assert.equal((await read({ env: { SUPABASE_SECRET_KEY: "" } })).canManageImages, false);
});
