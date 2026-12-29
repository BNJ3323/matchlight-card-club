import { setVisibleInterval } from "/ticker.js";
// "Paris" tab: bet game credits on league matches (odds follow the clubs' team ratings) and on the real
// matches of Ligue 1, Liga, the Premier League, the Bundesliga and Serie A. One bet per match, 1 to 1000 credits, closed at
// kick-off. The server prices the odds, takes the stake and pays the winners once the match is over.
// Sections: "Matchs de ligue", "Vrais matchs" (only when real fixtures are available) and "Mes paris".
const REFRESH_MS = 60_000;
const PICKS = { H: "Victoire domicile", D: "Match nul", A: "Victoire extérieur" };
const STATUS = { open: "En cours", won: "Gagné", lost: "Perdu", refunded: "Remboursé" };
const KINDS = {
  league: { label: "Matchs de ligue", tag: "Ligue", path: "/api/league-bets" },
  real: { label: "Vrais matchs", tag: "Réel", path: "/api/bets" }
};
const when = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const odd = (value) => Number(value).toFixed(2).replace(".", ",");
const clock = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};
const empty = () => ({ matches: [], bets: [] });

export function createBetsView({ requestJson, setToast, escapeHtml, onBet, getCredits = () => Infinity }) {
  const root = document.querySelector("#betsView");
  const body = root.querySelector("#betsBody");
  const esc = escapeHtml;
  let data = { league: empty(), real: empty() };
  let maxStake = 1000;
  // The highest stake one can place: the server cap, or what is left when the player has less.
  const stakeLimit = () => Math.max(1, Math.min(maxStake, Math.floor(Number(getCredits()) || 0)));
  let realEnabled = false;
  let section = "league"; // "league" | "real" | "mine"
  let competition = "";
  let history = "open"; // "open" | "done"
  let slip = null; // { kind, matchId, pick, stake }
  let previous = {}; // odds seen at the last refresh, to show how they moved
  let moves = {}; // key -> -1 | 1
  let busy = false;
  let active = false;
  let timer = null;
  let ticker = null;
  let loaded = false;

  const key = (kind, id) => `${kind}:${id}`;
  const myBet = (kind, matchId) => data[kind].bets.find((bet) => bet.matchId === matchId);
  const oddsOf = (match, pick) => ({ H: match.oddsHome, D: match.oddsDraw, A: match.oddsAway }[pick]);
  const openCount = () => ["league", "real"].reduce((sum, kind) => sum + data[kind].bets.filter((bet) => bet.status === "open").length, 0);

  // For 2 minutes after a bet is placed it can be cancelled and the stake comes back.
  const cancelable = (bet) => bet.status === "open" && bet.cancelUntil > Date.now();
  function cancelButton(kind, bet) {
    if (!cancelable(bet)) return "";
    return `<button type="button" class="team-clear bet-undo" data-undo="${bet.id}" data-kind="${kind}" data-until="${bet.cancelUntil}">Annuler le pari · <span data-countdown>${clock(bet.cancelUntil - Date.now())}</span></button>`;
  }

  function sectionTabs() {
    const items = [["league", KINDS.league.label], ...(realEnabled ? [["real", KINDS.real.label]] : []), ["mine", `Mes paris${openCount() ? ` (${openCount()})` : ""}`]];
    return `<div class="bet-sections" role="tablist" aria-label="Type de paris">${items.map(([code, label]) =>
      `<button type="button" role="tab" aria-selected="${section === code}" data-section="${code}">${esc(label)}</button>`).join("")}</div>`;
  }

  function oddsButton(kind, match, pick, label, value) {
    const chosen = slip?.kind === kind && slip.matchId === match.id && slip.pick === pick;
    const move = kind === "league" ? moves[`${key(kind, match.id)}:${pick}`] : 0;
    const arrow = move > 0 ? `<i class="bet-move" data-dir="up" title="La cote a monté">▲</i>` : move < 0 ? `<i class="bet-move" data-dir="down" title="La cote a baissé">▼</i>` : "";
    return `<button type="button" class="bet-odd" aria-pressed="${chosen}" data-kind="${kind}" data-match="${match.id}" data-pick="${pick}">
      <span>${label}</span><b>${odd(value)}${arrow}</b></button>`;
  }

  function slipMarkup(kind, match) {
    const odds = oddsOf(match, slip.pick);
    const gain = Math.floor(slip.stake * odds);
    const limit = stakeLimit();
    const chips = [50, 100, 250, 500, limit].filter((value, index, list) => list.indexOf(value) === index && value <= limit);
    return `<form class="bet-slip" data-slip="${match.id}" data-kind="${kind}">
      <p class="bet-slip-line">${esc(PICKS[slip.pick])} · cote <b>${odd(odds)}</b></p>
      <label class="bet-stake"><span>Mise</span>
        <input type="number" inputmode="numeric" min="1" max="${limit}" step="1" value="${Math.min(slip.stake, limit)}" data-stake aria-label="Mise en crédits">
        <span>crédits</span></label>
      <div class="bet-chips">${chips.map((value) => `<button type="button" class="team-clear" data-chip="${value}">${value === limit ? "Max" : value}</button>`).join("")}</div>
      <p class="bet-gain">Gain possible : <b data-gain>${gain.toLocaleString("fr-FR")}</b> crédits</p>
      <div class="bet-actions">
        <button type="submit" class="primary-button" ${busy ? "disabled" : ""}>Parier</button>
        <button type="button" class="team-clear" data-cancel>Annuler</button>
      </div>
    </form>`;
  }

  function matchCard(kind, match) {
    const bet = myBet(kind, match.id);
    const placed = bet
      ? `<p class="bet-placed">Ton pari : <b>${esc(PICKS[bet.pick])}</b> · ${bet.stake.toLocaleString("fr-FR")} crédits à ${odd(bet.odds)}</p>${cancelButton(kind, bet)}`
      : `<div class="bet-odds">
          ${oddsButton(kind, match, "H", esc(match.home), match.oddsHome)}
          ${oddsButton(kind, match, "D", "Nul", match.oddsDraw)}
          ${oddsButton(kind, match, "A", esc(match.away), match.oddsAway)}
        </div>${slip?.kind === kind && slip.matchId === match.id ? slipMarkup(kind, match) : ""}`;
    const detail = kind === "league"
      ? `Journée ${match.round} · ${esc(when.format(Date.parse(match.kickoff)))}`
      : `${esc(match.competitionName)} · ${esc(when.format(Date.parse(match.kickoff)))}`;
    const ratings = kind === "league"
      ? `<p class="bet-rating"><span>Note générale <b>${Number(match.strengthHome).toFixed(1).replace(".", ",")}</b> – <b>${Number(match.strengthAway).toFixed(1).replace(".", ",")}</b></span>
          <span>${match.locked ? "Équipes verrouillées : cotes définitives" : "Les cotes bougent si une équipe change"}</span></p>`
      : "";
    return `<li class="bet-match" data-kind="${kind}"><p class="bet-teams"><strong>${esc(match.home)}</strong> <span>contre</span> <strong>${esc(match.away)}</strong></p>
      <p class="bet-when">${detail}</p>${ratings}${placed}</li>`;
  }

  function dayList(kind, list) {
    let lastDay = "";
    return `<ul class="bet-list">${list.map((match) => {
      const label = day.format(Date.parse(match.kickoff));
      const head = label === lastDay ? "" : `<li class="bet-day" aria-hidden="true">${esc(label)}</li>`;
      lastDay = label;
      return head + matchCard(kind, match);
    }).join("")}</ul>`;
  }

  function leagueSection() {
    const list = data.league.matches;
    return `<p class="bet-intro">Parie sur les matchs des autres joueurs. La cote dépend de la note générale des deux équipes et se met à jour quand elle monte ou baisse ; elle est figée quand tu paries. Tu ne peux pas parier sur ton propre match.</p>
      ${loaded && !list.length ? `<p class="bet-empty">Aucun match de ligue à parier pour le moment (équipes incomplètes ou matchs trop lointains).</p>` : dayList("league", list)}`;
  }

  function realSection() {
    const competitions = [...new Map(data.real.matches.map((m) => [m.competition, m.competitionName]))];
    const list = data.real.matches.filter((match) => !competition || match.competition === competition);
    const tab = (code, label) => `<button type="button" role="tab" aria-selected="${competition === code}" data-competition="${code}">${label}</button>`;
    return `<p class="bet-intro">Ligue 1, Liga, Premier League, Bundesliga et Serie A : les vrais matchs, avec tes crédits de jeu uniquement.</p>
      <div class="bet-tabs" role="tablist" aria-label="Championnat">${tab("", "Tous")}${competitions.map(([code, name]) => tab(code, esc(name))).join("")}</div>
      ${loaded && !list.length ? `<p class="bet-empty">Aucun match à parier pour le moment. Reviens un peu plus tard.</p>` : dayList("real", list)}`;
  }

  function mineSection() {
    const all = ["league", "real"].flatMap((kind) => data[kind].bets.map((bet) => ({ ...bet, kind }))).sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt));
    const open = all.filter((bet) => bet.status === "open");
    const list = history === "open" ? open : all.filter((bet) => bet.status !== "open");
    const tab = (code, label) => `<button type="button" role="tab" aria-selected="${history === code}" data-history="${code}">${label}</button>`;
    const rows = list.map((bet) => {
      const score = bet.homeGoals === null || bet.awayGoals === null ? "" : ` · score ${bet.homeGoals}-${bet.awayGoals}`;
      const result = bet.status === "won" ? `+${bet.payout.toLocaleString("fr-FR")} crédits`
        : bet.status === "refunded" ? `${bet.payout.toLocaleString("fr-FR")} rendus`
        : bet.status === "lost" ? `−${bet.stake.toLocaleString("fr-FR")} crédits`
        : `gain possible ${Math.floor(bet.stake * bet.odds).toLocaleString("fr-FR")}`;
      return `<li class="bet-row" data-status="${bet.status}">
        <span class="bet-row-main"><strong><em class="bet-tag" data-kind="${bet.kind}">${KINDS[bet.kind].tag}</em> ${esc(bet.home)} – ${esc(bet.away)}</strong>
          <small>${esc(PICKS[bet.pick])} · ${bet.stake.toLocaleString("fr-FR")} à ${odd(bet.odds)}${esc(score)}</small></span>
        <span class="bet-row-state"><b>${STATUS[bet.status]}</b><small>${esc(result)}</small>${cancelButton(bet.kind, bet)}</span></li>`;
    }).join("");
    const none = history === "open" ? "Aucun pari en cours. Choisis un résultat dans Matchs de ligue ou Vrais matchs." : "Aucun pari terminé pour le moment.";
    return `<div class="bet-tabs" role="tablist" aria-label="Historique">${tab("open", `En cours (${open.length})`)}${tab("done", `Terminés (${all.length - open.length})`)}</div>
      ${list.length ? `<ul class="bet-history">${rows}</ul>` : `<p class="bet-empty">${none}</p>`}`;
  }

  function render() {
    if (!active) return;
    const content = section === "mine" ? mineSection() : section === "real" && realEnabled ? realSection() : leagueSection();
    body.innerHTML = sectionTabs() + content;
  }

  function trackMoves() {
    const next = {};
    moves = {};
    for (const match of data.league.matches) {
      for (const pick of ["H", "D", "A"]) {
        const id = `${key("league", match.id)}:${pick}`;
        const value = Number(oddsOf(match, pick));
        next[id] = value;
        if (id in previous && previous[id] !== value) moves[id] = value > previous[id] ? 1 : -1;
      }
    }
    previous = next;
  }

  async function load() {
    if (!active) return;
    try {
      const jobs = [requestJson(KINDS.league.path).then((next) => { data.league = next; maxStake = next.maxStake || maxStake; })];
      if (realEnabled) jobs.push(requestJson(KINDS.real.path).then((next) => { data.real = next; }));
      await Promise.all(jobs);
      const received = Date.now();
      for (const kind of ["league", "real"]) for (const bet of data[kind].bets) bet.cancelUntil = received + (bet.cancelSeconds || 0) * 1000;
      loaded = true;
      trackMoves();
      if (slip && !data[slip.kind].matches.some((m) => m.id === slip.matchId && !myBet(slip.kind, m.id))) slip = null;
      if (!root.contains(document.activeElement) || document.activeElement.tagName === "BODY") render();
    } catch (error) {
      loaded = true;
      body.innerHTML = `<p class="bet-empty">Impossible de charger les paris : ${esc(error.message)}</p>`;
    }
  }

  async function place(form) {
    if (busy || !slip) return;
    const stake = Number(form.querySelector("[data-stake]").value);
    const limit = stakeLimit();
    if (!Number.isInteger(stake) || stake < 1 || stake > limit) {
      setToast(`La mise doit être entre 1 et ${limit.toLocaleString("fr-FR")} crédits.`, true);
      return;
    }
    const match = data[slip.kind].matches.find((m) => m.id === slip.matchId);
    busy = true;
    try {
      const payload = { matchId: slip.matchId, pick: slip.pick, stake };
      if (slip.kind === "league" && match) payload.odds = oddsOf(match, slip.pick);
      const result = await requestJson(KINDS[slip.kind].path, { method: "POST", body: JSON.stringify(payload) });
      setToast(`Pari enregistré : ${stake.toLocaleString("fr-FR")} crédits à ${odd(result.odds)}. Tu peux l’annuler pendant 2 minutes.`);
      slip = null;
      onBet?.(result.credits);
      busy = false;
      await load();
      render();
    } catch (error) {
      busy = false;
      setToast(error.message, true);
      await load();
      render();
    }
  }

  async function undo(button) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      const result = await requestJson(`${KINDS[button.dataset.kind].path}/cancel`, { method: "POST", body: JSON.stringify({ id: Number(button.dataset.undo) }) });
      setToast(`Pari annulé : ${result.refunded.toLocaleString("fr-FR")} crédits remboursés.`);
      onBet?.(result.credits);
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
      await load();
      render();
    }
  }

  // The countdowns tick every second; when one reaches zero its button goes away.
  function tick() {
    for (const button of root.querySelectorAll("[data-undo]")) {
      const left = Number(button.dataset.until) - Date.now();
      if (left <= 0) button.remove();
      else button.querySelector("[data-countdown]").textContent = clock(left);
    }
  }

  root.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (!target) return;
    if (target.dataset.undo) {
      undo(target);
    } else if (target.dataset.section) {
      section = target.dataset.section;
      slip = null;
      render();
    } else if (target.dataset.competition !== undefined) {
      competition = target.dataset.competition;
      render();
    } else if (target.dataset.history) {
      history = target.dataset.history;
      render();
    } else if (target.dataset.pick) {
      const { kind } = target.dataset;
      const matchId = Number(target.dataset.match);
      const same = slip?.kind === kind && slip.matchId === matchId && slip.pick === target.dataset.pick;
      slip = same ? null : { kind, matchId, pick: target.dataset.pick, stake: Math.min(slip?.stake || 100, stakeLimit()) };
      render();
    } else if (target.dataset.chip) {
      slip.stake = Number(target.dataset.chip);
      render();
    } else if (target.dataset.cancel !== undefined) {
      slip = null;
      render();
    }
  });
  root.addEventListener("input", (event) => {
    const input = event.target.closest("[data-stake]");
    if (!input || !slip) return;
    slip.stake = Math.min(stakeLimit(), Math.max(0, Math.floor(Number(input.value) || 0)));
    const match = data[slip.kind].matches.find((m) => m.id === slip.matchId);
    input.closest("form").querySelector("[data-gain]").textContent = Math.floor(slip.stake * oddsOf(match, slip.pick)).toLocaleString("fr-FR");
  });
  root.addEventListener("submit", (event) => {
    event.preventDefault();
    place(event.target);
  });

  return {
    enable({ real = false } = {}) {
      active = true;
      realEnabled = real;
    },
    disable() {
      active = false;
      clearInterval(timer);
      clearInterval(ticker);
      timer = null;
      ticker = null;
      data = { league: empty(), real: empty() };
      slip = null;
      previous = {};
      moves = {};
      section = "league";
      loaded = false;
      body.innerHTML = "";
    },
    async show() {
      if (!active) return;
      clearInterval(timer);
      body.innerHTML = loaded ? body.innerHTML : `<p class="bet-empty">Chargement des matchs…</p>`;
      await load();
      render();
      timer = setVisibleInterval(load, REFRESH_MS);
      clearInterval(ticker);
      ticker = setInterval(tick, 1000);
    },
    hide() {
      clearInterval(timer);
      clearInterval(ticker);
      timer = null;
      ticker = null;
    }
  };
}
