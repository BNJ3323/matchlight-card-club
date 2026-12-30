// Actions of a live match: a deterministic "dots on a pitch" replay, Top Eleven style.
// Goals, cards and injuries come from the server (they are the truth); the other attacks and the
// defensive actions are only decoration, drawn from a seed so that everybody watching the same match
// sees the very same actions.
import { wideShare } from "./tactics.js";
export const ACTION_SECONDS = 5;
// Set pieces (free kick, penalty, corner) take longer: the run-up and the wall need to be seen.
export const SET_PIECE_SECONDS = 7;
export const CHANCE_SECONDS = ACTION_SECONDS;
export const INCIDENT_SECONDS = 3;
// Seconds the clock may stand still for actions in one match (a match lasts 200 seconds at most).
export const STOPPAGE_BUDGET = 100;
// The ball hits the net at this share of the animation: the score only changes then.
export const GOAL_LAND = 0.85;

function hashSeed(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function rng(text) {
  const next = hashSeed(text);
  let a = next();
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STYLES = ["attack", "counter", "cross", "freekick", "corner", "long", "attack", "cross"];
// Styles of a goal scored in open play: the set pieces with a chosen taker are not among them.
const OPEN_PLAY_STYLES = ["attack", "counter", "cross", "corner", "long", "attack", "cross"];
// Picks the style of an attack from one random roll. Free kicks and corners keep their usual share; the
// rest of the open play goes down the wings (crosses) with probability `wide`, otherwise through the middle.
function tacticalStyle(roll, wide, withFreeKick) {
  const share = withFreeKick ? 0.125 : 0;
  if (withFreeKick && roll < share) return "freekick";
  if (roll < share + 0.125) return "corner";
  const open = (roll - share - 0.125) / (1 - share - 0.125);
  if (open < wide) return "cross";
  const middle = (open - wide) / (1 - wide);
  return middle < 0.5 ? "attack" : middle < 0.75 ? "counter" : "long";
}

const MISS_OUTCOMES = ["saved", "saved", "post", "off", "off"];
const DEFENSE_OUTCOMES = ["tackle", "interception", "block", "clearance"];

// Positions are in the attacking team's frame: u runs from its own goal (0) to the goal it attacks (1),
// v goes across the pitch. `toPitch` turns them into pitch coordinates (home attacks to the right).
const toPitch = (side, p) => (side === "home" ? { x: p.u, y: p.v } : { x: 1 - p.u, y: 1 - p.v });

function makeChance(rand, minute, side, outcome, kind, forcedStyle, wide) {
  const sign = rand() < 0.5 ? -1 : 1;
  const DEFENSE_STYLE = { interception: "attack", tackle: "long", block: "attack", clearance: "cross" };
  const rolled = rand();
  const style = forcedStyle || (kind === "defense" ? DEFENSE_STYLE[outcome]
    : wide == null ? STYLES[Math.floor(rolled * STYLES.length)] : tacticalStyle(rolled, wide, true));
  const targets = {
    goal: 0.5 + sign * (0.05 + rand() * 0.03),
    saved: 0.5 + (rand() - 0.5) * 0.14,
    post: 0.5 + sign * 0.1,
    off: 0.5 + sign * (0.17 + rand() * 0.07)
  };
  const lane = rand() < 0.5 ? 0.14 : 0.86;
  const shot = {
    attack: { u: 0.84, v: 0.5 + (rand() - 0.5) * 0.2 },
    counter: { u: 0.83, v: 0.5 + (rand() - 0.5) * 0.2 },
    cross: { u: 0.9, v: 0.5 + (rand() - 0.5) * 0.1 },
    freekick: { u: 0.76, v: 0.34 + rand() * 0.32 },
    corner: { u: 0.91, v: 0.5 + (rand() - 0.5) * 0.1 },
    long: { u: 0.7, v: 0.5 + (rand() - 0.5) * 0.3 },
    penalty: { u: 0.895, v: 0.5 }
  }[style];
  return {
    minute, side, outcome, kind, style, lane, shot,
    flip: lane < 0.5 ? 1 : -1,
    target: targets[outcome] ?? 0.5 + (rand() - 0.5) * 0.2,
    runner: Math.floor(rand() * 3),
    defender: outcome === "interception" || outcome === "tackle" ? 5 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 4)
  };
}

const PENALTY_MISS_SHARE = 0.003; // share of the near-misses that are missed penalties

// Extra actions (decoration): near-misses by either team and defensive actions that stop an attack.
// Spread out over the match, never closer than 4 minutes to each other.
export function planActions(seed, tactics) {
  const rand = rng(`${seed}:actions`);
  const offensive = 7 + Math.floor(rand() * 3);
  const defensive = 4 + Math.floor(rand() * 2);
  const wanted = [...Array(offensive).fill("miss"), ...Array(defensive).fill("defense")];
  for (let i = wanted.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [wanted[i], wanted[j]] = [wanted[j], wanted[i]];
  }
  const actions = [];
  for (const kind of wanted) {
    for (let tries = 0; tries < 60; tries += 1) {
      const minute = 3 + Math.floor(rand() * 82);
      if (actions.some((other) => Math.abs(other.minute - minute) < 4)) continue;
      const side = rand() < 0.5 ? "home" : "away";
      const outcome = kind === "miss"
        ? MISS_OUTCOMES[Math.floor(rand() * MISS_OUTCOMES.length)]
        : DEFENSE_OUTCOMES[Math.floor(rand() * DEFENSE_OUTCOMES.length)];
      // Penalties are scored 9 times out of 10: about 7% of the goals are penalties (see matchlight_league_events),
      // so a missed one is rare enough to keep the conversion at 90%.
      const penalty = kind === "miss" && rand() < PENALTY_MISS_SHARE;
      actions.push({ ...makeChance(rand, minute, side, outcome, kind, penalty ? "penalty" : undefined, tactics ? wideShare(tactics[side], tactics[side === "home" ? "away" : "home"]) : undefined) });
      break;
    }
  }
  return actions.sort((a, b) => a.minute - b.minute);
}
// Kept under its old name for the tests and the callers that only want the near-misses.
export const planMisses = (seed) => planActions(seed).filter((action) => action.kind === "miss");

export function goalChance(seed, event, tactics) {
  const rand = rng(`${seed}:goal:${event.minute}:${event.side}:${event.name}`);
  const roll = rand();
  // The server says how the goal was scored; goals of older matches (no `kind`) keep the old random look.
  let style;
  if (event.kind === "penalty") style = "penalty";
  else if (event.kind === "freekick") style = "freekick";
  else if (event.kind === "open") {
    style = tactics
      ? tacticalStyle(roll, wideShare(tactics[event.side], tactics[event.side === "home" ? "away" : "home"]), false)
      : OPEN_PLAY_STYLES[Math.floor(roll * OPEN_PLAY_STYLES.length)];
    // The server says which goals come from a corner (and its taker is the assist): the others never look like one.
    if (event.corner) style = "corner";
    else if (style === "corner") style = "cross";
  } else style = roll < 0.08 ? "penalty" : undefined;
  return { ...makeChance(rand, event.minute, event.side, "goal", "goal", style), name: event.name, assist: event.assistName, goalKind: event.kind };
}

function incidentAction(seed, incident) {
  const rand = rng(`${seed}:incident:${incident.minute}:${incident.type}:${incident.cardId}`);
  return {
    kind: "incident", minute: incident.minute, side: incident.side, outcome: incident.type,
    name: incident.name, position: incident.position, second: Boolean(incident.second), sub: incident.sub || null,
    spot: { u: 0.25 + rand() * 0.5, v: 0.15 + rand() * 0.7 }, incident
  };
}

const SET_PIECES = new Set(["freekick", "penalty", "corner"]);
const durationOf = (action) => (action.kind === "incident" ? INCIDENT_SECONDS : SET_PIECES.has(action.style) ? SET_PIECE_SECONDS : ACTION_SECONDS);

// The match as a timeline: every action stops the clock for a few seconds, and two actions never share
// a minute. Goals and incidents come from the server, the rest from the seed; the rest is dropped when
// it would not fit in the stoppage budget.
export function buildTimeline(seed, goals, incidents = [], tactics) {
  const mandatory = [
    ...goals.map((event) => ({ ...goalChance(seed, event, tactics), event })),
    ...incidents.filter((incident) => incident.type !== "sub").map((incident) => incidentAction(seed, incident))
  ];
  let budget = STOPPAGE_BUDGET - mandatory.reduce((sum, action) => sum + durationOf(action), 0);
  const extras = [];
  for (const action of planActions(seed, tactics)) {
    if (budget < durationOf(action)) continue;
    extras.push(action);
    budget -= durationOf(action);
  }
  const rank = (action) => (action.kind === "incident" ? 0 : action.kind === "goal" ? 1 : 2);
  const sorted = [...mandatory, ...extras].sort((a, b) => a.minute - b.minute || rank(a) - rank(b));
  const actions = [];
  let previous = -1;
  let stoppage = 0;
  for (const action of sorted) {
    const minute = Math.max(action.minute, previous + 1);
    if (rank(action) === 2 && minute > 88) continue; // nothing decorative squeezed into the very end
    previous = minute;
    const duration = durationOf(action);
    actions.push({ ...action, minute, start: minute + stoppage, duration });
    stoppage += duration;
  }
  return actions;
}

// Seconds of play so far: frozen during a pause, using the clock of the server the poll came from.
export function matchElapsed(info, nowMs) {
  if (!info) return 0;
  const base = Number(info.elapsed) || 0;
  const received = info.receivedAt ?? nowMs;
  if (info.pause?.active && info.now && info.pause.endsAt) {
    const endsLocal = received + (Date.parse(info.pause.endsAt) - Date.parse(info.now));
    if (nowMs < endsLocal) return Math.max(0, base);
    return Math.max(0, base + (nowMs - endsLocal) / 1000);
  }
  return Math.max(0, base + (nowMs - received) / 1000);
}

// Where the match is `elapsed` seconds of play after kick-off: the game minute (stopped during an
// action), the action being played, the goals already scored, the incidents already shown and whether
// the match is over. `upcoming` is the next action and `recent` the last one, to let the pitch appear
// just before and fade just after an action.
export function liveState(seed, events, elapsed, incidents = [], tactics) {
  const actions = buildTimeline(seed, events, incidents, tactics);
  let paused = 0;
  let active = null;
  let minute = 0;
  let recent = null;
  for (const action of actions) {
    if (elapsed < action.start) break;
    if (elapsed < action.start + action.duration) {
      active = { chance: action, progress: (elapsed - action.start) / action.duration };
      minute = action.minute;
      break;
    }
    paused += action.duration;
    recent = { chance: action, since: elapsed - (action.start + action.duration) };
  }
  if (!active) minute = elapsed - paused;
  const upcoming = active ? null : actions.find((action) => action.start > elapsed) || null;
  const landed = actions.filter((action) => action.kind === "goal" && elapsed >= action.start + action.duration * GOAL_LAND).map((action) => action.event);
  const shown = actions.filter((action) => action.kind === "incident" && elapsed >= action.start).map((action) => action.incident);
  return {
    minute: Math.max(0, Math.min(90, Math.floor(minute))), over: !active && minute >= 90,
    active, goals: landed, incidents: shown,
    upcoming: upcoming ? { chance: upcoming, in: upcoming.start - elapsed } : null,
    recent
  };
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (p, from, to) => ease(clamp01((p - from) / (to - from)));
const mix = (a, b, t) => ({ u: lerp(a.u, b.u, t), v: lerp(a.v, b.v, t) });
const at = (u, v) => ({ u, v });
// Real distances: the pitch is 105 m by 68 m, so 9.15 m (the wall) is 0.087 along u and 0.135 across v.
const WALL_U = 9.15 / 105;

// Positions of the 11 players of each side at rest, in the frame of the team that attacks (u along the
// attack, v across). Index 0 is the goalkeeper, 1-4 the defenders, 5-7 midfield, 8-10 the forwards.
const BASE_ATT = [
  [0.03, 0.5],
  [0.22, 0.15], [0.22, 0.38], [0.22, 0.62], [0.22, 0.85],
  [0.45, 0.25], [0.45, 0.5], [0.45, 0.75],
  [0.64, 0.2], [0.66, 0.5], [0.64, 0.8]
];
const BASE_DEF = [
  [0.97, 0.5],
  [0.82, 0.15], [0.82, 0.38], [0.82, 0.62], [0.82, 0.85],
  [0.68, 0.15], [0.68, 0.38], [0.68, 0.62], [0.68, 0.85],
  [0.52, 0.35], [0.52, 0.65]
];


// ---- Real line-ups on the pitch -----------------------------------------------------------------
// The animation below is written for 11 virtual spots (slot 0 = goalkeeper, 1-4 defenders, 5-7 midfield,
// 8-10 forwards when attacking; 1-4, 5-8 and 9-10 when defending). A real side has its own formation
// and may be reduced after a red card: its players are put on the spots closest to where they stand in
// the formation, and a player who is not part of the action stands in his own place of the formation.
const VIRTUAL_LINES = {
  att: { D: [1, 2, 3, 4], M: [5, 6, 7], F: [8, 9, 10] },
  def: { D: [1, 2, 3, 4], M: [5, 6, 7, 8], F: [9, 10] }
};
const REST_U = { att: { G: 0.03, D: 0.22, M: 0.45, F: 0.65 }, def: { G: 0.97, D: 0.82, M: 0.68, F: 0.52 } };
const LINE_ORDER = ["D", "M", "F"];

export function lineOfPosition(position) {
  if (position === "GK") return "G";
  if (/^(CB|LB|RB|LWB|RWB|SW|DF|D)$/.test(position)) return "D";
  if (/^(LW|RW|ST|CF|SS|FW|F)$/.test(position)) return "F";
  return "M";
}

const spreadV = (n) => (n === 1 ? [0.5] : Array.from({ length: n }, (_, i) => 0.5 + (i - (n - 1) / 2) * ((n >= 5 ? 0.8 : n === 4 ? 0.7 : n === 3 ? 0.6 : 0.3) / (n - 1))));

// The dots of one side: the goalkeeper first, then defenders, midfielders and forwards, each with the
// place it holds at rest. `squad` is [{ name, line }] with line G, D, M or F. Null when it is unusable.
export function shapeOf(squad, phase) {
  if (!Array.isArray(squad) || squad.length < 7 || squad.length > 11) return null;
  const lines = { G: [], D: [], M: [], F: [] };
  for (const player of squad) lines[player.line || lineOfPosition(player.position)].push(player);
  // A side without goalkeeper (red card) puts an outfield player in goal.
  while (lines.G.length > 1) lines.M.push(lines.G.pop());
  if (!lines.G.length) {
    const from = lines.F.length ? lines.F : lines.M.length ? lines.M : lines.D;
    lines.G.push(from.pop());
  }
  const dots = [{ player: lines.G[0], line: "G", rest: { u: REST_U[phase].G, v: 0.5 } }];
  for (const line of LINE_ORDER) {
    const spots = spreadV(Math.max(1, lines[line].length));
    lines[line].forEach((player, index) => dots.push({ player, line, rest: { u: REST_U[phase][line], v: spots[index] } }));
  }
  return dots;
}

const smooth = (x, a, b) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Turns the 11 virtual positions of one side into the dots of the real squad. `owner[slot]` is the dot that
// plays the virtual spot, so that the shooter, the defender who makes the play, etc. are real players.
function retarget(virtual, rest, dots, phase) {
  const virtualLines = VIRTUAL_LINES[phase];
  const slotOf = dots.map((dot) => {
    if (dot.line === "G") return 0;
    return virtualLines[dot.line].reduce((best, slot) => (Math.abs(rest[slot].v - dot.rest.v) < Math.abs(rest[best].v - dot.rest.v) ? slot : best), virtualLines[dot.line][0]);
  });
  const owner = new Array(11).fill(-1);
  slotOf.forEach((slot, index) => { if (owner[slot] < 0) owner[slot] = index; });
  const moved = (slot) => Math.hypot(virtual[slot].u - rest[slot].u, virtual[slot].v - rest[slot].v);
  const points = dots.map((dot, index) => {
    const slot = slotOf[index];
    const weight = 1 - smooth(moved(slot), 0.06, 0.2); // a player who is part of the action leaves the formation
    return at(virtual[slot].u + (dot.rest.u - rest[slot].u) * weight, virtual[slot].v + (dot.rest.v - rest[slot].v) * weight);
  });
  // A virtual spot nobody holds (a formation with one forward has no right winger) still takes part in the
  // action when it is needed: the closest free player goes there.
  for (let slot = 1; slot < 11; slot += 1) {
    if (owner[slot] >= 0 || moved(slot) < 0.05) continue;
    let best = -1;
    let gap = Infinity;
    dots.forEach((dot, index) => {
      if (dot.line === "G" || moved(slotOf[index]) >= 0.05) return;
      const d = Math.hypot(dot.rest.u - rest[slot].u, dot.rest.v - rest[slot].v);
      if (d < gap) { gap = d; best = index; }
    });
    if (best >= 0) { points[best] = at(virtual[slot].u, virtual[slot].v); owner[slot] = best; }
  }
  for (let slot = 0; slot < 11; slot += 1) {
    if (owner[slot] >= 0) continue;
    let best = 0;
    let gap = Infinity;
    dots.forEach((dot, index) => {
      const d = Math.hypot(dot.rest.u - rest[slot].u, dot.rest.v - rest[slot].v);
      if (d < gap) { gap = d; best = index; }
    });
    owner[slot] = best;
  }
  return { points, owner };
}

// The ball goes through a list of players: each one receives it, keeps it for a moment, then passes it
// on. `chain` is [{ p: player index, pos }]; the last one is the shooter (or the player who loses the ball).
function chainOf(c) {
  const lane = c.lane;
  const sideMid = lane < 0.5 ? 5 : 7;
  const wing = lane < 0.5 ? 8 : 10;
  const shotAt = at(c.shot.u, c.shot.v);
  switch (c.style) {
    case "counter":
      return [{ p: 2 + (c.runner % 2), pos: at(0.3, 0.5), lob: true }, { p: 6, pos: at(0.52, 0.45) }, { p: 9, pos: shotAt }];
    case "cross":
      return [{ p: sideMid, pos: at(0.56, lane < 0.5 ? 0.24 : 0.76) }, { p: wing, pos: at(0.87, lane), lob: true }, { p: 9, pos: shotAt }];
    case "long":
      return [{ p: 6, pos: shotAt, dribble: at(0.46, 0.5) }];
    case "corner":
      return [{ p: sideMid, pos: at(1, lane < 0.5 ? 0.015 : 0.985) }, { p: 9, pos: shotAt, lob: true }];
    case "freekick":
    case "penalty":
      return [{ p: 7 - (c.runner % 2) * 2, pos: shotAt, runUp: true }];
    default: // attack
      return [{ p: 6, pos: at(0.46, 0.5) }, { p: sideMid, pos: at(0.6, lane < 0.5 ? 0.36 : 0.64) }, { p: 8 + (c.runner % 3), pos: shotAt }];
  }
}

const strikeAt = (c) => (c.style === "freekick" || c.style === "penalty" || c.style === "corner" ? 0.56 : 0.58);
const isSetPiece = (c) => c.style === "freekick" || c.style === "penalty";
const LOBS = new Set(["cross", "counter", "corner"]);

// Times (share of the action) at which each player of the chain receives the ball and passes it on.
function timesOf(c, chain) {
  const strike = strikeAt(c);
  const n = chain.length;
  if (isSetPiece(c) || n === 1) return [{ arrive: 0, leave: strike }];
  const first = 0.04;
  const length = (strike - 0.06 - first) / (n - 1);
  return chain.map((_, k) => ({ arrive: k === 0 ? 0 : first + k * length, leave: k === n - 1 ? strike : first + k * length + 0.38 * length }));
}

// Where the shot ends (goal line height by outcome) and what the defender does on the way.
function endOf(c) {
  const t = c.target;
  if (c.outcome === "saved") return at(0.985, t);
  if (c.outcome === "off") return at(1.04, t);
  if (c.outcome === "post") return at(1, t);
  return at(1.025, t); // goal: into the net
}

// One player of the attacking side at progress p.
function attackerAt(c, chain, times, i, p) {
  const base = at(...BASE_ATT[i]);
  const strike = strikeAt(c);
  const k = chain.findIndex((node) => node.p === i);
  let drift = i === 0 ? 0 : 0.04 * ease(p);
  let pos = at(base.u + drift, base.v);
  if (c.style === "penalty") {
    if (k < 0 && i !== 0) return at(0.745 - (i % 2) * 0.03, 0.1 + ((i - 1) / 10) * 0.8); // outside the area and the arc
  } else if (c.style === "freekick" && k < 0 && i !== 0) {
    // two players wait beside the wall, three in the area, the rest back
    if (i >= 8) return at(c.shot.u + 0.1 + (i - 8) * 0.03, 0.34 + (i - 8) * 0.16 + (c.shot.v - 0.5) * 0.2);
    if (i >= 5) return at(Math.max(0.5, c.shot.u - 0.12), 0.25 + (i - 5) * 0.25);
  } else if (c.style === "corner" && k < 0 && i !== 0) {
    if (i >= 8) return at(0.92 + (i - 8) * 0.012, 0.36 + (i - 8) * 0.14);
    if (i >= 1 && i <= 4) return at(0.84 + (i % 2) * 0.02, 0.3 + (i - 1) * 0.13); // defenders up for the corner
    if (i >= 5) return at(0.7, 0.25 + (i - 5) * 0.25);
  }
  if (k < 0) {
    // players without the ball move up and towards the ball a little
    return pos;
  }
  const node = chain[k];
  const { arrive, leave } = times[k];
  const dir = at(1, 0);
  if (node.runUp) {
    const spot = node.pos;
    const start = at(spot.u - (c.style === "penalty" ? 0.07 : 0.06), spot.v + c.flip * (c.style === "penalty" ? 0.1 : 0.12));
    // slow walk back, then the run-up and the strike
    if (p < 0.2) return mix(at(spot.u - 0.055, spot.v + c.flip * 0.1), start, seg(p, 0, 0.2));
    if (p < strike) return mix(start, spot, seg(p, 0.3, strike - 0.02));
    return at(spot.u + 0.015 * seg(p, strike, 1), spot.v);
  }
  const start = node.dribble || pos;
  const target = node.pos;
  if (p <= arrive) return start;
  if (p < leave) {
    const into = mix(start, target, seg(p, Math.max(0, arrive - 0.12), arrive + 0.001));
    return into;
  }
  return at(target.u + 0.025 * seg(p, leave, 1) * dir.u, target.v);
}

function playerPath(c, chain, times, i, p) {
  const k = chain.findIndex((node) => node.p === i);
  if (k < 0) return attackerAt(c, chain, times, i, p);
  const node = chain[k];
  const { arrive, leave } = times[k];
  const strike = strikeAt(c);
  if (node.runUp) return attackerAt(c, chain, times, i, p);
  const from = node.dribble || (c.style === "corner" && k > 0 ? at(node.pos.u - 0.03, node.pos.v + 0.05) : at(BASE_ATT[i][0], BASE_ATT[i][1]));
  if (node.dribble) {
    // the carrier brings the ball forward to the shooting spot
    if (p < strike) return mix(node.dribble, node.pos, seg(p, 0.05, strike));
    return at(node.pos.u + 0.02 * seg(p, strike, 1), node.pos.v);
  }
  // runs onto the ball: arrives exactly when the ball does, then carries it a few steps
  const run = k === 0 ? at(lerp(from.u, node.pos.u, 1), lerp(from.v, node.pos.v, 1)) : mix(from, node.pos, 1);
  let pos;
  if (p <= arrive) pos = k === 0 ? at(node.pos.u - 0.015, node.pos.v) : mix(from, run, seg(p, Math.max(0, arrive - 0.2), arrive));
  else pos = node.pos;
  if (p > arrive && p < leave) pos = mix(node.pos, at(node.pos.u + 0.025, node.pos.v), seg(p, arrive, leave));
  else if (p >= leave) pos = at(node.pos.u + 0.025 + 0.03 * seg(p, leave, 1), node.pos.v + (node.pos.v < 0.5 ? -0.01 : 0.01) * seg(p, leave, 1));
  return pos;
}

// The ball, as a point and a height (0 on the ground, 1 at the top of a lob).
function ballAt(c, chain, times, p, defenderBall) {
  const strike = strikeAt(c);
  const n = chain.length;
  const last = chain[n - 1];
  const shooterAt = (q) => playerPath(c, chain, times, last.p, q);
  const feet = (pos) => at(pos.u + 0.012, pos.v);
  // before the strike: along the chain
  if (p < strike) {
    if (isSetPiece(c)) return { pos: at(c.shot.u, c.shot.v), lift: 0 };
    for (let k = 0; k < n; k += 1) {
      const holdEnd = times[k].leave;
      if (p <= holdEnd) return { pos: feet(playerPath(c, chain, times, chain[k].p, p)), lift: 0 };
      if (k < n - 1) {
        const next = times[k + 1].arrive;
        if (p < next) {
          const f = clamp01((p - holdEnd) / (next - holdEnd));
          const from = feet(playerPath(c, chain, times, chain[k].p, holdEnd));
          let to = feet(playerPath(c, chain, times, chain[k + 1].p, next));
          if (c.kind === "defense" && c.outcome === "interception" && k === n - 2) to = interceptSpot(c, from, to);
          const lob = chain[k + 1].lob || (LOBS.has(c.style) && k === n - 2 && c.style !== "attack");
          return { pos: mix(from, to, ease(f)), lift: lob ? Math.sin(Math.PI * f) : 0 };
        }
      }
    }
    return { pos: feet(shooterAt(p)), lift: 0 };
  }
  const origin = feet(shooterAt(strike));
  if (c.kind === "defense") return defenderBall(p, origin);
  const end = endOf(c);
  if (p < GOAL_LAND) {
    const f = (p - strike) / (GOAL_LAND - strike);
    const curve = c.style === "freekick" ? Math.sin(Math.PI * f) * 0.05 * c.flip : 0; // free kicks bend round the wall
    const lift = c.style === "freekick" ? Math.sin(Math.PI * f) * 0.7 : c.style === "corner" || c.style === "cross" ? Math.sin(Math.PI * f) * 0.25 : 0;
    const m = mix(origin, end, ease(clamp01(f * 1.0)));
    return { pos: at(m.u, m.v + curve), lift };
  }
  const q = seg(p, GOAL_LAND, 1);
  if (c.outcome === "post") return { pos: mix(end, at(0.93, end.v + (end.v > 0.5 ? 0.07 : -0.07)), q), lift: 0 };
  if (c.outcome === "saved") return { pos: mix(end, at(0.92, end.v + c.flip * 0.1), q), lift: 0 };
  if (c.outcome === "goal") return { pos: mix(end, at(1.03, end.v), q), lift: 0 };
  return { pos: mix(end, at(1.05, end.v + (end.v > 0.5 ? 0.04 : -0.04)), q), lift: 0 };
}

// Where the defender cuts a pass: three quarters of the way, on the line of the pass.
const interceptSpot = (c, from, to) => mix(from, to, 0.78);

// The defending side: it follows the ball, marks the forwards and reacts to the action.
function defenderAt(c, chain, times, ballNow, i, p, ballAtP) {
  const base = at(...BASE_DEF[i]);
  const strike = strikeAt(c);
  if (i === 0) {
    const reach = c.outcome === "saved" ? 1 : c.outcome === "goal" ? 0.78 : 0.5;
    if (c.kind === "defense" && c.outcome !== "block") return at(0.97, lerp(0.5, ballNow.v, 0.15));
    const dive = seg(p, strike, GOAL_LAND);
    if (c.style === "penalty") {
      // the keeper waits on the line, then dives to a side
      const side = c.outcome === "goal" ? -c.flip * 0.1 * 1 : c.target - 0.5;
      return at(0.972, lerp(0.5, 0.5 + (c.target - 0.5) * (c.outcome === "saved" ? 1 : c.outcome === "goal" ? -0.9 : 0.2) + (c.outcome === "goal" ? side * 0 : 0), dive));
    }
    return at(lerp(0.97, 0.985, dive), lerp(lerp(0.5, ballNow.v, 0.12), lerp(0.5, c.target, reach), dive));
  }
  if (c.style === "penalty") return at(0.79 - (i % 2) * 0.03, 0.14 + ((i - 1) / 10) * 0.74);
  if (c.style === "corner") {
    // marking inside the area
    if (i <= 6) return at(0.9 + (i % 3) * 0.015, 0.34 + (i - 1) * 0.055);
    return at(0.72, 0.2 + (i - 6) * 0.15);
  }
  if (c.style === "freekick" && i >= 1 && i <= 4) {
    // the wall: 9.15 m from the ball on the line to the goal, shoulder to shoulder
    const spot = at(c.shot.u, c.shot.v);
    const toGoal = { u: 1 - spot.u, v: 0.5 - spot.v };
    const len = Math.hypot(toGoal.u * 105, toGoal.v * 68) || 1;
    const dirU = (toGoal.u * 105) / len;
    const dirV = (toGoal.v * 68) / len;
    const centre = at(spot.u + (dirU * 9.15) / 105, spot.v + (dirV * 9.15) / 68);
    // shoulder to shoulder, across the line of the shot
    const side = (i - 2.5) * 2.4;
    return at(centre.u - (dirV * side) / 105, centre.v + (dirU * side) / 68);
  }
  // normal defending: compress towards the ball, mark the forwards, one presses the carrier
  // after the strike the line stops following the ball (the shot flies on without them)
  const carrier = p < strike || c.kind === "defense" ? ballAtP.pos : ballAt(c, chain, times, strike, null).pos;
  const squeeze = (carrier.u - 0.6) * 0.3;
  let pos = at(base.u + squeeze, lerp(base.v, carrier.v, 0.16));
  if (i >= 1 && i <= 4) {
    const mark = at(...BASE_ATT[8 + ((i - 1) % 3)]);
    pos = mix(pos, at(Math.min(0.97, mark.u + 0.07), mark.v), 0.5 * ease(clamp01(p * 1.4)));
  }
  if (c.kind === "defense" && i === c.defender) return defenseMove(c, chain, times, p, pos, ballAtP);
  if (i === pressIndex(c)) {
    // presses the carrier up to the strike, then stays put: it must not follow the shot to the goal
    pos = mix(pos, at(carrier.u + 0.035, carrier.v), 0.8 * seg(p, 0.1, strike));
  }
  return pos;
}
const pressIndex = (c) => (c.kind === "defense" ? -1 : 5 + (c.runner % 4));

// The defender who makes the play (tackle, interception, block, clearance).
function defenseMove(c, chain, times, p, rest, ballP) {
  const strike = strikeAt(c);
  const lastNode = chain[chain.length - 1];
  const meet = c.outcome === "interception"
    ? mix(at(...[chain[chain.length - 2].pos.u, chain[chain.length - 2].pos.v]), at(lastNode.pos.u, lastNode.pos.v), 0.78)
    : c.outcome === "tackle" ? at(lastNode.pos.u + 0.01, lastNode.pos.v)
    : c.outcome === "block" ? at(lastNode.pos.u + 0.05, lerp(lastNode.pos.v, 0.5, 0.45))
    : at(0.93, 0.5);
  const arrive = c.outcome === "interception" ? times[chain.length - 1].arrive : c.outcome === "tackle" ? 0.5 : c.outcome === "block" ? strike + 0.03 : times[chain.length - 1].arrive;
  const reach = mix(rest, meet, seg(p, Math.max(0, arrive - 0.35), arrive));
  if (p <= arrive) return reach;
  return mix(meet, at(meet.u - 0.06, meet.v - c.flip * 0.04), seg(p, arrive, 1));
}

const DEFENSE_LABELS = { tackle: "TACLE", interception: "INTERCEPTION", block: "BLOC", clearance: "DÉGAGEMENT", saved: "ARRÊT" };

// The two teams for one action, in pitch coordinates (home attacks to the right). Each team has 11
// dots, the goalkeeper first. `lift` is the height of the ball for lobs; `highlight` marks the player
// who makes a defensive play; `shooter` is the index of the attacker who strikes.
export function scene(chance, progress, squads = null) {
  const p = clamp01(progress);
  const other = chance.side === "home" ? "away" : "home";
  const attackShape = shapeOf(squads?.[chance.side], "att");
  const defendShape = shapeOf(squads?.[other], "def");
  if (chance.kind === "incident") return incidentScene(chance, p, attackShape, defendShape);
  const chain = chainOf(chance);
  const times = timesOf(chance, chain);
  const strike = strikeAt(chance);
  const shooterIndex = chain[chain.length - 1].p;
  // what the ball does after the strike when a defender gets in the way
  const defenderBall = (q, origin) => {
    const lastNode = chain[chain.length - 1];
    if (chance.outcome === "interception") {
      const prev = chain[chain.length - 2];
      const cutAt = mix(at(prev.pos.u + 0.012, prev.pos.v), at(lastNode.pos.u, lastNode.pos.v), 0.78);
      return { pos: mix(cutAt, at(cutAt.u - 0.18, cutAt.v - chance.flip * 0.12), seg(q, 0.72, 1)), lift: 0 };
    }
    if (chance.outcome === "tackle") {
      const won = at(lastNode.pos.u - 0.02, lastNode.pos.v + chance.flip * 0.03);
      return { pos: mix(won, at(won.u - 0.2, won.v - chance.flip * 0.15), seg(q, 0.7, 1)), lift: 0 };
    }
    if (chance.outcome === "block") {
      const hit = at(origin.u + 0.05, lerp(origin.v, 0.5, 0.45));
      const to = at(hit.u - 0.07, hit.v + chance.flip * 0.2);
      return { pos: q < 0.7 ? mix(origin, hit, seg(q, strike, 0.68)) : mix(hit, to, seg(q, 0.68, 1)), lift: 0 };
    }
    const head = at(0.93, 0.5);
    return { pos: q < 0.7 ? mix(origin, head, seg(q, strike, 0.68)) : mix(head, at(0.62, 0.5 + chance.flip * 0.3), seg(q, 0.7, 1)), lift: q < 0.7 ? 0 : Math.sin(Math.PI * seg(q, 0.7, 1)) };
  };
  // For a defensive action, the chain stops at the moment the defender gets the ball: "strike" is then
  // the moment of the tackle, block or interception.
  const ballNow = ballAt(chance, chain, times, p, defenderBall);
  const attackers = [];
  const defenders = [];
  for (let i = 0; i < 11; i += 1) attackers.push(playerPath(chance, chain, times, i, p));
  for (let i = 0; i < 11; i += 1) defenders.push(defenderAt(chance, chain, times, ballNow.pos, i, p, ballNow));
  // A tackled carrier is knocked off balance.
  if (chance.kind === "defense" && chance.outcome === "tackle" && p > 0.5) {
    const j = attackers[shooterIndex];
    attackers[shooterIndex] = at(j.u - 0.012 * seg(p, 0.5, 0.7), j.v + chance.flip * 0.03 * seg(p, 0.5, 0.7));
  }
  let highlight = null;
  if (chance.kind === "defense") highlight = { team: "def", index: chance.defender, label: DEFENSE_LABELS[chance.outcome], show: p > 0.45 };
  else if (chance.outcome === "saved") highlight = { team: "def", index: 0, label: DEFENSE_LABELS.saved, show: p > 0.8 };
  let shooter = shooterIndex;
  let attackerList = attackers;
  let defenderList = defenders;
  if (attackShape) {
    const fit = retarget(attackers, BASE_ATT.map(([u, v]) => ({ u, v })), attackShape, "att");
    attackerList = fit.points;
    shooter = fit.owner[shooterIndex];
  }
  if (defendShape) {
    const fit = retarget(defenders, BASE_DEF.map(([u, v]) => ({ u, v })), defendShape, "def");
    defenderList = fit.points;
    if (highlight?.team === "def") highlight = { ...highlight, index: fit.owner[highlight.index] };
  }
  const place = (list) => list.map((point) => toPitch(chance.side, point));
  return {
    attackers: place(attackerList), defenders: place(defenderList), ball: toPitch(chance.side, ballNow.pos), lift: ballNow.lift,
    attackerNames: attackShape ? attackShape.map((dot) => dot.player.name) : null,
    defenderNames: defendShape ? defendShape.map((dot) => dot.player.name) : null,
    highlight, shooter, striking: p >= strike - 0.02, attackingSide: chance.side, setPiece: isSetPiece(chance) || chance.style === "corner"
  };
}

// Cards and injuries: everybody stands still, the player concerned is marked and the referee comes.
function incidentScene(incident, p, attackShape, defendShape) {
  const side = incident.side;
  let base = BASE_ATT.map(([u, v]) => ({ u, v }));
  let role = /^(GK)$/.test(incident.position) ? 0
    : /^(CB|LB|RB|DF)$/.test(incident.position) ? 1 + ((incident.name || "").length % 4)
    : /^(CM|CDM|CAM|LM|RM|MF)$/.test(incident.position) ? 5 + ((incident.name || "").length % 3)
    : 8 + ((incident.name || "").length % 3);
  let against = BASE_DEF.map(([u, v]) => ({ u, v }));
  if (attackShape) {
    base = attackShape.map((dot) => ({ ...dot.rest }));
    const named = attackShape.findIndex((dot) => dot.player.name === incident.name);
    role = named >= 0 ? named : 0;
  }
  if (defendShape) against = defendShape.map((dot) => ({ ...dot.rest }));
  const spot = incident.spot;
  base[role] = { u: lerp(base[role].u, spot.u, 0.35), v: lerp(base[role].v, spot.v, 0.35) };
  const player = base[role];
  const referee = { u: player.u - 0.045, v: player.v + 0.07 };
  const around = (list) => list.map((point) => toPitch(side, point));
  return {
    attackers: around(base), defenders: around(against),
    attackerNames: attackShape ? attackShape.map((dot) => dot.player.name) : null,
    defenderNames: defendShape ? defendShape.map((dot) => dot.player.name) : null,
    ball: toPitch(side, { u: player.u + 0.03, v: player.v + 0.02 }),
    highlight: { team: "att", index: role, label: null, show: true },
    referee: toPitch(side, referee), incident: true, attackingSide: side, rise: seg(p, 0.1, 0.5)
  };
}

export const OUTCOME_LABELS = {
  goal: "BUT !",
  saved: "Arrêt du gardien !",
  post: "Sur le poteau !",
  off: "Juste à côté !",
  tackle: "Tacle ! L’attaque est stoppée",
  interception: "Interception !",
  block: "Tir contré !",
  clearance: "Dégagement !"
};

export const INCIDENT_LABELS = { yellow: "CARTON JAUNE", red: "CARTON ROUGE", injury: "BLESSURE" };
