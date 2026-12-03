// "Marché" tab: buy cards from other players with game credits, and manage my own listings.
// The database enforces every rule (escrow of the sold copy, credits, one buyer per listing).
const PAGE = 20;
const RARITY_LABELS = { COMMON: "Commune", RARE: "Rare", ELITE: "Élite", ICONIC: "Iconique" };
const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function createMarketView({ requestJson, setToast, escapeHtml, safeImageUrl, onTrade, getCredits }) {
  const root = document.querySelector("#marketView");
  const list = root.querySelector("#marketList");
  const mine = root.querySelector("#marketMine");
  const more = root.querySelector("#marketMore");
  const count = root.querySelector("#marketCount");
  const form = root.querySelector("#marketFilters");
  const tabs = [...root.querySelectorAll("[data-market-tab]")];
  const esc = escapeHtml;
  let tab = "buy";
  let items = [];
  let total = 0;
  let busy = false;
  let timer = null;

  const fmt = (n) => Number(n).toLocaleString("fr-FR");

  function query(offset) {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    const data = new FormData(form);
    for (const key of ["q", "position", "rarity", "sort"]) {
      const value = String(data.get(key) ?? "").trim();
      if (value) params.set(key, value);
    }
    return params.toString();
  }

  function rowMarkup(item) {
    const card = item.card;
    const photo = safeImageUrl(card.imageUrl);
    const affordable = getCredits() >= item.price;
    const owned = item.owned ? `<span class="market-owned">Tu en as ${item.owned}</span>` : "";
    const action = item.isMine
      ? `<button type="button" class="secondary-button" data-cancel="${esc(item.listingId)}">Retirer</button>`
      : `<button type="button" class="primary-button" data-buy="${esc(item.listingId)}"${affordable ? "" : " disabled"}>${affordable ? "Acheter" : "Crédits insuffisants"}</button>`;
    return `<li class="market-row" data-rarity="${esc(card.rarity)}">
      <span class="market-face">${photo
        ? `<img src="${esc(photo)}" alt="" loading="lazy" decoding="async">`
        : `<span aria-hidden="true">${esc(card.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase())}</span>`}</span>
      <span class="market-rating">${card.rating}</span>
      <span class="market-info">
        <strong>${esc(card.name)}</strong>
        <span>${esc(card.position)} · ${esc(card.club)} · ${esc(card.edition)}</span>
        <span>${esc(RARITY_LABELS[card.rarity] || card.rarity)} · vendu par ${esc(item.isMine ? "toi" : item.sellerName)} ${owned}</span>
      </span>
      <span class="market-price"><strong>${fmt(item.price)}</strong> crédits</span>
      <span class="market-action">${action}</span>
    </li>`;
  }

  function renderBuy() {
    count.textContent = total
      ? `${fmt(total)} annonce${total > 1 ? "s" : ""}`
      : "Aucune annonce pour ces filtres.";
    list.innerHTML = items.map(rowMarkup).join("");
    more.hidden = items.length >= total;
  }

  async function loadBuy(reset = true) {
    if (busy) return;
    busy = true;
    try {
      const result = await requestJson(`/api/market?${query(reset ? 0 : items.length)}`);
      total = result.total;
      items = reset ? result.items : items.concat(result.items);
      renderBuy();
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
    }
  }

  async function loadMine() {
    try {
      const data = await requestJson("/api/market/mine");
      const active = data.active.map((entry) => `<li class="market-row" data-rarity="${esc(entry.rarity)}">
        <span class="market-rating">${entry.rating}</span>
        <span class="market-info"><strong>${esc(entry.name)}</strong>
          <span>${esc(entry.position)} · ${esc(entry.club)} · ${esc(entry.edition)}</span>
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
    if (!button) return;
    if (button.dataset.marketTab) setTab(button.dataset.marketTab);
    else if (button === more) loadBuy(false);
    else if (button.dataset.buy || button.dataset.cancel) act(button);
  });
  form.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => loadBuy(true), 250);
  });
  form.addEventListener("submit", (event) => event.preventDefault());

  return {
    show() { setTab(tab); },
    async list(cardId, price) {
      const result = await requestJson("/api/market/list", { method: "POST", body: JSON.stringify({ cardId, price }) });
      await onTrade();
      return result;
    }
  };
}
