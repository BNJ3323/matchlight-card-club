import { setVisibleInterval } from "/ticker.js";
// Club board on the home page: my collection figures and the club ranking (everyone, or me and my
// friends). The score and the rules live in the database (matchlight_ranking); this only displays them.
const REFRESH_MS = 90_000;
const RARITY_LABELS = { COMMON: "Fondation", RARE: "Rare", ELITE: "Projecteur", ICONIC: "Iconique" };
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
  let loading = false;

  function tile(label, value, detail = "") {
    return `<div class="club-tile"><span>${label}</span><strong>${value}</strong>${detail ? `<small>${detail}</small>` : ""}</div>`;
  }

  function render(data) {
    const { stats, me } = data;
    const percent = stats.catalogue ? Math.round((stats.unique / stats.catalogue) * 100) : 0;
    const rarities = ["ICONIC", "ELITE", "RARE", "COMMON"].filter((key) => stats.byRarity?.[key])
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

  async function load() {
    if (!active || loading) return;
    loading = true;
    try {
      const data = await requestJson(`/api/ranking?scope=${scope}`);
      if (active && data.scope === scope) render(data);
    } catch {
      // Keep what is shown; the next refresh tries again.
    } finally {
      loading = false;
    }
  }

  // Packs and sales call refresh() often: wait a moment and load once.
  function refresh() {
    if (!active) return;
    clearTimeout(pending);
    pending = setTimeout(load, 600);
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      scope = tab.dataset.scope;
      for (const other of tabs) other.setAttribute("aria-selected", String(other === tab));
      load();
    });
  }

  return {
    enable() {
      active = true;
      root.hidden = false;
      load();
      clearInterval(timer);
      timer = setVisibleInterval(load, REFRESH_MS);
    },
    disable() {
      active = false;
      root.hidden = true;
      clearInterval(timer);
      clearTimeout(pending);
      tiles.innerHTML = rows.innerHTML = "";
    },
    refresh
  };
}
