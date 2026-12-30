// Friends: a button next to the credits opens the list, the request form (by pseudo) and the
// pending requests to accept or decline. The rules and limits live in the database.
import { goalSfx } from "./sound.js";
import { setVisibleInterval } from "/ticker.js";
import { createChanceStage } from "./chance-stage.js";
import { positionLabel } from "./positions.js";
import { liveState, matchElapsed } from "./chances.js";
import { roleNamesOf, tacticsOf } from "./tactics.js";
import { eventsMarkup as factsMarkup, pauseMarkup } from "./match-ui.js";
import { liveTabsMarkup, matchStats, statsMarkup } from "./match-stats.js";

const BADGE_REFRESH_MS = 60_000;

export function createFriendsView({ requestJson, setToast, escapeHtml }) {
  const button = document.querySelector("#friendsButton");
  const badge = document.querySelector("#friendsBadge");
  const dialog = document.querySelector("#friendsDialog");
  const body = dialog.querySelector("#friendsBody");
  const form = dialog.querySelector("#friendsForm");
  const input = dialog.querySelector("#friendsName");
  const feedback = dialog.querySelector("#friendsFeedback");
  const esc = escapeHtml;
  const dm = document.querySelector("#dmDialog");
  const dmLog = dm.querySelector("#dmLog");
  const dmForm = dm.querySelector("#dmForm");
  const dmInput = dm.querySelector("#dmInput");
  let dmFriend = null; // { id, name } of the open conversation
  let dmLast = 0;
  let dmTimer = null;
  let dmBusy = false;
  const friendly = document.querySelector("#friendlyDialog");
  const friendlyBody = friendly.querySelector("#friendlyBody");
  let data = { friends: [], incoming: [], outgoing: [] };
  let games = { incoming: [], outgoing: [], live: [], recent: [], others: [] };
  let timer = null;
  let busy = false;
  let clockOffset = 0;
  let match = null; // the friendly match being watched
  let matchTimer = null;
  let matchPoll = null;
  let matchBusy = false;
  const stage = createChanceStage();
  const now = () => Date.now() + clockOffset;

  function setBadge() {
    const count = data.incoming.length + games.incoming.length + data.friends.reduce((sum, row) => sum + (row.unread || 0), 0);
    badge.hidden = count === 0;
    badge.textContent = String(count);
    button.setAttribute("aria-label", count ? `Amis, ${count} demande${count > 1 ? "s" : ""}, défi${count > 1 ? "s" : ""} ou message${count > 1 ? "s" : ""} en attente` : "Amis");
  }

  function dot(online) {
    return `<span class="online-dot${online ? " is-online" : ""}" role="img" aria-label="${online ? "En ligne" : "Hors ligne"}" title="${online ? "En ligne" : "Hors ligne"}"></span>`;
  }

  // "3-1": my wins and losses against a friend in friendly matches (draws are in the tooltip).
  function record(row) {
    const wins = row.wins || 0;
    const losses = row.losses || 0;
    const draws = row.draws || 0;
    const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
    const title = `${plural(wins, "victoire")}, ${plural(losses, "défaite")}${draws ? `, ${plural(draws, "match nul")}` : ""} en match amical`;
    return `<span class="friend-record" title="${esc(title)}" aria-label="${esc(title)}">${wins}-${losses}</span>`;
  }

  function render() {
    const section = (title, rows, empty) => `<section class="friends-section"><h3>${title}</h3>${rows.length ? `<ul class="friends-list">${rows.join("")}</ul>` : `<p class="league-copy">${empty}</p>`}</section>`;
    const incoming = data.incoming.map((row) => `<li><span class="friends-name">${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="primary-button" data-accept="${esc(row.id)}">Accepter</button>
      <button type="button" class="team-clear" data-decline="${esc(row.id)}">Refuser</button></span></li>`);
    const friends = data.friends.map((row) => `<li><span class="friends-name">${dot(row.online)}<span class="friends-nick">${esc(row.name)}</span>${record(row)}</span>
      <span class="friends-actions"><button type="button" class="team-clear" data-message="${esc(row.id)}" data-name="${esc(row.name)}" aria-label="Écrire à ${esc(row.name)}">Message${row.unread ? `<i class="friend-unread" aria-label="${row.unread} non lu${row.unread > 1 ? "s" : ""}">${row.unread}</i>` : ""}</button><button type="button" class="primary-button" data-challenge="${esc(row.id)}" data-name="${esc(row.name)}">Défier</button><button type="button" class="team-clear" data-remove="${esc(row.id)}" aria-label="Retirer ${esc(row.name)} de mes amis">Retirer</button></span></li>`);
    const outgoing = data.outgoing.map((row) => `<li><span class="friends-name">${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="team-clear" data-remove="${esc(row.id)}" aria-label="Annuler la demande à ${esc(row.name)}">Annuler</button></span></li>`);
    const challenges = games.incoming.map((row) => `<li><span class="friends-name">${esc(row.name)} te défie</span>
      <span class="friends-actions"><button type="button" class="primary-button" data-game-accept="${esc(row.id)}" data-name="${esc(row.name)}">Accepter</button>
      <button type="button" class="team-clear" data-game-decline="${esc(row.id)}">Refuser</button></span></li>`);
    const sent = games.outgoing.map((row) => `<li><span class="friends-name">Défi envoyé à ${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="team-clear" data-game-cancel="${esc(row.id)}">Annuler</button></span></li>`);
    const live = games.live.map((row) => `<li><span class="friends-name"><span class="live-dot"></span>Match contre ${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="primary-button" data-game-open="${esc(row.id)}">Regarder</button></span></li>`);
    const recent = games.recent.map((row) => `<li><span class="friends-name">${esc(row.name)} <b class="friendly-score is-${row.mine > row.theirs ? "win" : row.mine < row.theirs ? "loss" : "draw"}">${row.mine} - ${row.theirs}</b></span>
      <span class="friends-actions"><button type="button" class="team-clear" data-game-open="${esc(row.id)}">Voir</button></span></li>`);
    const others = (games.others || []).map((row) => {
      const playing = row.status === "playing";
      return `<li><span class="friends-name">${playing ? `<span class="live-dot"></span>` : ""}${esc(row.homeName)} <b class="friendly-score is-draw">${playing ? "en cours" : `${row.homeGoals} - ${row.awayGoals}`}</b> ${esc(row.awayName)}</span>
      <span class="friends-actions"><button type="button" class="${playing ? "primary-button" : "team-clear"}" data-game-open="${esc(row.id)}">${playing ? "Regarder" : "Voir"}</button></span></li>`;
    });
    const rowsGames = [...challenges, ...live, ...sent];
    body.innerHTML = (rowsGames.length ? section("Matchs amicaux", rowsGames, "") : "")
      + (games.recent.length ? section("Derniers matchs amicaux", recent, "") : "")
      + (others.length ? section("Matchs amicaux des autres joueurs", others, "") : "")
      + (data.incoming.length ? section(`Demandes reçues (${data.incoming.length})`, incoming, "") : "")
      + section(`Mes amis (${data.friends.length})`, friends, "Pas encore d’ami. Envoie une demande avec son pseudo.")
      + (data.outgoing.length ? section("Demandes envoyées", outgoing, "") : "");
  }

  function showFeedback(message, isError = false) {
    feedback.textContent = message;
    feedback.hidden = !message;
    feedback.classList.toggle("is-ok", Boolean(message) && !isError);
  }

  async function refresh({ quiet = false } = {}) {
    try {
      const [friendsData, gamesData] = await Promise.all([
        requestJson("/api/friends"),
        requestJson("/api/friendly").catch(() => games)
      ]);
      data = friendsData;
      games = gamesData;
      if (gamesData.now) clockOffset = Date.parse(gamesData.now) - Date.now();
      setBadge();
      if (dialog.open) render();
    } catch (error) {
      if (!quiet) setToast(error.message, true);
    }
  }

  async function act(task) {
    if (busy) return;
    busy = true;
    try {
      await task();
      await refresh();
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
    }
  }

  // ---- Private messages ------------------------------------------------------------------
  const clock = (iso) => new Date(iso).toLocaleString("fr-FR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  const dmLine = (m) => `<li class="dm-line${m.mine ? " is-mine" : ""}"><span>${esc(m.body)}</span><time>${clock(m.at)}</time></li>`;

  async function dmPoll() {
    if (dmBusy || !dmFriend || !dm.open || document.hidden) return;
    dmBusy = true;
    const friend = dmFriend;
    try {
      const { messages: received } = await requestJson(`/api/friends/${friend.id}/messages?after=${dmLast}`);
      if (dmFriend !== friend) return;
      const messages = received.filter((m) => m.id > dmLast);
      if (messages.length) {
        const stick = dmLog.scrollHeight - dmLog.scrollTop - dmLog.clientHeight < 40 || !dmLast;
        dmLog.querySelector(".dm-empty")?.remove();
        dmLog.insertAdjacentHTML("beforeend", messages.map(dmLine).join(""));
        dmLast = messages[messages.length - 1].id;
        if (stick) dmLog.scrollTop = dmLog.scrollHeight;
      } else if (!dmLast && !dmLog.children.length) {
        dmLog.innerHTML = `<li class="dm-empty">Pas encore de message. Écris le premier.</li>`;
      }
    } catch {
      // the next check tries again
    } finally {
      dmBusy = false;
    }
  }

  function openMessages(id, name) {
    dmFriend = { id, name };
    dmLast = 0;
    dmLog.innerHTML = "";
    dmInput.value = "";
    dm.querySelector("#dmTitle").textContent = name;
    dm.showModal();
    clearInterval(dmTimer);
    dmTimer = setVisibleInterval(dmPoll, 4000);
    dmPoll().then(() => refresh({ quiet: true }));
    dmInput.focus();
  }

  dm.addEventListener("close", () => {
    clearInterval(dmTimer);
    dmTimer = null;
    dmFriend = null;
    refresh({ quiet: true });
  });
  dm.addEventListener("click", (event) => {
    if (event.target === dm || event.target.closest("[data-close]")) dm.close();
  });
  dmForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = dmInput.value.trim();
    if (!text || !dmFriend) return;
    dmInput.disabled = true;
    try {
      await requestJson(`/api/friends/${dmFriend.id}/messages`, { method: "POST", body: JSON.stringify({ body: text }) });
      dmInput.value = "";
      while (dmBusy) await new Promise((resolve) => setTimeout(resolve, 50));
      await dmPoll();
      dmLog.scrollTop = dmLog.scrollHeight;
    } catch (error) {
      setToast(error.message, true);
    } finally {
      dmInput.disabled = false;
      dmInput.focus();
    }
  });

  // ---- Friendly matches: team picker and live match -------------------------------------
  function stopMatch() {
    stage.stop();
    clearInterval(matchTimer);
    clearInterval(matchPoll);
    matchTimer = matchPoll = null;
    match = null;
  }

  async function pickTeam(title, confirmLabel, onConfirm) {
    friendlyBody.innerHTML = `<p class="league-kicker">CHOIX DE L’ÉQUIPE</p><h2>${esc(title)}</h2><p class="league-copy">Chargement…</p>`;
    if (!friendly.open) friendly.showModal();
    let teams;
    try {
      teams = (await requestJson("/api/teams")).teams;
    } catch (error) {
      friendly.close();
      return setToast(error.message, true);
    }
    const ready = (team) => team.starters.filter(Boolean).length === 11;
    const firstReady = teams.find(ready);
    friendlyBody.innerHTML = `<p class="league-kicker">CHOIX DE L’ÉQUIPE</p><h2>${esc(title)}</h2>
      <p class="league-copy">Avec quelle équipe veux-tu jouer ? Ce match amical ne change rien à ta ligue ni à tes cartes.</p>
      <form id="friendlyTeamForm" class="friendly-teams">
        ${teams.map((team) => `<label class="friendly-team${ready(team) ? "" : " is-disabled"}">
          <input type="radio" name="team" value="${esc(team.id)}" ${ready(team) ? "" : "disabled"} ${team === firstReady ? "checked" : ""}>
          <span>${esc(team.name)}${team.isLeague ? " <small>(ligue)</small>" : ""}</span>
          <small>${ready(team) ? team.formation : "incomplète"}</small></label>`).join("")}
        <button type="submit" class="primary-button" ${firstReady ? "" : "disabled"}>${esc(confirmLabel)}</button>
      </form>`;
    friendlyBody.querySelector("#friendlyTeamForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const teamId = new FormData(event.target).get("team");
      if (!teamId || busy) return;
      busy = true;
      event.target.querySelector("button").disabled = true;
      try {
        await onConfirm(teamId);
        if (!match) friendly.close();
        await refresh({ quiet: true });
      } catch (error) {
        setToast(error.message, true);
        event.target.querySelector("button").disabled = false;
      } finally {
        busy = false;
      }
    });
  }

  function lineupList(side) {
    if (!side?.starters) return "";
    return `<div><p class="league-kicker">${esc(side.teamName)} · ${esc(side.formation)}</p><ol class="friendly-lineup">${side.starters.filter(Boolean).map((card) =>
      `<li><span>${esc(positionLabel(card.position))}</span>${esc(card.name)}<b>${card.rating}</b></li>`).join("")}</ol></div>`;
  }

  let liveTab = "facts";

  function renderMatch() {
    if (!match) return;
    const playing = match.status === "playing";
    const seed = `friendly:${match.id}:${match.homeName}:${match.awayName}`;
    const tactics = tacticsOf({ home: match.home?.starters, away: match.away?.starters });
    const clock = playing ? liveState(seed, match.events, matchElapsed(match, now()), match.incidents || [], tactics) : null;
    const minute = clock ? clock.minute : 90;
    const shown = clock ? clock.goals : match.events;
    const goals = (side) => shown.filter((goal) => goal.side === side).length;
    goalSfx(`friendly-${match.id ?? ""}`, shown.length);
    const over = !playing || clock.over;
    const incidentsNow = clock ? clock.incidents : match.incidents || [];
    const events = liveTab === "stats"
      ? statsMarkup(matchStats(seed, match.events, match.incidents || [], playing ? matchElapsed(match, now()) : 200, tactics), match.homeName, match.awayName)
      : factsMarkup(shown, incidentsNow, match.homeName, match.awayName) || `<p class="league-copy">Aucun but pour l’instant.</p>`;
    friendlyBody.innerHTML = `<article class="league-card league-live" aria-live="polite">
      <p class="league-kicker">${over ? "MATCH AMICAL · FIN DU MATCH" : `<span class="live-dot"></span> MATCH AMICAL · EN DIRECT`}</p>
      <p class="league-scoreline league-live-score"><span>${esc(match.homeName)}</span><strong>${goals("home")} - ${goals("away")}</strong><span>${esc(match.awayName)}</span></p>
      <p class="league-live-clock"><b>${over ? "90’" : `${minute}’`}</b></p>
      <div class="league-live-bar" role="progressbar" aria-valuemin="0" aria-valuemax="90" aria-valuenow="${minute}"><i style="width:${(minute / 90) * 100}%"></i></div>
      <div class="chance-slot" data-chance-slot></div>
      ${over ? "" : pauseMarkup(match, now(), { canPause: !match.spectator, iAmHome: match.iAmChallenger })}
      ${liveTabsMarkup(liveTab)}
      ${events}
    </article>
    <div class="friendly-lineups">${lineupList(match.home)}${lineupList(match.away)}</div>`;
    const slot = friendlyBody.querySelector("[data-chance-slot]");
    if (playing && slot) {
      stage.setMatch({
        seed, homeName: match.homeName, awayName: match.awayName,
        elapsed: () => (match ? matchElapsed(match, now()) : 0),
        events: () => match?.events || [], incidents: () => match?.incidents || [],
        lineups: () => ({
          home: (match?.home?.starters || []).filter(Boolean).map((card) => ({ name: card.name, position: card.position })),
          away: (match?.away?.starters || []).filter(Boolean).map((card) => ({ name: card.name, position: card.position })),
          homeFormation: match?.home?.formation, awayFormation: match?.away?.formation,
          homeRoles: roleNamesOf(match?.home),
          awayRoles: roleNamesOf(match?.away)
        })
      });
      if (stage.element.parentElement !== friendly) friendly.appendChild(stage.element);
      stage.start();
    } else {
      stage.stop();
      slot?.remove();
    }
  }

  async function pollMatch() {
    if (matchBusy || !match) return;
    matchBusy = true;
    try {
      const result = await requestJson(`/api/friendly/${match.id}`);
      clockOffset = Date.parse(result.now) - Date.now();
      match = { ...result, receivedAt: now() };
      if (result.status !== "playing") {
        clearInterval(matchTimer);
        clearInterval(matchPoll);
        matchTimer = matchPoll = null;
        refresh({ quiet: true });
      }
    } catch {
      // The next poll tries again.
    } finally {
      matchBusy = false;
    }
    renderMatch();
  }

  async function openMatch(id, first) {
    stopMatch();
    try {
      match = first ?? await requestJson(`/api/friendly/${id}`);
    } catch (error) {
      return setToast(error.message, true);
    }
    clockOffset = Date.parse(match.now) - Date.now();
    match = { ...match, receivedAt: now() };
    renderMatch();
    if (!friendly.open) friendly.showModal();
    if (match.status === "playing") {
      matchTimer = setVisibleInterval(renderMatch, 1000);
      matchPoll = setVisibleInterval(pollMatch, 1500);
    }
  }

  friendly.addEventListener("click", async (event) => {
    const tab = event.target.closest("[data-live-tab]");
    if (tab) { liveTab = tab.dataset.liveTab; return renderMatch(); }
    const pause = event.target.closest("[data-pause]");
    if (pause && match) {
      try {
        await requestJson("/api/match/pause", { method: "POST", body: JSON.stringify({ kind: "friendly", id: match.id, action: pause.dataset.pause }) });
      } catch (error) {
        setToast(error.message, true);
      }
      return pollMatch();
    }
    if (event.target === friendly || event.target.closest("[data-close]")) friendly.close();
  });
  friendly.addEventListener("close", stopMatch);

  button.addEventListener("click", async () => {
    showFeedback("");
    input.value = "";
    render();
    dialog.showModal();
    await refresh();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest("[data-close]")) return dialog.close();
    const accept = event.target.closest("[data-accept]");
    if (accept) return act(async () => {
      await requestJson(`/api/friends/${accept.dataset.accept}/accept`, { method: "POST", body: "{}" });
      setToast("Demande acceptée.");
    });
    const decline = event.target.closest("[data-decline]");
    if (decline) return act(async () => {
      await requestJson(`/api/friends/${decline.dataset.decline}/decline`, { method: "POST", body: "{}" });
      setToast("Demande refusée.");
    });
    const message = event.target.closest("[data-message]");
    if (message) return openMessages(message.dataset.message, message.dataset.name);
    const challenge = event.target.closest("[data-challenge]");
    if (challenge) return pickTeam(`Défier ${challenge.dataset.name}`, "Envoyer le défi", async (teamId) => {
      await requestJson("/api/friendly/challenge", { method: "POST", body: JSON.stringify({ friendId: challenge.dataset.challenge, teamId }) });
      setToast(`Défi envoyé à ${challenge.dataset.name}.`);
    });
    const gameAccept = event.target.closest("[data-game-accept]");
    if (gameAccept) return pickTeam(`Match contre ${gameAccept.dataset.name}`, "Accepter et jouer", async (teamId) => {
      const result = await requestJson(`/api/friendly/${gameAccept.dataset.gameAccept}/accept`, { method: "POST", body: JSON.stringify({ teamId }) });
      if (result.status === "unavailable") {
        setToast("Ce défi n’est plus possible : l’équipe de ton ami n’est plus valide.", true);
      } else {
        await openMatch(result.id, result);
      }
    });
    const gameDecline = event.target.closest("[data-game-decline]");
    if (gameDecline) return act(async () => {
      await requestJson(`/api/friendly/${gameDecline.dataset.gameDecline}/decline`, { method: "POST", body: "{}" });
      setToast("Défi refusé.");
    });
    const gameCancel = event.target.closest("[data-game-cancel]");
    if (gameCancel) return act(async () => { await requestJson(`/api/friendly/${gameCancel.dataset.gameCancel}`, { method: "DELETE" }); });
    const gameOpen = event.target.closest("[data-game-open]");
    if (gameOpen) return openMatch(gameOpen.dataset.gameOpen);
    const remove = event.target.closest("[data-remove]");
    if (remove && window.confirm("Retirer cette personne ?")) {
      act(async () => { await requestJson(`/api/friends/${remove.dataset.remove}`, { method: "DELETE" }); });
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (name.length < 3) return showFeedback("Entre le pseudo complet du joueur (3 à 20 caractères).", true);
    if (busy) return;
    busy = true;
    form.querySelector("button").disabled = true;
    try {
      const result = await requestJson("/api/friends/request", { method: "POST", body: JSON.stringify({ name }) });
      input.value = "";
      showFeedback(result.status === "accepted" ? `${result.name} t’avait déjà ajouté : vous êtes amis.` : `Demande envoyée à ${result.name}.`);
      await refresh();
    } catch (error) {
      showFeedback(error.message, true);
    } finally {
      busy = false;
      form.querySelector("button").disabled = false;
    }
  });

  return {
    enable() {
      button.hidden = false;
      refresh({ quiet: true });
      clearInterval(timer);
      timer = setVisibleInterval(() => refresh({ quiet: true }), BADGE_REFRESH_MS);
    },
    disable() {
      button.hidden = true;
      clearInterval(timer);
      timer = null;
      data = { friends: [], incoming: [], outgoing: [] };
      games = { incoming: [], outgoing: [], live: [], recent: [], others: [] };
      stopMatch();
      setBadge();
      if (friendly.open) friendly.close();
      if (dm.open) dm.close();
      if (dialog.open) dialog.close();
    }
  };
}
