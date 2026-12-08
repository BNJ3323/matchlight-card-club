// Draws the big chances of a live match on a small canvas (dots on a pitch).
import { CHANCE_SECONDS, GOAL_LAND, OUTCOME_LABELS, activeChance, scene } from "./chances.js";

const W = 720;
const H = 540;
const PAD_TOP = 74; // room for the goal and its net
const PAD = 22;
const HOME = "#4f74ff";
const AWAY = "#ff4fa3";
const KEEPER = "#ffd23f";

const px = (x) => PAD + x * (W - PAD * 2);
const py = (y) => PAD_TOP + y * (H - PAD_TOP - PAD);

function drawPitch(ctx) {
  ctx.fillStyle = "#0c3a29";
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 9; i += 1) {
    ctx.fillStyle = i % 2 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.05)";
    ctx.fillRect(0, PAD_TOP + (i * (H - PAD_TOP)) / 9, W, (H - PAD_TOP) / 9);
  }
  ctx.strokeStyle = "rgba(255,255,255,.7)";
  ctx.lineWidth = 2;
  ctx.strokeRect(px(0), py(0), px(1) - px(0), py(1) - py(0));
  ctx.strokeRect(px(0.2), py(0), px(0.8) - px(0.2), py(0.34) - py(0));
  ctx.strokeRect(px(0.36), py(0), px(0.64) - px(0.36), py(0.13) - py(0));
  ctx.beginPath();
  ctx.arc(px(0.5), py(0.34), 52, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px(0.5), py(1), 66, Math.PI, 2 * Math.PI);
  ctx.stroke();
  // goal and net
  ctx.fillStyle = "rgba(255,255,255,.08)";
  ctx.fillRect(px(0.4), py(0) - 24, px(0.6) - px(0.4), 24);
  ctx.strokeStyle = "rgba(255,255,255,.35)";
  ctx.lineWidth = 1;
  for (let x = px(0.4); x <= px(0.6); x += 8) { ctx.beginPath(); ctx.moveTo(x, py(0) - 24); ctx.lineTo(x, py(0)); ctx.stroke(); }
  for (let y = py(0) - 24; y < py(0); y += 8) { ctx.beginPath(); ctx.moveTo(px(0.4), y); ctx.lineTo(px(0.6), y); ctx.stroke(); }
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 3;
  ctx.strokeRect(px(0.4), py(0) - 24, px(0.6) - px(0.4), 24);
}

function dot(ctx, point, color, radius = 12) {
  ctx.beginPath();
  ctx.arc(px(point.x), py(point.y), radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "rgba(255,255,255,.92)";
  ctx.stroke();
}

function ball(ctx, point, alpha = 1, radius = 7) {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(px(point.x), py(point.y), radius, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#111";
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function text(ctx, value, x, y, size, color = "#fff", align = "center") {
  ctx.font = `800 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(0,0,0,.65)";
  ctx.strokeText(value, x, y);
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

// A calm defensive shape between the big chances.
function idleScene(elapsed) {
  const sway = Math.sin(elapsed * 1.3) * 0.015;
  const line = (xs, y, color) => xs.map((x, i) => ({ x: x + sway * (i % 2 ? 1 : -1), y }));
  return {
    attackers: [...line([0.3, 0.7], 0.62), ...line([0.2, 0.5, 0.8], 0.78)],
    defenders: line([0.22, 0.38, 0.5, 0.62, 0.78], 0.24),
    keeper: { x: 0.5 + sway, y: 0.045 },
    ball: { x: 0.5 + sway * 2, y: 0.6 }
  };
}

export function createChanceStage() {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.className = "chance-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Simulation des grosses occasions du match");
  const ctx = canvas.getContext("2d");
  let info = null;
  let raf = 0;
  let last = 0;

  function draw() {
    if (!info) return;
    const elapsed = (info.now() - Date.parse(info.kickoffAt)) / 1000;
    const events = info.events();
    const active = elapsed >= 0 ? activeChance(info.seed, events, elapsed) : null;
    drawPitch(ctx);
    const view = active ? scene(active.chance, active.progress) : idleScene(elapsed);
    const attacking = active ? active.chance.side : null;
    const colorFor = (isAttacker) => {
      const home = attacking ? (attacking === "home") === isAttacker : isAttacker;
      return home ? HOME : AWAY;
    };
    view.defenders.forEach((p) => dot(ctx, p, colorFor(false)));
    view.attackers.forEach((p) => dot(ctx, p, colorFor(true)));
    dot(ctx, view.keeper, KEEPER, 10);
    if (active) {
      const p = active.progress;
      for (let i = 3; i >= 1; i -= 1) {
        const before = scene(active.chance, Math.max(0, p - i * 0.025)).ball;
        ball(ctx, before, 0.14 * (4 - i), 4 + (3 - i));
      }
      ball(ctx, view.ball);
      const name = active.chance.name;
      if (name && p > 0.5) text(ctx, name, px(view.attackers[1].x), py(view.attackers[1].y) + 30, 15);
      const team = active.chance.side === "home" ? info.homeName : info.awayName;
      if (p < 0.62) {
        text(ctx, "GROSSE OCCASION", W / 2, 30, 20, "#ffd23f");
        text(ctx, team, W / 2, H - 14, 17);
      } else if (p >= GOAL_LAND) {
        const out = active.chance.outcome;
        const pulse = 1 + Math.sin((p - GOAL_LAND) * 40) * 0.04;
        if (out === "goal") {
          ctx.fillStyle = `rgba(255,255,255,${0.22 * (1 - (p - GOAL_LAND) / (1 - GOAL_LAND))})`;
          ctx.fillRect(0, 0, W, H);
        }
        text(ctx, OUTCOME_LABELS[out], W / 2, 34, Math.round((out === "goal" ? 34 : 24) * pulse), out === "goal" ? "#ffd23f" : "#fff");
        text(ctx, team, W / 2, H - 14, 17);
      }
    } else {
      ball(ctx, view.ball);
      const minute = Math.max(0, Math.min(90, Math.floor(elapsed)));
      text(ctx, `${minute}’ · le jeu continue`, W / 2, 30, 17, "rgba(255,255,255,.8)");
    }
  }

  function frame(time) {
    raf = requestAnimationFrame(frame);
    if (time - last < 33) return; // ~30 images per second is plenty
    last = time;
    draw();
  }

  return {
    canvas,
    // info: { seed, kickoffAt, homeName, awayName, now(), events() }
    setMatch(next) { info = next; },
    start() { if (!raf) raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    draw
  };
}
export { CHANCE_SECONDS };
