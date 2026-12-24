import { setVisibleInterval } from "/ticker.js";
import { kitMarkup } from "./kit.js";
import { positionLabel } from "./positions.js";
// "Échanges" tab: swap cards with the members of your league. You pick up to 5 of your cards and up to 5 of theirs,
// the other player accepts or declines, and the database swaps the copies in one go (and re-checks that
// both players still own them and that no last copy of a league-team player leaves).
const MAX = 5;
const PAGE = 24;
const REFRESH_MS = 60_000;
const RARITY_LABELS = { COMMON: "Fondation", RARE: "Rare", ELITE: "Projecteur", ICONIC: "Iconique", GALLERY: "Galerie" };
const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function createTradesView({ requestJson, setToast, escapeHtml, getCollection, onTraded }) {
  const root = document.querySelector("#tradesView");
  const body = root.querySelector("#tradesBody");
  const badge = document.querySelector("#tradesBadge");
  const esc = escapeHtml;
  let data = { incoming: [], outgoing: [], history: [] };
  let partners = [];
  let partnerId = "";
  let partnerName = "";
  let partnerCards = [];
  let offer = new Map();
  let ask = new Map();
  let queries = { offer: "", ask: "" };
  let shown = { offer: PAGE, ask: PAGE };
  let busy = false;
  let timer = null;
  let active = false;

  const total = (map) => [...map.values()].reduce((sum, n) => sum + n, 0);
  const items = (map) => [...map].map(([cardId, quantity]) => ({ cardId, quantity }));

  function setBadge() {
    const count = data.incoming.length;
    badge.hidden = count === 0;
    badge.textContent = String(count);
  }

  function chip(card) {
    return `<li class="trade-chip" data-rarity="${esc(card.rarity)}">
      <span class="market-face">${kitMarkup(card, { crop: "bust" })}</span>
      <b>${card.rating}</b>
      <span class="trade-chip-name">${esc(card.name)}<small>${esc(positionLabel(card.position))} · ${esc(card.club)}</small></span>
      ${card.quantity > 1 ? `<em>×${card.quantity}</em>` : ""}
    </li>`;
  }
  const chips = (cards) => `<ul class="trade-chips">${cards.map(chip).join("")}</ul>`;

  function tradeCard(trade, kind) {
    const when = dateFormat.format(Date.parse(trade.at));
    if (kind === "incoming") {
      return `<li class="trade-card"><p class="trade-who"><strong>${esc(trade.name)}</strong> te propose un échange <small>${esc(when)}</small></p>
        <div class="trade-sides"><div><h4>Tu reçois</h4>${chips(trade.offer)}</div><div><h4>Tu donnes</h4>${chips(trade.ask)}</div></div>
        <div class="trade-actions"><button type="button" class="primary-button" data-accept="${trade.id}">Accepter l’échange</button>
        <button type="button" class="team-clear" data-decline="${trade.id}">Refuser</button></div></li>`;
    }
    if (kind === "outgoing") {
      return `<li class="trade-card"><p class="trade-who">Proposé à <strong>${esc(trade.name)}</strong> <small>${esc(when)}</small></p>
        <div class="trade-sides"><div><h4>Tu donnes</h4>${chips(trade.offer)}</div><div><h4>Tu reçois</h4>${chips(trade.ask)}</div></div>
        <div class="trade-actions"><button type="button" class="team-clear" data-cancel="${trade.id}">Annuler</button></div></li>`;
    }
    return `<li class="trade-card is-done"><p class="trade-who">Échange avec <strong>${esc(trade.name)}</strong> <small>${esc(when)}</small></p>
      <div class="trade-sides"><div><h4>Tu as donné</h4>${chips(trade.gave)}</div><div><h4>Tu as reçu</h4>${chips(trade.got)}</div></div></li>`;
  }

  function section(title, trades, kind, empty = "") {
    if (!trades.length && !empty) return "";
    return `<section class="trade-section"><h3>${title}</h3>${trades.length
      ? `<ul class="trade-list">${trades.map((trade) => tradeCard(trade, kind)).join("")}</ul>`
      : `<p class="league-copy">${empty}</p>`}</section>`;
  }

  function rowMarkup(card, side, map, owned) {
    const n = map.get(card.id) || 0;
    const full = total(map) >= MAX;
    return `<li class="challenge-row${n ? " is-picked" : ""}" data-rarity="${esc(card.rarity)}">
      <span class="market-face">${kitMarkup(card, { crop: "bust" })}</span>
      <span class="market-rating">${card.rating}</span>
      <span class="market-info"><strong>${esc(card.name)}</strong><span>${esc(positionLabel(card.position))} · ${esc(card.club)} · ${esc(RARITY_LABELS[card.rarity] || card.rarity)}</span></span>
      <span class="challenge-step">
        <button type="button" data-less="${esc(card.id)}" data-side="${side}" aria-label="Retirer un exemplaire"${n ? "" : " disabled"}>−</button>
        <output>${n}/${owned}</output>
        <button type="button" data-more="${esc(card.id)}" data-side="${side}" aria-label="Ajouter un exemplaire"${n < owned && !full ? "" : " disabled"}>+</button>
      </span></li>`;
  }

  function picker(side, title, cards, map) {
    const q = queries[side].trim().toLowerCase();
    const list = cards
      .filter((card) => !q || `${card.name} ${card.club} ${card.edition}`.toLowerCase().includes(q))
      .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, "fr"));
    const count = total(map);
    return `<div class="trade-picker" data-side="${side}">
      <h4>${title} <small>${count} / ${MAX}</small></h4>
      <input type="search" data-search="${side}" placeholder="Chercher un joueur ou un club" value="${esc(queries[side])}" aria-label="${esc(title)} : chercher">
      <ul class="market-list">${list.slice(0, shown[side]).map((card) => rowMarkup(card, side, map, card.ownedCount)).join("") || `<li class="league-copy">Aucune carte.</li>`}</ul>
      ${list.length > shown[side] ? `<button type="button" class="secondary-button" data-rows="${side}">Voir plus de joueurs</button>` : ""}
    </div>`;
  }

  function builderMarkup() {
    if (!partners.length) {
      return `<section class="trade-section"><h3>Nouvel échange</h3><p class="league-copy">Tu pourras échanger des cartes avec les membres de ta ligue dès que tu en auras une.</p></section>`;
    }
    const options = partners.map((partner) => `<option value="${esc(partner.id)}"${partner.id === partnerId ? " selected" : ""}>${esc(partner.name)}</option>`).join("");
    const ready = partnerId && total(offer) > 0 && total(ask) > 0 && !busy;
    return `<section class="trade-section"><h3>Nouvel échange</h3>
      <label class="trade-friend">Avec qui veux-tu échanger ?
        <select id="tradeFriend"><option value="">Choisis un joueur de ta ligue</option>${options}</select></label>
      ${partnerId ? `<div class="trade-builder">
        ${picker("offer", "Je donne", getCollection(), offer)}
        ${picker("ask", `Je reçois de ${esc(partnerName)}`, partnerCards, ask)}
      </div>
      <div class="trade-submit"><p class="league-copy" role="status">${total(offer)} carte${total(offer) > 1 ? "s" : ""} contre ${total(ask)} de ${esc(partnerName)}. Il doit accepter pour que l’échange ait lieu.</p>
        <button type="button" class="primary-button" data-propose${ready ? "" : " disabled"}>Proposer l’échange</button></div>` : ""}
    </section>`;
  }

  function render() {
    // Keep the typing position when a search box is redrawn.
    const focused = document.activeElement?.dataset?.search;
    const caret = document.activeElement?.selectionStart;
    body.innerHTML = section(`Échanges reçus (${data.incoming.length})`, data.incoming, "incoming")
      + builderMarkup()
      + section("Échanges envoyés", data.outgoing, "outgoing")
      + section("Derniers échanges", data.history, "history");
    if (focused) {
      const input = body.querySelector(`[data-search="${focused}"]`);
      input?.focus();
      if (input && caret != null) input.setSelectionRange(caret, caret);
    }
  }

  async function load() {
    try {
      data = await requestJson("/api/trades");
      setBadge();
      if (root.classList.contains("is-visible")) render();
    } catch {
      // Keep what is shown; the next refresh tries again.
    }
  }

  async function loadPartners() {
    try {
      partners = (await requestJson("/api/trades/partners")).partners;
    } catch {
      partners = [];
    }
  }

  async function choosePartner(id) {
    partnerId = id;
    offer = new Map();
    ask = new Map();
    queries = { offer: "", ask: "" };
    shown = { offer: PAGE, ask: PAGE };
    partnerCards = [];
    partnerName = partners.find((partner) => partner.id === id)?.name || "";
    render();
    if (!id) return;
    try {
      const result = await requestJson(`/api/trades/partner/${id}/cards`);
      partnerCards = result.cards;
      partnerName = result.name;
    } catch (error) {
      setToast(error.message, true);
    }
    render();
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    try {
      await task();
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
      await load();
      render();
    }
  }

  const propose = () => run(async () => {
    await requestJson("/api/trades", { method: "POST", body: JSON.stringify({ partnerId, offer: items(offer), ask: items(ask) }) });
    setToast(`Échange proposé à ${partnerName}.`);
    offer = new Map();
    ask = new Map();
  });
  const accept = (id) => run(async () => {
    await requestJson(`/api/trades/${id}/accept`, { method: "POST", body: "{}" });
    setToast("Échange effectué : les cartes sont dans ta collection.");
    await onTraded();
  });
  const decline = (id) => run(async () => {
    await requestJson(`/api/trades/${id}/decline`, { method: "POST", body: "{}" });
    setToast("Échange refusé.");
  });
  const cancel = (id) => run(async () => { await requestJson(`/api/trades/${id}`, { method: "DELETE" }); });

  body.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const side = button.dataset.side;
    const map = side === "offer" ? offer : ask;
    if (button.dataset.more) map.set(button.dataset.more, (map.get(button.dataset.more) || 0) + 1);
    else if (button.dataset.less) {
      const n = (map.get(button.dataset.less) || 0) - 1;
      if (n > 0) map.set(button.dataset.less, n); else map.delete(button.dataset.less);
    } else if (button.dataset.rows) shown[button.dataset.rows] += PAGE;
    else if (button.hasAttribute("data-propose")) return propose();
    else if (button.dataset.accept) return accept(button.dataset.accept);
    else if (button.dataset.decline) return decline(button.dataset.decline);
    else if (button.dataset.cancel) return cancel(button.dataset.cancel);
    else return;
    render();
  });
  body.addEventListener("change", (event) => {
    if (event.target.id === "tradeFriend") choosePartner(event.target.value);
  });
  body.addEventListener("input", (event) => {
    const side = event.target.dataset?.search;
    if (!side) return;
    queries[side] = event.target.value;
    shown[side] = PAGE;
    render();
  });

  return {
    enable() {
      active = true;
      load();
      clearInterval(timer);
      timer = setVisibleInterval(load, REFRESH_MS);
    },
    disable() {
      active = false;
      clearInterval(timer);
      timer = null;
      data = { incoming: [], outgoing: [], history: [] };
      partnerId = "";
      setBadge();
      body.innerHTML = "";
    },
    async show() {
      if (!active) return;
      offer = new Map();
      ask = new Map();
      partnerId = "";
      render();
      await Promise.all([load(), loadPartners()]);
      render();
    },
    refresh: load
  };
}
