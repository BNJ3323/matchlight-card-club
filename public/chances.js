// Actions of a live match: a deterministic "dots on a pitch" replay, Top Eleven style.
// Goals, cards and injuries come from the server (they are the truth); the other attacks and the
// defensive actions are only decoration, drawn from a seed so that everybody watching the same match
// sees the very same actions.
export const ACTION_SECONDS = 4;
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
const MISS_OUTCOMES = ["saved", "saved", "post", "off", "off"];
const DEFENSE_OUTCOMES = ["tackle", "interception", "block", "clearance"];

// Positions are in the attacking team's frame: u runs from its own goal (0) to the goal it attacks (1),
// v goes across the pitch. `toPitch` turns them into pitch coordinates (home attacks to the right).
const toPitch = (side, p) => (side === "home" ? { x: p.u, y: p.v } : { x: 1 - p.u, y: 1 - p.v });

function makeChance(rand, minute, side, outcome, kind, forcedStyle) {
  const sign = rand() < 0.5 ? -1 : 1;
  const style = forcedStyle || STYLES[Math.floor(rand() * STYLES.length)];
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
    penalty: { u: 0.88, v: 0.5 }
  }[style];
  return {
    minute, side, outcome, kind, style, lane, shot,
    flip: lane < 0.5 ? 1 : -1,
    target: targets[outcome] ?? 0.5 + (rand() - 0.5) * 0.2,
    runner: Math.floor(rand() * 3),
    defender: 1 + Math.floor(rand() * 4)
  };
}

// Extra actions (decoration): near-misses by either team and defensive actions that stop an attack.
// Spread out over the match, never closer than 4 minutes to each other.
export function planActions(seed) {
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
      const penalty = kind === "miss" && rand() < 0.07;
      actions.push({ ...makeChance(rand, minute, side, outcome, kind, penalty ? "penalty" : undefined) });
      break;
    }
  }
  return actions.sort((a, b) => a.minute - b.minute);
}
// Kept under its old name for the tests and the callers that only want the near-misses.
export const planMisses = (seed) => planActions(seed).filter((action) => action.kind === "miss");

export function goalChance(seed, event) {
  const rand = rng(`${seed}:goal:${event.minute}:${event.side}:${event.name}`);
  const style = rand() < 0.08 ? "penalty" : undefined;
  return { ...makeChance(rand, event.minute, event.side, "goal", "goal", style), name: event.name };
}

function incidentAction(seed, incident) {
  const rand = rng(`${seed}:incident:${incident.minute}:${incident.type}:${incident.cardId}`);
  return {
    kind: "incident", minute: incident.minute, side: incident.side, outcome: incident.type,
    name: incident.name, position: incident.position, second: Boolean(incident.second), sub: incident.sub || null,
    spot: { u: 0.25 + rand() * 0.5, v: 0.15 + rand() * 0.7 }, incident
  };
}

const durationOf = (action) => (action.kind === "incident" ? INCIDENT_SECONDS : ACTION_SECONDS);

