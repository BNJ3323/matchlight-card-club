// Pieces of the live match screen shared by the league and the friendly matches: the list of goals and
// incidents, and the pause (one pause of 30 seconds per player, which stops the match for everybody).
const GOAL_KINDS = { penalty: "penalty", freekick: "coup franc" };
import { matchElapsed } from "./chances.js";

export const PAUSE_SECONDS = 30;

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Goals and incidents in the order they happened.
export function eventsMarkup(goals, incidents, homeName, awayName, subs = []) {
  const rows = [
    ...goals.map((goal) => ({ ...goal, icon: "⚽", text: goal.name, assist: goal.assistName, kind: goal.kind })),
    ...incidents.map((incident) => ({
      ...incident,
      icon: incident.type === "injury" ? "🚑" : incident.type === "red" ? "🟥" : "🟨",
      text: incident.type === "injury" && incident.sub ? `${incident.name} (remplacé par ${incident.sub.name})` : incident.name
    })),
    ...subs.map((sub) => ({ ...sub, icon: "🔁", text: `${sub.name} remplacé par ${sub.sub?.name}` }))
  ].sort((a, b) => a.minute - b.minute);
  if (!rows.length) return "";
  return `<ol class="league-events" aria-label="Faits de match">${rows.map((row) => `
      <li class="league-event is-${esc(row.side)}${row.type ? ` is-${esc(row.type)}` : ""}"><b>${row.minute}’</b><span>${row.icon} ${esc(row.text)}${GOAL_KINDS[row.kind] ? ` <em class="league-assist">(${GOAL_KINDS[row.kind]})</em>` : ""}${row.assist ? ` <em class="league-assist">passe de ${esc(row.assist)}</em>` : ""}</span><small>${esc(row.side === "home" ? homeName : awayName)}</small></li>`).join("")}</ol>`;
}

// canPause is only true for the two players of the match; spectators just see the banner.
export function pauseMarkup(info, nowMs, { canPause, iAmHome }) {
  const pause = info?.pause;
  if (!pause) return "";
  const mySide = iAmHome ? "home" : "away";
  const used = mySide === "home" ? pause.homeUsed : pause.awayUsed;
  if (pause.active && info.now && pause.endsAt) {
    const received = info.receivedAt ?? nowMs;
    const left = Math.max(0, Math.ceil((received + (Date.parse(pause.endsAt) - Date.parse(info.now)) - nowMs) / 1000));
    const mine = canPause && pause.by === mySide;
    return `<div class="match-pause is-active" role="status"><p><strong>Match en pause</strong> · reprise dans ${left} s</p>
      ${mine ? `<button type="button" class="secondary-button" data-pause="resume">Reprendre</button>` : ""}</div>`;
  }
  if (!canPause) return "";
  return `<div class="match-pause"><button type="button" class="secondary-button" data-pause="pause" ${used ? "disabled" : ""}>${used ? "Pause utilisée" : `Pause (${PAUSE_SECONDS} s)`}</button></div>`;
}

// Seconds of play, with the pause taken into account.
export const elapsedOf = (info, nowMs) => matchElapsed(info, nowMs);
