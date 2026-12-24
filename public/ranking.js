import { setVisibleInterval } from "/ticker.js";
// Club board on the home page: my collection figures and the club ranking (everyone, or me and my
// friends). The score and the rules live in the database (matchlight_ranking); this only displays them.
const REFRESH_MS = 120_000;
const FRESH_MS = 20_000; // a board younger than this is shown as is, no new request
const RETRY_MS = [3000, 8000, 20000]; // wait before each new try after a failure, then wait for the next refresh
const STORE_KEY = "matchlight-ranking";
const RARITY_LABELS = { COMMON: "Fondation", RARE: "Rare", ELITE: "Projecteur", ICONIC: "Iconique", GALLERY: "Galerie" };
const number = new Intl.NumberFormat("fr-FR");

export function createRankingView({ requestJson, escapeHtml }) {
  const root = document.querySelector("#clubBoard");
  const tiles = root.querySelector("#clubTiles");
  const rows = root.querySelector("#clubRows");
  const note = root.querySelector("#rankNote");
  const tabs = [...root.querySelectorAll("[data-scope]")];
  const esc = escapeHtml;
  let scope = "all";
  let timer = null;
  let pending = null;
  let active = false;
  let sequence = 0;
  let retries = 0;
  let retryTimer = null;
  const boards = {}; // scope -> { data, at }: what was last received, shown at once when the tab is opened again

  // Survives a page reload: the board appears immediately and is then updated.
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || "{}");
    for (const key of ["all", "friends"]) if (saved[key]?.data?.rows) boards[key] = { data: saved[key].data, at: 0 };
  } catch { /* storage unavailable: no instant paint */ }
  function remember(key, data) {
    boards[key] = { data, at: Date.now() };
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(Object.entries(boards).map(([k, v]) => [k, { data: v.data }])))); } catch { /* ignore */ }
  }

  function showLoading() {
    tiles.innerHTML = ["Rang", "Collection", "Joueurs", "Meilleure carte"].map((label) => tile(label, "…")).join("");
    rows.innerHTML = `<li class="club-empty">Chargement du classement…</li>`;
  }

  function showFailure() {
    rows.innerHTML = `<li class="club-empty">Le classement n’a pas pu se charger. <button type="button" class="secondary-button" data-retry>Réessayer</button></li>`;
  }

  function tile(label, value, detail = "") {
    return `<div class="club-tile"><span>${label}</span><strong>${value}</strong>${detail ? `<small>${detail}</small>` : ""}</div>`;
  }

  function render(data) {
    const { stats, me } = data;
    const percent = stats.catalogue ? Math.round((stats.unique / stats.catalogue) * 100) : 0;
    const rarities = ["GALLERY", "ICONIC", "ELITE", "RARE", "COMMON"].filter((key) => stats.byRarity?.[key])
      .map((key) => `${stats.byRarity[key]} ${RARITY_LABELS[key].toLowerCase()}`).join(" · ");
    tiles.innerHTML = [
      tile("Rang", me ? `${me.rank}<sup>${me.rank === 1 ? "er" : "e"}</sup>` : "—", me ? `sur ${me.of} club${me.of > 1 ? "s" : ""} · note ${number.format(me.score)}` : ""),
      tile("Collection", `${percent} %`, `${number.format(stats.unique)} cartes différentes sur ${number.format(stats.catalogue)}`),
      tile("Joueurs", number.format(stats.players), `${number.format(stats.cards)} cartes au total`),
      stats.bestCard
        ? tile("Meilleure carte", String(stats.bestCard.rating), `${esc(stats.bestCard.name)} · ${esc(RARITY_LABELS[stats.bestCard.rarity] || stats.bestCard.rarity)}`)
        : tile("Meilleure carte", "—", "Ouvre un pack pour commencer")
    ].join("") + (rarities ? `<p class="club-rarities">${rarities}</p>` : "");

    note.textContent = data.scope === "friends"
      ? "Toi et tes amis. Note de club : total des 18 meilleures cartes, une par joueur."
      : "Note de club : total des 18 meilleures cartes, une par joueur.";
    if (!data.rows.length || (data.scope === "friends" && data.rows.length === 1)) {
      rows.innerHTML = `<li class="club-empty">${data.scope === "friends" ? "Ajoute des amis pour te comparer à eux." : "Aucun club classé pour l’instant."}</li>`;
      return;
    }
    let previous = 0;
    rows.innerHTML = data.rows.map((row) => {
      // The last row can be mine when I am outside the top 20: show a gap before it.
      const gap = previous && row.rank > previous + 1 && row.isMe && row.rank > 20 ? `<li class="club-gap" aria-hidden="true">⋯</li>` : "";
      previous = row.rank;
      return `${gap}<li class="club-row${row.isMe ? " is-me" : ""}">
        <b class="club-rank">${row.rank}</b>
        <span class="club-name"><span class="online-dot${row.online ? " is-online" : ""}" role="img" aria-label="${row.online ? "En ligne" : "Hors ligne"}"></span>${esc(row.name)}${row.isMe ? " <small>(toi)</small>" : ""}</span>
        <span class="club-cards">${number.format(row.cards)} cartes</span>
        <strong class="club-score">${number.format(row.score)}</strong></li>`;
    }).join("");
  }

  // `force` skips the freshness check (tab change, retry button). The latest request wins, so a slow answer
  // for the other tab can never overwrite what is shown now.
  async function load(force = false) {
    if (!active) return;
    const asked = scope;
    const known = boards[asked];
    if (known) render(known.data);
    else showLoading();
    if (!force && known && Date.now() - known.at < FRESH_MS) return;
    const mine = ++sequence;
    clearTimeout(retryTimer);
    try {
      const data = await requestJson(`/api/ranking?scope=${asked}`);
      remember(asked, data);
      retries = 0;
      if (active && mine === sequence && scope === asked) render(data);
    } catch {
      if (!active || mine !== sequence) return;
      if (!boards[asked]) showFailure();
      if (retries < RETRY_MS.length) retryTimer = setTimeout(() => load(true), RETRY_MS[retries++]);
    }
  }

  // Packs and sales call refresh() often: wait a moment and load once.
  function refresh() {
    if (!active) return;
    clearTimeout(pending);
    pending = setTimeout(() => { retries = 0; load(true); }, 600);
  }

  rows.addEventListener("click", (event) => {
    if (!event.target.closest("[data-retry]")) return;
    retries = 0;
    load(true);
  });

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      scope = tab.dataset.scope;
      for (const other of tabs) other.setAttribute("aria-selected", String(other === tab));
      retries = 0;
      load();
    });
  }

  return {
    enable() {
      active = true;
      root.hidden = false;
      retries = 0;
      load();
      clearInterval(timer);
      timer = setVisibleInterval(() => load(), REFRESH_MS);
    },
    disable() {
      active = false;
      root.hidden = true;
      clearInterval(timer);
      clearTimeout(pending);
      clearTimeout(retryTimer);
      tiles.innerHTML = rows.innerHTML = "";
    },
    refresh
  };
}
