// Big chances during a live match: a deterministic "dots on a pitch" replay, Top Eleven style.
// Goals come from the server (they are the truth); the near-misses are only decoration, drawn from
// a seed so that both players watching the same match see the very same actions.
export const CHANCE_SECONDS = 5;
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

function makeChance(rand, minute, side, outcome) {
  const sign = rand() < 0.5 ? -1 : 1;
  const targets = {
    goal: 0.5 + sign * (0.05 + rand() * 0.03),
    saved: 0.5 + (rand() - 0.5) * 0.14,
    post: 0.5 + sign * 0.1,
    off: 0.5 + sign * (0.17 + rand() * 0.07)
  };
  return {
    minute, side, outcome,
    lane: rand() < 0.5 ? -1 : 1,
    shotX: 0.5 + (rand() - 0.5) * 0.16,
    shotY: 0.2 + rand() * 0.08,
    targetX: targets[outcome]
  };
}

// Near-misses: 4 to 6 per match, never closer than 8 minutes to each other.
export function planMisses(seed) {
  const rand = rng(`${seed}:misses`);
  const count = 4 + Math.floor(rand() * 3);
  const misses = [];
  for (let tries = 0; misses.length < count && tries < 80; tries += 1) {
    const minute = 4 + Math.floor(rand() * 80);
    const side = rand() < 0.5 ? "home" : "away";
    const roll = rand();
    const outcome = roll < 0.45 ? "saved" : roll < 0.7 ? "post" : "off";
    const chance = makeChance(rand, minute, side, outcome);
    if (misses.some((other) => Math.abs(other.minute - minute) < 8)) continue;
    misses.push(chance);
  }
  return misses.sort((a, b) => a.minute - b.minute);
}

export function goalChance(seed, event) {
  const rand = rng(`${seed}:goal:${event.minute}:${event.side}:${event.name}`);
  return { ...makeChance(rand, event.minute, event.side, "goal"), name: event.name };
}

// The match as a timeline: every action (goal or near-miss) stops the clock for CHANCE_SECONDS,
// and two actions never share a minute. Near-misses come from the seed, goals from the server.
export function buildTimeline(seed, goals) {
  const misses = planMisses(seed).map((chance) => ({ ...chance, kind: "miss" }));
  const scored = goals.map((event) => ({ ...goalChance(seed, event), kind: "goal", event }));
  const sorted = [...misses, ...scored].sort((a, b) => a.minute - b.minute || (a.kind === "miss" ? -1 : 1));
  const actions = [];
  let previous = -1;
  for (const action of sorted) {
    const minute = Math.max(action.minute, previous + 1);
    if (action.kind === "miss" && minute > 88) continue; // no near-miss squeezed into the very end
    previous = minute;
    actions.push({ ...action, minute, start: minute + actions.length * CHANCE_SECONDS });
  }
  return actions;
}

// Where the match is `elapsed` real seconds after kick-off: the game minute (stopped during an
// action), the action being played, the goals already scored and whether the match is over.
export function liveState(seed, events, elapsed) {
  const actions = buildTimeline(seed, events);
  let paused = 0;
  let active = null;
  let minute = 0;
  for (const action of actions) {
    if (elapsed < action.start) break;
    if (elapsed < action.start + CHANCE_SECONDS) {
      active = { chance: action, progress: (elapsed - action.start) / CHANCE_SECONDS };
      minute = action.minute;
      break;
    }
    paused += CHANCE_SECONDS;
  }
  if (!active) minute = elapsed - paused;
  const landed = actions.filter((action) => action.kind === "goal" && elapsed >= action.start + CHANCE_SECONDS * GOAL_LAND).map((action) => action.event);
  return { minute: Math.max(0, Math.min(90, Math.floor(minute))), over: !active && minute >= 90, active, goals: landed };
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (p, from, to) => ease(clamp01((p - from) / (to - from)));
const mix = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

// Positions in a 0..1 box, the goal being attacked is at the top (y = 0).
export function scene(chance, progress) {
  const p = clamp01(progress);
  const { lane, shotX, shotY, targetX, outcome } = chance;
  const wing = { x: 0.5 + lane * 0.34, y: 0.4 };
  const carrier = mix(mix({ x: 0.5 + lane * 0.12, y: 0.78 }, { x: 0.5 + lane * 0.25, y: 0.58 }, seg(p, 0, 0.25)), wing, seg(p, 0.25, 0.5));
  const striker = mix({ x: 0.5 - lane * 0.08, y: 0.55 }, { x: shotX, y: shotY }, seg(p, 0.1, 0.55));
  const attackers = [
    carrier,
    striker,
    mix({ x: 0.5 - lane * 0.3, y: 0.62 }, { x: 0.5 - lane * 0.22, y: 0.3 }, seg(p, 0.15, 0.6)),
    mix({ x: 0.36, y: 0.74 }, { x: 0.4, y: 0.5 }, seg(p, 0.1, 0.6)),
    mix({ x: 0.64, y: 0.74 }, { x: 0.6, y: 0.5 }, seg(p, 0.1, 0.6))
  ];

  const passStart = 0.5, passEnd = 0.66, shotEnd = 0.85;
  let ball;
  if (p < passStart) ball = { x: carrier.x + 0.02, y: carrier.y - 0.015 };
  else if (p < passEnd) ball = mix(carrier, striker, seg(p, passStart, passEnd));
  else {
    const here = { x: striker.x, y: striker.y - 0.015 };
    const goalLine = { x: targetX, y: outcome === "off" ? -0.06 : -0.01 };
    if (p < shotEnd) {
      const t = seg(p, passEnd + 0.04, shotEnd);
      ball = mix(here, outcome === "saved" ? { x: targetX, y: 0.05 } : goalLine, t);
    } else if (outcome === "post") {
      const rebound = { x: targetX + Math.sign(targetX - 0.5) * 0.07, y: 0.16 };
      ball = mix({ x: targetX, y: 0 }, rebound, seg(p, shotEnd, 1));
    } else if (outcome === "saved") {
      ball = mix({ x: targetX, y: 0.05 }, { x: targetX + lane * 0.08, y: 0.13 }, seg(p, shotEnd, 1));
    } else ball = outcome === "goal" ? mix(goalLine, { x: targetX, y: -0.03 }, seg(p, shotEnd, 1)) : mix(goalLine, { x: targetX + Math.sign(targetX - 0.5) * 0.04, y: -0.08 }, seg(p, shotEnd, 1));
  }

  const bases = [0.22, 0.38, 0.5, 0.62, 0.78];
  const defenders = bases.map((x, i) => {
    const base = { x, y: 0.2 + (i % 2) * 0.07 };
    const pull = 0.12 + (i === 2 ? 0.05 : 0);
    return { x: lerp(base.x, ball.x, pull) + (p > 0.6 ? (shotX - x) * 0.08 : 0), y: lerp(base.y, Math.max(0.1, ball.y), pull) };
  });

  const reach = outcome === "saved" ? 1 : outcome === "goal" ? 0.78 : 0.55;
  const dive = seg(p, 0.62, shotEnd);
  const keeper = { x: lerp(0.5, lerp(0.5, targetX, reach), dive), y: lerp(0.045, 0.06, dive) };
  return { attackers, defenders, keeper, ball, shooter: 1 };
}

export const OUTCOME_LABELS = {
  goal: "BUT !",
  saved: "Arrêt du gardien !",
  post: "Sur le poteau !",
  off: "Juste à côté !"
};
