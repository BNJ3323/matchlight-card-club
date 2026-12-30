import { setVisibleInterval } from "/ticker.js";
import { kitMarkup } from "./kit.js";
import { positionLabel, fillPositionSelect } from "./positions.js";
import { flagCode } from "./flags.js";
// "Marché" tab: buy cards from other players with game credits, and manage my own listings.
// The database enforces every rule (escrow of the sold copy, credits, one buyer per listing).
const PAGE = 20;
const LIVE_MS = 4000;
const BACKGROUND_MS = 20000;
const RARITY_LABELS = { COMMON: "Commune", RARE: "Rare", ELITE: "Élite", ICONIC: "Iconique", GALLERY: "Galerie" };
const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function createMarketView({ requestJson, setToast, escapeHtml, onTrade, getCredits, onOpenCard = () => {} }) {
  const root = document.querySelector("#marketView");
  const list = root.querySelector("#marketList");
  const mine = root.querySelector("#marketMine");
  const more = root.querySelector("#marketMore");
  const count = root.querySelector("#marketCount");
  const form = root.querySelector("#marketFilters");
  fillPositionSelect(form.elements.position);
  const tabs = [...root.querySelectorAll("[data-market-tab]")];
  const esc = escapeHtml;
  let tab = "buy";
  let items = [];
  let total = 0;
  let busy = false;
  let timer = null;
  let liveTimer = null;
  let backgroundTimer = null;
  let seenSold = null;
  let freshIds = new Set();

  const fmt = (n) => Number(n).toLocaleString("fr-FR");

  // Countries, leagues and clubs of the cards on sale: filled when the market opens, so the menu only
  // offers choices that have results. The club list follows the league and stays shut until one is picked.
  let menu = { nations: [], leagues: [], clubs: [], sellers: [] };
  function setOptions(select, values, keep) {
    const entries = values.map((value) => (typeof value === "string" ? { value, label: value } : value));
    const first = select.querySelector("option").outerHTML;
    select.innerHTML = first + entries.map((entry) => `<option value="${esc(entry.value)}">${esc(entry.label)}</option>`).join("");
    select.value = entries.some((entry) => entry.value === keep) ? keep : "";
  }
  const BRITISH = { "gb-eng": "Angleterre", "gb-sct": "Écosse", "gb-wls": "Pays de Galles", "gb-nir": "Irlande du Nord" };
  let regionNames = null;
  try { regionNames = new Intl.DisplayNames(["fr"], { type: "region" }); } catch { /* old browser: raw names */ }
  // The catalogue spells one country several ways ("France", "FRA"): they become a single choice.
  function nationEntries(nations) {
    const groups = new Map();
    for (const nation of nations) {
      const code = flagCode(nation);
      const key = code || `raw:${nation}`;
      if (!groups.has(key)) groups.set(key, { code, raw: [] });
      groups.get(key).raw.push(nation);
    }
    return [...groups.values()].map(({ code, raw }) => {
      let label = BRITISH[code];
      if (!label && code && !code.includes("-")) {
        try { label = regionNames?.of(code.toUpperCase()); } catch { /* unknown region */ }
      }
      if (!label || label === code.toUpperCase()) label = raw.find((name) => name.length > 3) || raw[0];
      return { value: raw.join("|"), label };
    }).sort((a, b) => a.label.localeCompare(b.label, "fr"));
  }
  function fillClubs() {
    const league = form.elements.league.value;
    const clubs = league ? menu.clubs.filter((club) => club.league === league).map((club) => club.name) : [];
    setOptions(form.elements.club, clubs, form.elements.club.value);
    form.elements.club.disabled = !league;
  }
  async function loadMenu() {
    try {
      menu = await requestJson("/api/market/filters");
      setOptions(form.elements.nation, nationEntries(menu.nations), form.elements.nation.value);
      setOptions(form.elements.league, menu.leagues, form.elements.league.value);
      setOptions(form.elements.seller, menu.sellers || [], form.elements.seller.value);
      fillClubs();
    } catch {
      // The menu keeps its last choices; the search itself still works.
    }
  }

  function buildQuery(offset) {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    const data = new FormData(form);
    for (const key of ["q", "position", "rarity", "sort", "nation", "league", "club", "seller", "minPrice", "maxPrice"]) {
      const value = String(data.get(key) ?? "").trim();
      if (value) params.set(key, value);
    }
    return params.toString();
  }

  function rowMarkup(item) {
    const card = item.card;
    const affordable = getCredits() >= item.price;
    const owned = item.owned ? `<span class="market-owned">Tu en as ${item.owned}</span>` : "";
    const action = item.isMine
      ? `<button type="button" class="secondary-button" data-cancel="${esc(item.listingId)}">Retirer</button>`
      : `<button type="button" class="primary-button" data-buy="${esc(item.listingId)}"${affordable ? "" : " disabled"}>${affordable ? "Acheter" : "Crédits insuffisants"}</button>`;
    return `<li class="market-row${freshIds.has(item.listingId) ? " is-new" : ""}" data-listing="${esc(item.listingId)}" data-rarity="${esc(card.rarity)}">
      <span class="market-face">${kitMarkup(card, { crop: "bust" })}</span>
      <span class="market-rating">${card.rating}</span>
      <span class="market-info">
        <strong>${esc(card.name)}</strong>
        <span>${esc(positionLabel(card.position))} · ${esc(card.club)} · ${esc(card.edition)}</span>
        <span>${esc(RARITY_LABELS[card.rarity] || card.rarity)} · vendu par ${esc(item.isMine ? "toi" : item.sellerName)} ${owned}</span>
      </span>
      <span class="market-price"><strong>${fmt(item.price)}</strong> crédits</span>
      <span class="market-action">${action}</span>
    </li>`;
  }

  function renderBuy() {
    count.textContent = total
      ? `${fmt(total)} annonce${total > 1 ? "s" : ""} · mise à jour en direct`
      : "Aucune annonce pour ces filtres.";
    list.innerHTML = items.map(rowMarkup).join("");
    more.hidden = items.length >= total;
  }

  async function loadBuy(reset = true) {
    if (busy) return;
    busy = true;
    try {
      const result = await requestJson(`/api/market?${buildQuery(reset ? 0 : items.length)}`);
      total = result.total;
      items = reset ? result.items : items.concat(result.items);
      renderBuy();
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
    }
  }

  const signature = (rows) => rows.map((item) => `${item.listingId}:${item.price}:${item.owned}`).join("|");

  // Quietly re-reads the first page and redraws only when something changed.
  async function refreshBuy() {
    if (busy || tab !== "buy" || items.length > 50) return;
    const query = new URLSearchParams(new URLSearchParams(buildQuery(0)));
    query.set("limit", String(Math.min(Math.max(items.length, PAGE), 50)));
    try {
      busy = true;
      const result = await requestJson(`/api/market?${query}`);
      if (tab !== "buy") return;
      if (signature(result.items) === signature(items) && result.total === total) return;
      const known = new Set(items.map((item) => item.listingId));
      freshIds = new Set(result.items.filter((item) => !known.has(item.listingId) && !item.isMine).map((item) => item.listingId));
      total = result.total;
      items = result.items;
      renderBuy();
      freshIds = new Set();
    } catch {
      // A missed refresh is harmless: the next one retries.
    } finally {
      busy = false;
    }
  }

  // Tells me when one of my listings has been bought, wherever I am in the game.
  async function checkSales() {
    if (document.visibilityState !== "visible") return;
    try {
      const data = await requestJson("/api/market/mine");
      const ids = new Set(data.sold.map((entry) => entry.listingId));
      if (seenSold) {
        const fresh = data.sold.filter((entry) => !seenSold.has(entry.listingId));
        for (const entry of fresh.slice(0, 3)) {
          setToast(`${entry.name} vendu à ${entry.buyerName || "un joueur"} : +${fmt(entry.price)} crédits.`);
        }
        if (fresh.length) await onTrade();
      }
      seenSold = ids;
      if (tab === "mine" && !root.hidden) renderMine(data);
    } catch {
      // Ignore: retried at the next tick.
    }
  }

  function startLive() {
    stopLive();
    liveTimer = setVisibleInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (tab === "buy") refreshBuy();
      else checkSales();
    }, LIVE_MS);
  }
  function stopLive() {
    clearInterval(liveTimer);
    liveTimer = null;
  }

  async function loadMine() {
    try {
      const data = await requestJson("/api/market/mine");
      seenSold = new Set(data.sold.map((entry) => entry.listingId));
      renderMine(data);
    } catch (error) {
      setToast(error.message, true);
    }
  }

  function renderMine(data) {
    try {
      const active = data.active.map((entry) => `<li class="market-row" data-rarity="${esc(entry.rarity)}">
        <span class="market-rating">${entry.rating}</span>
        <span class="market-info"><strong>${esc(entry.name)}</strong>
          <span>${esc(positionLabel(entry.position))} · ${esc(entry.club)} · ${esc(entry.edition)}</span>
          <span>Publiée le ${esc(dateFormat.format(new Date(entry.createdAt)))}</span></span>
        <span class="market-price"><strong>${fmt(entry.price)}</strong> crédits</span>
        <span class="market-action"><button type="button" class="secondary-button" data-cancel="${esc(entry.listingId)}">Retirer</button></span>
      </li>`).join("");
      const sold = data.sold.map((entry) => `<li class="market-row is-sold" data-rarity="${esc(entry.rarity)}">
        <span class="market-rating">${entry.rating}</span>
        <span class="market-info"><strong>${esc(entry.name)}</strong>
          <span>Vendue à ${esc(entry.buyerName || "un joueur")} le ${esc(dateFormat.format(new Date(entry.closedAt)))}</span></span>
        <span class="market-price"><strong>+${fmt(entry.price)}</strong> crédits</span>
      </li>`).join("");
      mine.innerHTML = `<h2 class="market-subtitle">En vente (${data.active.length}/30)</h2>
        ${active ? `<ul class="market-list">${active}</ul>` : `<p class="empty-state">Aucune annonce. Ouvre une carte de ta collection pour la mettre en vente.</p>`}
        <h2 class="market-subtitle">Dernières ventes</h2>
        ${sold ? `<ul class="market-list">${sold}</ul>` : `<p class="empty-state">Tu n’as encore rien vendu.</p>`}`;
    } catch (error) {
      setToast(error.message, true);
    }
  }

  function setTab(name) {
    tab = name;
    tabs.forEach((button) => {
      const active = button.dataset.marketTab === name;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    root.querySelector("#marketBuyPanel").hidden = name !== "buy";
    mine.hidden = name !== "mine";
    if (name === "buy") loadBuy(true);
    else loadMine();
  }

  async function act(button) {
    if (button.dataset.buy) {
      button.disabled = true;
      try {
        const result = await requestJson("/api/market/buy", { method: "POST", body: JSON.stringify({ listingId: button.dataset.buy }) });
        setToast(`${result.card.name} est dans ta collection (−${fmt(result.price)} crédits).`);
        await onTrade();
      } catch (error) {
        setToast(error.message, true);
      }
    } else if (button.dataset.cancel) {
      button.disabled = true;
      try {
        await requestJson("/api/market/cancel", { method: "POST", body: JSON.stringify({ listingId: button.dataset.cancel }) });
        setToast("Annonce retirée : la carte est revenue dans ta collection.");
        await onTrade();
      } catch (error) {
        setToast(error.message, true);
      }
    }
    if (tab === "buy") await loadBuy(true);
    else await loadMine();
  }

  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) {
      // Clicking the card of a listing opens its sheet.
      const row = event.target.closest(".market-row[data-listing]");
      const item = row && items.find((entry) => entry.listingId === row.dataset.listing);
      if (item && !event.target.closest("a, input, select")) onOpenCard({ ...item.card, ownedCount: item.owned || 0 });
      return;
    }
    if (button.dataset.marketTab) setTab(button.dataset.marketTab);
    else if (button === more) loadBuy(false);
    else if (button.dataset.buy || button.dataset.cancel) act(button);
  });
  form.addEventListener("input", (event) => {
    if (event.target === form.elements.league) form.elements.club.value = "";
    if (event.target === form.elements.league) fillClubs();
    clearTimeout(timer);
    timer = setTimeout(() => loadBuy(true), 250);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(timer);
    loadBuy(true);
  });
  form.addEventListener("reset", () => {
    // The browser empties the fields right after this event.
    setTimeout(() => { fillClubs(); loadBuy(true); }, 0);
  });

  return {
    show() { setTab(tab); startLive(); loadMenu(); },
    hide: stopLive,
    // Called once the market is enabled: watches for sales of my own listings in the background.
    watchSales() {
      clearInterval(backgroundTimer);
      checkSales();
      backgroundTimer = setVisibleInterval(checkSales, BACKGROUND_MS);
    },
    async list(cardId, price) {
      const result = await requestJson("/api/market/list", { method: "POST", body: JSON.stringify({ cardId, price }) });
      await onTrade();
      return result;
    }
  };
}
