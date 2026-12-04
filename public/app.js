import { createTeamView } from "/team.js";
import { createLeagueView } from "/league.js";
import { createMarketView } from "/market.js";
import { createPackRitual } from "/ritual.js";
import { PACK_TYPES, findPackType } from "/pack-types.js";
import { createProfileDialog } from "/profile.js";
import { createDailyReward } from "/daily.js";

const PACK_COST = findPackType("standard").cost;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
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
const RARITY_LABELS = { COMMON: "FONDATION", RARE: "RARE", ELITE: "PROJECTEUR", ICONIC: "ICONIQUE" };
const RARITY_ORDER = { COMMON: 0, RARE: 1, ELITE: 2, ICONIC: 3 };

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
  creditCount: document.querySelector("#creditCount"),
  collectionCount: document.querySelector("#collectionCount"),
  collectionNavCount: document.querySelector("#collectionNavCount"),
  packShop: document.querySelector("#packShop"),
  packScene: document.querySelector(".stage-scene"),
  packObject: document.querySelector("#packObject"),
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
  detailPortrait: document.querySelector("#detailPortrait"),
  detailCardName: document.querySelector("#detailCardName"),
  detailRarity: document.querySelector("#detailRarity"),
  detailEdition: document.querySelector("#detailEdition"),
  detailName: document.querySelector("#detailName"),
  detailMeta: document.querySelector("#detailMeta"),
  detailStats: document.querySelector("#detailStats"),
  detailOwnership: document.querySelector("#detailOwnership"),
  detailPhotoAdmin: document.querySelector("#detailPhotoAdmin"),
  detailPhotoFile: document.querySelector("#detailPhotoFile"),
  detailPhotoLabel: document.querySelector("#detailPhotoLabel"),
  detailPhotoRemove: document.querySelector("#detailPhotoRemove"),
  detailPhotoFeedback: document.querySelector("#detailPhotoFeedback"),
  detailPhotoState: document.querySelector("#detailPhotoState"),
  detailPhotoEdition: document.querySelector("#detailPhotoEdition"),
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
  catalogFile: document.querySelector("#catalogFile"),
  importConsole: document.querySelector(".import-console"),
  importFeedback: document.querySelector("#importFeedback"),
  exportCatalogButton: document.querySelector("#exportCatalogButton"),
  downloadTemplateButton: document.querySelector("#downloadTemplateButton"),
  toast: document.querySelector("#toast")
};

