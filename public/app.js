import { setVisibleInterval } from "/ticker.js";
import { createTeamView } from "/team.js";
import { createLeagueView } from "/league.js";
import { createCupView } from "/cup-view.js";
import { createHumanCheck } from "/human-check.js";
import { createMarketView } from "/market.js";
import { createChallengesView } from "/challenges-view.js";
import { createPackRitual } from "/ritual.js";
import { PACK_TYPES, findPackType } from "/pack-types.js";
import { createProfileDialog } from "/profile.js";
import { createFriendsView } from "/friends.js";
import { createRankingView } from "/ranking.js";
import { createCalendarView } from "./calendar-view.js";
import { createDiscordGate } from "./discord-gate.js";
import { createTradesView } from "/trades-view.js";
import { createBetsView } from "/bets-view.js";
import { createGalleryView } from "/gallery-view.js";
import { createDailyReward } from "/daily.js";
import { createGift } from "/gift.js";
import { cardThemeStyle, cardThemeVars, kitMarkup, loadKits } from "/kit.js";
import { initLanguage } from "/i18n.js";
import { createSettings, loadTheme } from "/settings.js";
import { initMusic } from "/music.js";
import { quickSellPrice } from "/quick-sell.js";
import { sfx } from "/sound.js";
import { showInstallHint } from "/install-hint.js";
import { positionLabel, positionName, fillPositionSelect } from "/positions.js";
import { playedPositions } from "/position-rules.js";

loadKits();
loadTheme();
initMusic();
// Petit « clic » sur chaque bouton du site.
document.addEventListener("click", (event) => {
  if (event.target.closest("button:not(:disabled), a[href], [role='button'], [role='tab'], summary")) sfx("click");
}, true);

const PACK_COST = findPackType("standard").cost;
const DAILY_PACK_LIMIT = 5;
// The catalogue holds ~20 000 cards: the server searches and returns one page at a time.
const CATALOGUE_PAGE_SIZE = 50;
const CATALOGUE_SEARCH_DELAY_MS = 250;
// A collection can hold thousands of cards: drawing them all at once froze the page, so it is shown by pages.
const COLLECTION_PAGE_SIZE = 48;
const OUTFIELD_STATS = [
  { key: "pace", compact: "PAC", label: "Vitesse" },
  { key: "shooting", compact: "TIR", label: "Tir" },
  { key: "passing", compact: "PAS", label: "Passe" },
  { key: "dribbling", compact: "DRI", label: "Dribble" },
  { key: "defending", compact: "DEF", label: "Défense" },
  { key: "physical", compact: "PHY", label: "Physique" }
];
const GOALKEEPER_STATS = [
  { key: "diving", compact: "PLG", label: "Plongeon" },
  { key: "handling", compact: "MAI", label: "Jeu à la main" },
  { key: "kicking", compact: "PIE", label: "Jeu au pied" },
  { key: "reflexes", compact: "RFL", label: "Réflexes" },
  { key: "speed", compact: "VIT", label: "Vitesse" },
  { key: "positioning", compact: "POS", label: "Placement" }
];
const RARITY_LABELS = { COMMON: "FONDATION", RARE: "RARE", ELITE: "PROJECTEUR", ICONIC: "ICONIQUE", GALLERY: "GALERIE" };
const RARITY_ORDER = { COMMON: 0, RARE: 1, ELITE: 2, ICONIC: 3, GALLERY: 2.5 };

const elements = {
  bootScreen: document.querySelector("#bootScreen"),
  gameApp: document.querySelector("#gameApp"),
  authView: document.querySelector("#authView"),
  authForm: document.querySelector("#authForm"),
  authEmail: document.querySelector("#authEmail"),
  authPassword: document.querySelector("#authPassword"),
  authSubmit: document.querySelector("#authSubmit"),
  authFeedback: document.querySelector("#authFeedback"),
  authModeLabel: document.querySelector("#authModeLabel"),
  authSwitchPrompt: document.querySelector("#authSwitchPrompt"),
  authSwitch: document.querySelector("#authSwitch"),
  logoutButton: document.querySelector("#logoutButton"),
  settingsButton: document.querySelector("#settingsButton"),
  creditCount: document.querySelector("#creditCount"),
  collectionNavCount: document.querySelector("#collectionNavCount"),
  packShop: document.querySelector("#packShop"),
  packScene: document.querySelector(".stage-scene"),
  currentCue: document.querySelector("#currentCue"),
  cueProgress: document.querySelector("#cueProgress"),
  cueStops: [...document.querySelectorAll(".cue-stops li")],
  revealSection: document.querySelector("#revealSection"),
  revealedCards: document.querySelector("#revealedCards"),
  packIdLabel: document.querySelector("#packIdLabel"),
  collectionGrid: document.querySelector("#collectionGrid"),
  collectionEmpty: document.querySelector("#collectionEmpty"),
  collectionFilters: document.querySelector(".filters"),
  detailBackButton: document.querySelector("#detailBackButton"),
  detailCard: document.querySelector("#detailCard"),
  detailRating: document.querySelector("#detailRating"),
  detailPosition: document.querySelector("#detailPosition"),
  detailPositions: document.querySelector("#detailPositions"),
  detailPortrait: document.querySelector("#detailPortrait"),
  detailCardName: document.querySelector("#detailCardName"),
  detailRarity: document.querySelector("#detailRarity"),
  detailEdition: document.querySelector("#detailEdition"),
  detailName: document.querySelector("#detailName"),
  detailMeta: document.querySelector("#detailMeta"),
  detailStats: document.querySelector("#detailStats"),
  detailOwnership: document.querySelector("#detailOwnership"),
  collectionTotal: document.querySelector("#collectionTotal"),
  collectionSearch: document.querySelector("#collectionSearch"),
  positionFilter: document.querySelector("#positionFilter"),
  rarityFilter: document.querySelector("#rarityFilter"),
  sortFilter: document.querySelector("#sortFilter"),
  catalogueList: document.querySelector("#catalogueList"),
  catalogueCount: document.querySelector("#catalogueCount"),
  catalogueSearch: document.querySelector("#catalogueSearch"),
  catalogueResultNote: document.querySelector("#catalogueResultNote"),
  catalogueMoreButton: document.querySelector("#catalogueMoreButton"),
  cataloguePosition: document.querySelector("#cataloguePosition"),
  catalogueRarity: document.querySelector("#catalogueRarity"),
  catalogueLeague: document.querySelector("#catalogueLeague"),
  catalogueMin: document.querySelector("#catalogueMin"),
  catalogueMax: document.querySelector("#catalogueMax"),
  catalogueSort: document.querySelector("#catalogueSort"),
  collectionMoreButton: document.querySelector("#collectionMoreButton"),
  toast: document.querySelector("#toast")
};

