import { FREE_PACK_LIMIT, freePackStatus, refillFreePacks, takeFreePack } from "./free-packs.mjs";
import { createServer as createHttpServer } from "node:http";
import { readFileSync, mkdirSync, existsSync, statSync, createReadStream } from "node:fs";
import { brotliCompressSync, gzipSync, constants as zlibConstants } from "node:zlib";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { LOGIN_REWARDS, nextLoginDay } from "./daily-login.mjs";
import { POSITIONS, RARITIES, STAT_KEYS, normalizeCard, normalizeSearchText, parseCatalogSearch, presentCard } from "./card-domain.mjs";
import { emptyLineup, normalizeLineup } from "./lineup-domain.mjs";
import { looksHuman } from "./public/human-signals.js";
import { createSupabaseApiHandler } from "./supabase-backend.mjs";
import { createSupabaseAuthHandler } from "./supabase-auth.mjs";
import { findPackType, pickUltimateBracket } from "./public/pack-types.js";
import { quickSellPrice } from "./public/quick-sell.js";
import { securityHeaders, isSecureRequest, isSameOrigin, createRateLimiter } from "./security.mjs";
import { createDiscord } from "./discord.mjs";
import { createSecurityAlerts, describeRequest } from "./alerts.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const DEMO_CARDS = join(ROOT, "data", "demo-cards.json");
const PREMIER_LEAGUE_CATALOG = JSON.parse(readFileSync(join(ROOT, "data", "premier-league-rosters-2016-2027.json"), "utf8"));
const LIGUE_1_CATALOG = JSON.parse(readFileSync(join(ROOT, "data", "ligue-1-rosters-2016-2027.json"), "utf8"));
const LA_LIGA_CATALOG = JSON.parse(readFileSync(join(ROOT, "data", "la-liga-rosters-2016-2027.json"), "utf8"));
const BUNDESLIGA_CATALOG = JSON.parse(readFileSync(join(ROOT, "data", "bundesliga-rosters-2016-2027.json"), "utf8"));
const SERIE_A_CATALOG = JSON.parse(readFileSync(join(ROOT, "data", "serie-a-rosters-2016-2027.json"), "utf8"));
const ICONS_CATALOG = JSON.parse(readFileSync(join(ROOT, "data", "icons-catalog.json"), "utf8"));
const LEGACY_DEMO_PLAYER_IDS = [
  "lina-sol", "mateo-rin", "ines-caro", "elio-marin", "noa-kessler", "amara-diallo",
  "theo-vale", "sana-kiro", "lucas-fenn", "mira-voss", "ravi-sen", "yara-bell"
];
const ROSTER_CATALOGS = [
  { prefix: "pl", catalog: PREMIER_LEAGUE_CATALOG },
  { prefix: "l1", catalog: LIGUE_1_CATALOG },
  { prefix: "es", catalog: LA_LIGA_CATALOG },
  { prefix: "de", catalog: BUNDESLIGA_CATALOG },
  { prefix: "it", catalog: SERIE_A_CATALOG },
  { prefix: "ic", catalog: ICONS_CATALOG }
];
const ACCOUNT_ID = "demo-club";
const ROSTER_CATALOG_VERSION = 5;
const MAX_BODY_BYTES = 16_000_000;
const MAX_JSON_BYTES = 1_000_000;
const API_REQUESTS_PER_MINUTE = 240;
const MAX_CARDS = 20_000;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".webp": "image/webp"
};

function getLocalDayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function readFreePackState(db) {
  const row = db.prepare("SELECT stock, refilled_at FROM free_pack_stock WHERE account_id = ?").get(ACCOUNT_ID);
  return row ? { stock: row.stock, refilledAt: row.refilled_at } : { stock: FREE_PACK_LIMIT, refilledAt: Date.now() };
}

function writeFreePackState(db, state) {
  db.prepare(`
    INSERT INTO free_pack_stock (account_id, stock, refilled_at) VALUES (?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET stock = excluded.stock, refilled_at = excluded.refilled_at
  `).run(ACCOUNT_ID, state.stock, state.refilledAt);
}

const HUMAN_CHECK_EVERY = 10;
function readHumanCheck(db) {
  return db.prepare("SELECT packs_since_check, a, b FROM human_checks WHERE account_id = ?").get(ACCOUNT_ID)
    ?? { packs_since_check: 0, a: null, b: null };
}
function humanCheckStatus(db) {
  const { packs_since_check: count } = readHumanCheck(db);
  return { humanCheckRequired: count >= HUMAN_CHECK_EVERY, packsUntilHumanCheck: Math.max(0, HUMAN_CHECK_EVERY - count) };
}
function newHumanChallenge(db) {
  const a = 2 + Math.floor(Math.random() * 8);
  const b = 2 + Math.floor(Math.random() * 8);
  db.prepare(`
    INSERT INTO human_checks (account_id, a, b) VALUES (?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET a = excluded.a, b = excluded.b
  `).run(ACCOUNT_ID, a, b);
  return { question: `Combien font ${a} + ${b} ?` };
}
function passHumanCheck(db) {
  db.prepare(`
    INSERT INTO human_checks (account_id, packs_since_check) VALUES (?, 0)
    ON CONFLICT(account_id) DO UPDATE SET packs_since_check = 0, a = NULL, b = NULL
  `).run(ACCOUNT_ID);
}
function answerHumanChallenge(db, answer, signals) {
  if (looksHuman(signals)) {
    passHumanCheck(db);
    return { ok: true, silent: true };
  }
  const row = readHumanCheck(db);
  if (row.a !== null && Number(answer) === row.a + row.b) {
    db.prepare(`
      INSERT INTO human_checks (account_id, packs_since_check) VALUES (?, 0)
      ON CONFLICT(account_id) DO UPDATE SET packs_since_check = 0, a = NULL, b = NULL
    `).run(ACCOUNT_ID);
    return { ok: true };
  }
  return { ok: false, ...newHumanChallenge(db) };
}

