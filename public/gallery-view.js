// "Galerie" tab: the permanent archive of every card that ever passed through the club (even sold or
// traded ones). Sets go championnat → club → saison, with grades (Bronze, Argent, Or, Platine at 25, 50,
// 75 and 100 % of a set). Each grade reached pays Gallery tokens once; tokens are spent in the store.
// The server counts everything; this file only shows it. A set row from the server is the array
// [key, scope, league, clubId, club, season, total, owned, claimedGrade, reachedGrade].
import { cardThemeStyle } from "/kit.js";

const GRADES = ["", "Bronze", "Argent", "Or", "Platine"];
const STEPS = [25, 50, 75, 100];
const SCOPE_LABEL = { lg: "Championnat", ls: "Saison du championnat", club: "Club", cs: "Club et saison" };
const ITEM_LABEL = (credits) => `${credits.toLocaleString("fr-FR")} crédits`;

function toSet(row) {
  const [key, scope, league, clubId, club, season, total, owned, claimed, reached] = row;
  return { key, scope, league, clubId, club, season, total, owned, claimed, reached };
}

export function createGalleryView({ requestJson, setToast, escapeHtml, onCredits, onTokens, onReward }) {
  const root = document.querySelector("#galleryView");
  const body = root.querySelector("#galleryBody");
  const esc = escapeHtml;
  let data = null;
  let sets = [];
  let tab = "sets"; // "sets" | "store"
  let path = { league: "", mode: "clubs", club: "", season: "" };
  let cards = null; // cards of the open club-season set
  let cardsFor = "";
  let active = false;
  let busy = false;

  const find = (key) => sets.find((set) => set.key === key);
  const pct = (set) => (set.total ? Math.floor((set.owned * 100) / set.total) : 0);

  function bar(set) {
    return `<span class="gal-bar" role="img" aria-label="${set.owned} cartes sur ${set.total}">
      <i style="width:${pct(set)}%"></i>${STEPS.slice(0, 3).map((step) => `<b style="left:${step}%"></b>`).join("")}</span>`;
  }

  function gradeTag(set) {
    const pending = set.reached > set.claimed ? `<em class="gal-pending">jetons à récupérer</em>` : "";
    return set.reached
      ? `<span class="gal-grade" data-grade="${set.reached}">${GRADES[set.reached]}</span>${pending}`
      : `<span class="gal-grade" data-grade="0">À débuter</span>`;
  }

  function nextHint(set) {
    if (set.reached >= 4) return "Set complet";
    const need = Math.ceil((set.total * STEPS[set.reached]) / 100) - set.owned;
    return `${need} carte${need > 1 ? "s" : ""} pour ${GRADES[set.reached + 1]}`;
  }

  function setRow(set, label, attrs) {
    return `<li><button type="button" class="gal-set" ${attrs}>
      <span class="gal-set-name">${esc(label)}</span>
      ${bar(set)}
      <span class="gal-set-count">${set.owned.toLocaleString("fr-FR")} / ${set.total.toLocaleString("fr-FR")}</span>
      <span class="gal-set-grade">${gradeTag(set)}</span>
      <span class="gal-set-hint">${esc(nextHint(set))}</span>
    </button></li>`;
  }

  function header() {
    const span = data.nextLevelAt - data.levelFloor;
    const into = data.earned - data.levelFloor;
    return `<div class="gal-head">
      <div class="gal-level"><span>Niveau de Galerie</span><b>${data.level}</b>
        <span class="gal-level-bar" role="img" aria-label="${into} jetons sur ${span} avant le niveau suivant"><i style="width:${Math.round((into * 100) / span)}%"></i></span>
        <small>${into} / ${span} jetons pour le niveau ${data.level + 1}</small></div>
      <div class="gal-tokens"><span>Jetons</span><b>${data.tokens.toLocaleString("fr-FR")}</b></div>
      ${data.pending
        ? `<button type="button" class="primary-button gal-claim" data-claim ${busy ? "disabled" : ""}>Récupérer ${data.pending} jeton${data.pending > 1 ? "s" : ""}</button>`
        : `<p class="gal-claim-none">Aucun jeton à récupérer pour l’instant.</p>`}
    </div>
    <div class="bet-sections" role="tablist" aria-label="Galerie">
      <button type="button" role="tab" aria-selected="${tab === "sets"}" data-tab="sets">Collections</button>
      <button type="button" role="tab" aria-selected="${tab === "store"}" data-tab="store">Boutique de jetons</button>
    </div>`;
  }

  function crumbs() {
    const parts = [`<button type="button" data-go="root">Championnats</button>`];
    if (path.league) parts.push(`<button type="button" data-go="league">${esc(path.league)}</button>`);
    if (path.club) parts.push(`<button type="button" data-go="club">${esc(find(`club:${path.club}`)?.club ?? "Club")}</button>`);
    if (path.season) parts.push(`<span>${esc(path.season)}</span>`);
    return `<nav class="gal-crumbs" aria-label="Fil d’Ariane">${parts.join("<i aria-hidden=\"true\">›</i>")}</nav>`;
  }

  function leagues() {
    const list = sets.filter((set) => set.scope === "lg");
    return `<ul class="gal-list">${list.map((set) => setRow(set, set.league, `data-league="${esc(set.league)}"`)).join("")}</ul>`;
  }

  function leagueScreen() {
    const lg = find(`lg:${path.league}`);
    const clubs = sets.filter((set) => set.scope === "club" && set.league === path.league);
    const seasons = sets.filter((set) => set.scope === "ls" && set.league === path.league);
    const tabs = `<div class="bet-sections" role="tablist" aria-label="Affichage">
      <button type="button" role="tab" aria-selected="${path.mode === "clubs"}" data-mode="clubs">Par club</button>
      <button type="button" role="tab" aria-selected="${path.mode === "seasons"}" data-mode="seasons">Par saison</button></div>`;
    const list = path.mode === "seasons"
      ? seasons.map((set) => setRow(set, `Saison ${set.season}`, `data-ls="${esc(set.season)}"`))
      : clubs.map((set) => setRow(set, set.club, `data-club="${esc(set.clubId)}"`));
    return `<h2 class="gal-title">${esc(path.league)}</h2><ul class="gal-list gal-list-top">${setRow(lg, "Tout le championnat", "disabled")}</ul>${tabs}<ul class="gal-list">${list.join("")}</ul>`;
  }

  function clubScreen() {
    const club = find(`club:${path.club}`);
    const seasons = sets.filter((set) => set.scope === "cs" && set.clubId === path.club);
    return `<h2 class="gal-title">${esc(club.club)}</h2><ul class="gal-list gal-list-top">${setRow(club, "Toutes les saisons", "disabled")}</ul>
      <ul class="gal-list">${seasons.map((set) => setRow(set, set.season === "Icônes" ? "Icônes" : `Saison ${set.season}`, `data-season="${esc(set.season)}"`)).join("")}</ul>`;
  }

  // Clubs of one season of a league (opened from "Par saison").
  function seasonClubsScreen() {
    const ls = find(`ls:${path.league}:${path.season}`);
    const list = sets.filter((set) => set.scope === "cs" && set.league === path.league && set.season === path.season);
    return `<h2 class="gal-title">${esc(path.league)} · saison ${esc(path.season)}</h2><ul class="gal-list gal-list-top">${setRow(ls, "Tout le championnat cette saison", "disabled")}</ul>
      <ul class="gal-list">${list.map((set) => setRow(set, set.club, `data-pick-club="${esc(set.clubId)}"`)).join("")}</ul>`;
  }

  function cardTile(card) {
    const state = card.ownedCount > 0 ? "owned" : card.archived ? "archived" : "missing";
    const label = state === "owned" ? (card.ownedCount > 1 ? `×${card.ownedCount}` : "Dans ton club") : state === "archived" ? "Dans la Galerie" : "À trouver";
    return `<li class="gal-card" data-state="${state}" data-rarity="${esc(card.rarity)}">
      <b class="gal-card-rating">${state === "missing" ? "?" : card.rating}</b>
      <span class="gal-card-pos">${esc(card.position)}</span>
      <span class="gal-card-name">${esc(card.name)}</span>
      <span class="gal-card-state">${esc(label)}</span></li>`;
  }

  function cardsScreen(set) {
    if (!cards) return `<h2 class="gal-title">${esc(set.club)} · ${esc(set.season)}</h2><p class="bet-empty">Chargement des cartes…</p>`;
    return `<h2 class="gal-title">${esc(set.club)} · ${esc(set.season === "Icônes" ? "Icônes" : `saison ${set.season}`)}</h2>
      <ul class="gal-list gal-list-top">${setRow(set, "Ce set", "disabled")}</ul>
      <ul class="gal-cards">${cards.map(cardTile).join("")}</ul>`;
  }

  function setsTab() {
    let screen;
    if (!path.league) screen = leagues();
    else if (path.club && path.season) screen = cardsScreen(find(`cs:${path.club}:${path.season}`));
    else if (path.club) screen = clubScreen();
    else if (path.season) screen = seasonClubsScreen();
    else screen = leagueScreen();
    return `${path.league ? crumbs() : ""}${screen}`;
  }

  function rewardCards() {
    const list = data.cards || [];
    if (!list.length) return "";
    return `<h3 class="gal-reward-title">Cartes exclusives</h3>
      <p class="gal-store-copy">Des cartes Galerie introuvables ailleurs : une seule par club, ni vendables ni échangeables.</p>
      <ul class="gal-rewards">${list.map((card) => `<li class="gal-reward ${card.owned ? "is-owned" : ""}" data-rarity="GALLERY" style="${cardThemeStyle(card.clubId)}">
        <div class="gal-reward-top"><span class="gal-reward-rating">${card.rating}</span><span class="gal-reward-pos">${esc(card.position)}</span></div>
        <b class="gal-reward-name">${esc(card.name)}</b>
        <span class="gal-reward-club">${esc(card.club)} · ${esc(card.edition.replace(/^.*- /, ""))}</span>
        <span class="gal-reward-tag">GALERIE</span>
        <button type="button" class="secondary-button" data-buy="${esc(card.id)}" ${card.owned ? "disabled" : busy || data.tokens < card.cost ? "disabled" : ""}>${card.owned ? "Déjà obtenue" : `${card.cost} jetons`}</button></li>`).join("")}</ul>`;
  }

  function storeTab() {
    return `<p class="gal-store-copy">Tes jetons s’échangent contre des crédits. Chaque note de set atteinte rapporte des jetons une seule fois : plus le set est grand (club, saison, championnat), plus il en rapporte.</p>
      ${rewardCards()}
      <ul class="gal-store">${data.store.map((item) => `<li>
        <b>${ITEM_LABEL(item.credits)}</b>
        <button type="button" class="secondary-button" data-buy="${esc(item.id)}" ${busy || data.tokens < item.cost ? "disabled" : ""}>${item.cost} jetons</button></li>`).join("")}</ul>`;
  }

  function render() {
    if (!data) return;
    body.innerHTML = header() + (tab === "store" ? storeTab() : setsTab());
  }

  async function load() {
    try {
      data = await requestJson("/api/gallery");
      sets = data.sets.map(toSet);
      onTokens(data.tokens, data.pending);
      render();
    } catch (error) {
      body.innerHTML = `<p class="bet-empty">Impossible de charger la Galerie : ${esc(error.message)}</p>`;
    }
  }

  async function openCards() {
    const key = `${path.club}:${path.season}`;
    cards = null;
    cardsFor = key;
    render();
    try {
      const result = await requestJson(`/api/gallery/cards?club=${encodeURIComponent(path.club)}&season=${encodeURIComponent(path.season)}`);
      if (cardsFor !== key) return;
      cards = result.cards;
      render();
    } catch (error) {
      setToast(error.message, true);
    }
  }

  async function act(run) {
    if (busy) return;
    busy = true;
    render();
    try {
      await run();
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
      await load();
    }
  }

  root.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (!target || !data) return;
    if (target.dataset.tab) { tab = target.dataset.tab; return render(); }
    if (target.dataset.mode) { path.mode = target.dataset.mode; return render(); }
    if (target.dataset.league) { path = { league: target.dataset.league, mode: "clubs", club: "", season: "" }; return render(); }
    if (target.dataset.club) { path.club = target.dataset.club; path.season = ""; return render(); }
    if (target.dataset.ls) { path.season = target.dataset.ls; path.club = ""; return render(); }
    if (target.dataset.pickClub) { path.club = target.dataset.pickClub; return openCards(); }
    if (target.dataset.season) { path.season = target.dataset.season; return openCards(); }
    if (target.dataset.go) {
      if (target.dataset.go === "root") path = { league: "", mode: "clubs", club: "", season: "" };
      else if (target.dataset.go === "league") path = { league: path.league, mode: path.mode, club: "", season: "" };
      else path = { league: path.league, mode: "clubs", club: path.club, season: "" };
      cards = null;
      return render();
    }
    if (target.hasAttribute("data-claim")) {
      return act(async () => {
        const result = await requestJson("/api/gallery/claim", { method: "POST", body: "{}" });
        setToast(result.claimed ? `+${result.claimed} jeton${result.claimed > 1 ? "s" : ""} de Galerie récupéré${result.claimed > 1 ? "s" : ""}.` : "Aucun jeton à récupérer.");
      });
    }
    if (target.dataset.buy) {
      return act(async () => {
        const result = await requestJson("/api/gallery/buy", { method: "POST", body: JSON.stringify({ item: target.dataset.buy }) });
        if (result.cards) {
          await onReward?.(result);
          return;
        }
        onCredits(result.credits);
        setToast(`+${result.gained.toLocaleString("fr-FR")} crédits ajoutés à ton club.`);
      });
    }
  });

  return {
    enable() { active = true; },
    disable() {
      active = false;
      data = null;
      sets = [];
      cards = null;
      onTokens(0, 0);
      document.querySelector("#tokenWallet").hidden = true;
      tab = "sets";
      path = { league: "", mode: "clubs", club: "", season: "" };
      body.innerHTML = "";
    },
    async show() {
      if (!active) return;
      if (!data) body.innerHTML = `<p class="bet-empty">Chargement de la Galerie…</p>`;
      await load();
      if (path.club && path.season && !cards) openCards();
    },
    hide() {},
    // Keeps the token balance in the top bar and the badge of the tab up to date without drawing the tab.
    async refresh() {
      if (!active) return;
      try {
        const latest = await requestJson("/api/gallery");
        onTokens(latest.tokens, latest.pending);
      } catch {
        // The balance is shown again the next time the tab is opened.
      }
    }
  };
}
