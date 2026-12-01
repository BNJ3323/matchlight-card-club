import { normalizeCard, presentCard, POSITIONS, RARITIES } from "./card-domain.mjs";

const MAX_BODY_BYTES = 16_000_000;
const MAX_CARDS = 20_000;
const IMPORT_BATCH_SIZE = 200;

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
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
  fetchImpl = fetch
}) {
  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const adminEmail = catalogAdminEmail.trim().toLowerCase();

  function dayKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  async function rpc(name, payload, { accessToken, serviceRole = false } = {}) {
    const key = serviceRole ? serviceRoleKey : anonKey;
    const headers = {
      apikey: key,
      "Content-Type": "application/json"
    };
    if (!serviceRole || serviceRoleKey.startsWith("eyJ")) {
      headers.Authorization = `Bearer ${serviceRole ? serviceRoleKey : accessToken}`;
    }
    let response;
    try {
      response = await fetchImpl(`${baseUrl}/rest/v1/rpc/${name}`, {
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
    return result;
  }

  return async (request, response, url, user, accessToken) => {
    if (!accessToken) {
      throw Object.assign(new Error("Reconnecte-toi pour accéder à ton club."), { status: 401 });
    }

    if (request.method === "GET" && url.pathname === "/api/state") {
      const state = await rpc("matchlight_state", { p_day_key: dayKey() }, { accessToken });
      return sendJson(response, 200, {
        ...state,
        canImportCatalog: Boolean(
          serviceRoleKey && adminEmail && user.email?.toLowerCase() === adminEmail
        )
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
      const rows = await rpc("matchlight_catalog", {
        p_search: search,
        p_position: position,
        p_rarity: rarity
      }, { accessToken });
      return sendJson(response, 200, {
        cards: rows.map(presentCard),
        sources: rosterSources
      });
    }

    if (request.method === "GET" && url.pathname === "/api/collection") {
      const rows = await rpc("matchlight_collection", {}, { accessToken });
      return sendJson(response, 200, {
        cards: rows.map((row) => ({
          ...presentCard(row),
          ownedCount: Number(row.ownedCount)
        }))
      });
    }

    if (request.method === "POST" && url.pathname === "/api/catalog/import") {
      if (!adminEmail || user.email?.toLowerCase() !== adminEmail) {
        throw Object.assign(new Error("Seul le compte administrateur peut modifier le catalogue partagé."), { status: 403 });
      }
      if (!serviceRoleKey) {
        throw Object.assign(new Error("L’import du catalogue nécessite la clé secrète Supabase côté serveur."), { status: 503 });
      }
      const payload = await readJson(request);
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
      const result = await rpc("matchlight_open_pack", {
        p_source: source,
        p_day_key: dayKey()
      }, { accessToken });
      return sendJson(response, 201, result);
    }

    return sendJson(response, 404, { error: "Route API introuvable." });
  };
}
