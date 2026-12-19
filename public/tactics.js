// Tactics of a team, read from the positions of its eleven starters. They decide where the attacks come
// from in the replay of a match: down the wings or through the middle.
//  - Few full-backs (3 at the back) leave the flanks open, so the opponent attacks on the wings.
//  - Defensive midfielders close the middle, which pushes the play wide.
//  - Wingers and wide midfielders attack down the wings; several strikers attack through the middle.
const COUNT = {
  defenders: ["CB", "LB", "RB"],
  fullbacks: ["LB", "RB"],
  holders: ["CDM"],
  wingers: ["LW", "RW", "LM", "RM"],
  strikers: ["ST"],
  midfielders: ["CDM", "CM", "CAM", "LM", "RM"],
  forwards: ["LW", "RW", "ST"]
};

export function profileOf(players = []) {
  const positions = players.filter(Boolean).map((player) => player.position);
  const count = (list) => positions.filter((position) => list.includes(position)).length;
  const profile = {};
  for (const [key, list] of Object.entries(COUNT)) profile[key] = count(list);
  return profile;
}

export function tacticsOf(lineups) {
  return { home: profileOf(lineups?.home), away: profileOf(lineups?.away) };
}

// "4-3-3": defenders, midfielders, forwards (the goalkeeper is left out).
export function formationLabel(profile) {
  return profile && profile.defenders + profile.midfielders + profile.forwards ? `${profile.defenders}-${profile.midfielders}-${profile.forwards}` : "";
}

// Share of the open-play attacks of `attacker` that come down the wings against `defender`.
// 0.35 for two balanced teams; wingers, a short back line and defensive midfielders push it up,
// every striker after the first one pulls it down.
export function wideShare(attacker, defender) {
  if (!attacker || !defender) return 0.35;
  const own = attacker.wingers * 0.07 - Math.max(0, attacker.strikers - 1) * 0.16 + (attacker.strikers === 0 ? 0.06 : 0);
  const open = Math.max(0, 2 - defender.fullbacks) * 0.11 + Math.min(2, defender.holders) * 0.04;
  return Math.min(0.8, Math.max(0.08, 0.35 + own + open));
}

// Names of the players chosen as captain, free kick taker and penalty taker of a saved line-up
// ({ starters: [{ id, name }], roles: { captain, freeKick, penalty } } -> { freeKick: "Name", ... }).
// A role whose player is not among the starters is left out.
export function roleNamesOf(lineup) {
  const names = {};
  for (const [role, id] of Object.entries(lineup?.roles || {})) {
    const player = (lineup?.starters || []).find((card) => card && card.id === id);
    if (player) names[role] = player.name;
  }
  return names;
}