let clubState = {
  credits: 0,
  collectionCount: 0,
  catalogCount: 0,
  dailyPacksRemaining: DAILY_PACK_LIMIT,
  dailyPacksLimit: DAILY_PACK_LIMIT
};
let freePackReadyAt = null;
let freePackTimer = null;
let collectionCards = [];
let marketWatch = false;
let catalogCards = [];
let catalogSources = [];
let catalogueTotal = 0;
let catalogueLoaded = false;
let catalogueError = "";
let catalogueAbort = null;
let catalogueTimer = null;
let collectionVisibleCount = COLLECTION_PAGE_SIZE;
let toastTimer;
let isOpeningPack = false;
let activeView = "pack";
let detailOriginView = "collection";
let authEnabled = false;
let authMode = "login";

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...options.headers },
    credentials: "same-origin",
    ...options
  });
  const payload = await response.json();
  if (!response.ok) throw new Error((payload.error || `Erreur ${response.status}`).replace(/^HUMAN_CHECK_REQUIRED : /, ""));
  return payload;
}

function renderAuthMode() {
  const isSignup = authMode === "signup";
  document.querySelector("#authHeading").textContent = isSignup ? "Un club à ton nom." : "Retrouve ton club.";
  elements.authModeLabel.textContent = isSignup ? "CRÉER UN COMPTE" : "ACCÈS AU CLUB";
  elements.authSubmit.innerHTML = `${isSignup ? "Créer mon compte" : "Se connecter"} <span aria-hidden="true">↗</span>`;
  elements.authSwitchPrompt.textContent = isSignup ? "Tu as déjà un compte ?" : "Nouveau sur Matchlight ?";
  elements.authSwitch.textContent = isSignup ? "Se connecter" : "Créer un compte";
  elements.authPassword.autocomplete = isSignup ? "new-password" : "current-password";
}

function showAuth(feedback = "", isError = false) {
  elements.bootScreen.hidden = true;
  elements.gameApp.hidden = true;
  elements.authView.hidden = false;
  elements.logoutButton.hidden = true;
  elements.settingsButton.hidden = true;
  if (typeof friendsView !== "undefined") friendsView.disable();
  if (typeof rankingView !== "undefined") rankingView.disable();
  if (typeof tradesView !== "undefined") tradesView.disable();
  if (typeof betsView !== "undefined") betsView.disable();
  if (typeof galleryView !== "undefined") galleryView.disable();
  elements.authFeedback.textContent = feedback;
  elements.authFeedback.classList.toggle("is-error", isError);
  renderAuthMode();
}

async function showGame() {
  elements.bootScreen.hidden = true;
  elements.authView.hidden = true;
  elements.gameApp.hidden = false;
  elements.logoutButton.hidden = !authEnabled;
  elements.settingsButton.hidden = !authEnabled;
  if (authEnabled && discordEnabled && !(await discordGate.ensureLinked())) return;
  showInstallHint();
  try {
    await refreshClub();
  } catch (error) {
    setToast(`Impossible de charger le club : ${error.message}`, true);
  }
  await dailyReward.promptIfNeeded();
  if (authEnabled) await giftReward.promptIfNeeded();
  if (authEnabled) profileDialog.promptIfNeeded();
  if (authEnabled && friendsEnabled) friendsView.enable();
  if (authEnabled && rankingEnabled) rankingView.enable();
  if (authEnabled && tradesEnabled) tradesView.enable();
  if (authEnabled && betsEnabled) betsView.enable({ real: realBetsEnabled });
  if (authEnabled && galleryEnabled) { galleryView.enable(); galleryView.refresh(); }
  if (marketWatch && authEnabled) marketView.watchSales();
  if (authEnabled && leagueEnabled) startPresence();
}

// Tells the server we are here (about once a minute, only while the tab is visible) so the league shows who is online.
let presenceTimer = null;
function startPresence() {
  if (presenceTimer) return;
  const ping = () => {
    if (document.hidden) return;
    fetch("/api/presence", { method: "POST", credentials: "same-origin" }).catch(() => {});
  };
  ping();
  presenceTimer = setVisibleInterval(ping, 60_000);
  document.addEventListener("visibilitychange", ping);
}

let teamsEnabled = false;
let friendsEnabled = false;
let rankingEnabled = false;
let tradesEnabled = false;
let betsEnabled = false;
let galleryEnabled = false;
let realBetsEnabled = false;
let discordEnabled = false;
let leagueEnabled = false;
async function startApp() {
  try {
    const config = await requestJson("/api/auth/config");
    authEnabled = Boolean(config.enabled);
    leagueEnabled = Boolean(config.championship);
    if (config.championship) {
      document.querySelector("#leagueNav").hidden = false;
      document.querySelector("#calendarNav").hidden = false;
      document.querySelector("#cupNav").hidden = false;
      document.querySelector(".main-nav").classList.add("has-league", "has-calendar");
    }
    teamsEnabled = Boolean(config.teams);
    friendsEnabled = Boolean(config.friends);
    rankingEnabled = Boolean(config.ranking);
    tradesEnabled = Boolean(config.trades);
    betsEnabled = Boolean(config.bets);
    galleryEnabled = Boolean(config.gallery);
    if (galleryEnabled) document.querySelector("#galleryNav").hidden = false;
    realBetsEnabled = Boolean(config.realBets);
    discordEnabled = Boolean(config.discord);
    if (betsEnabled) document.querySelector("#betsNav").hidden = false;
    if (tradesEnabled) {
      document.querySelector("#tradesNav").hidden = false;
      document.querySelector(".main-nav").classList.add("has-trades");
    }
    if (config.market) {
      document.querySelector("#marketNav").hidden = false;
      marketWatch = true;
      document.querySelector(".main-nav").classList.add("has-market");
      document.querySelector("#challengesNav").hidden = false;
      document.querySelector(".main-nav").classList.add("has-challenges");
    }
    if (!authEnabled) {
      await showGame();
      return;
    }
    // A hiccup on the server must not look like a logout: retry a couple of times before giving up.
    let session;
    for (let attempt = 0; ; attempt += 1) {
      try {
        session = await requestJson("/api/auth/session");
        break;
      } catch (error) {
        if (attempt >= 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
      }
    }
    const params = new URLSearchParams(location.search);
    const authError = params.get("auth_error");
    if (authError) history.replaceState(null, "", location.pathname);
    if (session.authenticated) {
      await showGame();
    } else {
      authMode = "login";
      showAuth(authError || undefined, Boolean(authError));
    }
  } catch (error) {
    elements.bootScreen.querySelector("p").textContent = `Connexion impossible : ${error.message}`;
  }
}

function setToast(message, isError = false) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("is-error", isError);
  elements.toast.hidden = false;
  sfx(isError ? "error" : "success");
  toastTimer = setTimeout(() => { elements.toast.hidden = true; }, 4400);
}

