import assert from "node:assert/strict";
import test from "node:test";
import { canPlay, playablePositions, playedPositions } from "../public/position-rules.js";
import { misplacedStarters } from "../lineup-domain.mjs";
import { autoLineup, formationSlots, regroupLineup } from "../public/team.js";

const card = (id, position, extra = {}) => ({ id, playerId: `p-${id}`, name: id, rating: 80, position, rarity: "RARE", ...extra });

test("un attaquant droit ne joue qu'à son poste, sauf les échanges autorisés", () => {
  const ad = card("a", "RW");
  assert.equal(canPlay(ad, "AD"), true);
  assert.equal(canPlay(ad, "MD"), true);
  for (const slot of ["BU", "AG", "MC", "MG", "DD", "GB"]) assert.equal(canPlay(ad, slot), false, slot);
});

test("les quatre échanges fonctionnent dans les deux sens", () => {
  const pairs = [["CDM", "MC"], ["CM", "MDC"], ["CAM", "MC"], ["CM", "MOC"], ["RM", "AD"], ["RW", "MD"], ["LM", "AG"], ["LW", "MG"]];
  for (const [position, slot] of pairs) assert.equal(canPlay(card("x", position), slot), true, `${position} → ${slot}`);
});

test("pas d'échange en chaîne : un MDC ne joue pas MOC, un BU ne joue pas AD", () => {
  assert.equal(canPlay(card("x", "CDM"), "MOC"), false);
  assert.equal(canPlay(card("x", "CAM"), "MDC"), false);
  assert.equal(canPlay(card("x", "ST"), "AD"), false);
  assert.equal(canPlay(card("x", "LB"), "DC"), false);
  assert.equal(canPlay(card("x", "CB"), "DD"), false);
});

test("les postes supplémentaires d'un joueur comptent, avec leurs échanges", () => {
  // Messi (Q615 dans les données) : ailier droit, aussi avant-centre
  const messi = card("m", "RW", { playerId: "pl-person-q615" });
  assert.equal(canPlay(messi, "BU"), true);
  assert.deepEqual(playedPositions(messi), ["RW", "ST"]);
  assert.ok(playablePositions(messi).has("RM"));
});

test("les anciennes cartes avec seulement une ligne jouent sur toute leur ligne", () => {
  assert.equal(canPlay(card("o", "MF"), "MOC"), true);
  assert.equal(canPlay(card("o", "MF"), "BU"), false);
  assert.equal(canPlay(card("o", "FW"), "AG"), true);
});

test("le serveur ne vérifie que les cases modifiées", () => {
  const cards = new Map([["gk", card("gk", "GK")], ["st", card("st", "ST")], ["ad", card("ad", "RW")]]);
  const starters = Array(11).fill(null);
  starters[0] = "gk"; starters[8] = "ad"; starters[9] = "st"; starters[10] = "ad2"; // 4-3-3 : cases 8, 9, 10 = AG, BU, AD
  cards.set("ad2", card("ad2", "RW"));
  const lineup = { formation: "4-3-3", starters, bench: Array(7).fill(null) };
  // AD (ailier droit) sur la case BU : refusé ; le gardien et le buteur sont à leur poste.
  assert.deepEqual(misplacedStarters(lineup, null, cards), ["ad"]);
  // inchangé par rapport à l'équipe précédente : toléré
  assert.deepEqual(misplacedStarters(lineup, lineup, cards), []);
});

test("la composition automatique respecte les postes", () => {
  const cards = [];
  const slots = formationSlots("4-3-3");
  const real = { GB: "GK", DG: "LB", DC: "CB", DD: "RB", MC: "CM", AG: "LW", BU: "ST", AD: "RW" };
  slots.forEach((slot, i) => cards.push(card(`c${i}`, real[slot.label], { rating: 70 + (i % 5) })));
  cards.push(card("star-st", "ST", { rating: 99 }));
  const lineup = autoLineup(cards, "4-3-3");
  const byId = new Map(cards.map((c) => [c.id, c]));
  lineup.starters.forEach((id, i) => assert.equal(canPlay(byId.get(id), slots[i].label), true, `${slots[i].label}: ${id}`));
  assert.equal(lineup.starters[slots.findIndex((s) => s.label === "BU")], "star-st");
});

test("un changement de formation envoie sur le banc ceux qui n'ont plus de place valide", () => {
  const cards = new Map();
  const start = { formation: "4-3-3", starters: Array(11).fill(null), bench: Array(7).fill(null) };
  const slots = formationSlots("4-3-3");
  const real = { GB: "GK", DG: "LB", DC: "CB", DD: "RB", MC: "CM", AG: "LW", BU: "ST", AD: "RW" };
  slots.forEach((slot, i) => { const c = card(`c${i}`, real[slot.label]); cards.set(c.id, c); start.starters[i] = c.id; });
  const next = regroupLineup(start, "4-4-2", (id, label) => canPlay(cards.get(id), label));
  next.starters.forEach((id, i) => { if (id) assert.equal(canPlay(cards.get(id), formationSlots("4-4-2")[i].label), true); });
  const placed = [...next.starters, ...next.bench].filter(Boolean);
  assert.equal(new Set(placed).size, placed.length);
});

test("remplir automatiquement : le meilleur onze possible sous les règles de poste", () => {
  const slots = formationSlots("4-3-3");
  const mk = (id, position, rating) => card(id, position, { rating });
  const cards = [
    mk("gk", "GK", 80), mk("lb", "LB", 80), mk("cb1", "CB", 80), mk("cb2", "CB", 79), mk("rb", "RB", 80),
    mk("cm1", "CM", 80), mk("cm2", "CM", 79), mk("cm3", "CM", 78),
    mk("st-star", "ST", 95), mk("rw", "RW", 85), mk("lw", "LW", 84),
    // ailier droit très fort : doit jouer AD, pas BU (qu'il ne sait pas jouer) ; MDC/MOC peuvent suppléer au milieu
    mk("cam-star", "CAM", 92), mk("cdm-star", "CDM", 91), mk("st2", "ST", 70)
  ];
  const lineup = autoLineup(cards, "4-3-3");
  const byId = new Map(cards.map((c) => [c.id, c]));
  lineup.starters.forEach((id, i) => assert.equal(canPlay(byId.get(id), slots[i].label), true, `${slots[i].label}: ${id}`));
  const starters = new Set(lineup.starters);
  assert.ok(starters.has("st-star") && starters.has("cam-star") && starters.has("cdm-star"), "les meilleurs milieux et le meilleur buteur jouent");
  assert.ok(!starters.has("st2"));
  assert.equal(lineup.starters[slots.findIndex((s) => s.label === "BU")], "st-star");
  assert.equal(new Set(lineup.starters.filter(Boolean)).size, 11);
});

test("remplir automatiquement : un seul exemplaire par joueur et pas de case vide inutile", () => {
  const cards = [card("a1", "GK", { playerId: "p-a" }), card("a2", "GK", { playerId: "p-a", rating: 90 })];
  const lineup = autoLineup(cards, "4-3-3");
  assert.equal(lineup.starters[0], "a2");
  assert.equal(lineup.starters.filter(Boolean).length, 1);
});
