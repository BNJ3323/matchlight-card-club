import { setVisibleInterval } from "/ticker.js";
// "Paris" tab: bet game credits on the real matches of Ligue 1, Liga and the Premier League.
// One bet per match, 1 to 1000 credits, closed at kick-off. The server prices the odds, takes the
// stake and pays the winners once the match is finished.
const REFRESH_MS = 120_000;
const PICKS = { H: "Victoire domicile", D: "Match nul", A: "Victoire extérieur" };
const STATUS = { open: "En cours", won: "Gagné", lost: "Perdu", refunded: "Remboursé" };
const when = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const odd = (value) => Number(value).toFixed(2).replace(".", ",");

export function createBetsView({ requestJson, setToast, escapeHtml, onBet }) {
  const root = document.querySelector("#betsView");
  const body = root.querySelector("#betsBody");
  const esc = escapeHtml;
  let data = { matches: [], bets: [], maxStake: 1000, credits: 0 };
  let competition = "";
  let slip = null; // { matchId, pick, stake }
  let busy = false;
  let active = false;
  let timer = null;
  let loaded = false;

  const myBet = (matchId) => data.bets.find((bet) => bet.matchId === matchId);
  const tab = (code, label) => `<button type="button" role="tab" aria-selected="${competition === code}" data-competition="${code}">${label}</button>`;

  function oddsButton(match, pick, label, value) {
    const chosen = slip?.matchId === match.id && slip.pick === pick;
    return `<button type="button" class="bet-odd" aria-pressed="${chosen}" data-match="${match.id}" data-pick="${pick}">
      <span>${label}</span><b>${odd(value)}</b></button>`;
  }

  function slipMarkup(match) {
    const odds = { H: match.oddsHome, D: match.oddsDraw, A: match.oddsAway }[slip.pick];
    const gain = Math.floor(slip.stake * odds);
    const chips = [50, 100, 250, 500, data.maxStake].filter((value, index, list) => list.indexOf(value) === index && value <= data.maxStake);
    return `<form class="bet-slip" data-slip="${match.id}">
      <p class="bet-slip-line">${esc(PICKS[slip.pick])} · cote <b>${odd(odds)}</b></p>
      <label class="bet-stake"><span>Mise</span>
        <input type="number" inputmode="numeric" min="1" max="${data.maxStake}" step="1" value="${slip.stake}" data-stake aria-label="Mise en crédits">
        <span>crédits</span></label>
      <div class="bet-chips">${chips.map((value) => `<button type="button" class="team-clear" data-chip="${value}">${value === data.maxStake ? "Max" : value}</button>`).join("")}</div>
      <p class="bet-gain">Gain possible : <b data-gain>${gain.toLocaleString("fr-FR")}</b> crédits</p>
      <div class="bet-actions">
        <button type="submit" class="primary-button" ${busy ? "disabled" : ""}>Parier</button>
        <button type="button" class="team-clear" data-cancel>Annuler</button>
      </div>
    </form>`;
  }

  function matchCard(match) {
    const bet = myBet(match.id);
    const placed = bet
      ? `<p class="bet-placed">Ton pari : <b>${esc(PICKS[bet.pick])}</b> · ${bet.stake.toLocaleString("fr-FR")} crédits à ${odd(bet.odds)}</p>`
      : `<div class="bet-odds">
          ${oddsButton(match, "H", esc(match.home), match.oddsHome)}
          ${oddsButton(match, "D", "Nul", match.oddsDraw)}
          ${oddsButton(match, "A", esc(match.away), match.oddsAway)}
        </div>${slip?.matchId === match.id ? slipMarkup(match) : ""}`;
    return `<li class="bet-match"><p class="bet-teams"><strong>${esc(match.home)}</strong> <span>contre</span> <strong>${esc(match.away)}</strong></p>
      <p class="bet-when">${esc(match.competitionName)} · ${esc(when.format(Date.parse(match.kickoff)))}</p>${placed}</li>`;
  }

  function myBets() {
    if (!data.bets.length) return `<p class="bet-empty">Tu n’as pas encore parié. Choisis un résultat sur un match ci-dessus.</p>`;
    return `<ul class="bet-history">${data.bets.map((bet) => {
      const score = bet.homeGoals === null || bet.awayGoals === null ? "" : ` · score ${bet.homeGoals}-${bet.awayGoals}`;
      const result = bet.status === "won" ? `+${bet.payout.toLocaleString("fr-FR")} crédits`
        : bet.status === "refunded" ? `${bet.payout.toLocaleString("fr-FR")} rendus`
        : bet.status === "lost" ? `−${bet.stake.toLocaleString("fr-FR")} crédits` : "";
      return `<li class="bet-row" data-status="${bet.status}">
        <span class="bet-row-main"><strong>${esc(bet.home)} – ${esc(bet.away)}</strong>
          <small>${esc(PICKS[bet.pick])} · ${bet.stake.toLocaleString("fr-FR")} à ${odd(bet.odds)}${esc(score)}</small></span>
        <span class="bet-row-state"><b>${STATUS[bet.status]}</b><small>${esc(result)}</small></span></li>`;
    }).join("")}</ul>`;
  }

  function render() {
    if (!active) return;
    const competitions = [...new Map(data.matches.map((m) => [m.competition, m.competitionName]))];
    const list = data.matches.filter((match) => !competition || match.competition === competition);
    let lastDay = "";
    const matches = list.map((match) => {
      const label = day.format(Date.parse(match.kickoff));
      const head = label === lastDay ? "" : `<li class="bet-day" aria-hidden="true">${esc(label)}</li>`;
      lastDay = label;
      return head + matchCard(match);
    }).join("");
    body.innerHTML = `
      <div class="bet-tabs" role="tablist" aria-label="Championnat">${tab("", "Tous")}${competitions.map(([code, name]) => tab(code, esc(name))).join("")}</div>
      ${loaded && !list.length ? `<p class="bet-empty">Aucun match à parier pour le moment. Reviens un peu plus tard.</p>` : `<ul class="bet-list">${matches}</ul>`}
      <h2 class="bet-subtitle">Mes paris</h2>${myBets()}`;
  }

  async function load() {
    if (!active) return;
    try {
      const next = await requestJson("/api/bets");
      data = next;
      loaded = true;
      if (slip && !data.matches.some((m) => m.id === slip.matchId && !myBet(m.id))) slip = null;
      if (!root.contains(document.activeElement) || document.activeElement.tagName === "BODY") render();
    } catch (error) {
      loaded = true;
      body.innerHTML = `<p class="bet-empty">Impossible de charger les paris : ${esc(error.message)}</p>`;
    }
  }

  async function place(form) {
    if (busy || !slip) return;
    const stake = Number(form.querySelector("[data-stake]").value);
    if (!Number.isInteger(stake) || stake < 1 || stake > data.maxStake) {
      setToast(`La mise doit être entre 1 et ${data.maxStake} crédits.`, true);
      return;
    }
    busy = true;
    try {
      const result = await requestJson("/api/bets", { method: "POST", body: JSON.stringify({ matchId: slip.matchId, pick: slip.pick, stake }) });
      setToast(`Pari enregistré : ${stake.toLocaleString("fr-FR")} crédits à ${odd(result.odds)}.`);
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

  root.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (!target) return;
    if (target.dataset.competition !== undefined) {
      competition = target.dataset.competition;
      render();
    } else if (target.dataset.pick) {
      const matchId = Number(target.dataset.match);
      const same = slip?.matchId === matchId && slip.pick === target.dataset.pick;
      slip = same ? null : { matchId, pick: target.dataset.pick, stake: slip?.stake || 100 };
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
    slip.stake = Math.min(data.maxStake, Math.max(0, Math.floor(Number(input.value) || 0)));
    const match = data.matches.find((m) => m.id === slip.matchId);
    const odds = { H: match.oddsHome, D: match.oddsDraw, A: match.oddsAway }[slip.pick];
    input.closest("form").querySelector("[data-gain]").textContent = Math.floor(slip.stake * odds).toLocaleString("fr-FR");
  });
  root.addEventListener("submit", (event) => {
    event.preventDefault();
    place(event.target);
  });

  return {
    enable() {
      active = true;
    },
    disable() {
      active = false;
      clearInterval(timer);
      timer = null;
      data = { matches: [], bets: [], maxStake: 1000, credits: 0 };
      slip = null;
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
    },
    hide() {
      clearInterval(timer);
      timer = null;
    }
  };
}
