// One-shot: replaces the original placeholder ratings with more realistic ones.
//  - players listed in data/rating-overrides.json get a hand-set rating per season;
//    their six attributes are shifted by the same amount (goalkeeper profiles are rebuilt
//    afterwards by update-roster-cards.mjs, which also recomputes rarity);
//  - every other card is compressed into 50-76 so unverified players cannot out-rate stars.
// Guarded by source.ratingsRevision so running it twice cannot compress ratings twice.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FILES = ["premier-league", "ligue-1", "la-liga", "bundesliga", "serie-a"].map((name) => join(ROOT, "data", `${name}-rosters-2016-2027.json`));
const REVISION = 2;
const STAT_KEYS = ["pace", "shooting", "passing", "dribbling", "defending", "physical"];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const compress = (rating) => clamp(Math.round(50 + (rating - 45) * (26 / 41)), 50, 76);

const overrides = JSON.parse(readFileSync(join(ROOT, "data", "rating-overrides.json"), "utf8")).players;
const report = [];
let reviewed = 0;
let compressed = 0;

for (const path of FILES) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  if ((data.source.ratingsRevision ?? 1) >= REVISION) {
    console.log(`${path} already uses ratings revision ${REVISION}; nothing to do.`);
    continue;
  }
  for (const card of data.cards) {
    const season = card.edition.split(" - ").pop();
    const curated = overrides[card.playerId]?.seasons?.[season];
    const next = curated ?? compress(card.rating);
    const delta = next - card.rating;
    if (card.stats && card.position !== "GK") {
      for (const key of STAT_KEYS) card.stats[key] = clamp(card.stats[key] + delta, 30, 99);
    }
    if (curated !== undefined) {
      reviewed += 1;
      report.push({ name: card.name, edition: card.edition, before: card.rating, after: next });
    } else {
      compressed += 1;
    }
    card.rating = next;
  }
  data.source.ratingsRevision = REVISION;
  data.source.gameValues = "Ratings, rarity, and six attributes are fictional game values, not official ratings or statistics. Ratings of well-known players were set by hand per season to reflect their real level that year (data/rating-overrides.json); all other ratings are generated and kept below 77.";
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
console.log(`Hand-set cards: ${reviewed}. Compressed cards: ${compressed}.`);
writeFileSync(join(ROOT, "data", "rating-changes.json"), `${JSON.stringify(report)}\n`);
