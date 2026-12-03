// Builds data/icons-catalog.json, the "Icônes" extension: one ICONIC card per legend.
// Run with `node scripts/build-icons.mjs`; the output is committed so the app needs no build step.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeCard } from "../card-domain.mjs";
import { ICONS } from "./icons-roster.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GROUP = { GK: "GK", CB: "DF", LB: "DF", RB: "DF", CDM: "MF", CM: "MF", CAM: "MF", LM: "MF", RM: "MF", LW: "FW", RW: "FW", ST: "FW" };
// Offsets applied to the rating for [pace, shooting, passing, dribbling, defending, physical].
const PROFILE = {
  ST: [0, 4, -8, -2, -40, 2], CAM: [-6, -1, 5, 5, -38, -10], CM: [-8, -4, 5, 0, -14, -4],
  CDM: [-10, -16, 0, -8, 4, 3], LM: [3, -8, 2, 6, -36, -10], RM: [3, -8, 2, 6, -36, -10],
  LW: [5, -2, -1, 6, -40, -12], RW: [5, -2, -1, 6, -40, -12], CB: [-8, -34, -16, -22, 4, 4],
  LB: [0, -24, -8, -8, 0, -2], RB: [0, -24, -8, -8, 0, -2]
};
const GOALKEEPER = { diving: 3, handling: 1, kicking: -8, reflexes: 4, speed: -14, positioning: 3 };
const KEYS = ["pace", "shooting", "passing", "dribbling", "defending", "physical"];

function slug(name) {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function offset(seed) {
  let hash = 2_166_136_261;
  for (const character of seed) { hash ^= character.charCodeAt(0); hash = Math.imul(hash, 16_777_619); }
  return (hash >>> 0) % 7 - 3;
}
const clamp = (value) => Math.max(35, Math.min(99, value));

const cards = ICONS.map(([name, nationality, role, rating]) => {
  const id = slug(name);
  const stats = role === "GK"
    ? Object.fromEntries(Object.entries(GOALKEEPER).map(([key, bias]) => [key, clamp(rating + bias + offset(`${id}|${key}`))]))
    : Object.fromEntries(KEYS.map((key, index) => [key, clamp(rating + PROFILE[role][index] + offset(`${id}|${key}`))]));
  return normalizeCardInput({
    id: `ic-${id}`, playerId: `ic-person-${id}`, name, nationality,
    clubId: "ic-club-icone", club: "Icône", league: "Icônes", edition: "Icônes",
    position: GROUP[role], rating, rarity: "ICONIC", stats
  });
});

function normalizeCardInput(card) {
  normalizeCard(card); // throws if the card is invalid
  return card;
}

const ids = new Set(cards.map((card) => card.id));
if (ids.size !== cards.length) throw new Error("Duplicate icon ids.");
const document = {
  source: {
    dataset: "Icônes",
    note: "Legends inspired by the public EA SPORTS FC Icons lists. Ratings, rarity and attributes are fictional game values, not official ratings or statistics. No imagery."
  },
  cards
};
writeFileSync(join(ROOT, "data", "icons-catalog.json"), `${JSON.stringify(document, null, 2)}\n`, "utf8");
console.log(`Wrote ${cards.length} Icônes cards.`);
