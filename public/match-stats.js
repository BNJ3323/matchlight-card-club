// Statistics of a live match (league or friendly). Nothing is stored: they are counted from the very same
// timeline as the pitch animation (goals and incidents from the server, near-misses from the seed), so every
// player and spectator sees the same numbers, and they grow as the match goes on.
import { buildTimeline } from "./chances.js";
import { formationLabel } from "./tactics.js";

function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const SIDES = ["home", "away"];
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function matchStats(seed, goals, incidents, elapsed, tactics) {
  const zero = () => ({ home: 0, away: 0 });
  const stats = {
    possession: zero(), shots: zero(), onTarget: zero(), saves: zero(), crosses: zero(), corners: zero(), freeKicks: zero(),
    fouls: zero(), yellows: zero(), reds: zero(), substitutions: zero()
  };
  const other = (side) => (side === "home" ? "away" : "home");
  let minute = 0;
  let paused = 0;
  for (const action of buildTimeline(seed, goals, incidents, tactics)) {
    // An action counts once half of it has been played.
    if (elapsed < action.start + action.duration / 2) break;
    if (elapsed >= action.start + action.duration) paused += action.duration;
    if (action.kind === "incident") continue;
    if (action.kind !== "goal" && action.kind !== "miss") continue;
    const side = action.side;
    stats.shots[side] += 1;
    if (action.outcome === "goal" || action.outcome === "saved") stats.onTarget[side] += 1;
    if (action.outcome === "saved") stats.saves[other(side)] += 1;
    if (action.style === "cross") stats.crosses[side] += 1;
    if (action.style === "corner") stats.corners[side] += 1;
    if (action.style === "freekick" || action.style === "penalty") stats.freeKicks[side] += 1;
  }
  minute = clamp(Math.floor(elapsed - paused), 0, 90);
  for (const incident of incidents) {
    if (incident.minute > minute) continue;
    if (incident.type === "yellow") stats.yellows[incident.side] += 1;
    if (incident.type === "red") stats.reds[incident.side] += 1;
    if ((incident.type === "injury" || incident.type === "sub") && incident.sub) stats.substitutions[incident.side] += 1;
  }
  for (const side of SIDES) {
    // Fouls: a steady rhythm for each team, plus the ones that were punished.
    const pace = 5 + seeded(`${seed}:fouls:${side}`) * 4;
    stats.fouls[side] = Math.round((minute / 90) * pace) + 2 * stats.yellows[side] + 3 * stats.reds[side];
  }
  // Possession follows the play: the team that creates more chances holds the ball more.
  const attack = (side) => stats.shots[side] + stats.corners[side] * 0.5;
  const tilt = (seeded(`${seed}:possession`) - 0.5) * 8;
  const share = clamp(50 + tilt + ((attack("home") - attack("away")) / (attack("home") + attack("away") + 3)) * 22, 30, 70);
  stats.possession.home = minute === 0 ? 50 : Math.round(share);
  stats.possession.away = 100 - stats.possession.home;
  stats.formation = { home: formationLabel(tactics?.home), away: formationLabel(tactics?.away) };
  return stats;
}

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ROWS = [
  ["possession", "Possession", "%"], ["shots", "Tirs"], ["onTarget", "Tirs cadrés"], ["saves", "Arrêts"],
  ["crosses", "Centres"], ["corners", "Corners"], ["freeKicks", "Coups francs"], ["fouls", "Fautes"],
  ["yellows", "Cartons jaunes"], ["reds", "Cartons rouges"], ["substitutions", "Remplacements"]
];

export function statsMarkup(stats, homeName, awayName) {
  const rows = ROWS.map(([key, label, unit = ""]) => {
    const home = stats[key].home;
    const away = stats[key].away;
    const total = home + away;
    const left = total ? (home / total) * 100 : 50;
    return `<li class="match-stat">
      <b class="match-stat-home">${home}${unit}</b><span>${label}</span><b class="match-stat-away">${away}${unit}</b>
      <i class="match-stat-bar" aria-hidden="true"><u style="width:${left}%"></u></i></li>`;
  }).join("");
  return `<div class="match-stats"><p class="match-stats-teams"><span>${esc(homeName)}${stats.formation?.home ? ` <small>${esc(stats.formation.home)}</small>` : ""}</span><span>${esc(awayName)}${stats.formation?.away ? ` <small>${esc(stats.formation.away)}</small>` : ""}</span></p><ul>${rows}</ul></div>`;
}

// The two tabs of the live match: the facts (goals, cards) and the statistics.
export function liveTabsMarkup(active) {
  return `<div class="match-tabs" role="tablist" aria-label="Affichage du match">
    <button type="button" role="tab" aria-selected="${active !== "stats"}" data-live-tab="facts">Match</button>
    <button type="button" role="tab" aria-selected="${active === "stats"}" data-live-tab="stats">Statistiques</button></div>`;
}
