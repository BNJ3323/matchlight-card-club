// Gives every roster card the real position of its player (GK, CB, LB, RB, CDM, CM, CAM, LM, RM, LW, RW, ST)
// from data/player-positions.json. A player has one position for all of their seasons.
//  - "tm": the main position listed on the player's squad page on Transfermarkt.
//  - "estimated": players who could not be found there (mostly academy players); they get the most
//    common position of their line (CB, CM, ST).
// Idempotent. Run with `node scripts/apply-player-positions.mjs`.
import { readFileSync, writeFileSync } from "node:fs";
import { POSITIONS } from "../card-domain.mjs";

const FILES = ["la-liga", "ligue-1", "premier-league", "bundesliga", "serie-a"].map((name) => new URL(`../data/${name}-rosters-2016-2027.json`, import.meta.url));
const { tm, estimated } = JSON.parse(readFileSync(new URL("../data/player-positions.json", import.meta.url), "utf8"));
const positions = { ...estimated, ...tm };

let changed = 0;
let missing = 0;
for (const file of FILES) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  for (const card of data.cards) {
    const position = positions[card.playerId];
    if (!position) { missing += 1; continue; }
    if (!POSITIONS.has(position)) throw new Error(`Unknown position ${position} for ${card.playerId}`);
    if (card.position !== position) { card.position = position; changed += 1; }
  }
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
console.log(`${changed} cards updated, ${missing} cards without a known position.`);
