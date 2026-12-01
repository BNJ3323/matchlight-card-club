import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { normalizeCard, presentCard } from "../card-domain.mjs";
import { toDatabaseCard } from "../supabase-backend.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let supabaseUrl;
try {
  supabaseUrl = new URL(process.env.SUPABASE_URL).origin;
} catch {
  throw new Error("SUPABASE_URL must be the Supabase project URL.");
}
const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const targetEmail = process.env.MIGRATION_USER_EMAIL?.trim().toLowerCase();
const sqlitePath = resolve(root, process.env.SQLITE_PATH || join("data", "matchlight.sqlite"));
const migrationId = "matchlight-demo-club-v1";
const importBatchSize = 200;

if (!serviceRoleKey) throw new Error("Add SUPABASE_SECRET_KEY to .env (or use the legacy SUPABASE_SERVICE_ROLE_KEY).");
if (!targetEmail) throw new Error("MIGRATION_USER_EMAIL is missing from .env.");

const localDb = new DatabaseSync(sqlitePath, { readOnly: true });
localDb.exec("PRAGMA query_only = ON");

async function request(path, { method = "GET", body } = {}) {
  const headers = {
    apikey: serviceRoleKey,
    ...(body ? { "Content-Type": "application/json" } : {})
  };
  if (serviceRoleKey.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }
  const response = await fetch(`${supabaseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await response.text();
  let payload = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("Supabase returned an unreadable response.");
    }
  }
  if (!response.ok) {
    throw new Error(payload.message || payload.msg || payload.error_description || payload.error || `Supabase request failed (${response.status}).`);
  }
  return payload;
}

function mapLocalCard(row) {
  return presentCard({
    ...row,
    playerId: row.player_id,
    clubId: row.club_id,
    sourceTitle: row.source_title,
    sourceRevision: row.source_revision,
    sourceUrl: row.source_url,
    sourceLanguage: row.source_language,
    confidence: row.source_confidence
  });
}

try {
  const userResult = await request("/auth/v1/admin/users?page=1&per_page=1000");
  const users = Array.isArray(userResult.users) ? userResult.users : [];
  const targetUser = users.find((user) => user.email?.toLowerCase() === targetEmail);
  if (!targetUser) {
    throw new Error("No matching Supabase Auth user was found. Sign up and confirm the email first.");
  }

  const existingMigration = await request(
    `/rest/v1/migration_runs?id=eq.${encodeURIComponent(migrationId)}&select=id`
  );
  if (Array.isArray(existingMigration) && existingMigration.length) {
    throw new Error("The local Matchlight club has already been migrated; no data was changed.");
  }

  const legacyAccountId = "demo-club";
  const account = localDb.prepare("SELECT name FROM accounts WHERE id = ?").get(legacyAccountId);
  const wallet = localDb.prepare("SELECT credits FROM wallets WHERE account_id = ?").get(legacyAccountId);
  if (!account || !wallet) throw new Error("The local demo club or wallet is missing.");

  const cards = localDb.prepare(`
    SELECT c.*, p.name, p.nationality, cl.name AS club, cl.league
    FROM cards c
    JOIN players p ON p.id = c.player_id
    JOIN clubs cl ON cl.id = c.club_id
    ORDER BY c.id
  `).all().map((row) => toDatabaseCard(normalizeCard(mapLocalCard(row))));
  const packs = localDb.prepare(
    "SELECT id, cost, opened_at FROM packs WHERE account_id = ? ORDER BY opened_at, id"
  ).all(legacyAccountId).map((pack) => ({
    ...pack,
    source: pack.cost === 0 ? "daily" : "paid"
  }));
  const packCards = localDb.prepare(`
    SELECT pc.pack_id, pc.card_id, pc.slot
    FROM pack_cards pc JOIN packs p ON p.id = pc.pack_id
    WHERE p.account_id = ?
  `).all(legacyAccountId);
  const collection = localDb.prepare(`
    SELECT card_id, pack_id, acquired_at FROM collection_cards
    WHERE account_id = ? ORDER BY id
  `).all(legacyAccountId);
  const dailyUsage = localDb.prepare(
    "SELECT day_key, packs_opened FROM daily_pack_usage WHERE account_id = ?"
  ).all(legacyAccountId);

  for (let offset = 0; offset < cards.length; offset += importBatchSize) {
    await request("/rest/v1/rpc/matchlight_import_catalog", {
      method: "POST",
      body: { p_cards: cards.slice(offset, offset + importBatchSize) }
    });
  }

  const result = await request("/rest/v1/rpc/matchlight_migrate_local", {
    method: "POST",
    body: {
      p_user_id: targetUser.id,
      p_migration_id: migrationId,
      p_name: account.name,
      p_credits: wallet.credits,
      p_packs: packs,
      p_pack_cards: packCards,
      p_collection: collection,
      p_daily_usage: dailyUsage
    }
  });

  console.log(
    `Migrated ${cards.length} catalog cards, ${collection.length} collection copies, ${packs.length} packs, and ${wallet.credits} credits.`
  );
  if (result?.collection !== collection.length) {
    throw new Error("Supabase returned an unexpected migration result.");
  }
} finally {
  localDb.close();
}
