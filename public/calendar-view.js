import { setVisibleInterval } from "/ticker.js";
// "Calendrier" tab: every match of the league round by round, plus my own season.
const TIME_ZONE = "Europe/Paris";
const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: TIME_ZONE });
const clockFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });
const shortFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });

export function createCalendarView({ requestJson, escapeHtml, openMatch, watchMatch }) {
  const root = document.querySelector("#calendarView");
  const body = root.querySelector("#calendarBody");
  let data = null;
  let failure = "";
  let round = null;
  let timer = 0;
  const esc = escapeHtml;

  const myMatches = () => (data?.rounds || []).map((r) => ({ round: r.round, match: r.matches.find((m) => m.mine) })).filter((x) => x.match);

  function defaultRound() {
    const mine = myMatches().find((x) => x.match.status !== "played");
    if (mine) return mine.round;
    const open = data.rounds.find((r) => r.matches.some((m) => m.status !== "played"));
    return (open || data.rounds[data.rounds.length - 1]).round;
  }

  function resultChip(match) {
    if (match.live) return `<span class="calendar-score is-live">EN DIRECT</span>`;
    if (match.status === "played") {
      const forfeit = match.forfeit ? " · forfait" : "";
      return `<span class="calendar-score">${match.homeScore} - ${match.awayScore}${forfeit}</span>`;
    }
    if (match.status === "locked") return `<span class="calendar-score is-soon">Équipes figées</span>`;
    return `<span class="calendar-score is-pending">${esc(clockFormat.format(Date.parse(match.kickoffAt)))}</span>`;
  }

  function roundMarkup() {
    const current = data.rounds.find((r) => r.round === round);
    let lastDay = "";
    const rows = current.matches.map((match) => {
      const day = dayFormat.format(Date.parse(match.kickoffAt));
      const heading = day === lastDay ? "" : `<li class="calendar-day">${esc(day)}</li>`;
      lastDay = day;
      const clickable = match.live || match.status === "played" || (match.mine && match.status !== "scheduled");
      const tag = clickable ? `button type="button" ${match.live ? "data-watch" : "data-match"}="${match.id}"` : "div";
      return `${heading}<li><${tag} class="calendar-match${match.mine ? " is-mine" : ""}">
        <span class="calendar-time">${esc(clockFormat.format(Date.parse(match.kickoffAt)))}</span>
        <span class="calendar-team is-home${match.iAmHome ? " is-me" : ""}">${esc(match.homeName)}</span>
        ${resultChip(match)}
        <span class="calendar-team is-away${match.mine && !match.iAmHome ? " is-me" : ""}">${esc(match.awayName)}</span>
      </${clickable ? "button" : "div"}></li>`;
    }).join("");
    const options = data.rounds.map((r) => `<option value="${r.round}"${r.round === round ? " selected" : ""}>Journée ${r.round}</option>`).join("");
    const first = round <= data.rounds[0].round;
    const last = round >= data.rounds[data.rounds.length - 1].round;
    return `<article class="league-card calendar-round">
      <div class="calendar-nav">
        <button type="button" class="secondary-button" data-step="-1" aria-label="Journée précédente"${first ? " disabled" : ""}>‹</button>
        <label class="calendar-select"><span class="sr-only">Journée</span><select data-round>${options}</select></label>
        <button type="button" class="secondary-button" data-step="1" aria-label="Journée suivante"${last ? " disabled" : ""}>›</button>
      </div>
      <ul class="calendar-matches">${rows}</ul>
    </article>`;
  }

  function seasonMarkup() {
    const rows = myMatches().map(({ round: r, match }) => {
      const opponent = match.iAmHome ? match.awayName : match.homeName;
      let chip = `<span class="league-chip">${esc(clockFormat.format(Date.parse(match.kickoffAt)))}</span>`;
      if (match.status === "played") {
        const mine = match.iAmHome ? match.homeScore : match.awayScore;
        const theirs = match.iAmHome ? match.awayScore : match.homeScore;
        const outcome = mine > theirs ? "V" : mine < theirs ? "D" : "N";
        chip = `<span class="league-chip is-${outcome}">${outcome} ${mine}-${theirs}</span>`;
      } else if (match.status === "locked") chip = `<span class="league-chip">Équipes figées</span>`;
      const clickable = match.status !== "scheduled";
      const tag = clickable ? `button type="button" data-match="${match.id}"` : "div";
      return `<li><${tag} class="league-fixture">
        <span class="league-round">J${r}</span>
        <span class="league-fixture-main"><strong>${esc(opponent)}</strong><small>${esc(shortFormat.format(Date.parse(match.kickoffAt)))} · ${match.iAmHome ? "domicile" : "extérieur"}</small></span>
        ${chip}</${clickable ? "button" : "div"}></li>`;
    }).join("");
    return `<article class="league-card calendar-season"><p class="league-kicker">MON CALENDRIER</p><ul class="league-fixtures">${rows}</ul></article>`;
  }

  function render() {
    if (failure) {
      body.innerHTML = `<p class="league-note is-error">${esc(failure)}</p>`;
    } else if (!data) {
      body.innerHTML = `<p class="league-note">Chargement du calendrier…</p>`;
    } else if (!data.league) {
      body.innerHTML = `<p class="league-note">Le calendrier apparaît dès que ton championnat est lancé : rejoins la file d’attente dans l’onglet Ligue.</p>`;
    } else {
      if (round === null) round = defaultRound();
      body.innerHTML = roundMarkup() + seasonMarkup();
    }
  }

  async function load() {
    try {
      data = await requestJson("/api/league/calendar");
      failure = "";
    } catch (error) {
      failure = `Impossible de charger le calendrier : ${error.message}`;
    }
    render();
  }

  body.addEventListener("click", (event) => {
    const live = event.target.closest("[data-watch]");
    if (live) return watchMatch(live.dataset.watch);
    const match = event.target.closest("[data-match]");
    if (match) return openMatch(match.dataset.match);
    const step = event.target.closest("[data-step]");
    if (step && data) {
      round = Math.min(19, Math.max(1, round + Number(step.dataset.step)));
      render();
    }
  });
  body.addEventListener("change", (event) => {
    const select = event.target.closest("[data-round]");
    if (select) {
      round = Number(select.value);
      render();
    }
  });

  return {
    async show() {
      render();
      await load();
      clearInterval(timer);
      timer = setVisibleInterval(load, 60_000);
    },
    hide() {
      clearInterval(timer);
      timer = 0;
    }
  };
}
