// Which cards may stand on which spot of the pitch. Shared by the browser and the server.
//  - A card can play every position its player has played (his main one, on the card, plus the
//    others listed in player-positions.js).
//  - Four swaps are always allowed, both ways: CDM/CM, CAM/CM, RM/RW and LM/LW.
//  - Older cards that only carry a line (DF, MF, FW) may fill any spot of that line.
import { EXTRA_POSITIONS } from "./player-positions.js";

// The real position each formation label stands for.
export const SLOT_POSITION = { GB: "GK", DG: "LB", DC: "CB", DD: "RB", MDC: "CDM", MC: "CM", MOC: "CAM", MG: "LM", MD: "RM", AG: "LW", AD: "RW", BU: "ST" };
const LINE_OF = { GK: "GK", CB: "DF", LB: "DF", RB: "DF", CDM: "MF", CM: "MF", CAM: "MF", LM: "MF", RM: "MF", LW: "FW", RW: "FW", ST: "FW" };
const SWAPS = [["CDM", "CM"], ["CAM", "CM"], ["RM", "RW"], ["LM", "LW"]];
const LINES = new Set(["DF", "MF", "FW"]);

// Every position the card's player can fill, exceptions included.
export function playablePositions(card) {
  if (!card?.position) return new Set();
  if (LINES.has(card.position)) return new Set(Object.keys(LINE_OF).filter((position) => LINE_OF[position] === card.position));
  const own = new Set([card.position, ...(EXTRA_POSITIONS[card.playerId] || [])]);
  const all = new Set(own);
  for (const [a, b] of SWAPS) {
    if (own.has(a)) all.add(b);
    if (own.has(b)) all.add(a);
  }
  return all;
}

// `slot` is a formation label (GB, DC, MOC, AD…) or a real position code.
export function canPlay(card, slot) {
  const position = SLOT_POSITION[slot] || slot;
  return playablePositions(card).has(position);
}

// The positions to show on a player's sheet: the main one first, then the others he has played.
export function playedPositions(card) {
  if (!card?.position || LINES.has(card.position)) return card?.position ? [card.position] : [];
  return [card.position, ...(EXTRA_POSITIONS[card.playerId] || []).filter((position) => position !== card.position)];
}
