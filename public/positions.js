// Real football positions, as shown on the cards. The code stored on a card is English
// (GK, CB, LB…); players see the French abbreviation (GB, DC, DG…).
export const POSITION_ORDER = ["GK", "RB", "CB", "LB", "CDM", "CM", "CAM", "RM", "LM", "RW", "LW", "ST"];

const DETAILS = {
  GK: ["GB", "Gardien"],
  RB: ["DD", "Latéral droit"],
  CB: ["DC", "Défenseur central"],
  LB: ["DG", "Latéral gauche"],
  CDM: ["MDC", "Milieu défensif"],
  CM: ["MC", "Milieu central"],
  CAM: ["MOC", "Milieu offensif"],
  RM: ["MD", "Milieu droit"],
  LM: ["MG", "Milieu gauche"],
  RW: ["AD", "Ailier droit"],
  LW: ["AG", "Ailier gauche"],
  ST: ["BU", "Buteur"]
};
// Older cards only carried the line (defender, midfielder, forward).
const LEGACY = { DF: "DEF", MF: "MIL", FW: "ATT" };

export function positionLabel(code) {
  return DETAILS[code]?.[0] || LEGACY[code] || String(code ?? "");
}

export function positionName(code) {
  return DETAILS[code]?.[1] || positionLabel(code);
}

export function positionOptionsHtml() {
  return POSITION_ORDER.map((code) => `<option value="${code}">${DETAILS[code][0]} · ${DETAILS[code][1]}</option>`).join("");
}

export function fillPositionSelect(select) {
  if (!select) return;
  const first = select.querySelector("option")?.outerHTML || '<option value="">Tous les postes</option>';
  select.innerHTML = first + positionOptionsHtml();
}