// The match as a timeline: every action stops the clock for a few seconds, and two actions never share
// a minute. Goals and incidents come from the server, the rest from the seed; the rest is dropped when
// it would not fit in the stoppage budget.
export function buildTimeline(seed, goals, incidents = []) {
  const mandatory = [
    ...goals.map((event) => ({ ...goalChance(seed, event), event })),
    ...incidents.map((incident) => incidentAction(seed, incident))
  ];
  let budget = STOPPAGE_BUDGET - mandatory.reduce((sum, action) => sum + durationOf(action), 0);
  const extras = [];
  for (const action of planActions(seed)) {
    if (budget < ACTION_SECONDS) break;
    extras.push(action);
    budget -= ACTION_SECONDS;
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
export function liveState(seed, events, elapsed, incidents = []) {
  const actions = buildTimeline(seed, events, incidents);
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

// The ball along a list of [time, u, v] waypoints.
function along(path, p) {
  if (p <= path[0][0]) return { u: path[0][1], v: path[0][2] };
  for (let i = 1; i < path.length; i += 1) {
    if (p <= path[i][0]) {
      const [t0, u0, v0] = path[i - 1];
      const [t1, u1, v1] = path[i];
      return mix({ u: u0, v: v0 }, { u: u1, v: v1 }, seg(p, t0, t1));
    }
  }
  const last = path[path.length - 1];
  return { u: last[1], v: last[2] };
}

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

const buildUp = {
  attack: (c) => [[0, 0.46, 0.5], [0.2, 0.56, 0.3], [0.4, 0.7, 0.64], [0.55, c.shot.u, c.shot.v]],
  counter: (c) => [[0, 0.2, 0.5], [0.25, 0.46, 0.34], [0.45, 0.72, 0.56], [0.55, c.shot.u, c.shot.v]],
  cross: (c) => [[0, 0.5, 0.5], [0.2, 0.62, c.lane], [0.4, 0.92, c.lane], [0.55, c.shot.u, c.shot.v]],
  freekick: (c) => [[0, c.shot.u, c.shot.v], [0.45, c.shot.u, c.shot.v], [0.55, c.shot.u, c.shot.v]],
  corner: (c) => [[0, 1, c.lane < 0.5 ? 0.02 : 0.98], [0.4, 1, c.lane < 0.5 ? 0.02 : 0.98], [0.55, c.shot.u, c.shot.v]],
  long: (c) => [[0, 0.5, 0.5], [0.3, 0.62, 0.4], [0.5, 0.68, 0.46], [0.55, c.shot.u, c.shot.v]],
  penalty: (c) => [[0, c.shot.u, c.shot.v], [0.5, c.shot.u, c.shot.v], [0.55, c.shot.u, c.shot.v]]
};

// What happens to the ball once the attack reaches its last pass.
function finish(chance, p, here) {
  const out = chance.outcome;
  const t = chance.target;
  if (chance.kind === "defense") {
    const stop = { u: here.u - 0.02, v: here.v + chance.flip * 0.04 };
    if (out === "tackle" || out === "interception") return p < 0.62 ? mix(here, stop, seg(p, 0.55, 0.62)) : mix(stop, { u: stop.u - 0.2, v: stop.v - chance.flip * 0.12 }, seg(p, 0.62, 1));
    if (out === "block") return p < 0.68 ? mix(here, { u: here.u + 0.04, v: lerp(here.v, 0.5, 0.5) }, seg(p, 0.55, 0.68)) : mix({ u: here.u + 0.04, v: lerp(here.v, 0.5, 0.5) }, { u: here.u - 0.07, v: here.v + chance.flip * 0.2 }, seg(p, 0.68, 1));
    return p < 0.68 ? mix(here, { u: 0.93, v: 0.5 }, seg(p, 0.55, 0.68)) : mix({ u: 0.93, v: 0.5 }, { u: 0.55, v: 0.5 + chance.flip * 0.28 }, seg(p, 0.68, 1));
  }
  const goalLine = { u: 1, v: t };
  if (p < 0.85) return mix(here, out === "saved" ? { u: 0.985, v: t } : out === "off" ? { u: 1.04, v: t } : goalLine, seg(p, 0.6, 0.85));
  if (out === "post") return mix({ u: 1, v: t }, { u: 0.93, v: t + (t > 0.5 ? 0.07 : -0.07) }, seg(p, 0.85, 1));
  if (out === "saved") return mix({ u: 0.985, v: t }, { u: 0.92, v: t + chance.flip * 0.1 }, seg(p, 0.85, 1));
  if (out === "goal") return mix(goalLine, { u: 1.03, v: t }, seg(p, 0.85, 1));
  return mix({ u: 1.04, v: t }, { u: 1.05, v: t + (t > 0.5 ? 0.04 : -0.04) }, seg(p, 0.85, 1));
}

const DEFENSE_LABELS = { tackle: "TACLE", interception: "INTERCEPTION", block: "BLOC", clearance: "DÉGAGEMENT", saved: "ARRÊT" };

// The two teams for one action, in pitch coordinates (home attacks to the right). Each team has 11
// dots, the goalkeeper first. `highlight` marks the defender (or goalkeeper) who makes a defensive play.
export function scene(chance, progress) {
  const p = clamp01(progress);
  if (chance.kind === "incident") return incidentScene(chance, p);
  const path = buildUp[chance.style](chance);
  const here = along(path, Math.min(p, 0.6));
  const ball = p < 0.55 ? along(path, p) : finish(chance, p, along(path, 0.55));
  const lead = chance.runner; // which forward gets on the end of it

  const attackers = BASE_ATT.map(([bu, bv], i) => {
    if (i === 0) return { u: bu, v: bv };
    const pull = i >= 8 ? 0.32 : i >= 5 ? 0.22 : 0.1;
    let point = { u: bu + (here.u - 0.5) * pull * 1.2, v: lerp(bv, here.v, pull * 0.7) };
    if (i === 8 + lead) point = mix(point, { u: Math.min(1, chance.shot.u + 0.01), v: chance.shot.v }, seg(p, 0.05, 0.55));
    return point;
  });
  const defenders = BASE_DEF.map(([bu, bv], i) => {
    if (i === 0) {
      if (chance.kind === "defense" && chance.outcome !== "block" && chance.outcome !== "clearance") return { u: bu, v: bv };
      const reach = chance.outcome === "saved" ? 1 : chance.outcome === "goal" ? 0.78 : 0.55;
      const dive = seg(p, 0.62, 0.85);
      return { u: lerp(0.97, 0.985, dive), v: lerp(0.5, lerp(0.5, chance.target, reach), dive) };
    }
    const squeeze = (here.u - 0.6) * 0.25;
    let point = { u: bu + squeeze, v: lerp(bv, here.v, 0.16) };
    if (chance.style === "freekick" && i >= 5 && i <= 8) point = { u: chance.shot.u + 0.09, v: chance.shot.v + (i - 6.5) * 0.045 };
    if (chance.kind === "defense" && i === chance.defender) {
      const meet = chance.outcome === "clearance" ? { u: 0.93, v: 0.5 } : { u: here.u + 0.02, v: here.v + chance.flip * 0.01 };
      point = mix(point, meet, seg(p, 0.25, 0.55));
      if (p > 0.62) point = mix(meet, { u: meet.u - 0.05, v: meet.v - chance.flip * 0.05 }, seg(p, 0.62, 1));
    }
    return point;
  });
  let highlight = null;
  if (chance.kind === "defense") highlight = { team: "def", index: chance.defender, label: DEFENSE_LABELS[chance.outcome], show: p > 0.5 };
  else if (chance.outcome === "saved") highlight = { team: "def", index: 0, label: DEFENSE_LABELS.saved, show: p > 0.8 };
  const shooter = 8 + lead;
  const place = (list, side) => list.map((point) => toPitch(side, point));
  return {
    attackers: place(attackers, chance.side), defenders: place(defenders, chance.side), ball: toPitch(chance.side, ball),
    highlight, shooter, attackingSide: chance.side
  };
}

// Cards and injuries: everybody stands still, the player concerned is marked and the referee comes.
function incidentScene(incident, p) {
  const side = incident.side;
  const base = BASE_ATT.map(([u, v]) => ({ u, v }));
  const role = /^(GK)$/.test(incident.position) ? 0
    : /^(CB|LB|RB|DF)$/.test(incident.position) ? 1 + ((incident.name || "").length % 4)
    : /^(CM|CDM|CAM|LM|RM|MF)$/.test(incident.position) ? 5 + ((incident.name || "").length % 3)
    : 8 + ((incident.name || "").length % 3);
  const spot = incident.spot;
  base[role] = { u: lerp(base[role].u, spot.u, 0.35), v: lerp(base[role].v, spot.v, 0.35) };
  const player = base[role];
  const referee = { u: player.u - 0.045, v: player.v + 0.07 };
  const around = (list) => list.map((point) => toPitch(side, point));
  return {
    attackers: around(base), defenders: around(BASE_DEF.map(([u, v]) => ({ u, v }))),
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
