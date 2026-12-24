import { kitMarkup } from "./kit.js";
import { positionLabel } from "./positions.js";
import { CHALLENGES } from "./challenges.js";
// "Défis" tab: pick the cards a challenge asks for, hand them in and get a reward pack.
// The database checks everything again (ownership, rarity, player in one of my teams).
const RARITY_LABELS = { COMMON: "Fondation", RARE: "Rare", ELITE: "Projecteur", ICONIC: "Iconique", GALLERY: "Galerie" };
const PAGE = 30;

export function createChallengesView({ requestJson, setToast, escapeHtml, getCollection, onSubmitted }) {
  const root = document.querySelector("#challengesView");
  const grid = root.querySelector("#challengeList");
  const panel = root.querySelector("#challengePanel");
  const esc = escapeHtml;
  let active = null;
  let picked = new Map();
  let shown = PAGE;
  let query = "";
  let busy = false;
  let times = 1; // how many times the challenge is validated in one go (one pack, all the rewards)
  let roles = new Map(); // card id -> "starter" | "bench", for every card that is in one of my teams

  // The cards of ALL my teams: a player who is in a team can never be handed in (the database refuses it too).
  async function loadRoles() {
    try {
      let lineups;
      try {
        lineups = (await requestJson("/api/teams")).teams;
      } catch {
        lineups = [await requestJson("/api/lineup")];
      }
      roles = new Map();
      for (const lineup of lineups) for (const id of lineup?.bench || []) if (id) roles.set(id, "bench");
      for (const lineup of lineups) for (const id of lineup?.starters || []) if (id) roles.set(id, "starter");
    } catch {
      roles = new Map();
    }
  }
  const inTeam = (card) => roles.has(card.id);

  const total = () => [...picked.values()].reduce((sum, n) => sum + n, 0);
  const pool = (challenge) => getCollection().filter((card) => card.rarity === challenge.from && card.rating >= (challenge.giveMin || 0));
  const wanted = (challenge) => `${RARITY_LABELS[challenge.from]}${challenge.giveMin ? ` de ${challenge.giveMin} ou plus` : ""}`;
  const available = (challenge) => pool(challenge).filter((card) => !inTeam(card)).reduce((sum, card) => sum + card.ownedCount, 0);
  const MAX_TIMES = 10;
  const maxTimes = (challenge) => Math.max(1, Math.min(MAX_TIMES, Math.floor(available(challenge) / challenge.need)));
  const target = () => active.need * times;

  function renderList() {
    grid.innerHTML = CHALLENGES.map((challenge) => {
      const have = available(challenge);
      const ready = have >= challenge.need;
      return `<li class="challenge-card${active?.id === challenge.id ? " is-active" : ""}" data-to="${esc(challenge.to)}" data-challenge="${esc(challenge.id)}">
        <h2>${esc(challenge.name)}</h2>
        <p class="challenge-need">Échange <strong>${challenge.need} joueurs ${esc(wanted(challenge))}</strong></p>
        <p class="challenge-reward">Reçois <strong>${esc(challenge.reward)}</strong></p>
        <p class="challenge-have${ready ? " is-ready" : ""}">${have} ${esc(wanted(challenge))} dans ta collection</p>
        <button type="button" class="primary-button" data-open="${esc(challenge.id)}"${ready ? "" : " disabled"}>${ready ? "Composer l’équipe" : `Il en manque ${challenge.need - have}`}</button>
      </li>`;
    }).join("");
  }

  function rowMarkup(card) {
    const n = picked.get(card.id) || 0;
    const full = total() >= target();
    return `<li class="challenge-row${n ? " is-picked" : ""}" data-rarity="${esc(card.rarity)}">
      <span class="market-face">${kitMarkup(card, { crop: "bust" })}</span>
      <span class="market-rating">${card.rating}</span>
      <span class="market-info"><strong>${esc(card.name)}</strong><span>${esc(positionLabel(card.position))} · ${esc(card.club)} · ${esc(card.edition)}</span></span>
      ${roles.get(card.id) ? `<em class="challenge-role is-${roles.get(card.id)}">${roles.get(card.id) === "starter" ? "Titulaire" : "Remplaçant"} · dans une équipe</em>` : ""}
      <span class="challenge-step">
        <button type="button" data-less="${esc(card.id)}" aria-label="Retirer un exemplaire"${n ? "" : " disabled"}>−</button>
        <output>${n}/${card.ownedCount}</output>
        <button type="button" data-more="${esc(card.id)}" aria-label="Ajouter un exemplaire"${n < card.ownedCount && !full && !inTeam(card) ? "" : " disabled"}>+</button>
      </span>
    </li>`;
  }

  function renderPanel() {
    if (!active) { panel.hidden = true; return; }
    panel.hidden = false;
    const count = total();
    const q = query.trim().toLowerCase();
    const cards = pool(active)
      .filter((card) => !q || `${card.name} ${card.club} ${card.edition}`.toLowerCase().includes(q))
      .sort((a, b) => a.rating - b.rating || a.name.localeCompare(b.name, "fr"));
    const goal = target();
    const dots = Array.from({ length: Math.min(goal, 22) }, (_, i) => `<i class="${i < count ? "is-on" : ""}"></i>`).join("");
    const most = maxTimes(active);
    panel.innerHTML = `
      <div class="challenge-head">
        <h2>${esc(active.name)}</h2>
        <p>Choisis ${goal} joueurs ${esc(wanted(active))}. Ils quitteront ton club en échange de ${times > 1 ? `${times} récompenses (${esc(active.reward)} chacune), toutes dans un seul pack` : esc(active.reward)}.</p>
        <div class="challenge-dots" role="img" aria-label="${count} joueurs sur ${goal}">${dots}</div>
        <p class="challenge-count" role="status">${count} / ${goal} joueurs</p>
        <div class="challenge-actions">
          <button type="button" class="secondary-button" data-auto>Remplir avec les plus faibles</button>
          <button type="button" class="secondary-button" data-clear${count ? "" : " disabled"}>Vider</button>
          <button type="button" class="primary-button" data-submit${count === goal && !busy ? "" : " disabled"}>${times > 1 ? `Valider ${times} fois le défi` : "Valider le défi"}</button>
          <span class="challenge-times" role="group" aria-label="Nombre de validations">
            <span>Valider</span>
            <button type="button" data-times-less aria-label="Valider une fois de moins"${times > 1 ? "" : " disabled"}>−</button>
            <output>×${times}</output>
            <button type="button" data-times-more aria-label="Valider une fois de plus"${times < most ? "" : " disabled"}>+</button>
            <button type="button" data-times-max${times < most ? "" : " disabled"}>Max</button>
          </span>
        </div>
      </div>
      <input type="search" id="challengeSearch" placeholder="Chercher un joueur, un club ou une saison" value="${esc(query)}" aria-label="Chercher dans tes joueurs">
      <ul class="market-list">${cards.slice(0, shown).map(rowMarkup).join("")}</ul>
      ${cards.length > shown ? `<button type="button" class="secondary-button" data-more-rows>Voir plus de joueurs</button>` : ""}`;
  }

  function open(id) {
    active = CHALLENGES.find((challenge) => challenge.id === id) || null;
    picked = new Map();
    times = 1;
    shown = PAGE;
    query = "";
    renderList();
    renderPanel();
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    loadRoles().then(() => { renderList(); if (active) renderPanel(); });
  }

  function autoFill() {
    picked = new Map();
    let left = target();
    for (const card of pool(active).filter((entry) => !inTeam(entry)).sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id))) {
      const take = Math.min(card.ownedCount, left);
      if (take) picked.set(card.id, take);
      left -= take;
      if (!left) break;
    }
  }

  async function submit() {
    if (busy || total() !== target()) return;
    busy = true;
    renderPanel();
    const cards = [...picked].flatMap(([id, n]) => Array(n).fill(id));
    try {
      const result = await requestJson("/api/challenges/submit", {
        method: "POST",
        body: JSON.stringify({ challenge: active.id, cards, times })
      });
      const finished = active;
      active = null;
      picked = new Map();
      times = 1;
      renderPanel();
      await onSubmitted(result, finished);
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
      renderList();
      renderPanel();
    }
  }

  grid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open]");
    if (button && !button.disabled) open(button.dataset.open);
  });
  panel.addEventListener("click", (event) => {
    const t = event.target.closest("button");
    if (!t || t.disabled || !active) return;
    if (t.dataset.more) picked.set(t.dataset.more, (picked.get(t.dataset.more) || 0) + 1);
    else if (t.dataset.less) {
      const n = (picked.get(t.dataset.less) || 0) - 1;
      if (n > 0) picked.set(t.dataset.less, n); else picked.delete(t.dataset.less);
    } else if (t.hasAttribute("data-times-less") || t.hasAttribute("data-times-more") || t.hasAttribute("data-times-max")) {
      times = t.hasAttribute("data-times-max") ? maxTimes(active) : Math.max(1, Math.min(maxTimes(active), times + (t.hasAttribute("data-times-more") ? 1 : -1)));
      if (total() > target()) picked = new Map();
    } else if (t.hasAttribute("data-auto")) autoFill();
    else if (t.hasAttribute("data-clear")) picked = new Map();
    else if (t.hasAttribute("data-more-rows")) shown += PAGE;
    else if (t.hasAttribute("data-submit")) { submit(); return; }
    else return;
    renderPanel();
  });
  panel.addEventListener("input", (event) => {
    if (event.target.id !== "challengeSearch") return;
    query = event.target.value;
    shown = PAGE;
    renderPanel();
    const input = panel.querySelector("#challengeSearch");
    input.focus();
    input.setSelectionRange(query.length, query.length);
  });

  return { show() { renderList(); renderPanel(); loadRoles().then(() => { renderList(); if (active) renderPanel(); }); }, hide() {} };
}
