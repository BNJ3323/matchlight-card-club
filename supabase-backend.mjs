import { randomUUID } from "node:crypto";
import { emptyLineup, normalizeLineup } from "./lineup-domain.mjs";
import { findPackType } from "./public/pack-types.js";
import { describeRequest } from "./alerts.mjs";
import { normalizeCard, parseCatalogSearch, presentCard, POSITIONS, RARITIES } from "./card-domain.mjs";

const MAX_BODY_BYTES = 16_000_000;
const MAX_JSON_BYTES = 1_000_000;
const MAX_CARDS = 20_000;
const IMPORT_BATCH_SIZE = 200;
const IMAGE_BUCKET = "player-images";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/i;
const IMAGE_ROUTE = /^\/api\/(players|cards)\/([^/]+)\/image$/;
// A photo can belong to a player (the default for every season) or to one card,
// which is that player in one season. A card photo wins over the player photo.
const IMAGE_SCOPES = {
  players: {
    idKey: "playerId", rpc: "matchlight_set_player_image", param: "p_player_id",
    folder: "", invalid: "Identifiant de joueur invalide."
  },
  cards: {
    idKey: "cardId", rpc: "matchlight_set_card_image", param: "p_card_id",
    folder: "cards/", invalid: "Identifiant de carte invalide."
  }
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      throw Object.assign(new Error("Request body exceeds 16 MB."), { status: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 });
  }
}

async function readBinary(request, maxBytes) {
  const tooLarge = () => Object.assign(
    new Error(`L’image dépasse ${maxBytes / 1024 / 1024} Mo.`),
    { status: 413 }
  );
  if (Number(request.headers["content-length"] || 0) > maxBytes) throw tooLarge();
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// The file's own bytes decide its type; the declared Content-Type is not trusted.
// SVG is deliberately unsupported because it can carry scripts.
function sniffImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", extension: "jpg" };
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: "image/png", extension: "png" };
  }
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    return { mime: "image/webp", extension: "webp" };
  }
  return null;
}

export function toDatabaseCard(card) {
  return {
    id: card.id,
    player_id: card.playerId,
    player_name: card.name,
    nationality: card.nationality,
    club_id: card.clubId,
    club_name: card.club,
    league: card.league,
    edition: card.edition,
    position: card.position,
    rating: card.rating,
    rarity: card.rarity,
    pace: card.stats.pace,
    shooting: card.stats.shooting,
    passing: card.stats.passing,
    dribbling: card.stats.dribbling,
    defending: card.stats.defending,
    physical: card.stats.physical,
    source_title: card.sourceTitle,
    source_revision: card.sourceRevision,
    source_url: card.sourceUrl,
    source_language: card.sourceLanguage,
    source_confidence: card.sourceConfidence
  };
}

function normalizeError(error, response) {
  const status = error.code === "P0001"
    ? 409
    : error.code === "22023"
      ? 400
      : response.status >= 400 && response.status < 500
        ? response.status
        : 502;
  return Object.assign(new Error(error.message || "Supabase request failed."), { status });
}