let clubState = {
  credits: 0,
  collectionCount: 0,
  catalogCount: 0,
  dailyPacksRemaining: DAILY_PACK_LIMIT,
  dailyPacksLimit: DAILY_PACK_LIMIT
};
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
let openedDetail = null;

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...options.headers },
    credentials: "same-origin",
    ...options
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Erreur ${response.status}`);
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
  elements.authFeedback.textContent = feedback;
  elements.authFeedback.classList.toggle("is-error", isError);
  renderAuthMode();
}

async function showGame() {
  elements.bootScreen.hidden = true;
  elements.authView.hidden = true;
  elements.gameApp.hidden = false;
  elements.logoutButton.hidden = !authEnabled;
  try {
    await refreshClub();
  } catch (error) {
    setToast(`Impossible de charger le club : ${error.message}`, true);
  }
  await dailyReward.promptIfNeeded();
  if (authEnabled) profileDialog.promptIfNeeded();
  if (marketWatch && authEnabled) marketView.watchSales();
}

async function startApp() {
  try {
    const config = await requestJson("/api/auth/config");
    authEnabled = Boolean(config.enabled);
    if (config.championship) {
      document.querySelector("#leagueNav").hidden = false;
      document.querySelector(".main-nav").classList.add("has-league");
    }
    if (config.market) {
      document.querySelector("#marketNav").hidden = false;
      marketWatch = true;
      document.querySelector(".main-nav").classList.add("has-market");
    }
    if (!authEnabled) {
      await showGame();
      return;
    }
    const session = await requestJson("/api/auth/session");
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
  toastTimer = setTimeout(() => { elements.toast.hidden = true; }, 4400);
}

function renderState() {
  elements.importConsole.hidden = clubState.canImportCatalog === false;
  elements.creditCount.textContent = clubState.credits.toLocaleString("fr-FR");
  elements.collectionCount.textContent = String(clubState.collectionCount).padStart(2, "0");
  elements.collectionNavCount.textContent = String(clubState.collectionCount).padStart(2, "0");
  elements.collectionTotal.textContent = clubState.collectionCount.toLocaleString("fr-FR");
  const dailyPacksLimit = clubState.dailyPacksLimit ?? DAILY_PACK_LIMIT;
  const dailyPacksRemaining = Math.max(0, Math.min(dailyPacksLimit, clubState.dailyPacksRemaining ?? dailyPacksLimit));
  elements.packShop.setAttribute("aria-busy", String(isOpeningPack));
  elements.packShop.querySelectorAll("button[data-pack]").forEach((button) => {
    const pack = findPackType(button.dataset.pack);
    if (button.dataset.source === "daily") {
      button.querySelector(".button-cost").textContent = `${dailyPacksRemaining} RESTANT${dailyPacksRemaining === 1 ? "" : "S"}`;
      button.disabled = isOpeningPack || dailyPacksRemaining === 0;
      button.setAttribute("aria-label", dailyPacksRemaining === 0
        ? `Les ${dailyPacksLimit} packs gratuits du jour ont été utilisés.`
        : `Ouvrir un pack gratuit, ${dailyPacksRemaining} restant${dailyPacksRemaining === 1 ? "" : "s"} aujourd’hui.`);
      if (dailyPacksRemaining === 0) button.title = "Les packs gratuits seront de nouveau disponibles demain.";
      else button.removeAttribute("title");
      return;
    }
    const missing = pack.cost - clubState.credits;
    button.disabled = isOpeningPack || missing > 0;
    if (missing > 0) button.title = `Il te manque ${missing.toLocaleString("fr-FR")} crédits.`;
    else button.removeAttribute("title");
  });
}

// The shop lists every pack: the free daily one and the 350 CR one are the standard pack, bought two ways.
function renderPackShop() {
  const standard = findPackType("standard");
  const entries = [
    { pack: standard, source: "daily", title: "Pack gratuit", blurb: `${standard.blurb} ${DAILY_PACK_LIMIT} packs offerts par jour.`, action: "Ouvrir", price: `${DAILY_PACK_LIMIT} RESTANTS` },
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
  const initials = card.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const photo = safeImageUrl(card.imageUrl);
  const cardClass = `${isPackPull ? "player-card is-pack-pull" : "player-card"}${photo ? " has-photo" : ""}`;
  const cardStyle = isPackPull ? `--reveal-delay:${index * 250}ms` : `animation-delay:${Math.min(index, 4) * 90}ms`;
  return `
    <article class="${cardClass}" data-rarity="${escapeHtml(card.rarity)}" style="${cardStyle}">
      <div class="card-head">
        <div class="card-rating">${card.rating}<span class="card-position">${escapeHtml(card.position)}</span></div>
        <span class="card-rarity-mark"><span class="rarity-star" aria-hidden="true"></span>${RARITY_LABELS[card.rarity] || card.rarity}</span>
      </div>
      <div class="portrait${photo ? " has-photo" : ""}" aria-hidden="true">${photo
        ? `<img class="portrait-photo" src="${escapeHtml(photo)}" alt="" loading="lazy" decoding="async">`
        : `<span>${initials}</span>`}</div>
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

function safeImageUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value) ? value : "";
}

function setPhotoFeedback(message, isError = false) {
  elements.detailPhotoFeedback.textContent = message;
  elements.detailPhotoFeedback.classList.toggle("is-error", isError);
}

