import { looksHuman } from "./public/human-signals.js";
import { CHALLENGES } from "./public/challenges.js";
import { emptyLineup, misplacedStarters, normalizeLineup, normalizeRoles } from "./lineup-domain.mjs";
import { findPackType } from "./public/pack-types.js";
import { describeRequest } from "./alerts.mjs";
import { createRealMatchSync, validateBet } from "./real-bets.mjs";
import { normalizeCard, parseCatalogSearch, presentCard, POSITIONS, RARITIES } from "./card-domain.mjs";

const MAX_BODY_BYTES = 16_000_000;
const MAX_JSON_BYTES = 1_000_000;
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
  onFriendly = () => {},
  footballToken = "",
  fetchImpl = fetch
}) {
  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const adminEmail = catalogAdminEmail.trim().toLowerCase();
  // The admin is recognised by e-mail, and only once that address is confirmed with Supabase Auth.
  const isAdmin = (user) => Boolean(
    adminEmail && user?.email?.toLowerCase() === adminEmail && (user.email_confirmed_at || user.confirmed_at)
  );

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const teamName = (value) => {
    const name = typeof value === "string" ? value.trim() : "";
    if (name.length < 1 || name.length > 30) {
      throw Object.assign(new Error("Le nom de l’équipe doit faire de 1 à 30 caractères."), { status: 400 });
    }
    return name;
  };

  // Friends: ask by pseudo, accept or decline, remove.
  async function handleFriends(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/friends") {
      return sendJson(response, 200, await rpc("matchlight_friends", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/friends/request") {
      const payload = await readJson(request);
      const name = typeof payload?.name === "string" ? payload.name.trim() : "";
      if (name.length < 3 || name.length > 20) {
        throw Object.assign(new Error("Entre le pseudo complet du joueur (3 à 20 caractères)."), { status: 400 });
      }
      return sendJson(response, 201, await rpc("matchlight_friend_request", { p_name: name }, { accessToken }));
    }
    // Private messages with a friend (the id is the friendship).
    const dm = url.pathname.match(/^\/api\/friends\/([^/]+)\/messages$/);
    if (dm && UUID.test(dm[1])) {
      if (request.method === "GET") {
        const after = Number(url.searchParams.get("after") || 0);
        return sendJson(response, 200, await rpc("matchlight_dm_list", { p_friendship: dm[1], p_after: Number.isSafeInteger(after) && after > 0 ? after : 0 }, { accessToken }));
      }
      if (request.method === "POST") {
        const payload = await readJson(request);
        if (typeof payload?.body !== "string") throw Object.assign(new Error("Écris un message."), { status: 400 });
        return sendJson(response, 201, await rpc("matchlight_dm_send", { p_friendship: dm[1], p_body: payload.body }, { accessToken }));
      }
    }
    const match = url.pathname.match(/^\/api\/friends\/([^/]+)(?:\/(accept|decline))?$/);
    if (!match || !UUID.test(match[1])) {
      return sendJson(response, 404, { error: "Route API introuvable." });
    }
    const [, id, action] = match;
    if (request.method === "POST" && action) {
      return sendJson(response, 200, await rpc("matchlight_friend_respond", { p_id: id, p_accept: action === "accept" }, { accessToken }));
    }
    if (request.method === "DELETE" && !action) {
      return sendJson(response, 200, await rpc("matchlight_friend_remove", { p_id: id }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  // Friendly matches: challenge a friend with one of my teams, accept with one of theirs, watch it live.
  async function handleFriendly(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/friendly") {
      return sendJson(response, 200, await rpc("matchlight_friendly_list", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/friendly/challenge") {
      const payload = await readJson(request);
      if (!UUID.test(payload?.friendId ?? "") || !UUID.test(payload?.teamId ?? "")) {
        throw Object.assign(new Error("Choisis un ami et une équipe."), { status: 400 });
      }
      const created = await rpc("matchlight_friendly_challenge", { p_friendship: payload.friendId, p_team: payload.teamId }, { accessToken });
      onFriendly(created?.id, "challenged");
      return sendJson(response, 201, created);
    }
    const match = url.pathname.match(/^\/api\/friendly\/(\d{1,15})(?:\/(accept|decline))?$/);
    if (!match) return sendJson(response, 404, { error: "Route API introuvable." });
    const id = Number(match[1]);
    const action = match[2];
    if (request.method === "GET" && !action) {
      return sendJson(response, 200, await rpc("matchlight_friendly_get", { p_id: id }, { accessToken }));
    }
    if (request.method === "POST" && action === "accept") {
      const payload = await readJson(request);
      if (!UUID.test(payload?.teamId ?? "")) {
        throw Object.assign(new Error("Choisis une de tes équipes."), { status: 400 });
      }
      const accepted = await rpc("matchlight_friendly_respond", { p_id: id, p_accept: true, p_team: payload.teamId }, { accessToken });
      if (accepted?.status === "playing") onFriendly(id, "accepted");
      return sendJson(response, 200, accepted);
    }
    if (request.method === "POST" && action === "decline") {
      return sendJson(response, 200, await rpc("matchlight_friendly_respond", { p_id: id, p_accept: false, p_team: null }, { accessToken }));
    }
    if (request.method === "DELETE" && !action) {
      return sendJson(response, 200, await rpc("matchlight_friendly_cancel", { p_id: id }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  // Trades between members of the same league: propose cards for cards, accept or decline, read a partner's collection.
  async function handleTrades(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/trades") {
      return sendJson(response, 200, await rpc("matchlight_trades", {}, { accessToken }));
    }
    if (request.method === "GET" && url.pathname === "/api/trades/partners") {
      return sendJson(response, 200, await rpc("matchlight_trade_partners", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/trades") {
      const payload = await readJson(request);
      if (!UUID.test(payload?.partnerId ?? "") || !Array.isArray(payload?.offer) || !Array.isArray(payload?.ask)) {
        throw Object.assign(new Error("Choisis un joueur de ta ligue et les cartes de chaque côté."), { status: 400 });
      }
      return sendJson(response, 201, await rpc("matchlight_trade_propose", {
        p_account: payload.partnerId, p_offer: payload.offer, p_ask: payload.ask
      }, { accessToken }));
    }
    const cards = url.pathname.match(/^\/api\/trades\/partner\/([^/]+)\/cards$/);
    if (cards) {
      if (request.method !== "GET" || !UUID.test(cards[1])) return sendJson(response, 404, { error: "Route API introuvable." });
      return sendJson(response, 200, await rpc("matchlight_trade_partner_cards", { p_account: cards[1] }, { accessToken }));
    }
    const match = url.pathname.match(/^\/api\/trades\/(\d{1,15})(?:\/(accept|decline))?$/);
    if (!match) return sendJson(response, 404, { error: "Route API introuvable." });
    const id = Number(match[1]);
    if (request.method === "POST" && match[2]) {
      return sendJson(response, 200, await rpc("matchlight_trade_respond", { p_id: id, p_accept: match[2] === "accept" }, { accessToken }));
    }
    if (request.method === "DELETE" && !match[2]) {
      return sendJson(response, 200, await rpc("matchlight_trade_cancel", { p_id: id }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  // Position rules: a starter newly put on a spot must be able to play there (see public/position-rules.js).
  async function checkPositions(lineup, previous, accessToken) {
    const ids = lineup.starters.filter(Boolean);
    if (!ids.length) return;
    const rows = await rpc("matchlight_card_positions", { p_ids: ids }, { accessToken });
    const cards = new Map((Array.isArray(rows) ? rows : []).map((row) => [row.id, { playerId: row.player_id, position: row.position }]));
    if (misplacedStarters(lineup, previous, cards).length) {
      throw Object.assign(new Error("Un joueur est placé à un poste qu’il ne peut pas occuper."), { status: 400 });
    }
  }

  // Several named teams per club; the one flagged for the league is what the championship plays.
  async function handleTeams(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/teams") {
      return sendJson(response, 200, { teams: await rpc("matchlight_teams", {}, { accessToken }) });
    }
    if (request.method === "POST" && url.pathname === "/api/teams") {
      const payload = await readJson(request);
      const copyFrom = payload?.copyFrom ?? null;
      if (copyFrom !== null && !(typeof copyFrom === "string" && UUID.test(copyFrom))) {
        throw Object.assign(new Error("Équipe à copier invalide."), { status: 400 });
      }
      const team = await rpc("matchlight_team_create", { p_name: teamName(payload?.name), p_copy: copyFrom }, { accessToken });
      return sendJson(response, 201, team);
    }
    const match = url.pathname.match(/^\/api\/teams\/([^/]+)(?:\/(rename|league|roles))?$/);
    if (!match || !UUID.test(match[1])) {
      return sendJson(response, 404, { error: "Route API introuvable." });
    }
    const [, id, action] = match;
    if (request.method === "PUT" && !action) {
      const lineup = normalizeLineup(await readJson(request));
      const teams = await rpc("matchlight_teams", {}, { accessToken });
      await checkPositions(lineup, Array.isArray(teams) ? teams.find((team) => team.id === id) : null, accessToken);
      return sendJson(response, 200, await rpc("matchlight_team_save", {
        p_id: id, p_formation: lineup.formation, p_starters: lineup.starters, p_bench: lineup.bench
      }, { accessToken }));
    }
    if (request.method === "DELETE" && !action) {
      return sendJson(response, 200, await rpc("matchlight_team_delete", { p_id: id }, { accessToken }));
    }
    if (request.method === "POST" && action === "rename") {
      const payload = await readJson(request);
      return sendJson(response, 200, await rpc("matchlight_team_rename", { p_id: id, p_name: teamName(payload?.name) }, { accessToken }));
    }
    if (request.method === "PUT" && action === "roles") {
      const roles = normalizeRoles(await readJson(request));
      return sendJson(response, 200, await rpc("matchlight_team_roles_save", {
        p_id: id, p_captain: roles.captain, p_free_kick: roles.freeKick, p_penalty: roles.penalty
      }, { accessToken }));
    }
    if (request.method === "POST" && action === "league") {
      return sendJson(response, 200, await rpc("matchlight_team_use_league", { p_id: id }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  async function handleLeague(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/league") {
      return sendJson(response, 200, await rpc("matchlight_league_overview", {}, { accessToken }));
    }
    if (request.method === "GET" && url.pathname === "/api/league/calendar") {
      return sendJson(response, 200, await rpc("matchlight_league_calendar", {}, { accessToken }));
    }
    // Every signed-in player can see who is waiting and the lineups in the queue.
    const queueRoute = url.pathname.match(/^\/api\/league\/queue(?:\/([0-9a-f-]{36}))?$/);
    if (request.method === "GET" && queueRoute) {
      if (!queueRoute[1]) {
        const members = await rpc("matchlight_league_queue_admin", {}, { accessToken });
        return sendJson(response, 200, { members });
      }
      const team = await rpc("matchlight_league_queue_team", { p_account: queueRoute[1] }, { accessToken });
      if (!team) throw Object.assign(new Error("Ce club n'est pas dans la file d'attente."), { status: 404 });
      return sendJson(response, 200, team);
    }
    if (request.method === "GET" && url.pathname === "/api/league/live-now") {
      return sendJson(response, 200, await rpc("matchlight_league_live_now", {}, { accessToken }));
    }
    const watchRoute = url.pathname.match(/^\/api\/league\/watch\/(\d{1,15})$/);
    if (request.method === "GET" && watchRoute) {
      return sendJson(response, 200, await rpc("matchlight_league_watch", { p_match_id: Number(watchRoute[1]) }, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/match/pause") {
      const payload = await readJson(request);
      const kind = payload?.kind;
      const action = payload?.action;
      const id = Number(payload?.id);
      if (!["league", "friendly"].includes(kind) || !["pause", "resume"].includes(action) || !Number.isSafeInteger(id) || id < 1) {
        throw Object.assign(new Error("Demande invalide."), { status: 400 });
      }
      return sendJson(response, 200, await rpc("matchlight_match_pause", { p_kind: kind, p_id: id, p_action: action }, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/league/substitute") {
      const payload = await readJson(request);
      const id = Number(payload?.matchId);
      const idOf = (value) => (typeof value === "string" && value.length > 0 && value.length <= 80 ? value : null);
      const out = idOf(payload?.out);
      const incoming = idOf(payload?.in);
      if (!Number.isSafeInteger(id) || id < 1 || !out || !incoming) throw Object.assign(new Error("Demande invalide."), { status: 400 });
      return sendJson(response, 200, await rpc("matchlight_league_substitute", { p_match: id, p_out: out, p_in: incoming }, { accessToken }));
    }
    if (request.method === "GET" && url.pathname === "/api/league/live") {
      return sendJson(response, 200, await rpc("matchlight_league_live", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/league/join") {
      await rpc("matchlight_league_join", {}, { accessToken });
      return sendJson(response, 200, { joined: true });
    }
    const matchRoute = url.pathname.match(/^\/api\/league\/matches\/(\d{1,15})$/);
    if (request.method === "GET" && matchRoute) {
      return sendJson(response, 200, await rpc("matchlight_league_match", { p_match_id: Number(matchRoute[1]) }, { accessToken }));
    }
    throw Object.assign(new Error("Route introuvable."), { status: 404 });
  }

  async function handleCup(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/cup") {
      return sendJson(response, 200, await rpc("matchlight_cup_overview", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/cup") {
      const payload = await readJson(request);
      const name = typeof payload?.name === "string" ? payload.name.trim() : "";
      if (name.length < 3 || name.length > 30) {
        throw Object.assign(new Error("Le nom de la coupe doit faire entre 3 et 30 caractères."), { status: 400 });
      }
      return sendJson(response, 200, await rpc("matchlight_cup_create", { p_name: name }, { accessToken }));
    }
    const joinRoute = url.pathname.match(/^\/api\/cup\/([0-9a-f-]{36})\/join$/);
    if (request.method === "POST" && joinRoute) {
      return sendJson(response, 200, await rpc("matchlight_cup_join", { p_cup: joinRoute[1] }, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/cup/leave") {
      return sendJson(response, 200, await rpc("matchlight_cup_leave", {}, { accessToken }));
    }
    const watchRoute = url.pathname.match(/^\/api\/cup\/watch\/(\d{1,15})$/);
    if (request.method === "GET" && watchRoute) {
      return sendJson(response, 200, await rpc("matchlight_cup_watch", { p_match_id: Number(watchRoute[1]) }, { accessToken }));
    }
    throw Object.assign(new Error("Route introuvable."), { status: 404 });
  }

  function dayKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  // A price bound of the search menu: a whole number of credits, or nothing.
  const priceParam = (value) => {
    const number = Number.parseInt(value, 10);
    return Number.isFinite(number) && number >= 0 && number <= 10000000 ? number : null;
  };

  // Marketplace: every rule (escrow, 2 -> 1 copies, credits) lives in the database functions.
  async function handleMarket(request, response, url, accessToken) {
    const params = url.searchParams;
    if (request.method === "GET" && url.pathname === "/api/market") {
      const allowedSorts = ["recent", "price-asc", "price-desc", "rating-desc"];
      const sort = allowedSorts.includes(params.get("sort")) ? params.get("sort") : "recent";
      const limit = Math.min(Math.max(Number.parseInt(params.get("limit"), 10) || 20, 1), 50);
      const offset = Math.max(Number.parseInt(params.get("offset"), 10) || 0, 0);
      const result = await rpc("matchlight_market_browse", {
          p_search: String(params.get("q") ?? "").slice(0, 80),
          p_position: POSITIONS.has(params.get("position")) ? params.get("position") : "",
          p_rarity: ["COMMON", "RARE", "ELITE", "ICONIC", "GALLERY"].includes(params.get("rarity")) ? params.get("rarity") : "",
          p_sort: sort,
          p_limit: limit,
          p_offset: offset,
          p_nation: String(params.get("nation") ?? "").slice(0, 400),
          p_league: String(params.get("league") ?? "").slice(0, 60),
          p_club: String(params.get("club") ?? "").slice(0, 80),
          p_min_price: priceParam(params.get("minPrice")),
          p_max_price: priceParam(params.get("maxPrice")),
          p_seller: String(params.get("seller") ?? "").slice(0, 40)
        }, { accessToken });
      return sendJson(response, 200, result);
    }
    if (request.method === "GET" && url.pathname === "/api/market/filters") {
      return sendJson(response, 200, await rpc("matchlight_market_filters", {}, { accessToken }));
    }
    if (request.method === "GET" && url.pathname === "/api/market/mine") {
      return sendJson(response, 200, await rpc("matchlight_market_mine", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/cards/quick-sell") {
      const payload = await readJson(request);
      const count = payload?.count ?? 1;
      if (typeof payload?.cardId !== "string" || !payload.cardId || payload.cardId.length > 200 || !Number.isInteger(count) || count < 1 || count > 500) {
        throw Object.assign(new Error("Choisis une carte et un nombre d’exemplaires."), { status: 400 });
      }
      return sendJson(response, 200, await rpc("matchlight_quick_sell", { p_card_id: payload.cardId, p_count: count }, { accessToken }));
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
    if (request.method === "POST" && url.pathname === "/api/challenges/submit") {
      const payload = await readJson(request);
      const cards = payload?.cards;
      const times = payload?.times ?? 1;
      if (typeof payload?.challenge !== "string" || !CHALLENGES.some((item) => item.id === payload.challenge)
        || !Number.isInteger(times) || times < 1 || times > 10
        || !Array.isArray(cards) || cards.length > 22 * times
        || cards.some((id) => typeof id !== "string" || !id || id.length > 200)) {
        throw Object.assign(new Error("Défi invalide."), { status: 400 });
      }
      return sendJson(response, 200, await rpc("matchlight_challenge_submit", { p_challenge: payload.challenge, p_cards: cards, p_times: times }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  // Real-match bets: fixtures are refreshed from football-data.org when the page asks for them.
  const realMatches = createRealMatchSync({
    token: footballToken,
    fetchImpl,
    store: (rows) => rpc("matchlight_real_sync", { p_matches: rows }, { serviceRole: true })
  });

  // A bet can be cancelled for 2 minutes after it is placed; the list tells how many seconds are left.
  const CANCEL_WINDOW_S = 120;
  function withCancelWindow(list) {
    const now = Date.now();
    return {
      ...list,
      bets: (list.bets || []).map((bet) => {
        const left = bet.status === "open" && Date.parse(bet.kickoff) > now
          ? Math.max(0, Math.ceil(CANCEL_WINDOW_S - (now - Date.parse(bet.placedAt)) / 1000))
          : 0;
        return { ...bet, cancelSeconds: left };
      })
    };
  }
  function betId(body) {
    const id = Number(body?.id);
    if (!Number.isSafeInteger(id) || id < 1) throw Object.assign(new Error("Pari invalide."), { status: 400 });
    return id;
  }

  // Bets on league matches: no outside data needed, the odds come from the clubs' team ratings.
  async function handleLeagueBets(request, response, url, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/league-bets") {
      return sendJson(response, 200, withCancelWindow(await rpc("matchlight_league_bets_list", {}, { accessToken })));
    }
    if (request.method === "POST" && url.pathname === "/api/league-bets/cancel") {
      return sendJson(response, 200, await rpc("matchlight_league_bet_cancel", { p_bet: betId(await readJson(request)) }, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/league-bets") {
      const body = await readJson(request);
      const { matchId, pick, stake } = validateBet(body);
      const expected = Number(body?.odds);
      return sendJson(response, 201, await rpc("matchlight_league_bet_place", {
        p_match: matchId, p_pick: pick, p_stake: stake, p_expected: Number.isFinite(expected) && expected > 0 ? expected : null
      }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  // Gallery: archive of every card the club ever owned, sets by league / club / season, tokens and token store.
  async function handleGallery(request, response, url, user, accessToken) {
    if (request.method === "GET" && url.pathname === "/api/gallery") {
      return sendJson(response, 200, await readGallery(user, accessToken));
    }
    if (request.method === "GET" && url.pathname === "/api/gallery/cards") {
      const club = url.searchParams.get("club") || "";
      const season = url.searchParams.get("season") || "";
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/i.test(club) || !/^(\d{4}\/\d{2}|Icônes)$/.test(season)) {
        throw Object.assign(new Error("Set de Galerie invalide."), { status: 400 });
      }
      const rows = await rpc("matchlight_gallery_cards", { p_club: club, p_season: season }, { accessToken });
      return sendJson(response, 200, {
        cards: rows.map((row) => ({ ...presentCard(row), archived: Boolean(row.archived), ownedCount: Number(row.ownedCount) }))
      });
    }
    if (request.method === "POST" && url.pathname === "/api/gallery/claim") {
      return sendJson(response, 200, await rpc("matchlight_gallery_claim", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/gallery/buy") {
      const body = await readJson(request);
      const item = String(body?.item ?? "");
      if (!/^credits-\d{1,5}$/.test(item)) throw Object.assign(new Error("Récompense invalide."), { status: 400 });
      return sendJson(response, 200, await rpc("matchlight_gallery_buy", { p_item: item }, { accessToken }));
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  }

  async function handleBets(request, response, url, accessToken) {
    if (!realMatches.enabled) return sendJson(response, 404, { error: "Route API introuvable." });
    if (request.method === "GET" && url.pathname === "/api/bets") {
      await realMatches.ensureFresh();
      return sendJson(response, 200, withCancelWindow(await rpc("matchlight_bets_list", {}, { accessToken })));
    }
    if (request.method === "POST" && url.pathname === "/api/bets/cancel") {
      return sendJson(response, 200, await rpc("matchlight_bet_cancel", { p_bet: betId(await readJson(request)) }, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/bets") {
      const { matchId, pick, stake } = validateBet(await readJson(request));
      return sendJson(response, 201, await rpc("matchlight_bet_place", { p_match: matchId, p_pick: pick, p_stake: stake }, { accessToken }));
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

  // The club ranking is read by every open page every couple of minutes: keep each player's answer for a few
  // seconds (and let simultaneous requests share one database call). Anything the player changes (open a pack,
  // sell a card...) is a non-GET request and clears it, so their own figures are never stale.
  const RANKING_TTL_MS = 15_000;
  const rankings = new Map();
  const forgetRanking = (userId) => { for (const scope of ["all", "friends"]) rankings.delete(`${userId}:${scope}`); };
  function readRanking(user, scope, accessToken) {
    const key = `${user?.id}:${scope}`;
    const hit = rankings.get(key);
    if (hit && Date.now() - hit.at < RANKING_TTL_MS) return hit.promise;
    if (rankings.size > 500) for (const [k, v] of rankings) if (Date.now() - v.at >= RANKING_TTL_MS) rankings.delete(k);
    const promise = rpc("matchlight_ranking", { p_scope: scope }, { accessToken });
    const entry = { at: Date.now(), promise };
    rankings.set(key, entry);
    promise.catch(() => { if (rankings.get(key) === entry) rankings.delete(key); });
    return promise;
  }

  // Same idea for the Gallery overview: one short-lived answer per player, dropped as soon as they change anything.
  const GALLERY_TTL_MS = 10_000;
  const galleries = new Map();
  function readGallery(user, accessToken) {
    const key = user?.id;
    const hit = key && galleries.get(key);
    if (hit && Date.now() - hit.at < GALLERY_TTL_MS) return hit.promise;
    if (galleries.size > 500) for (const [k, v] of galleries) if (Date.now() - v.at >= GALLERY_TTL_MS) galleries.delete(k);
    const promise = rpc("matchlight_gallery_overview", {}, { accessToken });
    if (key) {
      const entry = { at: Date.now(), promise };
      galleries.set(key, entry);
      promise.catch(() => { if (galleries.get(key) === entry) galleries.delete(key); });
    }
    return promise;
  }

  return async (request, response, url, user, accessToken) => {
    if (request.method !== "GET" && user?.id) { forgetRanking(user.id); galleries.delete(user.id); }
    if (!accessToken) {
      throw Object.assign(new Error("Reconnecte-toi pour accéder à ton club."), { status: 401 });
    }

    if (request.method === "GET" && url.pathname === "/api/state") {
      const state = await rpc("matchlight_state", { p_day_key: dayKey() }, { accessToken });
      return sendJson(response, 200, {
        ...state,
        canImportCatalog: Boolean(serviceRoleKey && isAdmin(user))
      });
    }

    const cardRoute = url.pathname.match(/^\/api\/cards\/([a-z0-9][a-z0-9-]{0,63})$/i);
    if (request.method === "GET" && cardRoute) {
      const rows = await rpc("matchlight_card", { p_id: cardRoute[1] }, { accessToken });
      if (!rows.length) throw Object.assign(new Error("Carte introuvable."), { status: 404 });
      return sendJson(response, 200, presentCard(rows[0]));
    }

    if (request.method === "GET" && url.pathname === "/api/catalog/search") {
      const query = parseCatalogSearch(url.searchParams);
      const rows = await rpc("matchlight_catalog_search", {
          p_search: query.search || null,
          p_position: query.position,
          p_rarity: query.rarity,
          p_league: query.league,
          p_min_rating: query.minRating,
          p_max_rating: query.maxRating,
          p_sort: query.sort,
          p_limit: query.limit,
          p_offset: query.offset
        }, { accessToken });
      return sendJson(response, 200, {
        cards: rows.map(presentCard),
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
      const rows = await rpcAll("matchlight_collection", {}, { accessToken });
      // A card is listed once; this also guards against any page being served twice.
      const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()];
      return sendJson(response, 200, {
        cards: uniqueRows.map((row) => ({
          ...presentCard(row),
          ownedCount: Number(row.ownedCount)
        }))
      });
    }

    if (request.method === "GET" && url.pathname === "/api/gift") {
      return sendJson(response, 200, await rpc("matchlight_gift_status", {}, { accessToken }));
    }
    if (request.method === "POST" && url.pathname === "/api/gift/claim") {
      const payload = await readJson(request);
      const gift = String(payload?.gift ?? "");
      if (!/^[a-z0-9-]{1,40}$/.test(gift)) throw Object.assign(new Error("Cadeau invalide."), { status: 400 });
      return sendJson(response, 200, await rpc("matchlight_gift_claim", { p_gift: gift }, { accessToken }));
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
        // Real clicks and key presses seen by the page pass the check without a question.
        if (looksHuman(payload.signals)) {
          await rpc("matchlight_human_pass", { p_account: user.id }, { serviceRole: true });
          return sendJson(response, 200, { ok: true, silent: true });
        }
        if (payload.answer === undefined) return sendJson(response, 200, { ok: false, ...await rpc("matchlight_human_challenge", {}, { accessToken }) });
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

    if (request.method === "POST" && url.pathname === "/api/account/delete") {
      const payload = await readJson(request);
      if (payload?.confirm !== "SUPPRIMER") throw Object.assign(new Error("Écris SUPPRIMER pour confirmer."), { status: 400 });
      return sendJson(response, 200, await rpc("matchlight_account_delete", { p_confirm: payload.confirm }, { accessToken }));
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
      await checkPositions(lineup, await rpc("matchlight_lineup", {}, { accessToken }), accessToken);
      const saved = await rpc("matchlight_save_lineup", {
        p_formation: lineup.formation,
        p_starters: lineup.starters,
        p_bench: lineup.bench
      }, { accessToken });
      return sendJson(response, 200, saved);
    }

    if (url.pathname === "/api/friends" || url.pathname.startsWith("/api/friends/")) {
      return handleFriends(request, response, url, accessToken);
    }

    if (request.method === "GET" && url.pathname === "/api/ranking") {
      const scope = url.searchParams.get("scope") === "friends" ? "friends" : "all";
      return sendJson(response, 200, await readRanking(user, scope, accessToken));
    }

    if (url.pathname === "/api/gallery" || url.pathname.startsWith("/api/gallery/")) {
      return handleGallery(request, response, url, user, accessToken);
    }

    if (url.pathname === "/api/league-bets" || url.pathname === "/api/league-bets/cancel") {
      return handleLeagueBets(request, response, url, accessToken);
    }

    if (url.pathname === "/api/bets" || url.pathname === "/api/bets/cancel") {
      return handleBets(request, response, url, accessToken);
    }

    if (url.pathname === "/api/trades" || url.pathname.startsWith("/api/trades/")) {
      return handleTrades(request, response, url, accessToken);
    }

    if (url.pathname === "/api/friendly" || url.pathname.startsWith("/api/friendly/")) {
      return handleFriendly(request, response, url, accessToken);
    }

    if (url.pathname === "/api/teams" || url.pathname.startsWith("/api/teams/")) {
      return handleTeams(request, response, url, accessToken);
    }

    if (url.pathname === "/api/cup" || url.pathname.startsWith("/api/cup/")) {
      return handleCup(request, response, url, accessToken);
    }

    if (url.pathname === "/api/league" || url.pathname.startsWith("/api/league/") || url.pathname === "/api/match/pause") {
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

    if (url.pathname === "/api/market" || url.pathname.startsWith("/api/market/") || url.pathname === "/api/challenges/submit" || url.pathname === "/api/cards/quick-sell") {
      return handleMarket(request, response, url, accessToken);
    }

    if (request.method === "POST" && url.pathname === "/api/packs/announce") {
      const payload = await readJson(request);
      if (!payload || !UUID.test(String(payload.packId)) || typeof payload.cardId !== "string" || payload.cardId.length > 120) {
        throw Object.assign(new Error("Annonce invalide."), { status: 400 });
      }
      await rpc("matchlight_pack_announce", { p_pack: payload.packId, p_card: payload.cardId }, { accessToken });
      return sendJson(response, 200, { ok: true });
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
      return sendJson(response, 201, result);
    }

    return sendJson(response, 404, { error: "Route API introuvable." });
  };
}
