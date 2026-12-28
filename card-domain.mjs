export const POSITIONS = new Set(["GK", "DF", "MF", "FW", "CB", "LB", "RB", "CDM", "CM", "CAM", "LM", "RM", "LW", "RW", "ST"]);
// The line a position belongs to (older cards only carry the line).
const POSITION_GROUP = {
  GK: "GK", DF: "DF", CB: "DF", LB: "DF", RB: "DF",
  MF: "MF", CDM: "MF", CM: "MF", CAM: "MF", LM: "MF", RM: "MF",
  FW: "FW", LW: "FW", RW: "FW", ST: "FW"
};
export const positionGroup = (position) => POSITION_GROUP[position] || null;
export const RARITIES = new Set(["COMMON", "RARE", "ELITE", "ICONIC", "GALLERY"]);
export const STAT_KEYS = ["pace", "shooting", "passing", "dribbling", "defending", "physical"];
const GOALKEEPER_STAT_KEYS = ["diving", "handling", "kicking", "reflexes", "speed", "positioning"];
const GOALKEEPER_STORAGE_KEYS = {
  pace: "speed",
  shooting: "kicking",
  passing: "handling",
  dribbling: "diving",
  defending: "reflexes",
  physical: "positioning"
};

function requireText(value, field, maxLength = 80) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw Object.assign(new Error(`${field} must be a non-empty string of at most ${maxLength} characters.`), { status: 400 });
  }
  return value.trim();
}

function requireId(value, field) {
  const id = requireText(value, field, 64);
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(id)) {
    throw Object.assign(new Error(`${field} may contain only letters, numbers, and hyphens.`), { status: 400 });
  }
  return id;
}

function requireNumber(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw Object.assign(new Error(`${field} must be a whole number from ${min} to ${max}.`), { status: 400 });
  }
  return value;
}

export function normalizeCard(card) {
  if (!card || typeof card !== "object" || Array.isArray(card)) {
    throw Object.assign(new Error("Every card must be a JSON object."), { status: 400 });
  }
  const stats = card.stats;
  if (!stats || typeof stats !== "object" || Array.isArray(stats)) {
    throw Object.assign(new Error(`Card ${card.id || "?"} needs a stats object.`), { status: 400 });
  }
  const position = requireText(card.position, "position", 8).toUpperCase();
  const rarity = requireText(card.rarity, "rarity", 16).toUpperCase();
  if (!POSITIONS.has(position)) throw Object.assign(new Error(`Unsupported position: ${position}.`), { status: 400 });
  if (!RARITIES.has(rarity)) throw Object.assign(new Error(`Unsupported rarity: ${rarity}.`), { status: 400 });
  const hasGoalkeeperStats = position === "GK" && GOALKEEPER_STAT_KEYS.some((key) => key in stats);
  if (hasGoalkeeperStats && !GOALKEEPER_STAT_KEYS.every((key) => key in stats)) {
    throw Object.assign(new Error(`Goalkeeper card ${card.id || "?"} needs all six FIFA-style goalkeeper stats.`), { status: 400 });
  }
  const storedStats = Object.fromEntries(STAT_KEYS.map((key) => {
    const inputKey = position === "GK" && hasGoalkeeperStats ? GOALKEEPER_STORAGE_KEYS[key] : key;
    return [key, requireNumber(stats[inputKey], `stats.${inputKey}`, 0, 99)];
  }));
  return {
    id: requireId(card.id, "id"),
    playerId: requireId(card.playerId, "playerId"),
    name: requireText(card.name, "name"),
    nationality: requireText(card.nationality, "nationality", 48),
    clubId: requireId(card.clubId, "clubId"),
    club: requireText(card.club, "club"),
    league: requireText(card.league, "league"),
    edition: requireText(card.edition, "edition"),
    position,
    rating: requireNumber(card.rating, "rating", 40, 99),
    rarity,
    stats: storedStats,
    sourceTitle: card.sourceTitle ? requireText(card.sourceTitle, "sourceTitle", 240) : null,
    sourceRevision: card.sourceRevision == null ? null : requireNumber(card.sourceRevision, "sourceRevision", 1, 2_147_483_647),
    sourceUrl: card.sourceUrl ? requireText(card.sourceUrl, "sourceUrl", 1000) : null,
    sourceLanguage: card.sourceLanguage ? requireText(card.sourceLanguage, "sourceLanguage", 24) : null,
    sourceConfidence: card.confidence ? requireText(card.confidence, "confidence", 32) : null
  };
}

export function presentCard(row) {
  const stats = row.position === "GK"
    ? {
        diving: row.dribbling,
        handling: row.passing,
        kicking: row.shooting,
        reflexes: row.defending,
        speed: row.pace,
        positioning: row.physical
      }
    : Object.fromEntries(STAT_KEYS.map((key) => [key, row[key]]));
  const card = {
    id: row.id,
    playerId: row.playerId,
    name: row.name,
    nationality: row.nationality,
    position: row.position,
    rating: row.rating,
    rarity: row.rarity,
    clubId: row.clubId,
    club: row.club,
    league: row.league,
    edition: row.edition,
    stats
  };
  for (const key of ["sourceTitle", "sourceRevision", "sourceUrl", "sourceLanguage", "confidence"]) {
    if (row[key] != null) card[key] = row[key];
  }
  return card;
}

export const LEAGUES = new Set(["Premier League", "Ligue 1", "La Liga", "Bundesliga", "Serie A", "Icônes"]);
export const CATALOG_SORTS = new Set(["rating-desc", "rating-asc", "name"]);
export const CATALOG_PAGE_MAX = 100;

// Reads and validates the catalogue search query string. Anything unknown is dropped rather than rejected,
// so a stale link or a typo still returns a page.
export function parseCatalogSearch(searchParams) {
  const number = (name) => {
    const raw = searchParams.get(name);
    if (raw === null || raw.trim() === "") return null;
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) ? Math.min(Math.max(value, 0), 99) : null;
  };
  const position = searchParams.get("position");
  const rarity = searchParams.get("rarity");
  const league = searchParams.get("league");
  const sort = searchParams.get("sort");
  const limit = Number.parseInt(searchParams.get("limit"), 10);
  const offset = Number.parseInt(searchParams.get("offset"), 10);
  return {
    search: String(searchParams.get("q") ?? "").trim().slice(0, 80),
    position: POSITIONS.has(position) ? position : null,
    rarity: RARITIES.has(rarity) ? rarity : null,
    league: LEAGUES.has(league) ? league : null,
    minRating: number("min"),
    maxRating: number("max"),
    sort: CATALOG_SORTS.has(sort) ? sort : "rating-desc",
    limit: Math.min(Math.max(Number.isFinite(limit) ? limit : 50, 1), CATALOG_PAGE_MAX),
    offset: Math.max(Number.isFinite(offset) ? offset : 0, 0)
  };
}

// Lower-case and strip accents so "mbappe" finds "Mbappé" (the Supabase side does the same with unaccent).
export function normalizeSearchText(value) {
  return String(value ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}