function getFreePackStatus(db) {
  return freePackStatus(readFreePackState(db));
}

function removeLegacyDemoCards(db) {
  const playerPlaceholders = LEGACY_DEMO_PLAYER_IDS.map(() => "?").join(", ");
  const cardIds = db.prepare(`SELECT id FROM cards WHERE player_id IN (${playerPlaceholders})`)
    .all(...LEGACY_DEMO_PLAYER_IDS).map((row) => row.id);
  if (cardIds.length === 0) return;

  const clubIds = db.prepare(`SELECT DISTINCT club_id FROM cards WHERE player_id IN (${playerPlaceholders})`)
    .all(...LEGACY_DEMO_PLAYER_IDS).map((row) => row.club_id);
  const cardPlaceholders = cardIds.map(() => "?").join(", ");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`DELETE FROM pack_cards WHERE card_id IN (${cardPlaceholders})`).run(...cardIds);
    db.prepare(`DELETE FROM collection_cards WHERE card_id IN (${cardPlaceholders})`).run(...cardIds);
    db.prepare(`DELETE FROM cards WHERE id IN (${cardPlaceholders})`).run(...cardIds);
    db.prepare(`DELETE FROM players
      WHERE id IN (${playerPlaceholders})
        AND NOT EXISTS (SELECT 1 FROM cards WHERE cards.player_id = players.id)
    `).run(...LEGACY_DEMO_PLAYER_IDS);
    for (const clubId of clubIds) {
      db.prepare("DELETE FROM clubs WHERE id = ? AND NOT EXISTS (SELECT 1 FROM cards WHERE cards.club_id = clubs.id)")
        .run(clubId);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Databases created before the Icônes extension only accept three rarities. SQLite cannot alter a
// CHECK constraint, so the schema text is patched in place (the documented writable_schema recipe).
function allowIconicRarity(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'cards'").get();
  if (!row || row.sql.includes("'ICONIC'")) return;
  const patched = row.sql.replace("'COMMON', 'RARE', 'ELITE')", "'COMMON', 'RARE', 'ELITE', 'ICONIC')");
  if (patched === row.sql) return;
  const version = db.prepare("PRAGMA schema_version").get().schema_version;
  db.exec("PRAGMA writable_schema = ON");
  db.prepare("UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = 'cards'").run(patched);
  db.exec(`PRAGMA schema_version = ${version + 1}`);
  db.exec("PRAGMA writable_schema = OFF");
}

export function createDatabase(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      nationality TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clubs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      league TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cards (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id),
      club_id TEXT NOT NULL REFERENCES clubs(id),
      edition TEXT NOT NULL,
      position TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 40 AND 99),
      rarity TEXT NOT NULL CHECK (rarity IN ('COMMON', 'RARE', 'ELITE', 'ICONIC')),
      pace INTEGER NOT NULL CHECK (pace BETWEEN 0 AND 99),
      shooting INTEGER NOT NULL CHECK (shooting BETWEEN 0 AND 99),
      passing INTEGER NOT NULL CHECK (passing BETWEEN 0 AND 99),
      dribbling INTEGER NOT NULL CHECK (dribbling BETWEEN 0 AND 99),
      defending INTEGER NOT NULL CHECK (defending BETWEEN 0 AND 99),
      physical INTEGER NOT NULL CHECK (physical BETWEEN 0 AND 99),
      source_title TEXT,
      source_revision INTEGER,
      source_url TEXT,
      source_language TEXT,
      source_confidence TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS roster_catalog_versions (
      prefix TEXT PRIMARY KEY,
      version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallets (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      credits INTEGER NOT NULL CHECK (credits >= 0)
    );
    CREATE TABLE IF NOT EXISTS packs (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      cost INTEGER NOT NULL,
      pack_type TEXT NOT NULL DEFAULT 'standard',
      opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS login_streaks (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      streak INTEGER NOT NULL CHECK (streak BETWEEN 1 AND 7),
      last_claim TEXT NOT NULL,
      total_claims INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS daily_pack_usage (
      account_id TEXT NOT NULL REFERENCES accounts(id),
      day_key TEXT NOT NULL,
      packs_opened INTEGER NOT NULL CHECK (packs_opened BETWEEN 0 AND 5),
      PRIMARY KEY (account_id, day_key)
    );
    CREATE TABLE IF NOT EXISTS human_checks (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      packs_since_check INTEGER NOT NULL DEFAULT 0,
      a INTEGER,
      b INTEGER
    );
    CREATE TABLE IF NOT EXISTS free_pack_stock (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      stock INTEGER NOT NULL CHECK (stock BETWEEN 0 AND 5),
      refilled_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pack_cards (
      pack_id TEXT NOT NULL REFERENCES packs(id),
      card_id TEXT NOT NULL REFERENCES cards(id),
      slot INTEGER NOT NULL,
      PRIMARY KEY (pack_id, slot)
    );
    CREATE TABLE IF NOT EXISTS collection_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      card_id TEXT NOT NULL REFERENCES cards(id),
      pack_id TEXT REFERENCES packs(id),
      acquired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS lineups (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      formation TEXT NOT NULL,
      starters TEXT NOT NULL,
      bench TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_collection_account ON collection_cards(account_id);
    CREATE INDEX IF NOT EXISTS idx_cards_position ON cards(position);
    CREATE INDEX IF NOT EXISTS idx_cards_rarity ON cards(rarity);
  `);

  allowIconicRarity(db);
  const packColumns = new Set(db.prepare("PRAGMA table_info(packs)").all().map((column) => column.name));
  if (!packColumns.has("pack_type")) db.exec("ALTER TABLE packs ADD COLUMN pack_type TEXT NOT NULL DEFAULT 'standard'");
  const cardColumns = new Set(db.prepare("PRAGMA table_info(cards)").all().map((column) => column.name));
  for (const [name, type] of [
    ["source_title", "TEXT"],
    ["source_revision", "INTEGER"],
    ["source_url", "TEXT"],
    ["source_language", "TEXT"],
    ["source_confidence", "TEXT"]
  ]) {
    if (!cardColumns.has(name)) db.exec(`ALTER TABLE cards ADD COLUMN ${name} ${type}`);
  }

  db.prepare("INSERT OR IGNORE INTO accounts (id, name) VALUES (?, ?)").run(ACCOUNT_ID, "Demo Club");
  db.prepare("INSERT OR IGNORE INTO wallets (account_id, credits) VALUES (?, ?)").run(ACCOUNT_ID, 1200);
  removeLegacyDemoCards(db);
  for (const { prefix, catalog } of ROSTER_CATALOGS) {
    const rosterCount = db.prepare("SELECT COUNT(*) AS count FROM cards WHERE id LIKE ?").get(`${prefix}-%`).count;
    const syncedVersion = db.prepare("SELECT version FROM roster_catalog_versions WHERE prefix = ?").get(prefix)?.version;
    if (rosterCount !== catalog.cards.length || syncedVersion !== ROSTER_CATALOG_VERSION) {
      importCards(db, catalog.cards);
      removeStaleRosterCards(db, prefix, catalog.cards);
      db.prepare(`
        INSERT INTO roster_catalog_versions (prefix, version) VALUES (?, ?)
        ON CONFLICT(prefix) DO UPDATE SET version = excluded.version
      `).run(prefix, ROSTER_CATALOG_VERSION);
    }
  }
  return db;
}

function removeStaleRosterCards(db, prefix, cards) {
  const keep = new Set(cards.map((card) => card.id));
  const rows = db.prepare(`
    SELECT id FROM cards WHERE id LIKE ?
      AND NOT EXISTS (SELECT 1 FROM collection_cards WHERE card_id = cards.id)
      AND NOT EXISTS (SELECT 1 FROM pack_cards WHERE card_id = cards.id)
  `).all(`${prefix}-%`);
  const remove = db.prepare("DELETE FROM cards WHERE id = ?");
  for (const { id } of rows) if (!keep.has(id)) remove.run(id);
}

function importCards(db, input) {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_CARDS) {
    throw Object.assign(new Error(`Provide between 1 and ${MAX_CARDS} cards.`), { status: 400 });
  }
  const cards = input.map(normalizeCard);
  const ids = new Set();
  for (const card of cards) {
    if (ids.has(card.id)) throw Object.assign(new Error(`Duplicate card id in import: ${card.id}.`), { status: 400 });
    ids.add(card.id);
  }

  const player = db.prepare(`
    INSERT INTO players (id, name, nationality) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, nationality = excluded.nationality
  `);
  const club = db.prepare(`
    INSERT INTO clubs (id, name, league) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, league = excluded.league
  `);
  const insertCard = db.prepare(`
    INSERT INTO cards (
      id, player_id, club_id, edition, position, rating, rarity,
      pace, shooting, passing, dribbling, defending, physical,
      source_title, source_revision, source_url, source_language, source_confidence
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      player_id = excluded.player_id, club_id = excluded.club_id,
      edition = excluded.edition, position = excluded.position,
      rating = excluded.rating, rarity = excluded.rarity,
      pace = excluded.pace, shooting = excluded.shooting,
      passing = excluded.passing, dribbling = excluded.dribbling,
      defending = excluded.defending, physical = excluded.physical,
      source_title = excluded.source_title, source_revision = excluded.source_revision,
      source_url = excluded.source_url, source_language = excluded.source_language,
      source_confidence = excluded.source_confidence
  `);

  db.exec("BEGIN IMMEDIATE");
  try {
    for (const card of cards) {
      player.run(card.playerId, card.name, card.nationality);
      club.run(card.clubId, card.club, card.league);
      insertCard.run(
        card.id, card.playerId, card.clubId, card.edition, card.position, card.rating, card.rarity,
        card.stats.pace, card.stats.shooting, card.stats.passing,
        card.stats.dribbling, card.stats.defending, card.stats.physical,
        card.sourceTitle, card.sourceRevision, card.sourceUrl, card.sourceLanguage, card.sourceConfidence
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return cards.length;
}

const CARD_SELECT = `
  SELECT c.id, p.id AS playerId, p.name, p.nationality, c.position, c.rating, c.rarity,
    cl.id AS clubId, cl.name AS club, cl.league, c.edition,
    c.pace, c.shooting, c.passing, c.dribbling, c.defending, c.physical,
    c.source_title AS sourceTitle, c.source_revision AS sourceRevision,
    c.source_url AS sourceUrl, c.source_language AS sourceLanguage,
    c.source_confidence AS confidence
  FROM cards c
  JOIN players p ON p.id = c.player_id
  JOIN clubs cl ON cl.id = c.club_id
`;

// One card per player for the targeted packs, so a pack never shows the same player twice
// (a player has a card for each season). The standard pack keeps its plain random draw.
// Extremely rare: any pack other than the Icon pack can hold an Icon in place of its last card.
const RARE_ICON_ODDS = 1e-9;
export function pullPackCards(db, pack, random = Math.random) {
  const rows = pullPackCardsPlain(db, pack);
  if (!rows || pack.id === "icon" || random() >= RARE_ICON_ODDS) return rows;
  const icon = db.prepare(`${CARD_SELECT} WHERE c.id LIKE 'ic-%' ORDER BY RANDOM() LIMIT 1`).get();
  return icon ? [...rows.slice(0, -1), icon] : rows;
}

function pullPackCardsPlain(db, pack) {
  const pool = pack.prefixes.map(() => "c.id LIKE ?").join(" OR ");
  const likes = pack.prefixes.map((prefix) => `${prefix}%`);
  const fetchOrdered = (ids) => {
    const rows = db.prepare(`${CARD_SELECT} WHERE c.id IN (${ids.map(() => "?").join(",")})`).all(...ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => byId.get(id));
  };
  if (pack.id === "standard") {
    const rows = db.prepare(`${CARD_SELECT} WHERE ${pool} ORDER BY RANDOM() LIMIT ?`).all(...likes, pack.size);
    return rows.length === pack.size ? rows : null;
  }
  const picked = [];
  const pickedPlayers = [];
  let ceiling = 100;
  if (pack.odds) {
    const bracket = pickUltimateBracket();
    ceiling = bracket.max;
    const star = db.prepare(`
      SELECT c.id, c.player_id AS playerId FROM cards c
      WHERE (${pool}) AND c.rating BETWEEN ? AND ? ORDER BY RANDOM() LIMIT 1
    `).get(...likes, bracket.min, bracket.max);
    if (!star) return null;
    picked.push(star.id);
    pickedPlayers.push(star.playerId);
  }
  const excluded = pickedPlayers.length ? `AND c.player_id NOT IN (${pickedPlayers.map(() => "?").join(",")})` : "";
  const rest = db.prepare(`
    SELECT id FROM (
      SELECT c.id, ROW_NUMBER() OVER (PARTITION BY c.player_id ORDER BY RANDOM()) AS rn
      FROM cards c WHERE (${pool}) AND c.rating <= ? ${excluded}
    ) WHERE rn = 1 ORDER BY RANDOM() LIMIT ?
  `).all(...likes, ceiling, ...pickedPlayers, pack.size - picked.length);
  picked.push(...rest.map((row) => row.id));
  return picked.length === pack.size ? fetchOrdered(picked) : null;
}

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
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 });
  }
}

function searchCatalog(db, url) {
  const query = parseCatalogSearch(url.searchParams);
  const clauses = [];
  const params = [];
  if (query.position) { clauses.push("c.position = ?"); params.push(query.position); }
  if (query.rarity) { clauses.push("c.rarity = ?"); params.push(query.rarity); }
  if (query.league) { clauses.push("cl.league = ?"); params.push(query.league); }
  if (query.minRating !== null) { clauses.push("c.rating >= ?"); params.push(query.minRating); }
  if (query.maxRating !== null) { clauses.push("c.rating <= ?"); params.push(query.maxRating); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const order = query.sort === "rating-asc" ? "c.rating ASC, c.id"
    : query.sort === "name" ? "p.name, c.rating DESC, c.id"
      : "c.rating DESC, c.id";
  const words = normalizeSearchText(query.search).split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) {
    const from = "FROM cards c JOIN players p ON p.id = c.player_id JOIN clubs cl ON cl.id = c.club_id";
    const total = db.prepare(`SELECT COUNT(*) AS total ${from} ${where}`).get(...params).total;
    const rows = db.prepare(`${CARD_SELECT} ${where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, query.limit, query.offset);
    return { cards: rows.map(presentCard), total, offset: query.offset };
  }
  // SQLite has no unaccent, so the words are matched in JS (this local mode is a single-player demo).
  const matches = db.prepare(`${CARD_SELECT} ${where} ORDER BY ${order}`).all(...params).filter((row) => {
    const haystack = normalizeSearchText(`${row.name} ${row.club} ${row.league} ${row.edition} ${row.nationality ?? ""}`);
    return words.every((word) => haystack.includes(word));
  });
  return {
    cards: matches.slice(query.offset, query.offset + query.limit).map(presentCard),
    total: matches.length,
    offset: query.offset
  };
}

function getCatalog(db, url) {
  const clauses = [];
  const params = [];
  const search = url.searchParams.get("search")?.trim();
  const position = url.searchParams.get("position");
  const rarity = url.searchParams.get("rarity");
  if (search) {
    clauses.push("(p.name LIKE ? OR cl.name LIKE ? OR cl.league LIKE ? OR c.edition LIKE ?)");
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (position && POSITIONS.has(position)) {
    clauses.push("c.position = ?");
    params.push(position);
  }
  if (rarity && RARITIES.has(rarity)) {
    clauses.push("c.rarity = ?");
    params.push(rarity);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db.prepare(`${CARD_SELECT} ${where} ORDER BY c.rating DESC, p.name`).all(...params);
  return rows.map(presentCard);
}

function getCollection(db) {
  const rows = db.prepare(`
    ${CARD_SELECT}
    JOIN collection_cards cc ON cc.card_id = c.id
    WHERE cc.account_id = ?
    GROUP BY c.id
    ORDER BY MAX(cc.acquired_at) DESC, c.rating DESC
  `).all(ACCOUNT_ID);
  const counts = db.prepare(`
    SELECT card_id, COUNT(*) AS ownedCount
    FROM collection_cards WHERE account_id = ? GROUP BY card_id
  `).all(ACCOUNT_ID);
  const countById = new Map(counts.map((row) => [row.card_id, row.ownedCount]));
  return rows.map((row) => ({ ...presentCard(row), ownedCount: countById.get(row.id) || 0 }));
}

// Quick sale: the game buys copies back at a fixed price by rarity. The last copy of a card that is
// in the team stays: remove it from the team first.
function quickSell(db, cardId, count) {
  const card = db.prepare("SELECT rarity FROM cards WHERE id = ?").get(cardId);
  const price = card ? quickSellPrice(card.rarity) : 0;
  if (!card || price === 0) throw Object.assign(new Error("Cette carte ne peut pas être vendue rapidement."), { status: 409 });
  const copies = db.prepare("SELECT id FROM collection_cards WHERE account_id = ? AND card_id = ? ORDER BY acquired_at DESC, id DESC").all(ACCOUNT_ID, cardId);
  if (copies.length === 0) throw Object.assign(new Error("Tu ne possèdes pas cette carte."), { status: 409 });
  const n = Math.min(count, copies.length);
  const lineup = getLineup(db);
  if (n === copies.length && [...lineup.starters, ...lineup.bench].includes(cardId)) {
    throw Object.assign(new Error("Cette carte est dans ton équipe. Remplace-la avant de la vendre."), { status: 409 });
  }
  const remove = db.prepare("DELETE FROM collection_cards WHERE id = ?");
  for (const copy of copies.slice(0, n)) remove.run(copy.id);
  db.prepare("UPDATE wallets SET credits = credits + ? WHERE account_id = ?").run(price * n, ACCOUNT_ID);
  const wallet = db.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(ACCOUNT_ID);
  return { sold: n, earned: price * n, credits: wallet.credits, copiesLeft: copies.length - n };
}

function getLineup(db) {
  const row = db.prepare("SELECT formation, starters, bench FROM lineups WHERE account_id = ?").get(ACCOUNT_ID);
  if (!row) return emptyLineup();
  return { formation: row.formation, starters: JSON.parse(row.starters), bench: JSON.parse(row.bench) };
}

function saveLineup(db, payload) {
  const lineup = normalizeLineup(payload);
  const ids = [...lineup.starters, ...lineup.bench].filter(Boolean);
  if (ids.length > 0) {
    const marks = ids.map(() => "?").join(",");
    const owned = db.prepare(`
      SELECT c.id, c.player_id AS playerId FROM cards c
      WHERE c.id IN (${marks}) AND EXISTS (
        SELECT 1 FROM collection_cards cc WHERE cc.card_id = c.id AND cc.account_id = ?
      )
    `).all(...ids, ACCOUNT_ID);
    if (owned.length !== ids.length) {
      throw Object.assign(new Error("Tu ne possèdes pas toutes ces cartes."), { status: 409 });
    }
    if (new Set(owned.map((row) => row.playerId)).size !== owned.length) {
      throw Object.assign(new Error("Un joueur ne peut apparaître qu’une fois dans l’équipe."), { status: 409 });
    }
  }
  db.prepare(`
    INSERT INTO lineups (account_id, formation, starters, bench, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(account_id) DO UPDATE SET
      formation = excluded.formation, starters = excluded.starters,
      bench = excluded.bench, updated_at = excluded.updated_at
  `).run(ACCOUNT_ID, lineup.formation, JSON.stringify(lineup.starters), JSON.stringify(lineup.bench));
  return lineup;
}

export function localDailyStatus(db, now = new Date()) {
  const today = getLocalDayKey(now);
  const yesterday = getLocalDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const row = db.prepare("SELECT streak, last_claim FROM login_streaks WHERE account_id = ?").get(ACCOUNT_ID);
  const { day, claimedToday } = nextLoginDay({ lastClaim: row?.last_claim, streak: row?.streak }, today, yesterday);
  return { day, claimedToday, reward: LOGIN_REWARDS[day - 1], rewards: LOGIN_REWARDS, today };
}

export function localDailyClaim(db, now = new Date()) {
  const status = localDailyStatus(db, now);
  if (status.claimedToday) {
    const wallet = db.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(ACCOUNT_ID);
    return { claimed: false, day: status.day, reward: 0, credits: wallet.credits };
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      INSERT INTO login_streaks (account_id, streak, last_claim, total_claims) VALUES (?, ?, ?, 1)
      ON CONFLICT(account_id) DO UPDATE SET streak = excluded.streak, last_claim = excluded.last_claim, total_claims = total_claims + 1
    `).run(ACCOUNT_ID, status.day, status.today);
    db.prepare("UPDATE wallets SET credits = credits + ? WHERE account_id = ?").run(status.reward, ACCOUNT_ID);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const wallet = db.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(ACCOUNT_ID);
  return { claimed: true, day: status.day, reward: status.reward, credits: wallet.credits };
}

function createApiHandler(db) {
  return async (request, response, url) => {
    if (url.pathname === "/api/human-check") {
      if (request.method === "GET") return sendJson(response, 200, newHumanChallenge(db));
      if (request.method === "POST") {
        const body = await readJson(request);
        return sendJson(response, 200, answerHumanChallenge(db, body.answer, body.signals));
      }
    }
    if (request.method === "GET" && url.pathname === "/api/daily") {
      const { today, ...status } = localDailyStatus(db);
      return sendJson(response, 200, status);
    }
    if (request.method === "POST" && url.pathname === "/api/daily/claim") {
      return sendJson(response, 200, localDailyClaim(db));
    }
    if (request.method === "GET" && url.pathname === "/api/state") {
      const wallet = db.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(ACCOUNT_ID);
      const collection = db.prepare("SELECT COUNT(*) AS count FROM collection_cards WHERE account_id = ?").get(ACCOUNT_ID);
      const catalog = db.prepare("SELECT COUNT(*) AS count FROM cards").get();
      return sendJson(response, 200, {
        credits: wallet.credits,
        collectionCount: collection.count,
        catalogCount: catalog.count,
        ...getFreePackStatus(db),
        ...humanCheckStatus(db)
      });
    }
    if (request.method === "GET" && url.pathname === "/api/catalog/search") {
      return sendJson(response, 200, {
        ...searchCatalog(db, url),
        sources: ROSTER_CATALOGS.filter(({ prefix }) => prefix !== "ic").map(({ catalog }) => catalog.source)
      });
    }
    if (request.method === "GET" && url.pathname === "/api/catalog") {
      return sendJson(response, 200, {
        cards: getCatalog(db, url),
        sources: ROSTER_CATALOGS.filter(({ prefix }) => prefix !== "ic").map(({ catalog }) => catalog.source)
      });
    }
    if (request.method === "GET" && url.pathname === "/api/collection") {
      return sendJson(response, 200, { cards: getCollection(db) });
    }
    if (request.method === "POST" && url.pathname === "/api/cards/quick-sell") {
      const body = await readJson(request);
      const count = body?.count ?? 1;
      if (typeof body?.cardId !== "string" || !body.cardId || body.cardId.length > 200 || !Number.isInteger(count) || count < 1 || count > 500) {
        throw Object.assign(new Error("Choisis une carte et un nombre d’exemplaires."), { status: 400 });
      }
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = quickSell(db, body.cardId, count);
        db.exec("COMMIT");
        return sendJson(response, 200, result);
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
    if (request.method === "GET" && url.pathname === "/api/lineup") {
      return sendJson(response, 200, getLineup(db));
    }
    if (request.method === "PUT" && url.pathname === "/api/lineup") {
      return sendJson(response, 200, saveLineup(db, await readJson(request)));
    }
    if (request.method === "POST" && url.pathname === "/api/catalog/import") {
      const payload = await readJson(request, MAX_BODY_BYTES);
      const count = importCards(db, payload.cards);
      return sendJson(response, 201, { imported: count, catalogCount: db.prepare("SELECT COUNT(*) AS count FROM cards").get().count });
    }
    if (request.method === "POST" && url.pathname === "/api/packs/open") {
      const hasBody = Number(request.headers["content-length"] || 0) > 0 || request.headers["transfer-encoding"] !== undefined;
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
      const pullRows = pullPackCards(db, pack);
      if (!pullRows) return sendJson(response, 409, { error: `Le catalogue ne contient pas assez de cartes pour le pack ${pack.name}.` });
      const packId = randomUUID();
      const cost = source === "daily" ? 0 : pack.cost;
      db.exec("BEGIN IMMEDIATE");
      try {
        if (readHumanCheck(db).packs_since_check >= HUMAN_CHECK_EVERY) {
          throw Object.assign(new Error("HUMAN_CHECK_REQUIRED : vérifie que tu es un humain pour continuer à ouvrir des packs."), { status: 409 });
        }
        db.prepare(`
          INSERT INTO human_checks (account_id, packs_since_check) VALUES (?, 1)
          ON CONFLICT(account_id) DO UPDATE SET packs_since_check = packs_since_check + 1
        `).run(ACCOUNT_ID);
        const wallet = db.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(ACCOUNT_ID);
        if (source === "paid") {
          if (wallet.credits < pack.cost) throw Object.assign(new Error("Crédits insuffisants pour ouvrir ce pack."), { status: 409 });
          db.prepare("UPDATE wallets SET credits = credits - ? WHERE account_id = ?").run(pack.cost, ACCOUNT_ID);
        } else {
          const taken = takeFreePack(readFreePackState(db));
          if (!taken) {
            const wait = Math.ceil((refillFreePacks(readFreePackState(db)).nextInMs ?? 0) / 60000);
            throw Object.assign(new Error(`Plus de pack gratuit pour le moment : le prochain arrive dans ${Math.max(1, wait)} min. Les packs supplémentaires coûtent 100 crédits.`), { status: 409 });
          }
          writeFreePackState(db, taken);
        }
        db.prepare("INSERT INTO packs (id, account_id, cost, pack_type) VALUES (?, ?, ?, ?)").run(packId, ACCOUNT_ID, cost, pack.id);
        const packCard = db.prepare("INSERT INTO pack_cards (pack_id, card_id, slot) VALUES (?, ?, ?)");
        const collectionCard = db.prepare("INSERT INTO collection_cards (account_id, card_id, pack_id) VALUES (?, ?, ?)");
        pullRows.forEach((card, index) => {
          packCard.run(packId, card.id, index + 1);
          collectionCard.run(ACCOUNT_ID, card.id, packId);
        });
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      const wallet = db.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(ACCOUNT_ID);
      return sendJson(response, 201, {
        packId,
        credits: wallet.credits,
        source,
        pack: pack.id,
        cost,
        ...getFreePackStatus(db),
        ...humanCheckStatus(db),
        cards: pullRows.map(presentCard)
      });
    }
    return sendJson(response, 404, { error: "Route API introuvable." });
  };
}

// Static files are read, hashed and compressed once, then served from memory until the file changes:
// the browser revalidates with the ETag (a 304 with no body) instead of downloading ~470 KB of scripts
// and styles on every visit.
const COMPRESSIBLE = new Set([".css", ".html", ".js", ".json", ".svg"]);
const STATIC_CACHE = new Map();
function staticEntry(filePath) {
  const { mtimeMs, size } = statSync(filePath);
  const cached = STATIC_CACHE.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs && cached.size === size) return cached;
  const body = readFileSync(filePath);
  const compress = COMPRESSIBLE.has(extname(filePath)) && body.length > 1024;
  const entry = {
    mtimeMs,
    size,
    body,
    etag: `"${createHash("sha1").update(body).digest("base64url").slice(0, 27)}"`,
    br: compress ? brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 8 } }) : null,
    gzip: compress ? gzipSync(body, { level: 9 }) : null
  };
  STATIC_CACHE.set(filePath, entry);
  return entry;
}

// Music files: streamed (never loaded whole in memory) and with Range support, which Safari requires for audio.
function serveAudio(response, request, filePath, contentType) {
  const { size } = statSync(filePath);
  const headers = { "Content-Type": contentType, "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=3600" };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(request?.headers.range || ""));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    start = Math.max(0, start);
    if (start > end || start >= size) {
      response.writeHead(416, { "Content-Range": `bytes */${size}` });
      return response.end();
    }
    response.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
    return createReadStream(filePath, { start, end }).pipe(response);
  }
  response.writeHead(200, { ...headers, "Content-Length": size });
  return createReadStream(filePath).pipe(response);
}

function serveStatic(response, pathname, request = null) {
  let requestedPath;
  try {
    requestedPath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return "bad";
  }
  if (requestedPath.includes("\0")) {
    response.writeHead(400);
    response.end("Bad request");
    return "bad";
  }
  const filePath = requestedPath === "/demo-cards.json"
    ? DEMO_CARDS
    : resolve(PUBLIC_DIR, `.${requestedPath}`);
  if (filePath !== DEMO_CARDS && !filePath.startsWith(`${PUBLIC_DIR}${sep}`)) {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  if (!existsSync(filePath)) {
    response.writeHead(404);
    return response.end("Not found");
  }
  const extension = extname(filePath);
  const contentType = MIME_TYPES[extension] || "application/octet-stream";
  if (extension === ".mp3") return serveAudio(response, request, filePath, contentType);
  const entry = staticEntry(filePath);
  const headers = {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": extension === ".webp" ? "public, max-age=86400" : "no-cache",
    ETag: entry.etag,
    Vary: "Accept-Encoding"
  };
  if (request?.headers["if-none-match"] === entry.etag) {
    response.writeHead(304, headers);
    return response.end();
  }
  const accepted = String(request?.headers["accept-encoding"] || "");
  let body = entry.body;
  if (entry.br && /\bbr\b/.test(accepted)) {
    body = entry.br;
    headers["Content-Encoding"] = "br";
  } else if (entry.gzip && /\bgzip\b/.test(accepted)) {
    body = entry.gzip;
    headers["Content-Encoding"] = "gzip";
  }
  headers["Content-Length"] = body.length;
  response.writeHead(200, headers);
  response.end(body);
}

function getSupabaseConfig(env) {
  if (env.STORAGE_MODE !== "supabase") return null;
  const missing = ["SUPABASE_URL", "SUPABASE_ANON_KEY"]
    .filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(`Supabase mode requires ${missing.join(", ")}.`);
  }
  let url;
  try {
    url = new URL(env.SUPABASE_URL).origin;
  } catch {
    throw new Error("SUPABASE_URL must be a valid absolute URL.");
  }
  let publicUrl = "";
  const configuredPublicUrl = env.PUBLIC_URL || env.RENDER_EXTERNAL_URL;
  if (configuredPublicUrl) {
    try {
      publicUrl = new URL(configuredPublicUrl).origin;
    } catch {
      throw new Error("PUBLIC_URL must be a valid absolute URL.");
    }
  }
  return {
    supabaseUrl: url,
    publicUrl,
    anonKey: env.SUPABASE_ANON_KEY,
    serviceRoleKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ""
  };
}

export function createAppServer({
  dbPath = join(ROOT, "data", "matchlight.sqlite"),
  env = process.env,
  fetchImpl = fetch
} = {}) {
  const supabaseConfig = getSupabaseConfig(env);
  const db = supabaseConfig ? null : createDatabase(dbPath);
  const pool = null;
  const alerts = createSecurityAlerts({ env, fetchImpl });
  const onAlert = alerts.alert;
  const discord = supabaseConfig ? createDiscord({ ...supabaseConfig, env, onAlert, fetchImpl }) : null;
  const auth = supabaseConfig ? createSupabaseAuthHandler({ ...supabaseConfig, onAlert, fetchImpl }) : null;
  const api = supabaseConfig
    ? createSupabaseApiHandler({
        ...supabaseConfig,
        rosterSources: ROSTER_CATALOGS.filter(({ prefix }) => prefix !== "ic").map(({ catalog }) => catalog.source),
        catalogAdminEmail: env.SUPABASE_CATALOG_ADMIN_EMAIL,
        footballToken: env.FOOTBALL_DATA_TOKEN || "",
        onFriendly: (matchId, kind) => { discord.notifyFriendly(matchId, kind); },
        onAlert,
        fetchImpl
      })
    : createApiHandler(db);
  const headersFor = (request) => securityHeaders({ secure: isSecureRequest(request) });
  const apiLimiter = createRateLimiter({ windowMs: 60_000, max: API_REQUESTS_PER_MINUTE });
  const badRequests = createRateLimiter({ windowMs: 10 * 60_000, max: 20 });
  const handleRequest = async (request, response) => {
    for (const [name, value] of Object.entries(headersFor(request))) response.setHeader(name, value);
    let url;
    try {
      url = new URL(request.url || "/", "http://localhost");
    } catch {
      response.writeHead(400);
      return response.end("Bad request");
    }
    const noteBadRequest = () => {
      if (badRequests.hit("all").limited) onAlert("bad-requests", "site", describeRequest(request));
    };
    if (url.pathname.startsWith("/api/")) {
      try {
        if (request.method !== "GET" && request.method !== "HEAD" && !isSameOrigin(request)) {
          onAlert("cross-origin-write", url.pathname, { ...describeRequest(request), origine: request.headers.origin });
          return sendJson(response, 403, { error: "Requête refusée : origine inconnue." });
        }
        // The commit Render is serving: the GitHub workflow polls it to announce an update once it is live.
        if (request.method === "GET" && url.pathname === "/api/version") {
          response.setHeader("Cache-Control", "no-store");
          return sendJson(response, 200, { commit: env.RENDER_GIT_COMMIT || null });
        }
        if (request.method === "GET" && url.pathname === "/api/auth/config") {
          return sendJson(response, 200, {
            enabled: Boolean(supabaseConfig),
            championship: Boolean(supabaseConfig),
            market: Boolean(supabaseConfig),
            teams: Boolean(supabaseConfig),
            friends: Boolean(supabaseConfig),
            ranking: Boolean(supabaseConfig),
            trades: Boolean(supabaseConfig),
            bets: Boolean(supabaseConfig),
            gallery: Boolean(supabaseConfig),
            realBets: Boolean(supabaseConfig && env.FOOTBALL_DATA_TOKEN),
            discord: Boolean(discord?.enabled)
          });
        }
        if (auth) {
          const handled = await auth.handle(request, response, url);
          if (handled !== false) return;
          const user = await auth.user(request, response);
          if (!user) return sendJson(response, 401, { error: "Connecte-toi pour accéder à ton club." });
          const budget = apiLimiter.hit(user.user?.id || "anonymous");
          if (budget.limited) {
            onAlert("api-flood", user.user?.email || user.user?.id || "inconnu", describeRequest(request));
            response.setHeader("Retry-After", String(budget.retryAfter));
            return sendJson(response, 429, { error: "Trop de requêtes. Réessaie dans quelques secondes." });
          }
          if (await discord.handle(request, response, url, user.user, user.accessToken)) return;
          await api(request, response, url, user.user, user.accessToken);
        } else {
          await api(request, response, url);
        }
      } catch (error) {
        // An oversized body is left unread, so the connection must not be reused.
        if (error.status === 413) {
          response.setHeader("Connection", "close");
          onAlert("oversized-body", url.pathname, describeRequest(request));
        } else if (!error.status || error.status >= 500) {
          onAlert("server-error", url.pathname, { ...describeRequest(request), erreur: error.message });
        } else if (error.status === 400) {
          noteBadRequest();
        }
        sendJson(response, error.status || 500, {
          error: error.status ? error.message : "The request could not be completed."
        });
      }
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      return response.end("Method not allowed");
    }
    if (serveStatic(response, url.pathname, request) === "bad") noteBadRequest();
  };
  const server = createHttpServer((request, response) => {
    // Any failure answers with an error instead of taking the whole process down.
    Promise.resolve(handleRequest(request, response)).catch((error) => {
      onAlert("server-error", "serveur", { ...describeRequest(request), erreur: error?.message });
      if (!response.headersSent) response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Internal error");
    });
  });
  const stopLeagueWatch = discord ? discord.startLeagueWatch() : () => {};
  server.on("close", stopLeagueWatch);
  return { server, db, pool };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");
  const { server, db, pool } = createAppServer();
  server.listen(port, host, () => {
    console.log(`Matchlight is running at http://127.0.0.1:${port}`);
    console.log(process.env.STORAGE_MODE === "supabase"
      ? "Supabase Data API storage enabled."
      : "SQLite database: data/matchlight.sqlite");
  });
  const close = () => server.close(async () => {
    db?.close();
    await pool?.end();
    process.exit(0);
  });
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
}
