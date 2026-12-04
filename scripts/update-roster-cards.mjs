import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FILES = [
  join(ROOT, "data", "premier-league-rosters-2016-2027.json"),
  join(ROOT, "data", "ligue-1-rosters-2016-2027.json"),
  join(ROOT, "data", "la-liga-rosters-2016-2027.json")
];
// KEEP_RARITY=1 refreshes goalkeeper attributes only and leaves every card's rarity as it is
// (used after a rating boost, so no one loses a rarity tier they already own).
const KEEP_RARITY = process.env.KEEP_RARITY === "1";
const RARITY_CUTOFFS = { elite: 0.01, rare: 0.08 };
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
const playerHistory = new Map();
for (const { data } of catalogs) {
  for (const card of data.cards) {
    let history = playerHistory.get(card.playerId);
    if (!history) {
      history = { seasons: new Set(), peakRating: 0 };
      playerHistory.set(card.playerId, history);
    }
    history.seasons.add(card.edition.split(" - ").pop());
    history.peakRating = Math.max(history.peakRating, card.rating);
  }
}

const rankedPlayers = [...playerHistory].map(([playerId, history]) => ({
  playerId,
  score: history.seasons.size * 5 + history.peakRating
})).sort((left, right) => right.score - left.score
  || (left.playerId < right.playerId ? -1 : left.playerId > right.playerId ? 1 : 0));
const rarityByPlayer = new Map(rankedPlayers.map(({ playerId }, index) => {
  const percentile = index / rankedPlayers.length;
  const rarity = percentile < RARITY_CUTOFFS.elite
    ? "ELITE"
    : percentile < RARITY_CUTOFFS.rare ? "RARE" : "COMMON";
  return [playerId, rarity];
}));

const totals = { cards: 0, goalkeepers: 0, COMMON: 0, RARE: 0, ELITE: 0 };
for (const { path, data } of catalogs) {
  for (const card of data.cards) {
    if (!KEEP_RARITY) card.rarity = rarityByPlayer.get(card.playerId);
    if (card.position === "GK") {
      card.stats = goalkeeperStats(card);
      totals.goalkeepers += 1;
    }
    totals[card.rarity] += 1;
    totals.cards += 1;
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

console.log(`Updated ${totals.cards} cards for ${playerHistory.size} players.`);
console.log(`Goalkeeper profiles: ${totals.goalkeepers}; rarity counts: ${JSON.stringify({
  COMMON: totals.COMMON,
  RARE: totals.RARE,
  ELITE: totals.ELITE
})}.`);
