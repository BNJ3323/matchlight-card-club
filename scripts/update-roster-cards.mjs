import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FILES = [
  join(ROOT, "data", "premier-league-rosters-2016-2027.json"),
  join(ROOT, "data", "ligue-1-rosters-2016-2027.json"),
  join(ROOT, "data", "la-liga-rosters-2016-2027.json"),
  join(ROOT, "data", "bundesliga-rosters-2016-2027.json"),
  join(ROOT, "data", "serie-a-rosters-2016-2027.json")
];
// Rarity follows the card's own rating, so a weak season is never a top-tier card.
const RARITY_MIN_RATING = { elite: 86, rare: 76 };
const GOALKEEPER_BIASES = {
  diving: 6,
  handling: 3,
  kicking: -6,
  reflexes: 7,
  speed: -12,
  positioning: 5
};

function stableOffset(seed) {
  let hash = 2_166_136_261;
  for (const character of seed) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0) % 9 - 4;
}

function goalkeeperStats(card) {
  return Object.fromEntries(Object.entries(GOALKEEPER_BIASES).map(([key, bias]) => {
    const seed = `${card.playerId}|${card.edition}|${key}`;
    const value = card.rating + bias + stableOffset(seed);
    return [key, Math.max(30, Math.min(99, value))];
  }));
}

const catalogs = FILES.map((path) => ({
  path,
  data: JSON.parse(readFileSync(path, "utf8"))
}));
function rarityFor(rating) {
  return rating >= RARITY_MIN_RATING.elite ? "ELITE" : rating >= RARITY_MIN_RATING.rare ? "RARE" : "COMMON";
}

const totals = { cards: 0, goalkeepers: 0, COMMON: 0, RARE: 0, ELITE: 0 };
for (const { path, data } of catalogs) {
  for (const card of data.cards) {
    card.rarity = rarityFor(card.rating);
    if (card.position === "GK") {
      card.stats = goalkeeperStats(card);
      totals.goalkeepers += 1;
    }
    totals[card.rarity] += 1;
    totals.cards += 1;
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

console.log(`Updated ${totals.cards} cards.`);
console.log(`Goalkeeper profiles: ${totals.goalkeepers}; rarity counts: ${JSON.stringify({
  COMMON: totals.COMMON,
  RARE: totals.RARE,
  ELITE: totals.ELITE
})}.`);