// Free packs come back one every 10 minutes (up to the limit): show the countdown and refresh when one is ready.
function formatWait(readyAt) {
  const seconds = Math.max(0, Math.ceil(((readyAt ?? Date.now()) - Date.now()) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function renderFreePackNote() {
  const note = document.querySelector("#packEconomyNote");
  if (!note) return;
  const base = "1 pack gratuit toutes les 10 minutes, 5 en réserve au maximum ; les packs supplémentaires coûtent 100 crédits minimum.";
  const timer = document.querySelector("#freePackTimer");
  if (timer) {
    timer.classList.toggle("is-full", !freePackReadyAt);
    timer.querySelector("small").textContent = freePackReadyAt ? "Prochain pack gratuit dans" : "Réserve pleine";
    timer.querySelector("strong").textContent = freePackReadyAt ? formatWait(freePackReadyAt) : "5 / 5";
  }
  note.textContent = base;
  if (freePackReadyAt && Date.now() >= freePackReadyAt && !isOpeningPack) {
    freePackReadyAt = null;
    refreshClub({ includeCatalog: false }).catch(() => {});
  }
  document.querySelectorAll('#packShop button[data-source="daily"]').forEach((button) => {
    if (button.disabled && freePackReadyAt) button.title = `Le prochain pack gratuit arrive dans ${formatWait(freePackReadyAt)}.`;
  });
}

function renderState() {
  renderFreePackNote();
  elements.creditCount.textContent = clubState.credits.toLocaleString("fr-FR");
  elements.collectionNavCount.textContent = `${clubState.collectionCount.toLocaleString("fr-FR")} ${clubState.collectionCount > 1 ? "joueurs" : "joueur"}`;
  elements.collectionTotal.textContent = clubState.collectionCount.toLocaleString("fr-FR");
  const dailyPacksLimit = clubState.dailyPacksLimit ?? DAILY_PACK_LIMIT;
  const dailyPacksRemaining = Math.max(0, Math.min(dailyPacksLimit, clubState.dailyPacksRemaining ?? dailyPacksLimit));
  elements.packShop.setAttribute("aria-busy", String(isOpeningPack));
  elements.packShop.querySelectorAll("button[data-pack]").forEach((button) => {
    const pack = findPackType(button.dataset.pack);
    if (button.dataset.source === "daily") {
      button.querySelector(".button-cost").textContent = `${dailyPacksRemaining} / ${dailyPacksLimit}`;
      button.disabled = isOpeningPack || dailyPacksRemaining === 0;
      const wait = formatWait(freePackReadyAt);
      button.setAttribute("aria-label", dailyPacksRemaining === 0
        ? `Aucun pack gratuit disponible, le prochain arrive dans ${wait}.`
        : `Ouvrir un pack gratuit, ${dailyPacksRemaining} disponible${dailyPacksRemaining === 1 ? "" : "s"}.`);
      if (dailyPacksRemaining === 0) button.title = `Le prochain pack gratuit arrive dans ${wait}.`;
      else button.removeAttribute("title");
      return;
    }
    const missing = pack.cost - clubState.credits;
    button.disabled = isOpeningPack || missing > 0;
    if (missing > 0) button.title = `Il te manque ${missing.toLocaleString("fr-FR")} crédits.`;
    else button.removeAttribute("title");
  });
}

if (!freePackTimer) freePackTimer = setVisibleInterval(renderFreePackNote, 1000);

// The shop lists every pack: the free daily one and the 100 CR one are the standard pack, bought two ways.
function renderPackShop() {
  const standard = findPackType("standard");
  const entries = [
    { pack: standard, source: "daily", title: "Pack gratuit", blurb: `${standard.blurb} 1 pack offert toutes les 10 minutes.`, action: "Ouvrir", price: `${DAILY_PACK_LIMIT} / ${DAILY_PACK_LIMIT}` },
    { pack: standard, source: "paid", title: "Pack supplémentaire", blurb: standard.blurb, action: "Acheter", price: `${standard.cost.toLocaleString("fr-FR")} CR` },
    ...PACK_TYPES.filter((pack) => pack.shop).map((pack) => ({
      pack, source: "paid", title: pack.name, blurb: pack.blurb, action: "Acheter", price: `${pack.cost.toLocaleString("fr-FR")} CR`
    }))
  ];
  elements.packShop.innerHTML = entries.map(({ pack, source, title, blurb, action, price }) => `
    <article class="shop-pack" data-pack="${pack.id}" data-source="${source}">
      <div>
        <h3>${title}</h3>
        <p>${blurb}</p>
        ${source === "daily" ? `<div class="free-pack-timer" id="freePackTimer" role="timer" aria-live="off"><small>Prochain pack gratuit</small><strong>—</strong></div>` : ""}
      </div>
      <button class="secondary-button" type="button" data-pack="${pack.id}" data-source="${source}"${source === "paid" ? ` aria-label="Acheter le pack ${title} pour ${pack.cost} crédits"` : ""}>
        <span>${action}</span><span class="button-cost">${price}</span>
      </button>
    </article>
  `).join("");
}

function cardMarkup(card, index = 0, isPackPull = false) {
  const statLabels = card.position === "GK" ? GOALKEEPER_STATS : OUTFIELD_STATS;
  const stats = statLabels.map(({ key, compact }) => `
    <span><strong>${card.stats[key]}</strong><b>${compact}</b></span>
  `).join("");
  const cardClass = isPackPull ? "player-card is-pack-pull" : "player-card";
  const cardStyle = isPackPull ? `--reveal-delay:${index * 250}ms` : `animation-delay:${Math.min(index, 4) * 90}ms`;
  return `
    <article class="${cardClass}" data-rarity="${escapeHtml(card.rarity)}" data-club="${escapeHtml(card.clubId)}" style="${cardStyle};${cardThemeStyle(card.clubId)}">
      <div class="card-head">
        <div class="card-rating">${card.rating}<span class="card-position">${escapeHtml(positionLabel(card.position))}</span></div>
        <span class="card-rarity-mark"><span class="rarity-star" aria-hidden="true"></span>${RARITY_LABELS[card.rarity] || card.rarity}</span>
      </div>
      <div class="portrait" aria-hidden="true">${kitMarkup(card)}</div>
      <div class="player-card-main">
        <div class="card-identification">
          <span class="card-edition">${escapeHtml(card.edition)}</span>
          <h3>${escapeHtml(card.name)}</h3>
          <p>${escapeHtml(card.club)}${card.ownedCount ? ` · ${card.ownedCount} ex.` : ""}</p>
        </div>
        <button class="inspect-card" type="button" data-card-detail="${escapeHtml(card.id)}" data-card-origin="collection" aria-label="Fiche complète de ${escapeHtml(card.name)}">Fiche <span aria-hidden="true">↗</span></button>
      </div>
      <div class="card-stats">${stats}</div>
    </article>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function catalogueParams(offset) {
  const params = new URLSearchParams({ limit: String(CATALOGUE_PAGE_SIZE), offset: String(offset) });
  const values = {
    q: elements.catalogueSearch.value.trim(),
    position: elements.cataloguePosition.value,
    rarity: elements.catalogueRarity.value,
    league: elements.catalogueLeague.value,
    min: elements.catalogueMin.value,
    max: elements.catalogueMax.value,
    sort: elements.catalogueSort.value
  };
  for (const [key, value] of Object.entries(values)) if (value !== "") params.set(key, value);
  return params;
}

function catalogueRowHtml(card) {
  return `
    <div class="catalogue-row" data-rarity="${card.rarity}">
      <strong class="catalogue-rating">${card.rating}</strong>
      <div class="catalogue-name"><strong>${escapeHtml(card.name)}</strong><span>${escapeHtml(card.club)} · ${escapeHtml(card.edition)}</span></div>
      <span>${escapeHtml(positionLabel(card.position))}</span>
      <span>${escapeHtml(card.league)}</span>
      <span class="catalogue-rarity">${RARITY_LABELS[card.rarity] || card.rarity}</span>
      <button class="catalogue-detail-button" type="button" data-card-detail="${escapeHtml(card.id)}" data-card-origin="catalogue" aria-label="Ouvrir la fiche de ${escapeHtml(card.name)}">Fiche <span aria-hidden="true">↗</span></button>
    </div>`;
}

function renderCatalogueStatus(loading = false) {
  const shown = catalogCards.length;
  elements.catalogueCount.textContent = catalogueLoaded ? `${catalogueTotal.toLocaleString("fr-FR")} CARTES` : "—";
  if (catalogueError) elements.catalogueResultNote.textContent = catalogueError;
  else if (loading) elements.catalogueResultNote.textContent = "Recherche…";
  else if (!catalogueLoaded) elements.catalogueResultNote.textContent = "";
  else if (!catalogueTotal) elements.catalogueResultNote.textContent = "Aucune carte ne correspond à cette recherche.";
  else elements.catalogueResultNote.textContent = `${shown.toLocaleString("fr-FR")} carte${shown > 1 ? "s" : ""} affichée${shown > 1 ? "s" : ""} sur ${catalogueTotal.toLocaleString("fr-FR")}.`;
  elements.catalogueMoreButton.hidden = !catalogueLoaded || shown >= catalogueTotal;
  elements.catalogueMoreButton.textContent = `Afficher ${Math.min(CATALOGUE_PAGE_SIZE, Math.max(catalogueTotal - shown, 0))} cartes supplémentaires`;
  elements.catalogueList.classList.toggle("is-loading", loading);
}

// Loads one page from the server. A newer search cancels the one still in flight, so a slow answer can never
// overwrite a fresher one.
async function loadCatalogue({ append = false } = {}) {
  window.clearTimeout(catalogueTimer);
  catalogueAbort?.abort();
  const controller = new AbortController();
  catalogueAbort = controller;
  catalogueError = "";
  renderCatalogueStatus(true);
  try {
    const result = await requestJson(`/api/catalog/search?${catalogueParams(append ? catalogCards.length : 0)}`, { signal: controller.signal });
    const ownedCounts = new Map(collectionCards.map((card) => [card.id, card.ownedCount]));
    const cards = result.cards.map((card) => ({ ...card, ownedCount: ownedCounts.get(card.id) || 0 }));
    if (append) {
      catalogCards = catalogCards.concat(cards);
      elements.catalogueList.insertAdjacentHTML("beforeend", cards.map(catalogueRowHtml).join(""));
    } else {
      catalogCards = cards;
      elements.catalogueList.innerHTML = cards.map(catalogueRowHtml).join("");
    }
    catalogueTotal = result.total;
    catalogSources = result.sources || catalogSources;
    catalogueLoaded = true;
    renderCatalogueStatus(false);
  } catch (error) {
    if (error.name === "AbortError") return;
    catalogueError = error.message || "Impossible de charger le catalogue.";
    renderCatalogueStatus(false);
  }
}

function renderCatalogue() {
  // Shows the cards already loaded the first visit fetches page one.
  if (!catalogueLoaded) return loadCatalogue();
  elements.catalogueList.innerHTML = catalogCards.map(catalogueRowHtml).join("");
  renderCatalogueStatus(false);
}

function scheduleCatalogueSearch() {
  window.clearTimeout(catalogueTimer);
  catalogueTimer = window.setTimeout(() => loadCatalogue(), CATALOGUE_SEARCH_DELAY_MS);
}

function applyCollectionFilters({ keepPage = false } = {}) {
  if (!keepPage) collectionVisibleCount = COLLECTION_PAGE_SIZE;
  const query = elements.collectionSearch.value.trim().toLocaleLowerCase("fr");
  const position = elements.positionFilter.value;
  const rarity = elements.rarityFilter.value;
  const filtered = collectionCards.filter((card) => {
    // The lower-cased text of a card never changes: compute it once, not on every key press.
    card.searchKey ??= [card.name, card.club, card.edition].join("\n").toLocaleLowerCase("fr");
    const matchesText = !query || card.searchKey.includes(query);
    return matchesText && (!position || card.position === position) && (!rarity || card.rarity === rarity);
  });
  const order = elements.sortFilter.value;
  if (order) {
    const direction = order === "rating-asc" ? 1 : -1;
    filtered.sort((left, right) => direction * (left.rating - right.rating));
  }
  const visible = filtered.slice(0, collectionVisibleCount);
  elements.collectionGrid.innerHTML = visible.map((card, index) => cardMarkup(card, index)).join("");
  const remaining = filtered.length - visible.length;
  elements.collectionMoreButton.hidden = remaining <= 0;
  elements.collectionMoreButton.textContent = `Afficher ${Math.min(COLLECTION_PAGE_SIZE, remaining)} cartes de plus (${remaining.toLocaleString("fr-FR")} restantes)`;
  elements.collectionEmpty.hidden = filtered.length !== 0;
  if (collectionCards.length === 0) {
    elements.collectionEmpty.textContent = "Aucune carte ici pour l’instant. Ouvre un pack pour éclairer la collection.";
  } else if (filtered.length === 0) {
    elements.collectionEmpty.textContent = "Aucun joueur ne correspond à ces filtres.";
  }
}

function showPlayerDetail(card) {
  const statLabels = card.position === "GK" ? GOALKEEPER_STATS : OUTFIELD_STATS;
  elements.detailCard.dataset.rarity = card.rarity;
  for (const [name, value] of Object.entries(cardThemeVars(card.clubId))) elements.detailCard.style.setProperty(name, value);
  elements.detailRating.textContent = String(card.rating);
  elements.detailPosition.textContent = positionLabel(card.position);
  elements.detailPortrait.querySelectorAll(".kit, .flag-bg").forEach((node) => node.remove());
  elements.detailPortrait.insertAdjacentHTML("afterbegin", kitMarkup(card));
  elements.detailCardName.textContent = card.name;
  elements.detailRarity.textContent = RARITY_LABELS[card.rarity] || card.rarity;
  elements.detailEdition.textContent = `${card.edition} · ${positionLabel(card.position)}`;
  elements.detailName.textContent = card.name;
  elements.detailMeta.textContent = `${card.club} · ${card.league} · ${card.nationality}`;
  const played = playedPositions(card);
  elements.detailPositions.hidden = played.length < 2;
  elements.detailPositions.innerHTML = played.length < 2 ? "" : `<span class="detail-positions-label">Postes joués</span>${played.map((code, index) => `<span class="detail-position${index === 0 ? " is-main" : ""}" title="${escapeHtml(positionName(code))}${index === 0 ? " (poste principal)" : ""}">${escapeHtml(positionLabel(code))}</span>`).join("")}`;
  elements.detailStats.innerHTML = statLabels.map(({ key, label }) => `
    <div><dt>${label}</dt><dd>${card.stats[key]}</dd></div>
  `).join("");
  const ownedCount = card.ownedCount || 0;
  elements.detailOwnership.textContent = ownedCount
    ? `${ownedCount} exemplaire${ownedCount > 1 ? "s" : ""} dans ta collection`
    : "Disponible au catalogue · pas encore dans ta collection";
  renderSellForm(card, ownedCount);
  renderQuickSell(card, ownedCount);
  detailOriginView = activeView;
  const returnLabel = detailOriginView === "catalogue"
    ? "au catalogue"
    : detailOriginView === "pack" ? "au plateau"
    : detailOriginView === "team" ? "à l’équipe"
    : detailOriginView === "market" ? "au marché" : "à la collection";
  elements.detailBackButton.innerHTML = `<span aria-hidden="true">←</span> Retour ${returnLabel}`;
  showView("detail");
  elements.detailBackButton.focus();
}

async function refreshClub({ includeCatalog = true } = {}) {
  const requests = [requestJson("/api/state"), requestJson("/api/collection")];
  const [state, collection] = await Promise.all(requests);
  clubState = state;
  freePackReadyAt = state.nextFreePackInSeconds == null ? null : Date.now() + state.nextFreePackInSeconds * 1000;
  collectionCards = collection.cards;
  renderState();
  applyCollectionFilters({ keepPage: true });
  if (includeCatalog) {
    // Owned counts on the loaded page may have changed (a pack, a sale): refresh them in place.
    const ownedCounts = new Map(collectionCards.map((card) => [card.id, card.ownedCount]));
    for (const card of catalogCards) card.ownedCount = ownedCounts.get(card.id) || 0;
  }
  if (rankingEnabled) rankingView.refresh();
  if (galleryEnabled) galleryView.refresh();
}

function setCue(index) {
  const cue = elements.cueStops[index];
  if (!cue) return;
  elements.cueStops.forEach((stop, stopIndex) => {
    stop.classList.toggle("is-current", stopIndex === index);
    stop.classList.toggle("is-done", stopIndex < index);
  });
  elements.currentCue.textContent = `${cue.querySelector("span").textContent} · ${cue.querySelector("strong").textContent}`;
  elements.cueProgress.style.transform = `scaleX(${index / 4})`;
  const atmosphere = ["night", "cobalt", "rose", "dawn", "day"][index];
  elements.packScene.dataset.cue = atmosphere;
}

function delay(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

const humanCheck = createHumanCheck({ requestJson });

async function openPack(source, packId = "standard") {
  const pack = findPackType(packId);
  if (isOpeningPack) return;
  // After every 10 packs the server asks for a small human check before the next one.
  if (clubState.humanCheckRequired) {
    if (!(await humanCheck.ask())) return;
    await refreshClub({ includeCatalog: false }).catch(() => {});
  }
  isOpeningPack = true;
  renderState();
  elements.packScene.classList.remove("has-reveal", "is-opening");
  elements.revealedCards.innerHTML = "";
  elements.revealSection.hidden = true;
  setCue(0);
  try {
    // The pack is opened (and paid for) when the player tears it, not when the button is pressed.
    const result = await packRitual.play({
      pack,
      open: async () => {
        const opened = await requestJson("/api/packs/open", {
          method: "POST",
          body: JSON.stringify({ source, pack: pack.id })
        });
        // Cards already in the collection can be sold on the spot while they are revealed.
        const ownedBefore = new Map(collectionCards.map((card) => [card.id, card.ownedCount || 0]));
        opened.cards.forEach((card) => { card.ownedBefore = ownedBefore.get(card.id) || 0; });
        // The rarest card comes last, so the best one is revealed at the end.
        opened.cards.sort((left, right) => (RARITY_ORDER[left.rarity] ?? -1) - (RARITY_ORDER[right.rarity] ?? -1));
        return opened;
      }
    });
    if (!result) return;
    const revealedCards = result.cards;
    const bestRarity = revealedCards[revealedCards.length - 1]?.rarity || "COMMON";
    elements.packScene.dataset.packRarity = bestRarity;
    elements.packIdLabel.textContent = result.packId.slice(0, 8).toUpperCase();
    elements.revealedCards.innerHTML = revealedCards.map((card, index) => cardMarkup(card, index, true)).join("");
    let refreshError;
    try {
      await refreshClub({ includeCatalog: false });
    } catch (error) {
      refreshError = error;
    }
    elements.packScene.classList.add("has-reveal");
    elements.revealSection.hidden = false;
    setCue(4);
    if (refreshError) {
      setToast(`Pack ouvert, mais l’actualisation du club a échoué : ${refreshError.message}`, true);
    } else if (source === "daily") {
      const remaining = clubState.dailyPacksRemaining;
      const remainingLabel = remaining === 0 ? "Plus de pack gratuit pour l’instant" : remaining === 1 ? "1 pack gratuit disponible" : `${remaining} packs gratuits disponibles`;
      setToast(`Pack gratuit ouvert. ${remainingLabel} ; les ${pack.size} cartes sont dans ta collection.`);
    } else {
      setToast(pack.id === "standard"
        ? "Pack supplémentaire ouvert. Les trois cartes sont ajoutées à ta collection."
        : pack.size === 1
          ? `Pack ${pack.name} ouvert. La carte est ajoutée à ta collection.`
          : `Pack ${pack.name} ouvert. Les ${pack.size} cartes sont ajoutées à ta collection.`);
    }
  } catch (error) {
    elements.packScene.classList.remove("has-reveal");
    elements.packScene.dataset.packRarity = "COMMON";
    elements.revealSection.hidden = true;
    elements.revealedCards.innerHTML = "";
    setCue(0);
    setToast(error.message, true);
    try {
      await refreshClub({ includeCatalog: false });
    } catch (refreshError) {
      setToast(`${error.message} L’état du club n’a pas pu être actualisé : ${refreshError.message}`, true);
    }
  } finally {
    isOpeningPack = false;
    renderState();
  }
}

function showView(name) {
  if (name !== "detail") activeView = name;
  const navView = name === "detail" ? detailOriginView : name;
  document.querySelectorAll("[data-view-panel]").forEach((panel) => {
    const active = panel.dataset.viewPanel === name;
    panel.hidden = !active;
    panel.classList.toggle("is-visible", active);
  });
  document.querySelectorAll(".nav-button").forEach((button) => {
    const active = button.dataset.view === navView;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (name === "collection") applyCollectionFilters();
  if (name === "catalogue") renderCatalogue();
  if (name === "team") teamView.show();
  if (name === "league") leagueView.show();
  else leagueView.hide();
  if (name === "cup") cupView.show();
  else cupView.hide();
  if (name === "calendar") calendarView.show();
  else calendarView.hide();
  if (name === "market") marketView.show();
  else marketView.hide();
  if (name === "challenges") challengesView.show();
  if (name === "trades") tradesView.show();
  if (name === "gallery") galleryView.show();
  else galleryView.hide();
  if (name === "bets") betsView.show();
  else betsView.hide();
  if (name === "pack") setCue(0);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll(".nav-button").forEach((button) => {
  button.addEventListener("click", () => {
    showView(button.dataset.view);
    setMenuOpen(false);
  });
});

// On phones the tabs live in a drop-down menu opened from the button next to the site name.
const menuToggle = document.querySelector("#menuToggle");
function setMenuOpen(open) {
  document.body.classList.toggle("menu-open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
}
menuToggle.addEventListener("click", () => setMenuOpen(!document.body.classList.contains("menu-open")));
document.addEventListener("click", (event) => {
  if (document.body.classList.contains("menu-open") && !event.target.closest("#mainRail, #menuToggle")) setMenuOpen(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("menu-open")) {
    setMenuOpen(false);
    menuToggle.focus();
  }
});
window.matchMedia("(min-width: 861px)").addEventListener("change", (event) => {
  if (event.matches) setMenuOpen(false);
});
elements.authSwitch.addEventListener("click", () => {
  authMode = authMode === "login" ? "signup" : "login";
  elements.authFeedback.textContent = "";
  elements.authFeedback.classList.remove("is-error");
  renderAuthMode();
});
elements.authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.authSubmit.disabled = true;
  elements.authFeedback.textContent = "";
  elements.authFeedback.classList.remove("is-error");
  try {
    const result = await requestJson(`/api/auth/${authMode}`, {
      method: "POST",
      body: JSON.stringify({
        email: elements.authEmail.value,
        password: elements.authPassword.value
      })
    });
    if (result.confirmationRequired) {
      authMode = "login";
      elements.authPassword.value = "";
      renderAuthMode();
      elements.authFeedback.textContent = "Compte créé. Confirme ton adresse courriel depuis le message reçu, puis connecte-toi.";
      return;
    }
    await showGame();
  } catch (error) {
    elements.authFeedback.textContent = error.message;
    elements.authFeedback.classList.add("is-error");
  } finally {
    elements.authSubmit.disabled = false;
  }
});
elements.logoutButton.addEventListener("click", async () => {
  try {
    await requestJson("/api/auth/logout", { method: "POST", body: "{}" });
    teamView.reset();
    authMode = "login";
    showAuth("Tu es déconnecté.");
  } catch (error) {
    authMode = "login";
    showAuth(`Déconnexion locale effectuée. ${error.message}`, true);
  }
});
document.querySelector(".wordmark").addEventListener("click", (event) => {
  event.preventDefault();
  showView("pack");
});
elements.packShop.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-pack]");
  if (button && !button.disabled) openPack(button.dataset.source, button.dataset.pack);
});
renderPackShop();
document.querySelector("#revealCollectionButton").addEventListener("click", () => showView("collection"));
let collectionSearchTimer = 0;
elements.collectionSearch.addEventListener("input", () => {
  clearTimeout(collectionSearchTimer);
  collectionSearchTimer = setTimeout(applyCollectionFilters, 120);
});
fillPositionSelect(elements.positionFilter);
fillPositionSelect(elements.cataloguePosition);
elements.positionFilter.addEventListener("change", applyCollectionFilters);
elements.rarityFilter.addEventListener("change", applyCollectionFilters);
elements.sortFilter.addEventListener("change", applyCollectionFilters);
elements.catalogueSearch.addEventListener("input", scheduleCatalogueSearch);
for (const control of [elements.cataloguePosition, elements.catalogueRarity, elements.catalogueLeague, elements.catalogueSort]) {
  control.addEventListener("change", () => loadCatalogue());
}
for (const control of [elements.catalogueMin, elements.catalogueMax]) control.addEventListener("input", scheduleCatalogueSearch);
elements.collectionMoreButton.addEventListener("click", () => {
  collectionVisibleCount += COLLECTION_PAGE_SIZE;
  applyCollectionFilters({ keepPage: true });
});
// The next page loads by itself when the button comes into view.
new IntersectionObserver((entries) => {
  if (entries.some((entry) => entry.isIntersecting) && !elements.collectionMoreButton.hidden) elements.collectionMoreButton.click();
}, { rootMargin: "600px 0px" }).observe(elements.collectionMoreButton);
elements.catalogueMoreButton.addEventListener("click", () => loadCatalogue({ append: true }));
// The next page loads by itself when the button comes into view.
new IntersectionObserver((entries) => {
  if (entries.some((entry) => entry.isIntersecting) && !elements.catalogueMoreButton.hidden && !elements.catalogueList.classList.contains("is-loading")) {
    elements.catalogueMoreButton.click();
  }
}, { rootMargin: "600px 0px" }).observe(elements.catalogueMoreButton);
elements.detailBackButton.addEventListener("click", () => showView(detailOriginView));
document.body.addEventListener("click", (event) => {
  let button = event.target.closest("[data-card-detail]");
  if (!button) {
    // Clicking the card itself (collection, catalogue) opens its sheet, like the "Fiche" button.
    const card = event.target.closest("#collectionGrid .player-card, #catalogueList .catalogue-row");
    if (!card || event.target.closest("button, a, input, select")) return;
    button = card.querySelector("[data-card-detail]");
    if (!button) return;
  }
  const sourceCards = button.dataset.cardOrigin === "catalogue" ? catalogCards : collectionCards;
  const card = sourceCards.find((entry) => entry.id === button.dataset.cardDetail)
    || catalogCards.find((entry) => entry.id === button.dataset.cardDetail);
  if (!card) {
    setToast("Fiche introuvable. Recharge le catalogue pour réessayer.", true);
    return;
  }
  showPlayerDetail(card);
});
const teamView = createTeamView({
  requestJson,
  setToast,
  getCards: () => collectionCards,
  escapeHtml,
  isTeamsEnabled: () => teamsEnabled,
  onOpenCard: (cardId) => {
    const card = collectionCards.find((entry) => entry.id === cardId);
    if (card) showPlayerDetail(card);
    else setToast("Fiche introuvable. Recharge ta collection pour réessayer.", true);
  }
});

const packRitual = createPackRitual({
  renderCard: (card) => cardMarkup(card, 0, false),
  rarityLabel: (card) => RARITY_LABELS[card.rarity] || card.rarity,
  appRoot: elements.gameApp,
  salePrice: (card) => (card.ownedBefore > 0 ? quickSellPrice(card.rarity, card.rating) : 0),
  onSell: async (card) => {
    try {
      const result = await requestJson("/api/cards/quick-sell", { method: "POST", body: JSON.stringify({ cardId: card.id, count: 1 }) });
      clubState.credits = result.credits;
      elements.creditCount.textContent = result.credits.toLocaleString("fr-FR");
      setToast(`Doublon vendu : +${result.earned.toLocaleString("fr-FR")} crédits.`);
    } catch (error) {
      setToast(error.message, true);
      throw error;
    }
  },
  // The Discord "gros tirage" message goes out when the card is turned over, not when the pack is torn.
  onReveal: (card, result) => {
    if (!result?.packId || !card?.id || card.rating < 86) return;
    requestJson("/api/packs/announce", { method: "POST", body: JSON.stringify({ packId: result.packId, cardId: card.id }) }).catch(() => {});
  }
});

const dailyReward = createDailyReward({
  requestJson,
  setToast,
  onClaim: (result) => {
    clubState.credits = result.credits;
    elements.creditCount.textContent = result.credits.toLocaleString("fr-FR");
  }
});
const giftReward = createGift({
  requestJson,
  setToast,
  onOpen: async (result, gift) => {
    await refreshClub({ includeCatalog: false }).catch(() => {});
    if (isOpeningPack) return;
    isOpeningPack = true;
    renderState();
    try {
      const pack = { ...findPackType("ultimate"), name: gift.name, size: result.cards.length };
      const played = await packRitual.play({ pack, open: async () => result });
      if (played) setToast(`${gift.name} : ${result.cards[0].name} rejoint ta collection.`);
    } finally {
      isOpeningPack = false;
      renderState();
    }
  }
});
const profileDialog = createProfileDialog({
  requestJson,
  setToast,
  escapeHtml,
  onChange: () => { if (!document.querySelector("#leagueView").hidden) leagueView.show(); }
});
createSettings({
  requestJson,
  setToast,
  onDeleted: async () => {
    try { await requestJson("/api/auth/logout", { method: "POST", body: "{}" }); } catch { /* the account is gone, the cookies are cleared anyway */ }
    teamView.reset();
    authMode = "login";
    showAuth("Ton compte a été supprimé.");
  }
});
initLanguage();
const friendsView = createFriendsView({ requestJson, setToast, escapeHtml });
const rankingView = createRankingView({ requestJson, escapeHtml });
const leagueView = createLeagueView({
  profile: profileDialog,
  requestJson,
  setToast,
  escapeHtml,
  openTeam: () => showView("team")
});

const calendarView = createCalendarView({ requestJson, escapeHtml, openMatch: (id) => leagueView.openMatch(id),
  watchMatch: async (id) => {
    showView("league");
    try { await leagueView.watchMatch(id); } catch (error) { setToast(error.message, true); }
  }
});

const cupView = createCupView({ requestJson, setToast, escapeHtml,
  watchMatch: async (id) => {
    showView("league");
    try { await leagueView.watchMatch(id, "cup"); } catch (error) { setToast(error.message, true); }
  }
});

const marketView = createMarketView({
  requestJson,
  setToast,
  escapeHtml,
  getCredits: () => clubState.credits,
  onTrade: () => refreshClub({ includeCatalog: false }),
  onOpenCard: (card) => showPlayerDetail(card)
});

const discordGate = createDiscordGate({ requestJson });

const tradesView = createTradesView({
  requestJson,
  setToast,
  escapeHtml,
  getCollection: () => collectionCards,
  onTraded: () => refreshClub({ includeCatalog: false })
});

const betsView = createBetsView({
  requestJson,
  setToast,
  escapeHtml,
  getCredits: () => clubState.credits,
  onBet: (credits) => {
    clubState.credits = credits;
    elements.creditCount.textContent = credits.toLocaleString("fr-FR");
  }
});

const galleryView = createGalleryView({
  requestJson,
  setToast,
  escapeHtml,
  renderCard: (card) => cardMarkup(card, 0).replace(/<button class="inspect-card".*?<\/button>/s, ""),
  onReward: async (result) => {
    const reward = result.cards;
    const pack = { ...findPackType("ultimate"), name: "Récompense de Galerie", size: reward.length };
    await packRitual.play({ pack, open: async () => result });
    await refreshClub({ includeCatalog: false }).catch(() => {});
    setToast(`${reward[0].name} rejoint ta collection.`);
  },
  onCredits: (credits) => {
    clubState.credits = credits;
    elements.creditCount.textContent = credits.toLocaleString("fr-FR");
  },
  onTokens: (tokens, pending) => {
    document.querySelector("#tokenWallet").hidden = false;
    document.querySelector("#tokenCount").textContent = tokens.toLocaleString("fr-FR");
    const badge = document.querySelector("#galleryBadge");
    badge.hidden = !pending;
    badge.textContent = pending ? String(pending) : "";
    badge.title = pending ? `${pending} jeton${pending > 1 ? "s" : ""} à récupérer` : "";
  }
});

const challengesView = createChallengesView({
  requestJson,
  setToast,
  escapeHtml,
  getCollection: () => collectionCards,
  onSubmitted: async (result, challenge) => {
    const reward = result.cards;
    await refreshClub({ includeCatalog: false }).catch(() => {});
    // The reward pack is already opened on the server; the ritual just reveals it, without leaving the Défis tab.
    await playChallengeReward(result, challenge, reward);
  }
});

async function playChallengeReward(result, challenge, reward) {
  if (isOpeningPack) return;
  isOpeningPack = true;
  renderState();
  const shown = document.querySelector("#challengeResult");
  shown.hidden = true;
  shown.innerHTML = "";
  try {
    const pack = { ...findPackType("ultimate"), name: "Récompense de défi", size: reward.length };
    const played = await packRitual.play({ pack, open: async () => ({ ...result, cards: reward }) });
    if (!played) return;
    shown.innerHTML = `<h2>${escapeHtml(challenge.name)} réussi !</h2><div class="card-stage">${reward.map((card, i) => cardMarkup(card, i, true)).join("")}</div>`;
    shown.hidden = false;
    setToast(reward.length > 1 ? `${challenge.name} réussi ${reward.length} fois : ${reward.length} joueurs rejoignent ta collection.` : `${challenge.name} réussi : ${reward[0].name} rejoint ta collection.`);
  } finally {
    isOpeningPack = false;
    renderState();
  }
}

// Quick sale: the game buys the card back at once. Each button asks twice (second click confirms).
let quickSellCard = null;
let quickSellArmed = null;
function renderQuickSell(card, ownedCount) {
  const box = document.querySelector("#detailQuickSell");
  const price = quickSellPrice(card.rarity, card.rating);
  quickSellCard = card;
  quickSellArmed = null;
  box.hidden = !(price > 0 && ownedCount > 0);
  if (box.hidden) return;
  const fmt = (n) => n.toLocaleString("fr-FR");
  const one = document.querySelector("#detailQuickSellOne");
  const dupes = document.querySelector("#detailQuickSellDupes");
  one.textContent = `Vendre 1 exemplaire · +${fmt(price)} crédits`;
  one.dataset.count = "1";
  dupes.hidden = ownedCount < 2;
  dupes.textContent = `Vendre les ${ownedCount - 1} doublons · +${fmt(price * (ownedCount - 1))} crédits`;
  dupes.dataset.count = String(ownedCount - 1);
  document.querySelector("#detailQuickSellNote").textContent = ownedCount > 1
    ? `Le jeu te rachète chaque exemplaire ${fmt(price)} crédits. Tu en gardes toujours un avec les doublons.`
    : `Le jeu te rachète cette carte ${fmt(price)} crédits. C’est ton dernier exemplaire.`;
}

for (const id of ["#detailQuickSellOne", "#detailQuickSellDupes"]) {
  const button = document.querySelector(id);
  const label = () => button.textContent;
  button.addEventListener("click", async () => {
    const card = quickSellCard;
    if (!card) return;
    if (quickSellArmed !== button) {
      if (quickSellArmed) renderQuickSell(card, card.ownedCount || 0);
      quickSellArmed = button;
      button.dataset.label = label();
      button.textContent = "Confirmer la vente ?";
      return;
    }
    button.disabled = true;
    try {
      const result = await requestJson("/api/cards/quick-sell", { method: "POST", body: JSON.stringify({ cardId: card.id, count: Number(button.dataset.count) }) });
      clubState.credits = result.credits;
      elements.creditCount.textContent = result.credits.toLocaleString("fr-FR");
      card.ownedCount = result.copiesLeft;
      setToast(`${result.sold} carte${result.sold > 1 ? "s" : ""} vendue${result.sold > 1 ? "s" : ""} : +${result.earned.toLocaleString("fr-FR")} crédits.`);
      elements.detailOwnership.textContent = result.copiesLeft
        ? `${result.copiesLeft} exemplaire${result.copiesLeft > 1 ? "s" : ""} dans ta collection`
        : "Disponible au catalogue · pas encore dans ta collection";
      renderSellForm(card, result.copiesLeft);
      renderQuickSell(card, result.copiesLeft);
      await refreshClub({ includeCatalog: true }).catch(() => {});
    } catch (error) {
      setToast(error.message, true);
      renderQuickSell(card, card.ownedCount || 0);
    } finally {
      button.disabled = false;
    }
  });
}

function renderSellForm(card, ownedCount) {
  const form = document.querySelector("#detailSell");
  const marketOn = !document.querySelector("#marketNav").hidden;
  form.hidden = !(marketOn && ownedCount > 0);
  if (form.hidden) return;
  form.dataset.cardId = card.id;
  document.querySelector("#detailSellPrice").value = "";
  document.querySelector("#detailSellNote").textContent = ownedCount > 1
    ? `Tu as ${ownedCount} exemplaires : il t’en restera ${ownedCount - 1} après la vente.`
    : "C’est ton dernier exemplaire : il quittera ta collection jusqu’à la vente (ou jusqu’à ce que tu retires l’annonce).";
}

document.querySelector("#detailSell").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const price = Number(document.querySelector("#detailSellPrice").value);
  if (!Number.isInteger(price) || price < 1) {
    setToast("Entre un prix entier d’au moins 1 crédit.", true);
    return;
  }
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await marketView.list(form.dataset.cardId, price);
    setToast(`Carte mise en vente pour ${price.toLocaleString("fr-FR")} crédits.`);
    showView("market");
  } catch (error) {
    setToast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

startApp();
