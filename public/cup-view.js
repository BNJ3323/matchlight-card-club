import { setVisibleInterval } from "/ticker.js";
// "Coupe" tab: create or join a cup of 8 players, then follow the bracket (quarters, semis, final).
const TIME_ZONE = "Europe/Paris";
const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });
const ROUND_NAMES = ["", "Quarts de finale", "Demi-finales", "Finale"];
const FEEDERS = { 2: "Vainqueur du quart", 3: "Vainqueur de la demie" };

export function createCupView({ requestJson, setToast, escapeHtml, watchMatch }) {
  const root = document.querySelector("#cupView");
  const body = root.querySelector("#cupBody");
  let data = null;
  let failure = "";
  let timer = 0;
  let busy = false;
  const esc = escapeHtml;

  async function load() {
    try {
      data = await requestJson("/api/cup");
      failure = "";
    } catch (error) {
      failure = error.message;
    }
    render();
  }

  async function act(path, options, done) {
    if (busy) return;
    busy = true;
    try {
      await requestJson(path, options);
      if (done) setToast(done);
    } catch (error) {
      setToast(error.message, true);
    }
    busy = false;
    await load();
  }

  function entryMarkup() {
    const open = data.open || [];
    const list = open.length
      ? `<ul class="cup-list">${open.map((cup) => `<li>
          <span class="cup-list-name">${esc(cup.name)}<small>créée par ${esc(cup.ownerName || "un joueur")}</small></span>
          <span class="cup-count">${cup.count}/8</span>
          <button type="button" class="secondary-button" data-join="${esc(cup.id)}">Rejoindre</button>
        </li>`).join("")}</ul>`
      : `<p class="league-copy">Aucune coupe ouverte pour l’instant. Crée la première.</p>`;
    return `<div class="cup-entry">
      <article class="league-card">
        <p class="league-kicker">CRÉER UNE COUPE</p>
        <form class="cup-form" id="cupCreate">
          <label class="sr-only" for="cupName">Nom de la coupe</label>
          <input id="cupName" name="name" type="text" minlength="3" maxlength="30" required placeholder="Nom de la coupe" autocomplete="off">
          <button type="submit" class="primary-button">Créer</button>
        </form>
        <p class="league-copy">Gratuit. La coupe démarre dès que 8 joueurs sont inscrits.</p>
      </article>
      <article class="league-card">
        <p class="league-kicker">COUPES OUVERTES</p>
        ${list}
      </article>
    </div>`;
  }

  function lobbyMarkup(cup) {
    const slots = Array.from({ length: 8 }, (_, index) => {
      const member = cup.members[index];
      return member
        ? `<li class="is-filled${member.id === data.me ? " is-me" : ""}">${esc(member.name)}</li>`
        : `<li class="is-empty">En attente d’un joueur</li>`;
    }).join("");
    return `<article class="league-card cup-lobby">
      <p class="league-kicker">${esc(cup.name)} · ${cup.members.length}/8 JOUEURS</p>
      <ul class="cup-slots">${slots}</ul>
      <p class="league-copy">Le tirage au sort des quarts se fait dès que le 8e joueur arrive. Les matchs ont lieu à 12h, un tour par jour.</p>
      <button type="button" class="secondary-button" data-leave>Quitter la coupe</button>
    </article>`;
  }

  function sideMarkup(match, side) {
    const id = match[`${side}Id`];
    const name = match[`${side}Name`];
    const won = match.status === "played" && match.winnerId && match.winnerId === id;
    const score = match.status === "played" ? match[`${side}Score`] : "";
    const classes = ["cup-side", id === data.me ? "is-me" : "", won ? "is-winner" : ""].filter(Boolean).join(" ");
    const label = name ? esc(name) : `<em>${esc(placeholder(match, side))}</em>`;
    return `<div class="${classes}"><span>${label}</span><b>${score}</b></div>`;
  }

  function placeholder(match, side) {
    const feeder = FEEDERS[match.round];
    if (!feeder) return "À définir";
    const slot = match.slot * 2 - (side === "home" ? 1 : 0);
    return `${feeder} ${slot}`;
  }

  function statusMarkup(match) {
    if (match.live) return `<button type="button" class="secondary-button cup-watch" data-watch="${match.id}"><span class="live-dot"></span> Regarder</button>`;
    if (match.status === "played") {
      const notes = [];
      if (match.forfeit) notes.push("forfait");
      if (match.shootout) notes.push(`tirs au but ${match.shootout.homeScore}-${match.shootout.awayScore}`);
      return notes.length ? `<p class="cup-note">${esc(notes.join(" · "))}</p>` : "";
    }
    if (match.status === "locked") return `<p class="cup-note">Équipes figées</p>`;
    return `<p class="cup-note">${esc(dayFormat.format(Date.parse(match.kickoffAt)))}</p>`;
  }

  function bracketMarkup(cup) {
    const columns = [1, 2, 3].map((round) => {
      const matches = cup.matches.filter((match) => match.round === round);
      return `<section class="cup-round" aria-label="${ROUND_NAMES[round]}">
        <h2 class="cup-round-title">${ROUND_NAMES[round]}</h2>
        ${matches.map((match) => `<article class="cup-match${match.live ? " is-live" : ""}">
          ${sideMarkup(match, "home")}${sideMarkup(match, "away")}${statusMarkup(match)}
        </article>`).join("")}
      </section>`;
    }).join("");
    return `<div class="cup-bracket">${columns}</div>`;
  }

  function resultMarkup(cup) {
    if (cup.status !== "finished") return "";
    return `<article class="league-card cup-result">
      <p class="league-kicker">COUPE TERMINÉE</p>
      <p class="cup-champion">${esc(cup.winnerName || "Vainqueur inconnu")}</p>
      <p class="league-copy">Remporte « ${esc(cup.name)} » et gagne 2 000 crédits.${cup.runnerUpName ? ` ${esc(cup.runnerUpName)}, finaliste, reçoit 500 crédits.` : ""}</p>
    </article>`;
  }

  function activeMarkup(cup) {
    const finished = cup.status === "finished";
    const header = `<p class="league-kicker cup-title">${esc(cup.name)}</p>`;
    const footer = finished
      ? `<p class="league-copy"><button type="button" class="secondary-button" data-new>Créer ou rejoindre une autre coupe</button></p>`
      : `<p class="league-copy">Un tour par jour à 12h. Ton équipe de ligue est figée 1 h avant ton match. Sans équipe complète, c’est forfait.</p>`;
    return `${resultMarkup(cup)}${header}${bracketMarkup(cup)}${footer}`;
  }

  function render() {
    if (document.activeElement?.id === "cupName" && body.contains(document.activeElement)) return;
    if (failure) {
      body.innerHTML = `<p class="league-note is-error">${esc(failure)}</p>`;
      return;
    }
    if (!data) {
      body.innerHTML = `<p class="league-copy">Chargement…</p>`;
      return;
    }
    const cup = data.cup;
    if (!cup || (cup.status === "finished" && showEntry)) body.innerHTML = entryMarkup();
    else if (cup.status === "open") body.innerHTML = lobbyMarkup(cup);
    else body.innerHTML = activeMarkup(cup);
  }

  let showEntry = false;

  body.addEventListener("submit", (event) => {
    const form = event.target.closest("#cupCreate");
    if (!form) return;
    event.preventDefault();
    const name = form.elements.name.value.trim();
    showEntry = false;
    act("/api/cup", { method: "POST", body: JSON.stringify({ name }) }, "Coupe créée.");
  });

  body.addEventListener("click", (event) => {
    const join = event.target.closest("[data-join]");
    if (join) {
      showEntry = false;
      act(`/api/cup/${join.dataset.join}/join`, { method: "POST" }, "Tu as rejoint la coupe.");
      return;
    }
    if (event.target.closest("[data-leave]")) {
      act("/api/cup/leave", { method: "POST" }, "Tu as quitté la coupe.");
      return;
    }
    if (event.target.closest("[data-new]")) {
      showEntry = true;
      render();
      return;
    }
    const watch = event.target.closest("[data-watch]");
    if (watch) watchMatch(watch.dataset.watch);
  });

  return {
    show() {
      showEntry = false;
      load();
      clearInterval(timer);
      timer = setVisibleInterval(() => { if (!busy) load(); }, 15000);
    },
    hide() {
      clearInterval(timer);
      timer = 0;
    }
  };
}
