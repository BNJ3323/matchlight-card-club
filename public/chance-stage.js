// Draws the actions of a live match on a small canvas (dots on a full pitch). The pitch only shows while
// something happens (an attack, a tackle, a card): it opens just before the action and folds away after it.
import { translate } from "./i18n.js";
import { tacticsOf } from "./tactics.js";
import { ACTION_SECONDS, GOAL_LAND, INCIDENT_LABELS, OUTCOME_LABELS, lineOfPosition, liveState, scene } from "./chances.js";
import { FORMATION_LINES } from "./formation-lines.js";

const W = 800;
const H = 520;
const PAD = 22;
const HOME = "#4f74ff";
const AWAY = "#ff4fa3";
const GOLD = "#ffd23f";

const px = (x) => PAD + x * (W - PAD * 2);
const py = (y) => PAD + y * (H - PAD * 2);

function drawPitch(ctx) {
  ctx.fillStyle = "#0c3a29";
  ctx.fillRect(0, 0, W, H);
  const stripe = (W - PAD * 2) / 14;
  for (let i = 0; i < 14; i += 1) {
    ctx.fillStyle = i % 2 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.05)";
    ctx.fillRect(PAD + i * stripe, PAD, stripe, H - PAD * 2);
  }
  ctx.strokeStyle = "rgba(255,255,255,.75)";
  ctx.lineWidth = 2;
  ctx.strokeRect(px(0), py(0), px(1) - px(0), py(1) - py(0));
  ctx.beginPath(); ctx.moveTo(px(0.5), py(0)); ctx.lineTo(px(0.5), py(1)); ctx.stroke();
  ctx.beginPath(); ctx.arc(px(0.5), py(0.5), 54, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(px(0.5), py(0.5), 3, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.fill();
  for (const side of [0, 1]) {
    const dir = side ? -1 : 1;
    const edge = px(side);
    ctx.strokeRect(side ? px(0.84) : px(0), py(0.22), px(0.16) - px(0), py(0.78) - py(0.22));
    ctx.strokeRect(side ? px(0.945) : px(0), py(0.37), px(0.055) - px(0), py(0.63) - py(0.37));
    ctx.beginPath(); ctx.arc(px(side ? 0.9 : 0.1), py(0.5), 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(px(side ? 0.84 : 0.16), py(0.5), 52, side ? Math.PI * 0.62 : -Math.PI * 0.38, side ? Math.PI * 1.38 : Math.PI * 0.38); ctx.stroke();
    // goal and net
    ctx.fillStyle = "rgba(255,255,255,.08)";
    ctx.fillRect(side ? edge : edge - 16, py(0.43), 16, py(0.57) - py(0.43));
    ctx.strokeStyle = "rgba(255,255,255,.35)";
    ctx.lineWidth = 1;
    for (let y = py(0.43); y <= py(0.57); y += 7) { ctx.beginPath(); ctx.moveTo(edge, y); ctx.lineTo(edge + dir * 16, y); ctx.stroke(); }
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.strokeRect(side ? edge : edge - 16, py(0.43), 16, py(0.57) - py(0.43));
    ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.lineWidth = 2;
  }
}

function dot(ctx, point, color, { radius = 11, keeper = false, ring = "rgba(255,255,255,.92)" } = {}) {
  ctx.beginPath();
  ctx.arc(px(point.x), py(point.y), radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = keeper ? 3 : 2.5;
  ctx.strokeStyle = keeper ? GOLD : ring;
  ctx.stroke();
}

function ball(ctx, point, alpha = 1, radius = 6.5, lift = 0) {
  ctx.globalAlpha = alpha;
  if (lift > 0.02) {
    // a lob: the ball is drawn higher and bigger, its shadow stays on the grass
    ctx.beginPath();
    ctx.ellipse(px(point.x), py(point.y) + 3, radius * 0.9, radius * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(px(point.x), py(point.y) - lift * 16, radius * (1 + lift * 0.45), 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#111";
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function text(ctx, value, x, y, size, color = "#fff", align = "center") {
  value = translate(String(value ?? "")); // the pitch is drawn on a canvas: the page translator cannot reach it
  ctx.font = `800 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(0,0,0,.7)";
  ctx.lineJoin = "round";
  ctx.strokeText(value, x, y);
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

// A ring that pulses around the player who makes the play (a defender, a goalkeeper, a booked player).
function halo(ctx, point, time, color = GOLD) {
  const pulse = 1 + Math.sin(time * 9) * 0.12;
  ctx.beginPath();
  ctx.arc(px(point.x), py(point.y), 19 * pulse, 0, Math.PI * 2);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

export function createChanceStage() {
  const element = document.createElement("div");
  element.className = "chance-stage";
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.className = "chance-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Actions du match sur le terrain");
  element.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  let info = null;
  // The squad of one side as it is at a given minute: the changes already made and the players sent off are
  // taken into account. Each player knows his line (G, D, M, F) so the pitch can show the real formation.
  const squadAt = (side, minute) => {
    const lineups = info?.lineups?.();
    const starters = lineups?.[side] || [];
    const slotLines = FORMATION_LINES[lineups?.[`${side}Formation`]]?.flatMap(([kind, spots]) => spots.map(() => ({ GK: "G", DF: "D", MF: "M", FW: "F" }[kind])));
    let squad = starters.map((player, index) => ({
      name: player.name, position: player.position,
      line: slotLines?.length === starters.length ? slotLines[index] : lineOfPosition(player.position)
    }));
    const replace = (outName, incoming) => {
      const out = squad.find((player) => player.name === outName);
      if (!out || !incoming || squad.some((player) => player.name === incoming.name)) return;
      squad = squad.filter((player) => player !== out);
      squad.push({ name: incoming.name, position: incoming.position, line: out.line });
    };
    for (const sub of info?.substitutions?.() || []) {
      if (sub.side === side && sub.minute <= minute && sub.sub) replace(sub.name, sub.sub);
    }
    for (const incident of info?.incidents?.() || []) {
      if (incident.side !== side || incident.minute >= minute) continue;
      if (incident.type === "injury") replace(incident.name, incident.sub);
      else if (incident.type === "red") squad = squad.filter((player) => player.name !== incident.name);
    }
    return squad;
  };
  const squadsAt = (minute) => ({ home: squadAt("home", minute), away: squadAt("away", minute) });
  // The name of the player who takes the shot: the scorer, or a forward of the line-up when it is known.
  const shooterNameOf = (chance, view) => {
    if (chance.name) return chance.name;
    // Free kicks and penalties are taken by the player the coach chose.
    const taker = chance.style === "penalty" ? "penalty" : chance.style === "freekick" ? "freeKick" : null;
    const chosen = taker && info?.lineups?.()?.[`${chance.side}Roles`]?.[taker];
    if (chosen) return chosen;
    if (view?.attackerNames?.[view.shooter]) return view.attackerNames[view.shooter];
    const squad = squadAt(chance.side, chance.minute);
    if (!squad?.length) return null;
    const forwards = squad.filter((player) => /^(ST|CF|LW|RW|CAM|LM|RM|CM|CDM|FW|MF|AM)$/.test(player.position));
    const pool = forwards.length ? forwards : squad.filter((player) => player.position !== "GK");
    return pool.length ? pool[(chance.minute * 7 + chance.runner) % pool.length].name : null;
  };
  // The name of the defender (or goalkeeper) who makes the play, taken among the right positions of the defending side.
  const defenderNameOf = (chance, index, view) => {
    if (view?.defenderNames?.[index]) return view.defenderNames[index];
    const squad = squadAt(chance.side === "home" ? "away" : "home", chance.minute);
    if (!squad?.length) return null;
    const lines = index === 0 ? /^GK$/ : index <= 4 ? /^(CB|LB|RB|LWB|RWB|SW|DF|D)$/ : /^(CM|CDM|CAM|LM|RM|MF|M|AM|DM)$/;
    const pool = squad.filter((player) => lines.test(player.position));
    const any = pool.length ? pool : squad.filter((player) => player.position !== "GK");
    return any.length ? any[(chance.minute * 7 + index * 3) % any.length].name : null;
  };
  let raf = 0;
  let last = 0;
  let presence = 0;
  let shown = null; // the action still on the pitch while it folds away: { chance, progress }

  // The pitch is a pop-up over the match: it grows and fades in just before an action, and folds away after.
  function setPresence(next) {
    presence = next;
    const eased = presence * presence * (3 - 2 * presence);
    element.style.opacity = String(eased);
    element.style.transform = `translate(-50%, -50%) scale(${(0.9 + 0.1 * eased).toFixed(3)})`;
    element.dataset.open = presence > 0.02 ? "true" : "false";
  }

  function drawAction(chance, progress, time) {
    const squads = squadsAt(chance.minute);
    const view = scene(chance, progress, squads);
    const attackColor = view.attackingSide === "home" ? HOME : AWAY;
    const defendColor = view.attackingSide === "home" ? AWAY : HOME;
    drawPitch(ctx);
    view.defenders.forEach((p, i) => dot(ctx, p, defendColor, { keeper: i === 0 }));
    view.attackers.forEach((p, i) => dot(ctx, p, attackColor, { keeper: i === 0 }));
    const team = view.attackingSide === "home" ? info.homeName : info.awayName;
    const label = (value, color, size = 24) => text(ctx, value, W / 2, 40, size, color);

    if (chance.kind === "incident") {
      const player = view.attackers[view.highlight.index];
      halo(ctx, player, time, chance.outcome === "red" ? "#ff4d5e" : GOLD);
      dot(ctx, view.referee, "#111", { radius: 7, ring: GOLD });
      ball(ctx, view.ball, 0.9, 5);
      const rise = view.rise;
      const cx = px(player.x);
      const cy = py(player.y) - 38 - rise * 14;
      if (chance.outcome === "injury") {
        ctx.fillStyle = "#fff";
        ctx.fillRect(cx - 14, cy - 14, 28, 28);
        ctx.fillStyle = "#e11d2e";
        ctx.fillRect(cx - 4, cy - 11, 8, 22);
        ctx.fillRect(cx - 11, cy - 4, 22, 8);
      } else {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.12 + rise * 0.12);
        ctx.fillStyle = chance.outcome === "red" ? "#e11d2e" : GOLD;
        ctx.fillRect(-11, -16, 22, 32);
        ctx.restore();
      }
      const title = chance.outcome === "red" && chance.second ? "DEUXIÈME JAUNE : EXPULSÉ" : INCIDENT_LABELS[chance.outcome];
      label(title, chance.outcome === "red" ? "#ff6b78" : GOLD, 26);
      text(ctx, chance.name || "", W / 2, 72, 19);
      if (chance.outcome === "injury" && chance.sub && progress > 0.55) text(ctx, `Remplacé par ${chance.sub.name}`, W / 2, H - 38, 17, "#9fefff");
      text(ctx, team, W / 2, H - 14, 17);
      return;
    }

    const attacker = view.attackers[view.shooter];
    if (view.highlight?.show) {
      const target = view.highlight.team === "def" ? view.defenders[view.highlight.index] : view.attackers[view.highlight.index];
      halo(ctx, target, time, "#7ee0ff");
      text(ctx, view.highlight.label, px(target.x), py(target.y) - 28, 15, "#7ee0ff");
      if (view.highlight.team === "def") {
        const defenderName = defenderNameOf(chance, view.highlight.index, view);
        if (defenderName) text(ctx, defenderName, px(target.x), py(target.y) + 32, 15, "#7ee0ff");
      }
    }
    for (let i = 3; i >= 1; i -= 1) {
      const earlier = scene(chance, Math.max(0, progress - i * 0.025), squads);
      if (Math.hypot(earlier.ball.x - view.ball.x, earlier.ball.y - view.ball.y) > 0.004) ball(ctx, earlier.ball, 0.14 * (4 - i), 3.5 + (3 - i), earlier.lift);
    }
    ball(ctx, view.ball, 1, 6.5, view.lift);
    const shooterName = shooterNameOf(chance, view);
    if (shooterName && (view.setPiece || progress > 0.35)) {
      halo(ctx, attacker, time, GOLD);
      text(ctx, shooterName, px(attacker.x), py(attacker.y) + 32, 15);
    }
    // Only penalties and free kicks are named; a goal from open play is just "BUT".
    const outcomeLabel = chance.outcome === "goal" && chance.goalKind === "penalty" ? "BUT SUR PENALTY"
      : chance.outcome === "goal" && chance.goalKind === "freekick" ? "BUT SUR COUP FRANC"
      : OUTCOME_LABELS[chance.outcome];
    if (chance.kind === "defense") {
      // No title while the action builds up ("ACTION DÉFENSIVE" would say that no goal is coming).
      if (progress >= 0.55) label(outcomeLabel, "#7ee0ff", 24);
      text(ctx, team, W / 2, H - 14, 17);
    } else if (!view.striking) {
      text(ctx, team, W / 2, H - 14, 17);
    } else if (progress >= GOAL_LAND || chance.outcome === "saved") {
      const pulse = 1 + Math.sin((progress - GOAL_LAND) * 40) * 0.04;
      if (chance.outcome === "goal") {
        ctx.fillStyle = `rgba(255,255,255,${0.22 * Math.max(0, 1 - Math.max(0, progress - GOAL_LAND) / (1 - GOAL_LAND))})`;
        ctx.fillRect(0, 0, W, H);
      }
      if (progress >= GOAL_LAND - 0.02) label(outcomeLabel, chance.outcome === "goal" ? GOLD : "#fff", Math.round((chance.outcome === "goal" ? 36 : 24) * pulse));
      if (chance.outcome === "goal" && chance.assist && progress >= GOAL_LAND) text(ctx, `Passe décisive : ${chance.assist}`, W / 2, H - 40, 17, "#9fefff");
      text(ctx, team, W / 2, H - 14, 17);
    } else {
      text(ctx, team, W / 2, H - 14, 17);
    }
  }

  let lastTime = 0;
  function draw(time = performance.now()) {
    if (!info) return;
    const dt = Math.min(0.1, Math.max(0, (time - lastTime) / 1000));
    lastTime = time;
    const state = liveState(info.seed, info.events(), info.elapsed(), info.incidents?.() || [], tacticsOf(info.lineups?.()));
    let target = null;
    let progress = 0;
    if (state.active) {
      target = state.active.chance;
      progress = state.active.progress;
    } else if (state.upcoming && state.upcoming.in < 0.7) {
      target = state.upcoming.chance;
    } else if (state.recent && state.recent.since < 0.9) {
      target = state.recent.chance;
      progress = 0.999;
    }
    if (target) shown = { chance: target, progress };
    const goal = target ? 1 : 0;
    const step = dt / 0.3;
    setPresence(goal > presence ? Math.min(goal, presence + step) : Math.max(goal, presence - step));
    if (presence <= 0.02) { shown = null; return; }
    if (shown) drawAction(shown.chance, shown.progress, time / 1000);
  }

  function frame(time) {
    raf = requestAnimationFrame(frame);
    if (time - last < 33) return; // ~30 images per second is plenty
    last = time;
    draw(time);
  }

  return {
    canvas,
    element,
    // info: { seed, homeName, awayName, elapsed(), events(), incidents(), lineups() }
    setMatch(next) { info = next; },
    start() { if (!raf) raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); raf = 0; setPresence(0); shown = null; },
    draw,
    // draws one action at a given progress, without the timeline (used to check the scenes)
    drawChance(chance, progress, time = 0) { drawAction(chance, progress, time); }
  };
}
export { ACTION_SECONDS as CHANCE_SECONDS };