function renderDetailPhoto() {
  const photo = openedDetail ? safeImageUrl(openedDetail.imageUrl) : "";
  const image = elements.detailPortrait.querySelector("img");
  elements.detailPortrait.classList.toggle("has-photo", Boolean(photo));
  if (photo) {
    image.src = photo;
    image.hidden = false;
  } else {
    image.removeAttribute("src");
    image.hidden = true;
  }
  elements.detailPhotoAdmin.hidden = clubState.canManageImages !== true;
  const card = openedDetail;
  const own = Boolean(card?.cardImageUrl);
  const shared = Boolean(card?.playerImageUrl);
  const atScope = selectedPhotoScope() === "cards" ? own : shared;
  elements.detailPhotoEdition.textContent = card ? `(${card.edition})` : "";
  elements.detailPhotoState.textContent = own
    ? `Cette saison a sa propre photo.${shared ? " La photo commune aux autres saisons est conservée." : ""}`
    : shared
      ? "Cette saison utilise la photo commune à toutes les saisons."
      : "Ce joueur n’a pas encore de photo.";
  elements.detailPhotoLabel.textContent = atScope ? "Remplacer la photo" : "Ajouter une photo";
  elements.detailPhotoRemove.hidden = !atScope;
}

// "cards" is one season (one card); "players" is the default for every season.
function selectedPhotoScope() {
  return document.querySelector('input[name="photoScope"]:checked')?.value === "players" ? "players" : "cards";
}

// A card's own photo wins over the player's shared one.
function applyImage(scope, id, imageUrl) {
  const key = scope === "cards" ? "cardImageUrl" : "playerImageUrl";
  const cards = [...collectionCards, ...catalogCards];
  if (openedDetail) cards.push(openedDetail);
  for (const card of cards) {
    if ((scope === "cards" ? card.id : card.playerId) !== id) continue;
    if (imageUrl) card[key] = imageUrl;
    else delete card[key];
    const shown = card.cardImageUrl ?? card.playerImageUrl;
    if (shown) card.imageUrl = shown;
    else delete card.imageUrl;
  }
  renderDetailPhoto();
  applyCollectionFilters({ keepPage: true });
  renderCatalogue();
}

