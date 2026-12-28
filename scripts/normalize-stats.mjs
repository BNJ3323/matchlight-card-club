// Rebuilds the six face stats of every outfield RARE and ELITE card from its rating, so a card's
// stats match its overall (an 82 striker no longer has 95 shooting, 91 passing and 67 defending).
// Iconic cards (hand-made) and goalkeepers (profile built by update-roster-cards.mjs) are left alone.
// Deterministic and idempotent: stats depend only on rating, position and ids, never on the old stats.
// Run it after apply-rating-boosts.mjs, which shifts stats by rating deltas.
import { readFileSync, writeFileSync } from "node:fs";
import { positionGroup } from "../card-domain.mjs";

const FILES = ["la-liga", "ligue-1", "premier-league", "bundesliga", "serie-a"].map((name) => new URL(`../data/${name}-rosters-2016-2027.json`, import.meta.url));
const MAX_ABOVE_RATING = 6;

function unit(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 2001) / 1000 - 1; // -1 .. 1
}

// Offsets from the rating; f is the player's style (same in every season) between -1 and 1.
const PROFILES = {
  // f > 0 quick winger-type, f < 0 poacher
  FW: (r, f) => [r - 3 + 6 * f, r + 6 - 3 * f, r - 7, r + 3 + 3 * f, r - 38, r - 6 - 5 * f],
  // f > 0 attacking midfielder, f < 0 holding midfielder
  MF: (r, f) => [r - 8 + 3 * f, r - 9 + 9 * f, r + 4, r + 1 + 5 * f, r - 14 - 16 * f, r - 6 - 6 * f],
  // f > 0 full-back, f < 0 centre-back
  DF: (r, f) => [r - 10 + 14 * f, r - 32 + 6 * f, r - 12 + 6 * f, r - 14 + 12 * f, r + 2 - 4 * f, r - 1 - 9 * f]
};

export function faceStats(card) {
  const profile = PROFILES[positionGroup(card.position)];
  const f = unit(`style:${card.playerId}`);
  const cap = Math.min(99, card.rating + MAX_ABOVE_RATING);
  const raw = profile(card.rating, f).map((value, index) => value + 2 * unit(`${card.id}:${index}`));
  const [pace, shooting, passing, dribbling, defending, physical] = raw.map((value) => Math.round(Math.min(cap, Math.max(25, value))));
  return { pace, shooting, passing, dribbling, defending, physical };
}

const isTarget = (card) => (card.rarity === "RARE" || card.rarity === "ELITE") && PROFILES[positionGroup(card.position)];

if (process.argv[1] === new URL(import.meta.url).pathname) {
  let changed = 0;
  for (const file of FILES) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    for (const card of data.cards) {
      if (!isTarget(card)) continue;
      card.stats = faceStats(card);
      changed += 1;
    }
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
  console.log(`Stats rebuilt for ${changed} Rare/Projecteur outfield cards.`);
}
