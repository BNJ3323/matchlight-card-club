// Shared rules for a club's team sheet: a formation, 11 starters and 7 substitutes.
import { FORMATION_LINES } from "./public/formation-lines.js";
import { canPlay } from "./public/position-rules.js";
export const FORMATIONS = ["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "3-4-3", "5-3-2", "4-1-4-1", "4-5-1", "4-3-2-1", "4-4-1-1", "3-4-1-2", "3-4-2-1", "5-4-1", "4-2-2-2", "4-2-4"];
export const DEFAULT_FORMATION = FORMATIONS[0];
export const STARTER_COUNT = 11;
export const BENCH_COUNT = 7;
const CARD_ID = /^[a-z0-9][a-z0-9-]{0,63}$/i;

export function emptyLineup() {
  return {
    formation: DEFAULT_FORMATION,
    starters: Array(STARTER_COUNT).fill(null),
    bench: Array(BENCH_COUNT).fill(null)
  };
}

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function normalizeSlots(value, count, label) {
  if (!Array.isArray(value) || value.length !== count) {
    throw badRequest(`${label} doit contenir exactement ${count} emplacements.`);
  }
  return value.map((entry) => {
    if (entry === null || entry === "") return null;
    if (typeof entry !== "string" || !CARD_ID.test(entry)) throw badRequest("Identifiant de carte invalide.");
    return entry;
  });
}

// Shape check only: ownership and one-card/one-player rules need the database.
export function normalizeLineup(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw badRequest("L’équipe doit être un objet JSON.");
  }
  if (!FORMATIONS.includes(payload.formation)) throw badRequest("Formation inconnue.");
  const starters = normalizeSlots(payload.starters, STARTER_COUNT, "Les titulaires");
  const bench = normalizeSlots(payload.bench, BENCH_COUNT, "Les remplaçants");
  const placed = [...starters, ...bench].filter(Boolean);
  if (new Set(placed).size !== placed.length) throw badRequest("Une carte ne peut occuper qu’un seul emplacement.");
  return { formation: payload.formation, starters, bench };
}

// Position rules on save: every starter newly put on a spot must be able to play there. Spots that did
// not change are left alone, so teams built before the rule existed stay as they are.
// `cards` maps a card id to { playerId, position }.
export function misplacedStarters(lineup, previous, cards) {
  const lines = FORMATION_LINES[lineup.formation];
  if (!lines) return [];
  const labels = lines.flatMap(([, spots]) => spots);
  const bad = [];
  lineup.starters.forEach((id, index) => {
    if (!id) return;
    if (previous?.formation === lineup.formation && previous.starters?.[index] === id) return;
    const card = cards.get(id);
    if (card && !canPlay(card, labels[index])) bad.push(id);
  });
  return bad;
}

// Captain, free kick taker and penalty taker: each is a card id (a starter of the team) or null for "chosen by the match".
export function normalizeRoles(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw badRequest("Les rôles doivent être un objet JSON.");
  const one = (value) => {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value !== "string" || !CARD_ID.test(value)) throw badRequest("Identifiant de carte invalide.");
    return value;
  };
  return { captain: one(payload.captain), freeKick: one(payload.freeKick), penalty: one(payload.penalty) };
}