export function createSupabaseApiHandler({
  supabaseUrl,
  anonKey,
  serviceRoleKey = "",
  rosterSources = [],
  catalogAdminEmail = "",
  onAlert = () => {},
  fetchImpl = fetch
}) {
  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const adminEmail = catalogAdminEmail.trim().toLowerCase();
  // The admin is recognised by e-mail, and only once that address is confirmed with Supabase Auth.
  const isAdmin = (user) => Boolean(
    adminEmail && user?.email?.toLowerCase() === adminEmail && (user.email_confirmed_at || user.confirmed_at)
  );

  function storagePath(path) {
    return path.split("/").map(encodeURIComponent).join("/");
  }

  function publicImageUrl(path) {
    return `${baseUrl}/storage/v1/object/public/${IMAGE_BUCKET}/${storagePath(path)}`;
  }

  function storageHeaders(extra = {}) {
    const headers = { apikey: serviceRoleKey, ...extra };
    // New-style secret keys (sb_secret_...) are not JWTs: the gateway adds the
    // Authorization header itself. Legacy service_role keys are JWTs.
    if (serviceRoleKey.startsWith("eyJ")) headers.Authorization = `Bearer ${serviceRoleKey}`;
    return headers;
  }

  async function uploadImage(path, bytes, mime) {
    let response;
    try {
      response = await fetchImpl(`${baseUrl}/storage/v1/object/${IMAGE_BUCKET}/${storagePath(path)}`, {
        method: "POST",
        // Every upload gets a fresh path, so the object never changes and can be cached for good.
        headers: storageHeaders({ "Content-Type": mime, "Cache-Control": "max-age=31536000", "x-upsert": "false" }),
        body: bytes
      });
    } catch {
      throw Object.assign(new Error("Supabase Storage est momentanément indisponible."), { status: 502 });
    }
    if (!response.ok) {
      await response.text().catch(() => "");
      throw Object.assign(new Error("L’image n’a pas pu être enregistrée dans Supabase Storage."), {
        status: response.status === 413 ? 413 : 502
      });
    }
  }

  // Best effort: a leftover object is harmless, so a failed delete never fails the request.
  async function deleteImage(path) {
    try {
      const response = await fetchImpl(`${baseUrl}/storage/v1/object/${IMAGE_BUCKET}/${storagePath(path)}`, {
        method: "DELETE",
        headers: storageHeaders()
      });
      await response.text().catch(() => "");
    } catch {
      // ignored on purpose
    }
  }

  function canManageImages(user) {
    return Boolean(serviceRoleKey && isAdmin(user));
  }

  // Photos are decoration: if they cannot be read (for instance the schema upgrade
  // has not been run yet) the game keeps working and cards fall back to initials.
  async function loadImageUrls(accessToken) {
    const read = async (name, key) => {
      try {
        const rows = await rpc(name, {}, { accessToken });
        if (!Array.isArray(rows)) return new Map();
        return new Map(rows.map((row) => [row[key], publicImageUrl(row.image_path)]));
      } catch {
        return new Map();
      }
    };
    const [players, cards] = await Promise.all([
      read("matchlight_player_images", "player_id"),
      read("matchlight_card_images", "card_id")
    ]);
    return { players, cards };
  }

  // imageUrl is the photo to show: the card's own, else the player's default.
  // The two sources are also passed along so the sheet can tell them apart.
  function attachImages(cards, images) {
    if (images.players.size === 0 && images.cards.size === 0) return cards;
    return cards.map((card) => {
      const cardImageUrl = images.cards.get(card.id);
      const playerImageUrl = images.players.get(card.playerId);
      if (!cardImageUrl && !playerImageUrl) return card;
      return {
        ...card,
        imageUrl: cardImageUrl ?? playerImageUrl,
        ...(cardImageUrl ? { cardImageUrl } : {}),
        ...(playerImageUrl ? { playerImageUrl } : {})
      };
    });
  }

  // Frozen lineups carry card ids and names; add the photos like everywhere else.
  function withLineupImages(lineup, images) {
    if (!lineup) return lineup;
    return {
      ...lineup,
      starters: attachImages((lineup.starters || []).map((card) => card || { id: null }), images)
        .map((card) => (card.id ? card : null)),
      bench: attachImages((lineup.bench || []).map((card) => card || { id: null }), images)
        .map((card) => (card.id ? card : null))
    };
  }

  async function handleLeague(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/league") {
      const [overview, images] = await Promise.all([
        rpc("matchlight_league_overview", {}, { accessToken }),
        loadImageUrls(accessToken)
      ]);
      if (overview.nextMatch) {
        overview.nextMatch.myLineup = withLineupImages(overview.nextMatch.myLineup, images);
        overview.nextMatch.opponentLineup = withLineupImages(overview.nextMatch.opponentLineup, images);
      }
      return sendJson(response, 200, overview);
    }
    // Every signed-in player can see who is waiting and the lineups in the queue.
    const queueRoute = url.pathname.match(/^\/api\/league\/queue(?:\/([0-9a-f-]{36}))?$/);
    if (request.method === "GET" && queueRoute) {
      if (!queueRoute[1]) {
        const members = await rpc("matchlight_league_queue_admin", {}, { accessToken });
        return sendJson(response, 200, { members });
      }
      const [team, images] = await Promise.all([
        rpc("matchlight_league_queue_team", { p_account: queueRoute[1] }, { accessToken }),
        loadImageUrls(accessToken)
      ]);
      if (!team) throw Object.assign(new Error("Ce club n'est pas dans la file d'attente."), { status: 404 });
      return sendJson(response, 200, withLineupImages(team, images));
    }
    if (request.method === "POST" && url.pathname === "/api/league/join") {
      await rpc("matchlight_league_join", {}, { accessToken });
      return sendJson(response, 200, { joined: true });
    }
    const matchRoute = url.pathname.match(/^\/api\/league\/matches\/(\d{1,15})$/);
    if (request.method === "GET" && matchRoute) {
      const [match, images] = await Promise.all([
        rpc("matchlight_league_match", { p_match_id: Number(matchRoute[1]) }, { accessToken }),
        loadImageUrls(accessToken)
      ]);
      match.homeLineup = withLineupImages(match.homeLineup, images);
      match.awayLineup = withLineupImages(match.awayLineup, images);
      return sendJson(response, 200, match);
    }
    throw Object.assign(new Error("Route introuvable."), { status: 404 });
  }

  function dayKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  // Marketplace: every rule (escrow, 2 -> 1 copies, credits) lives in the database functions.
  // The live market polls every few seconds: photos change rarely, so they are cached for 30 s per session.
  const marketImageCache = new Map();
  async function marketImages(accessToken) {
    const hit = marketImageCache.get(accessToken);
    if (hit && Date.now() - hit.at < 30_000) return hit.images;
    const images = await loadImageUrls(accessToken);
    if (marketImageCache.size > 200) marketImageCache.clear();
    marketImageCache.set(accessToken, { at: Date.now(), images });
    return images;
  }

  async function handleMarket(request, response, url, accessToken) {
    const params = url.searchParams;
    if (request.method === "GET" && url.pathname === "/api/market") {
      const allowedSorts = ["recent", "price-asc", "price-desc", "rating-desc"];
      const sort = allowedSorts.includes(params.get("sort")) ? params.get("sort") : "recent";
      const limit = Math.min(Math.max(Number.parseInt(params.get("limit"), 10) || 20, 1), 50);
      const offset = Math.max(Number.parseInt(params.get("offset"), 10) || 0, 0);
      const [result, images] = await Promise.all([
        rpc("matchlight_market_browse", {
          p_search: String(params.get("q") ?? "").slice(0, 80),
          p_position: ["GK", "DF", "MF", "FW"].includes(params.get("position")) ? params.get("position") : "",
          p_rarity: ["COMMON", "RARE", "ELITE", "ICONIC"].includes(params.get("rarity")) ? params.get("rarity") : "",
          p_sort: sort,
          p_limit: limit,
          p_offset: offset
        }, { accessToken }),
        marketImages(accessToken)
      ]);
      result.items = (result.items ?? []).map((item) => ({ ...item, card: attachImages([item.card], images)[0] }));
      return sendJson(response, 200, result);
    }
    if (request.method === "GET" && url.pathname === "/api/market/mine") {
      return sendJson(response, 200, await rpc("matchlight_market_mine", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/market/list") {
      const payload = await readJson(request);
      const price = Number(payload?.price);
      if (typeof payload?.cardId !== "string" || !payload.cardId || payload.cardId.length > 200
        || !Number.isInteger(price) || price < 1 || price > 10_000_000) {
        throw Object.assign(new Error("Choisis une carte et un prix entier de 1 à 10 000 000 crédits."), { status: 400 });
      }
      return sendJson(response, 201, await rpc("matchlight_market_list", { p_card_id: payload.cardId, p_price: price }, { accessToken }));
    }
    const action = url.pathname.match(/^\/api\/market\/(buy|cancel)$/);
    if (request.method === "POST" && action) {
      const payload = await readJson(request);
      if (typeof payload?.listingId !== "string" || !/^[0-9a-f-]{36}$/i.test(payload.listingId)) {
        throw Object.assign(new Error("Annonce invalide."), { status: 400 });
      }
      const name = action[1] === "buy" ? "matchlight_market_buy" : "matchlight_market_cancel";
      return sendJson(response, 200, await rpc(name, { p_listing: payload.listingId }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  async function rpcSend(name, payload, { accessToken, serviceRole = false, range = null } = {}) {
    const key = serviceRole ? serviceRoleKey : anonKey;
    const headers = {
      apikey: key,
      "Content-Type": "application/json"
    };
    // Pages use limit/offset in the query string, as supabase-js does for rpc().range(): a Range
    // header is ignored on POST calls, which made every page repeat the first one.
    if (range) headers.Prefer = "count=exact";
    if (!serviceRole || serviceRoleKey.startsWith("eyJ")) {
      headers.Authorization = `Bearer ${serviceRole ? serviceRoleKey : accessToken}`;
    }
    let response;
    try {
      response = await fetchImpl(`${baseUrl}/rest/v1/rpc/${name}${range ? `?limit=${range.to - range.from + 1}&offset=${range.from}` : ""}`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload)
      });
    } catch {
      throw Object.assign(new Error("Supabase Data API is temporarily unavailable."), { status: 502 });
    }
    const text = await response.text();
    let result = {};
    if (text) {
      try {
        result = JSON.parse(text);
      } catch {
        throw Object.assign(new Error("Supabase Data API returned an unreadable response."), { status: 502 });
      }
    }
    if (!response.ok) throw normalizeError(result, response);
    return { result, response };
  }

  async function rpc(name, payload, options) {
    return (await rpcSend(name, payload, options)).result;
  }

  // The Data API silently cuts a response at its "max rows" setting (1000 by default), so a
  // collection with more than 1000 distinct cards lost its oldest ones. Read big lists page by
  // page: the first page says how many rows exist, the rest are fetched in parallel batches.
  const PAGE_SIZE = 1000;
  async function rpcAll(name, payload, options) {
    const first = await rpcSend(name, payload, { ...options, range: { from: 0, to: PAGE_SIZE - 1 } });
    const rows = Array.isArray(first.result) ? first.result : [];
    const total = Number((first.response.headers?.get?.("content-range") || "").split("/")[1]);
    if (!Number.isFinite(total) || rows.length === 0 || rows.length >= total) return rows;
    const step = rows.length;
    const offsets = [];
    for (let offset = step; offset < total; offset += step) offsets.push(offset);
    const pages = [rows];
    for (let i = 0; i < offsets.length; i += 4) {
      pages.push(...await Promise.all(offsets.slice(i, i + 4).map(async (offset) => {
        const page = await rpcSend(name, payload, { ...options, range: { from: offset, to: offset + step - 1 } });
        return Array.isArray(page.result) ? page.result : [];
      })));
    }
    return pages.flat();
  }

  return async (request, response, url, user, accessToken) => {
    if (!accessToken) {
      throw Object.assign(new Error("Reconnecte-toi pour accéder à ton club."), { status: 401 });
    }

    if (request.method === "GET" && url.pathname === "/api/state") {
      const state = await rpc("matchlight_state", { p_day_key: dayKey() }, { accessToken });
      return sendJson(response, 200, {
        ...state,
        canImportCatalog: Boolean(serviceRoleKey && isAdmin(user)),
        canManageImages: canManageImages(user)
      });
    }

    const cardRoute = url.pathname.match(/^\/api\/cards\/([a-z0-9][a-z0-9-]{0,63})$/i);
    if (request.method === "GET" && cardRoute) {
      const [rows, images] = await Promise.all([
        rpc("matchlight_card", { p_id: cardRoute[1] }, { accessToken }),
        marketImages(accessToken)
      ]);
      if (!rows.length) throw Object.assign(new Error("Carte introuvable."), { status: 404 });
      return sendJson(response, 200, attachImages(rows.map(presentCard), images)[0]);
    }

    if (request.method === "GET" && url.pathname === "/api/catalog/search") {
      const query = parseCatalogSearch(url.searchParams);
      const [rows, images] = await Promise.all([
        rpc("matchlight_catalog_search", {
          p_search: query.search || null,
          p_position: query.position,
          p_rarity: query.rarity,
          p_league: query.league,
          p_min_rating: query.minRating,
          p_max_rating: query.maxRating,
          p_sort: query.sort,
          p_limit: query.limit,
          p_offset: query.offset
        }, { accessToken }),
        marketImages(accessToken)
      ]);
      return sendJson(response, 200, {
        cards: attachImages(rows.map(presentCard), images),
        total: Number(rows[0]?.total ?? 0),
        offset: query.offset,
        sources: rosterSources
      });
    }

    if (request.method === "GET" && url.pathname === "/api/catalog") {
      const search = url.searchParams.get("search")?.trim() || null;
      const position = POSITIONS.has(url.searchParams.get("position"))
        ? url.searchParams.get("position")
        : null;
      const rarity = RARITIES.has(url.searchParams.get("rarity"))
        ? url.searchParams.get("rarity")
        : null;
      const [rows, images] = await Promise.all([
        rpc("matchlight_catalog", {
          p_search: search,
          p_position: position,
          p_rarity: rarity
        }, { accessToken }),
        loadImageUrls(accessToken)
      ]);
      return sendJson(response, 200, {
        cards: attachImages(rows.map(presentCard), images),
        sources: rosterSources
      });
    }

    if (request.method === "GET" && url.pathname === "/api/collection") {
      const [rows, images] = await Promise.all([
        rpcAll("matchlight_collection", {}, { accessToken }),
        loadImageUrls(accessToken)
      ]);
      // A card is listed once; this also guards against any page being served twice.
      const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()];
      return sendJson(response, 200, {
        cards: attachImages(uniqueRows.map((row) => ({
          ...presentCard(row),
          ownedCount: Number(row.ownedCount)
        })), images)
      });
    }

    if (request.method === "GET" && url.pathname === "/api/daily") {
      return sendJson(response, 200, await rpc("matchlight_daily_status", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/daily/claim") {
      return sendJson(response, 200, await rpc("matchlight_daily_claim", {}, { accessToken }));
    }

    if (url.pathname === "/api/human-check") {
      if (request.method === "GET") return sendJson(response, 200, await rpc("matchlight_human_challenge", {}, { accessToken }));
      if (request.method === "POST") {
        const payload = await readJson(request);
        const answer = Number(payload.answer);
        if (!Number.isInteger(answer) || Math.abs(answer) > 1000) {
          throw Object.assign(new Error("Réponse invalide."), { status: 400 });
        }
        return sendJson(response, 200, await rpc("matchlight_human_check", { p_answer: answer }, { accessToken }));
      }
    }
    if (request.method === "POST" && url.pathname === "/api/presence") {
      await rpc("matchlight_heartbeat", {}, { accessToken });
      response.writeHead(204, { "Cache-Control": "no-store" });
      return response.end();
    }

    if (url.pathname === "/api/profile") {
      if (request.method === "GET") {
        return sendJson(response, 200, await rpc("matchlight_profile", {}, { accessToken }));
      }
      if (request.method === "POST") {
        const payload = await readJson(request);
        const profile = await rpc("matchlight_set_name", {
          p_name: payload.keepEmail ? null : String(payload.name ?? ""),
          p_keep_email: payload.keepEmail === true
        }, { accessToken });
        return sendJson(response, 200, profile);
      }
    }

    if (request.method === "GET" && url.pathname === "/api/lineup") {
      const lineup = await rpc("matchlight_lineup", {}, { accessToken });
      return sendJson(response, 200, lineup?.formation ? lineup : emptyLineup());
    }

    if (request.method === "PUT" && url.pathname === "/api/lineup") {
      const lineup = normalizeLineup(await readJson(request));
      const saved = await rpc("matchlight_save_lineup", {
        p_formation: lineup.formation,
        p_starters: lineup.starters,
        p_bench: lineup.bench
      }, { accessToken });
      return sendJson(response, 200, saved);
    }

    if (url.pathname === "/api/league" || url.pathname.startsWith("/api/league/")) {
      return handleLeague(request, response, url, accessToken);
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/import") {
      if (!isAdmin(user)) {
        onAlert("admin-denied", user?.email || "inconnu", describeRequest(request));
        throw Object.assign(new Error("Seul le compte administrateur peut modifier le catalogue partagé."), { status: 403 });
      }
      if (!serviceRoleKey) {
        throw Object.assign(new Error("L’import du catalogue nécessite la clé secrète Supabase côté serveur."), { status: 503 });
      }
      const payload = await readJson(request, MAX_BODY_BYTES);
      if (!payload || !Array.isArray(payload.cards) || payload.cards.length === 0 || payload.cards.length > MAX_CARDS) {
        throw Object.assign(new Error(`Provide between 1 and ${MAX_CARDS} cards.`), { status: 400 });
      }
      const cards = payload.cards.map(normalizeCard);
      const ids = new Set();
      for (const card of cards) {
        if (ids.has(card.id)) {
          throw Object.assign(new Error(`Duplicate card id in import: ${card.id}.`), { status: 400 });
        }
        ids.add(card.id);
      }
      let imported = 0;
      for (let offset = 0; offset < cards.length; offset += IMPORT_BATCH_SIZE) {
        const batch = cards.slice(offset, offset + IMPORT_BATCH_SIZE).map(toDatabaseCard);
        imported += Number(await rpc("matchlight_import_catalog", { p_cards: batch }, { serviceRole: true }));
      }
      const state = await rpc("matchlight_state", { p_day_key: dayKey() }, { accessToken });
      return sendJson(response, 201, { imported, catalogCount: Number(state.catalogCount) });
    }

    const imageRoute = IMAGE_ROUTE.exec(url.pathname);
    if (imageRoute && (request.method === "PUT" || request.method === "DELETE")) {
      const scope = IMAGE_SCOPES[imageRoute[1]];
      if (!isAdmin(user)) {
        onAlert("admin-denied", user?.email || "inconnu", describeRequest(request));
        throw Object.assign(new Error("Seul le compte administrateur peut modifier les photos des joueurs."), { status: 403 });
      }
      if (!serviceRoleKey) {
        throw Object.assign(new Error("L’import des photos nécessite la clé secrète Supabase côté serveur."), { status: 503 });
      }
      let id;
      try {
        id = decodeURIComponent(imageRoute[2]);
      } catch {
        id = "";
      }
      if (!IMAGE_ID_PATTERN.test(id)) {
        throw Object.assign(new Error(scope.invalid), { status: 400 });
      }

      if (request.method === "DELETE") {
        const previous = await rpc(scope.rpc, {
          [scope.param]: id,
          p_image_path: null
        }, { serviceRole: true });
        if (typeof previous === "string") await deleteImage(previous);
        return sendJson(response, 200, { [scope.idKey]: id, imageUrl: null });
      }

      const bytes = await readBinary(request, MAX_IMAGE_BYTES);
      const type = sniffImageType(bytes);
      if (!type) {
        throw Object.assign(new Error("Format d’image non pris en charge : utilise un fichier JPEG, PNG ou WebP."), { status: 415 });
      }
      const path = `${scope.folder}${id}/${randomUUID()}.${type.extension}`;
      await uploadImage(path, bytes, type.mime);
      let previous;
      try {
        previous = await rpc(scope.rpc, {
          [scope.param]: id,
          p_image_path: path
        }, { serviceRole: true });
      } catch (error) {
        await deleteImage(path);
        throw error;
      }
      if (typeof previous === "string" && previous !== path) await deleteImage(previous);
      return sendJson(response, 200, { [scope.idKey]: id, imageUrl: publicImageUrl(path) });
    }

    if (url.pathname === "/api/market" || url.pathname.startsWith("/api/market/")) {
      return handleMarket(request, response, url, accessToken);
    }

    if (request.method === "POST" && url.pathname === "/api/packs/open") {
      const hasBody = Number(request.headers["content-length"] || 0) > 0
        || request.headers["transfer-encoding"] !== undefined;
      const payload = hasBody ? await readJson(request) : {};
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw Object.assign(new Error("Pack request must be a JSON object."), { status: 400 });
      }
      const source = payload.source ?? "paid";
      if (source !== "daily" && source !== "paid") {
        throw Object.assign(new Error("Pack source must be 'daily' or 'paid'."), { status: 400 });
      }
      const pack = findPackType(payload.pack ?? "standard");
      if (!pack) throw Object.assign(new Error("Ce type de pack n'existe pas."), { status: 400 });
      if (source === "daily" && pack.id !== "standard") {
        throw Object.assign(new Error("Seul le pack Jour de match peut être ouvert gratuitement."), { status: 400 });
      }
      const result = await rpc("matchlight_open_pack", {
        p_source: source,
        p_day_key: dayKey(),
        p_pack: pack.id
      }, { accessToken });
      if (Array.isArray(result.cards)) {
        result.cards = attachImages(result.cards, await loadImageUrls(accessToken));
      }
      return sendJson(response, 201, result);
    }

    return sendJson(response, 404, { error: "Route API introuvable." });
  };
}
