// "Ligue" tab: waiting queue, the next match with the opposing team, standings and fixtures.
// All rules (schedule, freeze one hour before the match, simulation) live in the database; this file only displays them.
import { setVisibleInterval } from "/ticker.js";
import { goalSfx } from "./sound.js";
import { formationSlots } from "/team.js";
import { cardThemeStyle, kitMarkup } from "./kit.js";
import { positionLabel } from "./positions.js";
import { createChanceStage } from "./chance-stage.js";
import { liveState, matchElapsed } from "./chances.js";
import { tacticsOf } from "./tactics.js";
import { eventsMarkup as factsMarkup, pauseMarkup } from "./match-ui.js";
import { substitutionsMarkup } from "./substitutions.js";
import { liveTabsMarkup, matchStats, statsMarkup } from "./match-stats.js";
import { capitalize, formatCountdown, readinessMessage } from "/league-domain.js";

const TIME_ZONE = "Europe/Paris";
const REFRESH_MS = 45_000;
const kickoffFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE
});
const shortFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "short", day: "numeric", month: "short", timeZone: TIME_ZONE
});
const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: TIME_ZONE });
const clockFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });

export function createLeagueView({ requestJson, setToast, escapeHtml, openTeam, profile }) {
  const root = document.querySelector("#leagueView");
  const body = root.querySelector("#leagueBody");
  const heading = root.querySelector("#leagueHeading");
  const dialog = document.querySelector("#leagueMatchDialog");
  const dialogBody = document.querySelector("#leagueMatchBody");
  let data = null;
  let clockOffset = 0;
  let timer = null;
  let kickoffWatch = null;
  let side = "opponent";
  let failure = "";
  let queueMembers = null;
  let live = null; // the match being played right now (see matchlight_league_live)
  let liveTimer = null;
  let livePoll = null;
  let liveBusy = false;
  let watched = null; // another match of my league that I follow (same shape as `live`)
  let watchTimer = null;
  let watchKind = "league"; // "cup" when I follow a cup match
  const CUP_ROUNDS = ["", "QUARTS DE FINALE", "DEMI-FINALE", "FINALE"];
  let watchBusy = false;
  let liveNow = []; // every live match of my league
  let liveNowAt = 0;
  const stage = createChanceStage();

  const now = () => Date.now() + clockOffset;
  const esc = escapeHtml;

  function onlineDot(online) {
    return online
      ? `<span class="online-dot is-online" role="img" aria-label="En ligne" title="En ligne"></span>`
      : `<span class="online-dot" role="img" aria-label="Hors ligne" title="Hors ligne"></span>`;
  }
  function shortName(name) {
    const parts = name.split(/\s+/);
    return parts.length > 1 ? parts.slice(1).join(" ") : name;
  }

  const RARITY_LABELS = { COMMON: "FONDATION", RARE: "RARE", ELITE: "PROJECTEUR", ICONIC: "ICONIQUE", GALLERY: "GALERIE" };
  const OUTFIELD_STATS = [["pace", "Vitesse"], ["shooting", "Tir"], ["passing", "Passe"], ["dribbling", "Dribble"], ["defending", "Défense"], ["physical", "Physique"]];
  const GOALKEEPER_STATS = [["diving", "Plongeon"], ["handling", "Jeu à la main"], ["kicking", "Jeu au pied"], ["reflexes", "Réflexes"], ["speed", "Vitesse"], ["positioning", "Placement"]];

  // Player sheet shown next to a team in the dialog; the cross closes it.
  function cardPanelMarkup(card) {
    const stats = (card.position === "GK" ? GOALKEEPER_STATS : OUTFIELD_STATS)
      .map(([key, label]) => `<div><dt>${label}</dt><dd>${card.stats?.[key] ?? "–"}</dd></div>`).join("");
    return `<aside class="league-card-panel" data-rarity="${esc(card.rarity)}" aria-label="Fiche de ${esc(card.name)}">
      <button type="button" class="team-picker-close" data-close-card aria-label="Fermer la fiche">✕</button>
      <div class="league-card-head"><b>${card.rating}</b><span>${esc(positionLabel(card.position))}</span><em>${esc(RARITY_LABELS[card.rarity] || card.rarity)}</em></div>
      <div class="league-card-portrait">${kitMarkup(card)}</div>
      <h3>${esc(card.name)}</h3>
      <p class="league-card-meta">${esc(card.club)} · ${esc(card.league)}<br>${esc(card.nationality || "")}</p>
      <p class="league-card-meta">${esc(card.edition)}</p>
      <dl class="league-card-stats">${stats}</dl>
    </aside>`;
  }

  function closeCardPanel() {
    dialog.querySelector(".league-card-panel")?.remove();
    dialog.classList.remove("has-card-panel");
    dialog.querySelectorAll(".team-slot.is-selected").forEach((slot) => slot.classList.remove("is-selected"));
  }

  let cardRequest = 0;
  async function openCardPanel(slot) {
    const id = slot.dataset.cardId;
    const request = ++cardRequest;
    try {
      const card = await requestJson(`/api/cards/${encodeURIComponent(id)}`);
      if (request !== cardRequest) return;
      closeCardPanel();
      slot.classList.add("is-selected");
      dialog.classList.add("has-card-panel");
      dialogBody.insertAdjacentHTML("afterend", cardPanelMarkup(card));
    } catch (error) {
      setToast(error.message, true);
    }
  }

  function slotMarkup(card, slot, label) {
    const style = slot ? ` style="left:${slot.x}%;top:${slot.y}%"` : "";
    if (!card) {
      return `<div class="team-slot is-static is-empty"${style}><span class="team-slot-face" aria-hidden="true">–</span><span class="team-slot-name">${esc(label)}</span></div>`;
    }
    return `<div class="team-slot is-static is-clickable" role="button" tabindex="0" data-card-id="${esc(card.id)}" aria-label="Voir la fiche de ${esc(card.name)}" data-rarity="${esc(card.rarity)}" data-club="${esc(card.clubId)}" style="${slot ? `left:${slot.x}%;top:${slot.y}%;` : ""}${cardThemeStyle(card.clubId)}">
      <span class="team-slot-face">${kitMarkup(card, { crop: "mini" })}<b class="team-slot-rating">${card.rating}</b></span>
      <span class="team-slot-name">${esc(shortName(card.name))}</span>
      <span class="team-slot-pos">${esc(positionLabel(card.position))}</span></div>`;
  }

  function lineupMarkup(lineup) {
    if (!lineup) return `<p class="league-note">Équipe indisponible.</p>`;
    const slots = formationSlots(lineup.formation);
    return `<p class="league-strength">Formation ${esc(lineup.formation)} · force ${Number(lineup.strength || 0).toFixed(1).replace(".", ",")}${lineup.complete ? "" : " · incomplète"}</p>
      <div class="team-pitch league-pitch">${slots.map((slot, index) => slotMarkup(lineup.starters[index], slot, slot.label)).join("")}</div>
      <h3 class="league-bench-title">Remplaçants</h3>
      <div class="team-bench league-bench">${lineup.bench.map((card, index) => slotMarkup(card, null, `R${index + 1}`)).join("")}</div>`;
  }

  function renderQueue() {
    const { queue, required } = data;
    const percent = Math.min(100, Math.round((queue.size / required) * 100));
    const readiness = readinessMessage(data.myTeam);
    let note;
    if (!queue.joined) {
      note = "Tu n’es pas dans la file d’attente.";
    } else if (queue.position > required) {
      note = `Tu es n°${queue.position} : tu joueras dans le prochain groupe de ${required}.`;
    } else {
      note = `Tu es n°${queue.position} dans la file.`;
    }
    painted = null;
    body.innerHTML = `
      <article class="league-card">
        <p class="league-kicker">FILE D’ATTENTE</p>
        <p class="league-big"><strong>${queue.size}</strong> / ${required} clubs</p>
        <div class="league-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${required}" aria-valuenow="${Math.min(queue.size, required)}"><span style="width:${percent}%"></span></div>
        <p class="league-copy">${esc(note)} Dès que ${required} clubs attendent, le championnat est créé : 19 journées, deux matchs par semaine, le mercredi et le dimanche. Il démarre le lundi suivant.</p>
        ${data.canJoin ? `<button type="button" class="primary-button" data-action="join">Rejoindre la file <span aria-hidden="true">↗</span></button>` : ""}
      </article>
      <article class="league-card">
        <p class="league-kicker">TON ÉQUIPE</p>
        <p class="league-copy ${readiness.ok ? "is-ok" : "is-warning"}">${esc(readiness.text)}</p>
        <button type="button" class="text-button" data-action="team">Composer mon équipe <span aria-hidden="true">→</span></button>
      </article>`;
  }

  function pseudoMarkup() {
    const name = profile?.name;
    if (!name) return "";
    return `<p class="league-pseudo">Ton pseudo : <strong>${esc(name)}</strong> <button type="button" class="text-button" data-action="pseudo">Changer</button></p>`;
  }

  function queueAdminMarkup() {
    if (!queueMembers) return "";
    const rows = queueMembers.length === 0
      ? `<li class="league-note">Personne n’attend pour l’instant.</li>`
      : queueMembers.map((member) => {
        const status = !member.hasLineup
          ? "Aucune équipe"
          : member.complete ? `Équipe complète · force ${Number(member.strength).toFixed(1).replace(".", ",")}`
            : `Incomplète · ${member.startersCount}/11 titulaires`;
        return `<li class="league-queue-row">
          <span class="league-queue-rank">${member.position}</span>
          <span class="league-queue-name"><span class="league-queue-title">${onlineDot(member.online)}${esc(member.name)}${member.isMe ? ` <em class="league-queue-me">toi</em>` : ""}</span><small>inscrit ${esc(shortFormat.format(Date.parse(member.joinedAt)))}</small></span>
          <span class="league-queue-status ${member.complete ? "is-ok" : ""}">${esc(status)}</span>
          ${member.hasLineup ? `<button type="button" class="text-button" data-queue-team="${esc(member.accountId)}" aria-label="Voir l’équipe de ${esc(member.name)}">Voir l’équipe</button>` : "<span></span>"}
        </li>`;
      }).join("");
    return `<article class="league-card league-queue-admin">
      <p class="league-kicker">LA FILE EN DÉTAIL</p>
      <p class="league-copy">${queueMembers.length} club${queueMembers.length > 1 ? "s" : ""} en attente, du plus ancien au plus récent.</p>
      <ol class="league-queue-list">${rows}</ol>
    </article>`;
  }

  async function openQueueTeam(accountId) {
    try {
      const team = await requestJson(`/api/league/queue/${accountId}`);
      const member = queueMembers?.find((entry) => entry.accountId === accountId);
      dialogBody._match = null;
      closeCardPanel();
      dialogBody.innerHTML = `
        <p class="league-kicker">FILE D’ATTENTE${member ? ` · N°${member.position}` : ""}</p>
        <p class="league-scoreline"><span>${esc(team.name)}</span></p>
        ${lineupMarkup(team)}`;
      if (!dialog.open) dialog.showModal();
    } catch (error) {
      setToast(error.message, true);
    }
  }

  function eventsMarkup(events, homeName, awayName) {
    if (!events?.length) return "";
    return `<ol class="league-events" aria-label="Buts du match">${events.map((event) => `
      <li class="league-event is-${esc(event.side)}"><b>${event.minute}’</b><span>⚽ ${esc(event.name)}</span><small>${esc(event.side === "home" ? homeName : awayName)}</small></li>`).join("")}</ol>`;
  }

  // Minutes are seconds: the clock runs from the kick-off, 90 seconds for 90 minutes.
  let liveTab = "facts";
  const current = () => watched || live;
  const liveSeed = () => `league:${current().matchId}:${current().homeName}:${current().awayName}`;
  // The clock stops during every action, so the state (minute, goals, end) comes from the timeline.
  function liveClock() {
    return liveState(liveSeed(), current().events, matchElapsed(current(), now()), current().incidents || [], tacticsOf(current().lineups));
  }

  // Live changes: what the manager has picked so far (kept here because the screen is redrawn every second).
  let subUi = { open: false, out: null, in: null };
  let subBusy = false;
  async function sendSubstitution() {
    if (subBusy || !subUi.out || !subUi.in) return;
    subBusy = true;
    try {
      const result = await requestJson("/api/league/substitute", { method: "POST", body: JSON.stringify({ matchId: live.matchId, out: subUi.out, in: subUi.in }) });
      setToast(`Changement : ${result.out} sort, ${result.in} entre à la ${result.minute}’.`);
      subUi = { open: false, out: null, in: null };
    } catch (error) {
      setToast(error.message, true);
    }
    subBusy = false;
    await pollLive();
  }

  // Only the two players can pause their match, not the ones who watch it.
  const canPause = () => Boolean(live && current() === live) || Boolean(watched && liveNow.some((m) => m.id === watched.matchId && m.mine));

  async function sendPause(action) {
    const match = current();
    try {
      await requestJson("/api/match/pause", { method: "POST", body: JSON.stringify({ kind: "league", id: match.matchId, action }) });
    } catch (error) {
      setToast(error.message, true);
    }
    if (watched === match) await pollWatch(); else await pollLive();
  }

  function liveListMarkup() {
    const others = liveNow.filter((match) => match.id !== current()?.matchId);
    if (!others.length) return "";
    return `<div class="league-live-others"><p class="league-kicker">MATCHS EN DIRECT</p><ul>${others.map((match) => `
      <li><span>${esc(match.homeName)}</span><span>${esc(match.awayName)}</span>
        <button type="button" class="secondary-button" data-watch="${match.id}">${match.mine ? "Mon match" : "Regarder"}</button></li>`).join("")}</ul></div>`;
  }

  function liveMarkup() {
    const live = current();
    const clock = liveClock();
    const minute = clock.minute;
    const shown = clock.goals;
    const goals = (sideName) => shown.filter((event) => event.side === sideName).length;
    goalSfx(`league-${live.matchId ?? live.id ?? ""}`, shown.length);
    const over = clock.over;
    return `<article class="league-card league-live" aria-live="polite">
      <p class="league-kicker"><span class="live-dot"></span> ${over ? "FIN DU MATCH" : "EN DIRECT"} · ${live.cup ? CUP_ROUNDS[live.round] : `JOURNÉE ${live.round}`}</p>
      <p class="league-scoreline league-live-score"><span>${esc(live.homeName)}</span><strong>${goals("home")} - ${goals("away")}</strong><span>${esc(live.awayName)}</span></p>
      <p class="league-live-clock"><b>${over ? "90’" : `${minute}’`}</b></p>
      <div class="league-live-bar" role="progressbar" aria-valuemin="0" aria-valuemax="90" aria-valuenow="${minute}"><i style="width:${(minute / 90) * 100}%"></i></div>
      <div class="chance-slot" data-chance-slot></div>
      ${over || live.cup ? "" : pauseMarkup(live, now(), { canPause: canPause(), iAmHome: live.iAmHome })}
      ${!over && !watched && live.squad && !live.cup ? substitutionsMarkup(live.squad, subUi, { minute }) : ""}
      ${liveTabsMarkup(liveTab)}
      ${liveTab === "stats"
        ? statsMarkup(matchStats(liveSeed(), live.events, [...(live.incidents || []), ...(live.substitutions || [])], matchElapsed(live, now()), tacticsOf(live.lineups)), live.homeName, live.awayName)
        : factsMarkup(shown, clock.incidents, live.homeName, live.awayName, live.substitutions || []) || `<p class="league-copy">Aucun but pour l’instant.</p>`}
      ${watched ? `<button type="button" class="secondary-button" data-action="unwatch">${live === watched && data?.nextMatch && liveNow.some((m) => m.mine) ? "Revenir à mon match" : "Fermer le direct"}</button>` : ""}
    </article>${liveListMarkup()}`;
  }

  async function pollLiveNow() {
    try {
      const result = await requestJson("/api/league/live-now");
      clockOffset = Date.parse(result.now) - Date.now();
      const changed = JSON.stringify(liveNow.map((m) => m.id)) !== JSON.stringify(result.matches.map((m) => m.id));
      liveNow = result.matches;
      liveNowAt = Date.now();
      if (changed && !current()) render();
    } catch {
      // the next check tries again
    }
  }

  async function pollWatch() {
    if (!watched || watchBusy) return;
    watchBusy = true;
    const id = watched.matchId;
    try {
      const result = await requestJson(`/api/${watchKind}/watch/${id}`);
      clockOffset = Date.parse(result.now) - Date.now();
      if (watched?.matchId === id) {
        if (result.live) watched = { ...result, cup: watchKind === "cup", receivedAt: now() };
        else unwatch();
      }
    } catch {
      // the next poll tries again
    } finally {
      watchBusy = false;
    }
    if (watched) render();
  }

  function unwatch() {
    clearInterval(watchTimer);
    watchTimer = null;
    watched = null;
    watchKind = "league";
    if (!live) stage.stop();
    render();
  }

  // Follows any live match of my league.
  async function watchMatch(id, kind = "league") {
    const result = await requestJson(`/api/${kind}/watch/${id}`);
    clockOffset = Date.parse(result.now) - Date.now();
    if (!result.live) {
      setToast("Ce match n’est pas (ou plus) en direct.", true);
      return;
    }
    watchKind = kind;
    watched = { ...result, cup: kind === "cup", receivedAt: now() };
    clearInterval(watchTimer);
    watchTimer = setVisibleInterval(() => { pollWatch(); if (watched) render(); }, 1000);
    render();
  }

  async function pollLive() {
    if (liveBusy) return;
    liveBusy = true;
    try {
      const result = await requestJson("/api/league/live");
      clockOffset = Date.parse(result.now) - Date.now();
      if (result.live) {
        live = { ...result, receivedAt: now() };
      } else if (live) {
        stopLive();
        await load();
      }
    } catch {
      // The next poll tries again.
    } finally {
      liveBusy = false;
    }
    if (live) render();
  }

  function stopLive() {
    clearInterval(liveTimer);
    clearInterval(livePoll);
    liveTimer = livePoll = null;
    live = null;
    stage.stop();
  }

  // Starts the live view as soon as my match kicks off, and redraws the clock every second.
  function watchKickoff() {
    if (Date.now() - liveNowAt > 5000) { liveNowAt = Date.now(); pollLiveNow(); }
    const match = data?.nextMatch;
    if (live || !match || match.status === "scheduled" && Date.parse(match.lockAt) > now()) return;
    const elapsed = now() - Date.parse(match.kickoffAt);
    if (elapsed < 0 || elapsed >= 200_000) return;
    pollLive().then(() => {
      if (!live || liveTimer) return;
      liveTimer = setVisibleInterval(() => { if (live) render(); }, 1000);
      livePoll = setVisibleInterval(pollLive, 1500);
    });
  }

  function nextMatchMarkup() {
    if (current()) return liveMarkup();
    const match = data.nextMatch;
    if (!match) {
      return data.league.status === "finished"
        ? `<article class="league-card"><p class="league-kicker">SAISON TERMINÉE</p><p class="league-copy">Les 19 journées sont jouées. Tu peux rejoindre la file pour le prochain championnat.</p>
            ${data.canJoin ? `<button type="button" class="primary-button" data-action="join">Rejoindre la file <span aria-hidden="true">↗</span></button>` : ""}</article>`
        : "";
    }
    const opponent = match.isHome ? match.awayName : match.homeName;
    const me = match.isHome ? match.homeName : match.awayName;
    const kickoff = Date.parse(match.kickoffAt);
    const lock = Date.parse(match.lockAt);
    const locked = match.status !== "scheduled";
    const readiness = readinessMessage(data.myTeam);
    let lower;
    if (!locked) {
      lower = `
        <p class="league-copy ${readiness.ok ? "is-ok" : "is-warning"}">${esc(readiness.text)}</p>
        <p class="league-copy">Ton équipe est figée ${esc(shortFormat.format(lock))} à ${esc(clockFormat.format(lock))}. L’équipe de ${esc(opponent)} sera visible à ce moment-là.</p>
        <button type="button" class="primary-button" data-action="team">Composer mon équipe <span aria-hidden="true">→</span></button>`;
    } else {
      const shown = side === "opponent" ? match.opponentLineup : match.myLineup;
      lower = `
        <p class="league-copy">Les équipes sont figées. Le match est joué automatiquement au coup d’envoi.</p>
        <div class="league-tabs" role="tablist">
          <button type="button" role="tab" data-side="opponent" aria-selected="${side === "opponent"}">${esc(opponent)}</button>
          <button type="button" role="tab" data-side="me" aria-selected="${side === "me"}">Mon équipe</button>
        </div>
        ${lineupMarkup(shown)}`;
    }
    return `
      <article class="league-card league-next">
        <p class="league-kicker">PROCHAIN MATCH · JOURNÉE ${match.round} / ${data.league.rounds}</p>
        <div class="league-versus">
          <span class="league-side is-me"><small>${match.isHome ? "DOMICILE" : "EXTÉRIEUR"}</small>${esc(me)}</span>
          <b aria-hidden="true">VS</b>
          <span class="league-side"><small>${match.isHome ? "EXTÉRIEUR" : "DOMICILE"}</small>${esc(opponent)}</span>
        </div>
        <p class="league-when"><strong>${esc(capitalize(kickoffFormat.format(kickoff)))}</strong><span>${esc(formatCountdown(kickoff - now()))}</span></p>
        ${lower}
      </article>`;
  }

  function standingsMarkup() {
    const rows = data.standings.map((row, index) => `
      <tr class="${row.isMe ? "is-me" : ""}"><td>${index + 1}</td><th scope="row">${onlineDot(row.online)}${row.isMe ? esc(row.name) : `<button type="button" class="league-player" data-friend-request="${esc(row.name)}" title="Envoyer une demande d’ami à ${esc(row.name)}">${esc(row.name)}</button>`}</th>
        <td>${row.played}</td><td>${row.won}</td><td>${row.drawn}</td><td>${row.lost}</td>
        <td>${row.goalDifference > 0 ? "+" : ""}${row.goalDifference}</td><td><strong>${row.points}</strong></td></tr>`).join("");
    return `<article class="league-card league-half">
      <p class="league-kicker">CLASSEMENT · ${data.league.roundsPlayed} / ${data.league.rounds} JOURNÉES JOUÉES</p>
      <div class="league-table-wrap"><table class="league-table">
        <thead><tr><th scope="col">#</th><th scope="col">Club</th><th scope="col">J</th><th scope="col">G</th><th scope="col">N</th><th scope="col">P</th><th scope="col">Diff</th><th scope="col">Pts</th></tr></thead>
        <tbody>${rows}</tbody></table></div></article>`;
  }

  let painted = null;
  function render() {
    if (failure) {
      painted = null;
      body.innerHTML = `<p class="league-note is-error">${esc(failure)}</p>`;
      return;
    }
    if (!data) {
      painted = null;
      body.innerHTML = `<p class="league-note">Chargement du championnat…</p>`;
      return;
    }
    if (!data.league) {
      heading.textContent = "En attente de joueurs.";
      renderQueue();
      painted = null;
      body.insertAdjacentHTML("afterbegin", pseudoMarkup());
      body.insertAdjacentHTML("beforeend", queueAdminMarkup());
      return;
    }
    const starts = Date.parse(data.league.startsAt);
    heading.textContent = data.league.status === "finished" ? "Saison terminée." : "Ton championnat.";
    const banner = data.league.status === "active" && starts > now()
      ? `<p class="league-banner">Le championnat commence le ${esc(dayFormat.format(starts))}. La première journée se joue le mercredi suivant ce lundi.</p>`
      : "";
    // This runs every second during a live match: only touch the page when the markup really changed.
    const html = pseudoMarkup() + banner + nextMatchMarkup() + (current() ? "" : liveListMarkup()) + standingsMarkup() + queueAdminMarkup();
    if (html !== painted) {
      painted = html;
      body.innerHTML = html;
    }
    mountStage();
  }

  // The canvas lives outside the markup that is redrawn every second, so its animation never restarts.
  function mountStage() {
    const slot = body.querySelector("[data-chance-slot]");
    if (!slot || !current()) return stage.stop();
    stage.setMatch({
      seed: liveSeed(), homeName: current().homeName, awayName: current().awayName,
      elapsed: () => (current() ? matchElapsed(current(), now()) : 0),
      events: () => current()?.events || [], incidents: () => current()?.incidents || [], lineups: () => current()?.lineups,
      substitutions: () => current()?.substitutions || []
    });
    const host = slot.closest("dialog") || document.body;
    if (stage.element.parentElement !== host) host.appendChild(stage.element);
    stage.start();
  }

  async function load() {
    try {
      data = await requestJson("/api/league");
      clockOffset = Date.parse(data.now) - Date.now();
      try {
        queueMembers = (await requestJson("/api/league/queue")).members;
      } catch {
        queueMembers = null;
      }
      failure = "";
    } catch (error) {
      failure = `Impossible de charger le championnat : ${error.message}`;
    }
    render();
    watchKickoff();
  }

  async function openMatch(id) {
    try {
      const match = await requestJson(`/api/league/matches/${id}`);
      const played = match.status === "played";
      const score = played ? `${match.homeScore} - ${match.awayScore}` : "Équipes figées";
      const note = match.forfeit
        ? `<p class="league-note">${match.forfeit === "both" ? "Double forfait : aucun des deux clubs n’avait de onze complet." : `Forfait de ${esc(match.forfeit === "home" ? match.homeName : match.awayName)} : onze incomplet.`}</p>`
        : "";
      closeCardPanel();
      dialogBody.dataset.match = String(id);
      dialogBody.innerHTML = `
        <p class="league-kicker">JOURNÉE ${match.round} · ${esc(shortFormat.format(Date.parse(match.kickoffAt)))}</p>
        <p class="league-scoreline"><span>${esc(match.homeName)}</span><strong>${score}</strong><span>${esc(match.awayName)}</span></p>
        ${note}
        ${eventsMarkup(match.events, match.homeName, match.awayName)}
        <div class="league-tabs" role="tablist">
          <button type="button" role="tab" data-lineup="home" aria-selected="true">${esc(match.homeName)}</button>
          <button type="button" role="tab" data-lineup="away" aria-selected="false">${esc(match.awayName)}</button>
        </div>
        <div class="league-dialog-lineup">${lineupMarkup(match.homeLineup)}</div>`;
      dialogBody._match = match;
      if (!dialog.open) dialog.showModal();
    } catch (error) {
      setToast(error.message, true);
    }
  }

  body.addEventListener("click", async (event) => {
    const queueTeam = event.target.closest("[data-queue-team]");
    if (queueTeam) return openQueueTeam(queueTeam.dataset.queueTeam);
    const friendRequest = event.target.closest("[data-friend-request]");
    if (friendRequest) {
      const name = friendRequest.dataset.friendRequest;
      if (!window.confirm(`Envoyer une demande d’ami à ${name} ?`)) return;
      try {
        const result = await requestJson("/api/friends/request", { method: "POST", body: JSON.stringify({ name }) });
        setToast(result.status === "accepted" ? `${result.name} t’avait déjà ajouté : vous êtes amis.` : `Demande envoyée à ${result.name}.`);
      } catch (error) {
        setToast(error.message, true);
      }
      return;
    }
    const watch = event.target.closest("[data-watch]");
    if (watch) {
      try {
        await watchMatch(watch.dataset.watch);
      } catch (error) {
        setToast(error.message, true);
      }
      return;
    }
    const action = event.target.closest("[data-action]")?.dataset.action;
    const pause = event.target.closest("[data-pause]");
    if (pause) return sendPause(pause.dataset.pause);
    const subButton = event.target.closest("[data-sub-open], [data-sub-out], [data-sub-in], [data-sub-confirm], [data-sub-cancel]");
    if (subButton) {
      const data = subButton.dataset;
      if (data.subOpen !== undefined) subUi = { open: true, out: null, in: null };
      else if (data.subCancel !== undefined) subUi = { open: false, out: null, in: null };
      else if (data.subOut) subUi = { ...subUi, out: data.subOut, in: null };
      else if (data.subIn) subUi = { ...subUi, in: data.subIn };
      else if (data.subConfirm !== undefined) return sendSubstitution();
      return render();
    }
    const liveTabButton = event.target.closest("[data-live-tab]");
    if (liveTabButton) { liveTab = liveTabButton.dataset.liveTab; return render(); }
    if (action === "unwatch") return unwatch();
    if (action === "team") return openTeam();
    if (action === "pseudo") return profile.open();
    if (action === "join") {
      try {
        await requestJson("/api/league/join", { method: "POST", body: "{}" });
        await load();
      } catch (error) {
        setToast(error.message, true);
      }
      return;
    }
    const tab = event.target.closest("[data-side]");
    if (tab) {
      side = tab.dataset.side;
      render();
      return;
    }
    const fixture = event.target.closest("[data-match]");
    if (fixture) openMatch(fixture.dataset.match);
  });

  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const cardSlot = event.target.closest(".team-slot[data-card-id]");
    if (!cardSlot) return;
    event.preventDefault();
    openCardPanel(cardSlot);
  });
  dialog.addEventListener("close", closeCardPanel);

  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-card]")) return closeCardPanel();
    const cardSlot = event.target.closest(".team-slot[data-card-id]");
    if (cardSlot) return openCardPanel(cardSlot);
    if (event.target === dialog || event.target.closest("[data-close]")) {
      dialog.close();
      return;
    }
    const tab = event.target.closest("[data-lineup]");
    const match = dialogBody._match;
    if (!tab || !match) return;
    dialogBody.querySelectorAll("[data-lineup]").forEach((button) => {
      button.setAttribute("aria-selected", String(button === tab));
    });
    closeCardPanel();
    dialogBody.querySelector(".league-dialog-lineup").innerHTML =
      lineupMarkup(tab.dataset.lineup === "home" ? match.homeLineup : match.awayLineup);
  });

  return {
    openMatch,
    async show() {
      render();
      await load();
      clearInterval(timer);
      timer = setVisibleInterval(load, REFRESH_MS);
      kickoffWatch = setVisibleInterval(watchKickoff, 1000);
    },
    watchMatch,
    hide() {
      clearInterval(timer);
      clearInterval(kickoffWatch);
      clearInterval(watchTimer);
      timer = kickoffWatch = watchTimer = null;
      watched = null;
      watchKind = "league";
      liveNow = [];
      stopLive();
    }
  };
}
