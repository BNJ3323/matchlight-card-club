import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeCard } from "../card-domain.mjs";
import { toDatabaseCard } from "../supabase-backend.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let supabaseUrl;
try {
  supabaseUrl = new URL(process.env.SUPABASE_URL).origin;
} catch {
  throw new Error("SUPABASE_URL must be the Supabase project URL.");
}
const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const importBatchSize = 200;
const catalogs = [
  "premier-league-rosters-2016-2027.json",
  "ligue-1-rosters-2016-2027.json",
  "la-liga-rosters-2016-2027.json",
  "bundesliga-rosters-2016-2027.json",
  "serie-a-rosters-2016-2027.json",
  "icons-catalog.json"
];

if (!serviceRoleKey) throw new Error("Add SUPABASE_SECRET_KEY to .env (or use the legacy SUPABASE_SERVICE_ROLE_KEY).");

async function importBatch(cards) {
  const headers = {
    apikey: serviceRoleKey,
    "Content-Type": "application/json"
  };
  if (serviceRoleKey.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/matchlight_import_catalog`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_cards: cards })
  });
  const text = await response.text();
  let result;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    throw new Error("Supabase returned an unreadable catalog-import response.");
  }
  if (!response.ok) {
    throw new Error(result?.message || result?.msg || `Catalog import failed (${response.status}).`);
  }
  return Number(result);
}

let total = 0;
for (const filename of catalogs) {
  const document = JSON.parse(await readFile(join(root, "data", filename), "utf8"));
  const cards = document.cards.map((card) => toDatabaseCard(normalizeCard(card)));
  for (let offset = 0; offset < cards.length; offset += importBatchSize) {
    total += await importBatch(cards.slice(offset, offset + importBatchSize));
  }
}

console.log(`Imported ${total.toLocaleString("en")} catalog cards into Supabase.`);