async function changePhoto(file, { remove = false } = {}) {
  const card = openedDetail;
  setPhotoFeedback("");
  if (!card) return;
  const scope = selectedPhotoScope();
  const id = scope === "cards" ? card.id : card.playerId;
  if (!remove) {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      setPhotoFeedback("Choisis un fichier JPEG, PNG ou WebP.", true);
      elements.detailPhotoFile.value = "";
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      setPhotoFeedback("Image trop volumineuse (limite : 2 Mo).", true);
      elements.detailPhotoFile.value = "";
      return;
    }
  }
  elements.detailPhotoAdmin.setAttribute("aria-busy", "true");
  elements.detailPhotoFile.disabled = true;
  elements.detailPhotoRemove.disabled = true;
  try {
    const response = await fetch(`/api/${scope}/${encodeURIComponent(id)}/image`, remove
      ? { method: "DELETE", credentials: "same-origin" }
      : { method: "PUT", headers: { "Content-Type": file.type }, credentials: "same-origin", body: file });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Erreur ${response.status}`);
    applyImage(scope, id, payload.imageUrl);
    setPhotoFeedback(`${remove ? "Photo retirée" : "Photo enregistrée"} ${scope === "cards" ? "pour cette saison" : "pour toutes les saisons"}.`);
  } catch (error) {
    setPhotoFeedback(error.message, true);
  } finally {
    elements.detailPhotoFile.value = "";
    elements.detailPhotoFile.disabled = false;
    elements.detailPhotoRemove.disabled = false;
    elements.detailPhotoAdmin.removeAttribute("aria-busy");
  }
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
      <span>${escapeHtml(card.position)}</span>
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
  // Shows the cards already loaded (a photo change redraws the list); the first visit fetches page one.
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
    const matchesText = !query || [card.name, card.club, card.edition].some((value) => value.toLocaleLowerCase("fr").includes(query));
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
  const initials = card.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const statLabels = card.position === "GK" ? GOALKEEPER_STATS : OUTFIELD_STATS;
  elements.detailCard.dataset.rarity = card.rarity;
  elements.detailRating.textContent = String(card.rating);
  elements.detailPosition.textContent = card.position;
  elements.detailPortrait.querySelector("span").textContent = initials;
  openedDetail = card;
  setPhotoFeedback("");
  document.querySelector('input[name="photoScope"][value="cards"]').checked = true;
  renderDetailPhoto();
  elements.detailCardName.textContent = card.name;
  elements.detailRarity.textContent = RARITY_LABELS[card.rarity] || card.rarity;
  elements.detailEdition.textContent = `${card.edition} · ${card.position}`;
  elements.detailName.textContent = card.name;
  elements.detailMeta.textContent = `${card.club} · ${card.league} · ${card.nationality}`;
  elements.detailStats.innerHTML = statLabels.map(({ key, label }) => `
    <div><dt>${label}</dt><dd>${card.stats[key]}</dd></div>
  `).join("");
  const ownedCount = card.ownedCount || 0;
  elements.detailOwnership.textContent = ownedCount
    ? `${ownedCount} exemplaire${ownedCount > 1 ? "s" : ""} dans ta collection`
    : "Disponible au catalogue · pas encore dans ta collection";
  renderSellForm(card, ownedCount);
  detailOriginView = activeView;
  const returnLabel = detailOriginView === "catalogue"
    ? "au catalogue"
    : detailOriginView === "pack" ? "au plateau" : "à la collection";
  elements.detailBackButton.innerHTML = `<span aria-hidden="true">←</span> Retour ${returnLabel}`;
  showView("detail");
  elements.detailBackButton.focus();
}

async function refreshClub({ includeCatalog = true } = {}) {
  const requests = [requestJson("/api/state"), requestJson("/api/collection")];
  const [state, collection] = await Promise.all(requests);
  clubState = state;
  collectionCards = collection.cards;
  renderState();
  applyCollectionFilters({ keepPage: true });
  if (includeCatalog) {
    // Owned counts on the loaded page may have changed (a pack, a sale): refresh them in place.
    const ownedCounts = new Map(collectionCards.map((card) => [card.id, card.ownedCount]));
    for (const card of catalogCards) card.ownedCount = ownedCounts.get(card.id) || 0;
  }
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

async function openPack(source, packId = "standard") {
  const pack = findPackType(packId);
  if (isOpeningPack) return;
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
        // The rarest card comes last, so the best one is revealed at the end.
        opened.cards.sort((left, right) => (RARITY_ORDER[left.rarity] ?? -1) - (RARITY_ORDER[right.rarity] ?? -1));
        return opened;
      }
    });
    if (!result) return;
    const revealedCards = result.cards;
    const bestRarity = revealedCards[revealedCards.length - 1]?.rarity || "COMMON";
    elements.packScene.dataset.packRarity = bestRarity;
    elements.packObject.setAttribute("aria-label", `Pack ouvert, meilleure rareté : ${RARITY_LABELS[bestRarity] || bestRarity}`);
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
    elements.revealSection.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start"
    });
    if (refreshError) {
      setToast(`Pack ouvert, mais l’actualisation du club a échoué : ${refreshError.message}`, true);
    } else if (source === "daily") {
      const remaining = clubState.dailyPacksRemaining;
      const remainingLabel = remaining === 1 ? "1 pack gratuit reste" : `${remaining} packs gratuits restent`;
      setToast(`Pack gratuit ouvert. ${remainingLabel} aujourd’hui ; les ${pack.size} cartes sont dans ta collection.`);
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
    elements.packObject.setAttribute("aria-label", "Pack de cartes encore fermé");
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
  if (name === "market") marketView.show();
  else marketView.hide();
  if (name === "pack") setCue(0);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function downloadJson(filename, payload) {
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function importCatalog(file) {
  elements.importFeedback.classList.remove("is-error");
  elements.importFeedback.textContent = "";
  if (!file) return;
  if (file.size > 16_000_000) {
    elements.importFeedback.textContent = "Fichier trop volumineux (limite : 16 Mo).";
    elements.importFeedback.classList.add("is-error");
    return;
  }
  try {
    const parsed = JSON.parse(await file.text());
    const result = await requestJson("/api/catalog/import", {
      method: "POST",
      body: JSON.stringify(parsed)
    });
    elements.importFeedback.textContent = `${result.imported} carte${result.imported > 1 ? "s" : ""} importée${result.imported > 1 ? "s" : ""}.`;
    await refreshClub();
    setToast("Le catalogue SQLite a été mis à jour.");
  } catch (error) {
    elements.importFeedback.textContent = error.message;
    elements.importFeedback.classList.add("is-error");
  } finally {
    elements.catalogFile.value = "";
  }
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
elements.collectionSearch.addEventListener("input", applyCollectionFilters);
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
  const button = event.target.closest("[data-card-detail]");
  if (!button) return;
  const sourceCards = button.dataset.cardOrigin === "catalogue" ? catalogCards : collectionCards;
  const card = sourceCards.find((entry) => entry.id === button.dataset.cardDetail)
    || catalogCards.find((entry) => entry.id === button.dataset.cardDetail);
  if (!card) {
    setToast("Fiche introuvable. Recharge le catalogue pour réessayer.", true);
    return;
  }
  showPlayerDetail(card);
});
elements.catalogFile.addEventListener("change", (event) => importCatalog(event.target.files[0]));
elements.detailPhotoFile.addEventListener("change", (event) => changePhoto(event.target.files[0]));
elements.detailPhotoRemove.addEventListener("click", () => changePhoto(null, { remove: true }));
document.querySelectorAll('input[name="photoScope"]').forEach((radio) => radio.addEventListener("change", () => {
  setPhotoFeedback("");
  renderDetailPhoto();
}));
// Exports every card matching the current search and filters, fetched page by page.
async function exportCatalogue() {
  const button = elements.exportCatalogButton;
  button.disabled = true;
  try {
    const pageSize = 100;
    const first = await requestJson(`/api/catalog/search?${(() => { const p = catalogueParams(0); p.set("limit", String(pageSize)); return p; })()}`);
    const cards = [...first.cards];
    for (let offset = pageSize; offset < first.total; offset += pageSize * 4) {
      const batch = await Promise.all([0, 1, 2, 3].filter((i) => offset + i * pageSize < first.total).map((i) => {
        const params = catalogueParams(offset + i * pageSize);
        params.set("limit", String(pageSize));
        return requestJson(`/api/catalog/search?${params}`);
      }));
      for (const page of batch) cards.push(...page.cards);
      button.textContent = `Export ${cards.length.toLocaleString("fr-FR")} / ${first.total.toLocaleString("fr-FR")}…`;
    }
    downloadJson("matchlight-catalogue.json", { sources: first.sources || catalogSources, cards });
  } catch (error) {
    setToast(error.message || "Export impossible.", true);
  } finally {
    button.disabled = false;
    button.innerHTML = 'Exporter ces résultats <span aria-hidden="true">↓</span>';
  }
}
elements.exportCatalogButton.addEventListener("click", exportCatalogue);
elements.downloadTemplateButton.addEventListener("click", async () => {
  try {
    const response = await fetch("/demo-cards.json");
    if (!response.ok) throw new Error("Le modèle d’import est introuvable.");
    downloadJson("matchlight-cards-template.json", await response.json());
  } catch (error) {
    setToast(error.message, true);
  }
});

const teamView = createTeamView({
  requestJson,
  setToast,
  getCards: () => collectionCards,
  escapeHtml,
  safeImageUrl
});

const packRitual = createPackRitual({
  renderCard: (card) => cardMarkup(card, 0, false),
  rarityLabel: (card) => RARITY_LABELS[card.rarity] || card.rarity,
  appRoot: elements.gameApp
});

const dailyReward = createDailyReward({
  requestJson,
  setToast,
  onClaim: (result) => {
    clubState.credits = result.credits;
    elements.creditCount.textContent = result.credits.toLocaleString("fr-FR");
  }
});
const profileDialog = createProfileDialog({
  requestJson,
  setToast,
  escapeHtml,
  onChange: () => { if (!document.querySelector("#leagueView").hidden) leagueView.show(); }
});
const leagueView = createLeagueView({
  profile: profileDialog,
  requestJson,
  setToast,
  escapeHtml,
  safeImageUrl,
  openTeam: () => showView("team")
});

const marketView = createMarketView({
  requestJson,
  setToast,
  escapeHtml,
  safeImageUrl,
  getCredits: () => clubState.credits,
  onTrade: () => refreshClub({ includeCatalog: false })
});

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
