// Raises the ratings of well-known players whose generated rating was too low (see data/rating-boosts.json).
//  - each season rating follows a simple career curve around the player's peak season;
//  - an existing rating is never lowered;
//  - the per-season values are merged into data/rating-overrides.json, the six attributes of the roster cards
//    move by the same amount.
// - rarity only goes up: a peak of 85+ makes every card of the player ELITE, 80+ at least RARE.
// Safe to run twice: a second run finds nothing left to raise. Run `KEEP_RARITY=1 node scripts/update-roster-cards.mjs`
// afterwards to refresh goalkeeper attributes without touching rarity.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FILES = ["premier-league", "ligue-1", "la-liga", "bundesliga", "serie-a"].map((name) => join(ROOT, "data", `${name}-rosters-2016-2027.json`));
const STAT_KEYS = ["pace", "shooting", "passing", "dribbling", "defending", "physical"];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function boostedRating({ peak, peakYear, rise, fall }, season) {
  const year = Number.parseInt(season, 10);
  const distance = year - peakYear;
  const value = distance <= 0 ? peak + rise * distance : peak - fall * distance;
  return clamp(Math.round(value), 55, peak);
}

const boosts = JSON.parse(readFileSync(join(ROOT, "data", "rating-boosts.json"), "utf8")).players;
const byId = new Map(boosts.map((boost) => [boost.id, boost]));
const overridesPath = join(ROOT, "data", "rating-overrides.json");
const overrides = JSON.parse(readFileSync(overridesPath, "utf8"));
const changes = [];
const TIER = { COMMON: 0, RARE: 1, ELITE: 2 };
const minimumRarity = (peak) => (peak >= 85 ? "ELITE" : peak >= 80 ? "RARE" : "COMMON");

for (const path of FILES) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  for (const card of data.cards) {
    const boost = byId.get(card.playerId);
    if (!boost) continue;
    const wanted = minimumRarity(boost.peak);
    if (TIER[wanted] > TIER[card.rarity]) card.rarity = wanted;
    const season = card.edition.split(" - ").pop();
    const next = Math.max(card.rating, boostedRating(boost, season));
    const entry = overrides.players[card.playerId] ??= { name: boost.name, seasons: {} };
    entry.seasons[season] = Math.max(entry.seasons[season] ?? 0, next);
    if (next === card.rating) continue;
    const delta = next - card.rating;
    if (card.stats && card.position !== "GK") {
      for (const key of STAT_KEYS) card.stats[key] = clamp(card.stats[key] + delta, 30, 99);
    }
    changes.push({ id: card.id, name: card.name, edition: card.edition, before: card.rating, after: next });
    card.rating = next;
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
writeFileSync(overridesPath, `${JSON.stringify(overrides, null, 1)}\n`, "utf8");
console.log(`${changes.length} cards raised for ${new Set(changes.map((change) => change.name)).size} players.`);
