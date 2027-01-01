import { cardThemeStyle, kitMarkup } from "./kit.js";
import { positionLabel, positionName, fillPositionSelect } from "./positions.js";
import { SLOT_POSITION, canPlay, playedPositions } from "./position-rules.js";
import { FORMATION_LINES } from "./formation-lines.js";
// "Équipe" tab: pick a formation, 11 starters and 7 substitutes from the collection.
// The server stores card ids only; this module resolves them against the collection.

const STARTERS = 11;
const BENCH = 7;
const FORMATION_ORDER = ["4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "3-4-3", "5-3-2", "4-1-4-1", "4-5-1", "4-3-2-1", "4-4-1-1", "3-4-1-2", "3-4-2-1", "5-4-1", "4-2-2-2", "4-2-4"];
const GROUP_OF = {
  GK: "GK", DF: "DF", CB: "DF", LB: "DF", RB: "DF",
  MF: "MF", CDM: "MF", CM: "MF", CAM: "MF", LM: "MF", RM: "MF", FW: "FW", LW: "FW", RW: "FW", ST: "FW"
};
const PICKER_LIMIT = 60;
const OUTFIELD_STATS = [["pace", "Vitesse"], ["shooting", "Tir"], ["passing", "Passe"], ["dribbling", "Dribble"], ["defending", "Défense"], ["physical", "Physique"]];
const GOALKEEPER_STATS = [["diving", "Plongeon"], ["handling", "Jeu à la main"], ["kicking", "Jeu au pied"], ["reflexes", "Réflexes"], ["speed", "Vitesse"], ["positioning", "Placement"]];
const HOVER_DELAY_MS = 450;

export function groupOf(position) {
  return GROUP_OF[position] || null;
}

export function formationSlots(formation) {
  const lines = FORMATION_LINES[formation] || FORMATION_LINES[FORMATION_ORDER[0]];
  const slots = [];
  lines.forEach(([group, labels], lineIndex) => {
    labels.forEach((label, position) => {
      slots.push({
        group,
        label,
        x: ((position + 1) / (labels.length + 1)) * 100,
        y: 88 - lineIndex * (76 / (lines.length - 1))
      });
    });
  });
  return slots;
}

// Moves starters to the new formation: each slot group receives the cards that were in
// slots of the same group, in order. Cards left without a slot go to the first free bench slots.
export function regroupLineup(lineup, formation, fits = null) {
  const before = formationSlots(lineup.formation);
  const after = formationSlots(formation);
  if (fits) {
    // With a position check: each spot takes the first starter who can play there, the rest go to the bench.
    const left = lineup.starters.filter(Boolean);
    const starters = after.map((slot) => {
      const at = left.findIndex((id) => fits(id, slot.label));
      return at === -1 ? null : left.splice(at, 1)[0];
    });
    const bench = [...lineup.bench];
    for (const id of left) {
      const free = bench.indexOf(null);
      if (free !== -1) bench[free] = id;
    }
    return { formation, starters, bench };
  }
  const pool = {};
  before.forEach((slot, index) => {
    const id = lineup.starters[index];
    if (id) (pool[slot.group] ||= []).push(id);
  });
  const starters = after.map((slot) => (pool[slot.group] || []).shift() || null);
  const bench = [...lineup.bench];
  for (const leftovers of Object.values(pool)) {
    for (const id of leftovers) {
      const free = bench.indexOf(null);
      if (free !== -1) bench[free] = id;
    }
  }
  return { formation, starters, bench };
}

// Puts a card into a slot. A card already in the team swaps places with the slot's occupant.
export function placeCard(lineup, zone, index, cardId) {
  const next = { ...lineup, starters: [...lineup.starters], bench: [...lineup.bench] };
  const previous = next[zone][index];
  const from = findCard(next, cardId);
  next[zone][index] = cardId;
  if (from) next[from.zone][from.index] = previous;
  return next;
}

// Swaps the cards of two slots (either can be empty).
export function swapSlots(lineup, a, b) {
  const next = { ...lineup, starters: [...lineup.starters], bench: [...lineup.bench] };
  const held = next[a.zone][a.index];
  next[a.zone][a.index] = next[b.zone][b.index];
  next[b.zone][b.index] = held;
  return next;
}

export function removeCard(lineup, zone, index) {
  const next = { ...lineup, starters: [...lineup.starters], bench: [...lineup.bench] };
  next[zone][index] = null;
  return next;
}

export function findCard(lineup, cardId) {
  for (const zone of ["starters", "bench"]) {
    const index = lineup[zone].indexOf(cardId);
    if (index !== -1) return { zone, index };
  }
  return null;
}

// Best possible team: each line of the formation gets the highest-rated cards of that position group,
// one card per player (the best season). The bench takes the best spare goalkeeper, then the best remaining cards.
// Minimum-cost assignment (Hungarian algorithm): rows = spots, columns = candidates, rows <= columns.
function assign(cost) {
  const n = cost.length;
  const m = cost[0].length;
  const u = Array(n + 1).fill(0);
  const v = Array(m + 1).fill(0);
  const owner = Array(m + 1).fill(0);
  const way = Array(m + 1).fill(0);
  for (let row = 1; row <= n; row += 1) {
    owner[0] = row;
    let free = 0;
    const minv = Array(m + 1).fill(Infinity);
    const used = Array(m + 1).fill(false);
    do {
      used[free] = true;
      const current = owner[free];
      let delta = Infinity;
      let next = 0;
      for (let col = 1; col <= m; col += 1) {
        if (used[col]) continue;
        const reduced = cost[current - 1][col - 1] - u[current] - v[col];
        if (reduced < minv[col]) { minv[col] = reduced; way[col] = free; }
        if (minv[col] < delta) { delta = minv[col]; next = col; }
      }
      for (let col = 0; col <= m; col += 1) {
        if (used[col]) { u[owner[col]] += delta; v[col] -= delta; } else minv[col] -= delta;
      }
      free = next;
    } while (owner[free] !== 0);
    do { const previous = way[free]; owner[free] = owner[previous]; free = previous; } while (free);
  }
  const result = Array(n).fill(-1);
  for (let col = 1; col <= m; col += 1) if (owner[col]) result[owner[col] - 1] = col - 1;
  return result;
}

// Best possible team under the position rules: the 11 starters are the combination with the highest total
// rating where every player stands on a spot he can play (his own positions plus the allowed swaps), one
// card per player. On equal ratings a player on his natural position wins. The bench takes the best
// spare goalkeeper, then the best remaining cards.
export function autoLineup(cards, formation) {
  const slots = formationSlots(formation);
  const ranked = [...cards]
    .filter((card) => groupOf(card.position))
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, "fr") || (a.id < b.id ? -1 : 1));
  // Positions belong to the player, so only his best card can start.
  const bestOfPlayer = new Map();
  for (const card of ranked) if (!bestOfPlayer.has(card.playerId)) bestOfPlayer.set(card.playerId, card);
  const players = [...bestOfPlayer.values()];
  // Enough candidates per spot to leave room for the others to take the best ones.
  const pool = new Set();
  for (const slot of slots) players.filter((card) => canPlay(card, slot.label)).slice(0, slots.length + 3).forEach((card) => pool.add(card));
  const candidates = [...pool];
  const FORBIDDEN = 1e6;
  const EMPTY = 1e5;
  const columns = Math.max(candidates.length, slots.length);
  const cost = slots.map((slot, row) => Array.from({ length: columns }, (unused, col) => {
    const card = candidates[col];
    if (!card) return EMPTY;
    if (!canPlay(card, slot.label)) return FORBIDDEN;
    const natural = card.position === SLOT_POSITION[slot.label] ? 0.01 : 0;
    // Tiny bias so that, between equal choices, the better card takes the earlier spot.
    return -(card.rating + natural + card.rating * 1e-6 * (slots.length - row));
  }));
  const chosen = candidates.length ? assign(cost) : slots.map(() => -1);
  const usedPlayers = new Set();
  const usedCards = new Set();
  const starters = slots.map((slot, row) => {
    const card = candidates[chosen[row]];
    if (!card || cost[row][chosen[row]] >= EMPTY) return null;
    usedPlayers.add(card.playerId);
    usedCards.add(card.id);
    return card.id;
  });
  const take = (predicate) => {
    const card = ranked.find((candidate) => !usedPlayers.has(candidate.playerId) && !usedCards.has(candidate.id) && predicate(candidate));
    if (!card) return null;
    usedPlayers.add(card.playerId);
    usedCards.add(card.id);
    return card.id;
  };
  const bench = Array(BENCH).fill(null);
  bench[0] = take((card) => groupOf(card.position) === "GK");
  for (let index = 1; index < BENCH; index += 1) bench[index] = take(() => true);
  return { formation, starters, bench };
}

// Keeps only the roles held by a player who is in the starting eleven.
export function cleanRoles(roles, starters) {
  const kept = {};
  for (const key of ROLE_KEYS) if (roles?.[key] && starters.includes(roles[key])) kept[key] = roles[key];
  return kept;
}

export const ROLE_KEYS = ["captain", "freeKick", "penalty"];
export const ROLE_LABELS = { captain: "Capitaine", freeKick: "Tireur de coup franc", penalty: "Tireur de penalty" };
const ROLE_BADGES = { captain: ["C", "Capitaine"], freeKick: ["CF", "Tireur de coup franc"], penalty: ["P", "Tireur de penalty"] };

export function createTeamView({ requestJson, setToast, getCards, escapeHtml, isTeamsEnabled = () => false, onOpenCard = () => {} }) {
  const root = document.querySelector("#teamView");
  const formationSelect = root.querySelector("#teamFormation");
  const pitch = root.querySelector("#teamPitch");
  const benchEl = root.querySelector("#teamBench");
  const summary = root.querySelector("#teamSummary");
  const clearButton = root.querySelector("#teamClear");
  const autoButton = root.querySelector("#teamAuto");
  const statusEl = root.querySelector("#teamStatus");
  const emptyHint = root.querySelector("#teamEmpty");
  const dialog = root.querySelector("#teamPicker");
  const pickerTitle = root.querySelector("#teamPickerTitle");
  const pickerSearch = root.querySelector("#teamPickerSearch");
  const pickerGroup = root.querySelector("#teamPickerGroup");
  const pickerList = root.querySelector("#teamPickerList");
  const pickerRemove = root.querySelector("#teamPickerRemove");
  const pickerClose = root.querySelector("#teamPickerClose");
  const rosterEl = root.querySelector("#teamRoster");
  const teamTabs = root.querySelector("#teamTabs");
  const leagueButton = root.querySelector("#teamLeague");
  const renameButton = root.querySelector("#teamRename");
  const copyButton = root.querySelector("#teamCopy");
  const deleteButton = root.querySelector("#teamDelete");
  const newButton = root.querySelector("#teamNew");
  const nameDialog = root.querySelector("#teamNameDialog");
  const nameForm = root.querySelector("#teamNameForm");
  const nameInput = root.querySelector("#teamNameInput");
  const nameTitle = root.querySelector("#teamNameTitle");
  const heading = root.querySelector("#teamHeading");
  const modeTabs = root.querySelector("#teamModes");
  const layoutEl = root.querySelector(".team-layout");
  const rolesEl = root.querySelector("#teamRoles");
  let mode = "lineup";

  let lineup = emptyLineup();
  // Captain, free kick taker and penalty taker: card ids of starters; a missing one is left to the match.
  let roles = {};
  let target = null;
  let saving = Promise.resolve();
  let loaded = false;
  let teams = [];
  let currentId = null;
  let nameMode = null;

  function emptyLineup() {
    return { formation: FORMATION_ORDER[0], starters: Array(STARTERS).fill(null), bench: Array(BENCH).fill(null) };
  }

  const cardsById = () => new Map(getCards().map((card) => [card.id, card]));

  function shortName(card) {
    const parts = card.name.split(/\s+/);
    return parts.length > 1 ? parts.slice(1).join(" ") : card.name;
  }

  // Club colours of the mini card, appended to the slot's own position style.
  function styled(style, card) {
    const theme = cardThemeStyle(card.clubId);
    return style ? style.replace(/"$/, `;${theme}"`) : ` style="${theme}"`;
  }

  function slotMarkup(zone, index, slot, card) {
    const label = slot ? slot.label : `R${index + 1}`;
    const offPosition = Boolean(card && slot && !canPlay(card, slot.label));
    const place = zone === "starters" ? `titulaire ${label}` : `remplaçant ${index + 1}`;
    const style = slot ? ` style="left:${slot.x}%;top:${slot.y}%"` : "";
    if (!card) {
      return `<button type="button" class="team-slot is-empty" data-zone="${zone}" data-index="${index}"${style} aria-label="Choisir un ${place}">
        <span class="team-slot-face" aria-hidden="true">+</span><span class="team-slot-name">${label}</span></button>`;
    }
    return `<button type="button" class="team-slot${offPosition ? " is-off-position" : ""}" data-zone="${zone}" data-index="${index}" data-rarity="${escapeHtml(card.rarity)}" data-club="${escapeHtml(card.clubId)}"${styled(style, card)}
        aria-label="${escapeHtml(card.name)}, ${card.rating}, ${place}${offPosition ? ", hors poste" : ""}. Cliquer pour remplacer, glisser pour échanger">
      <span class="team-slot-face">${kitMarkup(card, { crop: "mini" })}<b class="team-slot-rating">${card.rating}</b></span>
      <span class="team-slot-name">${escapeHtml(shortName(card))}</span>
      <span class="team-slot-badges">${ROLE_KEYS.filter((key) => zone === "starters" && roles[key] === card.id).map((key) => `<i title="${ROLE_BADGES[key][1]}">${ROLE_BADGES[key][0]}</i>`).join("")}</span>
      <span class="team-slot-own">${escapeHtml(positionLabel(card.position))}</span>
      <span class="team-slot-pos">${escapeHtml(label)}</span>
    </button>`;
  }

  function render() {
    renderRoster();
    const cards = cardsById();
    const slots = formationSlots(lineup.formation);
    formationSelect.value = lineup.formation;
    pitch.innerHTML = slots.map((slot, index) => slotMarkup("starters", index, slot, cards.get(lineup.starters[index]))).join("");
    benchEl.innerHTML = lineup.bench.map((id, index) => slotMarkup("bench", index, null, cards.get(id))).join("");
    const starters = lineup.starters.map((id) => cards.get(id)).filter(Boolean);
    const bench = lineup.bench.map((id) => cards.get(id)).filter(Boolean);
    const average = starters.length ? Math.round(starters.reduce((sum, card) => sum + card.rating, 0) / starters.length) : null;
    const off = lineup.starters.filter((id, index) => {
      const card = cards.get(id);
      return card && !canPlay(card, slots[index].label);
    }).length;
    summary.innerHTML = `
      <div><strong>${average ?? "—"}</strong><span>Note moyenne</span></div>
      <div><strong>${starters.length}/${STARTERS}</strong><span>Titulaires</span></div>
      <div><strong>${bench.length}/${BENCH}</strong><span>Remplaçants</span></div>
      <div class="${off ? "has-warning" : ""}"><strong>${off}</strong><span>Hors poste</span></div>`;
    modeTabs.hidden = !teamsOn();
    if (!teamsOn() && mode === "roles") setMode("lineup");
    if (mode === "roles") renderRoles();
    emptyHint.hidden = getCards().length > 0;
    clearButton.disabled = starters.length + bench.length === 0;
    autoButton.disabled = getCards().length === 0;
  }

  function setStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.toggle("is-error", isError);
  }

  // Saves are queued so quick successive edits reach the server in order.
  function persist() {
    const snapshot = { id: currentId, lineup: JSON.parse(JSON.stringify(lineup)) };
    setStatus("Enregistrement…");
    saving = saving.then(async () => {
      try {
        if (teamsOn()) {
          const saved = await requestJson(`/api/teams/${snapshot.id}`, { method: "PUT", body: JSON.stringify(snapshot.lineup) });
          teams = teams.map((team) => (team.id === saved.id ? saved : team));
        } else {
          await requestJson("/api/lineup", { method: "PUT", body: JSON.stringify(snapshot.lineup) });
        }
        setStatus("Équipe enregistrée.");
      } catch (error) {
        setStatus(error.message, true);
        setToast(`Équipe non enregistrée : ${error.message}`, true);
        // The server refused (e.g. the team is frozen for a match): show what it really has.
        await loadSaved();
      }
    });
  }

  const teamsOn = () => isTeamsEnabled();
  const currentTeam = () => teams.find((team) => team.id === currentId) || null;

  function adopt(saved) {
    const known = new Set(getCards().map((card) => card.id));
    const clean = (ids) => ids.map((id) => (known.has(id) ? id : null));
    lineup = { formation: saved.formation, starters: clean(saved.starters), bench: clean(saved.bench) };
    roles = cleanRoles(saved.roles || {}, lineup.starters);
  }

  function renderRoster() {
    rosterEl.hidden = !teamsOn();
    if (!teamsOn()) return;
    const team = currentTeam();
    teamTabs.innerHTML = teams.map((item) => `<button type="button" class="team-tab${item.id === currentId ? " is-active" : ""}" data-team="${escapeHtml(item.id)}" aria-pressed="${item.id === currentId}">
      <span>${escapeHtml(item.name)}</span>${item.isLeague ? '<b class="team-tab-league">Ligue</b>' : ""}</button>`).join("");
    newButton.disabled = teams.length >= 10;
    leagueButton.hidden = !team || team.isLeague;
    leagueButton.textContent = "Utiliser pour la ligue";
    renameButton.disabled = !team;
    copyButton.disabled = !team || teams.length >= 10;
    deleteButton.disabled = !team || team.isLeague;
    deleteButton.title = team?.isLeague ? "Choisis une autre équipe pour la ligue avant de supprimer celle-ci." : "";
    heading.textContent = team ? `${team.name}.` : "Ton onze de départ.";
  }

  async function loadSaved() {
    try {
      if (teamsOn()) {
        let list = (await requestJson("/api/teams")).teams;
        if (list.length === 0) list = [await requestJson("/api/teams", { method: "POST", body: JSON.stringify({ name: "Mon équipe" }) })];
        teams = list;
        if (!teams.some((team) => team.id === currentId)) currentId = (teams.find((team) => team.isLeague) || teams[0]).id;
        adopt(currentTeam());
      } else {
        adopt(await requestJson("/api/lineup"));
      }
      loaded = true;
      render();
      return true;
    } catch (error) {
      setStatus(error.message, true);
      setToast(`Impossible de charger l’équipe : ${error.message}`, true);
      return false;
    }
  }

  // Can this card (by id) stand on that spot? The bench has no position.
  function fitsSpot(id, zone, index) {
    if (!id || zone !== "starters") return true;
    const card = cardsById().get(id);
    const slot = formationSlots(lineup.formation)[index];
    return Boolean(card && slot && canPlay(card, slot.label));
  }
  const noFit = (id) => `${cardsById().get(id)?.name || "Ce joueur"} ne peut pas jouer à ce poste.`;

  function update(next) {
    lineup = next;
    roles = cleanRoles(roles, lineup.starters);
    render();
    persist();
  }

  // --- picker -----------------------------------------------------------------------
  function usedPlayers() {
    const cards = cardsById();
    const used = new Map();
    for (const zone of ["starters", "bench"]) {
      lineup[zone].forEach((id, index) => {
        const card = cards.get(id);
        if (card) used.set(card.playerId, { id, zone, index });
      });
    }
    return used;
  }

  function renderPicker() {
    const query = pickerSearch.value.trim().toLocaleLowerCase("fr");
    const group = pickerGroup.value;
    const used = usedPlayers();
    const current = lineup[target.zone][target.index];
    // For a starter slot, players of that exact position come first, then the rest of the same line.
    const slot = target.zone === "starters" ? formationSlots(lineup.formation)[target.index] : null;
    const wanted = slot ? SLOT_POSITION[slot.label] : null;
    const closeness = (card) => (wanted && card.position === wanted ? 0 : slot && groupOf(card.position) === slot.group ? 1 : 2);
    const rows = getCards()
      .filter((card) => !slot || canPlay(card, slot.label))
      .filter((card) => !group || card.position === group)
      .filter((card) => !query || [card.name, card.club, card.edition].some((value) => value.toLocaleLowerCase("fr").includes(query)))
      .sort((a, b) => closeness(a) - closeness(b) || b.rating - a.rating || a.name.localeCompare(b.name, "fr"));
    const shown = rows.slice(0, PICKER_LIMIT);
    pickerList.innerHTML = shown.map((card) => {
      const holder = used.get(card.playerId);
      // The same player in another season cannot be added, unless that card is the one being replaced.
      const blocked = Boolean(holder && holder.id !== card.id && holder.id !== current);
      const where = holder && holder.id === card.id
        ? `<em>${holder.zone === "starters" ? "Titulaire" : "Remplaçant"}${holder.id === current ? " ici" : ""}</em>`
        : blocked ? "<em>Joueur déjà aligné</em>" : "";
      return `<li><button type="button" class="team-pick" data-card="${escapeHtml(card.id)}" data-rarity="${escapeHtml(card.rarity)}"${blocked ? " disabled" : ""}>
        <b>${card.rating}</b>
        <span><strong>${escapeHtml(card.name)}</strong><small>${escapeHtml(card.edition)} · ${escapeHtml(card.club)}</small></span>
        <span class="team-pick-pos">${escapeHtml(positionLabel(card.position))}</span>${where}</button></li>`;
    }).join("");
    if (rows.length === 0) {
      pickerList.innerHTML = `<li class="team-pick-empty">${getCards().length ? "Aucune carte ne correspond." : "Ouvre des packs pour avoir des cartes à aligner."}</li>`;
    } else if (rows.length > shown.length) {
      pickerList.insertAdjacentHTML("beforeend", `<li class="team-pick-empty">${rows.length - shown.length} autres cartes : affine la recherche.</li>`);
    }
  }

  function openPicker(zone, index) {
    target = { zone, index };
    const slots = formationSlots(lineup.formation);
    const slot = zone === "starters" ? slots[index] : null;
    pickerTitle.textContent = zone === "starters" ? `Titulaire · ${slot.label}` : `Remplaçant ${index + 1}`;
    pickerSearch.value = "";
    pickerGroup.value = "";
    pickerRemove.hidden = !lineup[zone][index];
    renderPicker();
    if (!dialog.open) dialog.showModal();
    // On a phone the keyboard would hide the list of players: the search is only focused with a mouse.
    if (!window.matchMedia?.("(pointer: coarse)").matches) pickerSearch.focus();
  }

  function closePicker() {
    if (dialog.open) dialog.close();
    target = null;
  }

  // --- fiche en survol (souris uniquement) -------------------------------------------
  // Quand la souris reste sur une carte, une petite fiche donne les infos principales du joueur.
  const hoverCard = document.createElement("div");
  hoverCard.className = "team-hovercard";
  hoverCard.hidden = true;
  hoverCard.setAttribute("role", "tooltip");
  document.body.append(hoverCard);
  let hoverTimer = null;
  let hoverSlot = null;
  let hoverCardId = null;
  let leaveTimer = null;

  function hideHoverCard() {
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    hoverTimer = null;
    leaveTimer = null;
    hoverCardId = null;
    hoverSlot = null;
    hoverCard.hidden = true;
  }

  function showHoverCard(slot) {
    const card = cardsById().get(lineup[slot.dataset.zone]?.[Number(slot.dataset.index)]);
    if (!card) return;
    const stats = (card.position === "GK" ? GOALKEEPER_STATS : OUTFIELD_STATS)
      .map(([key, label]) => `<div><dt>${label}</dt><dd>${card.stats?.[key] ?? "–"}</dd></div>`).join("");
    const played = playedPositions(card);
    hoverCard.innerHTML = `
      <p class="team-hovercard-edition">${escapeHtml(card.edition)} · ${escapeHtml(positionLabel(card.position))}</p>
      <h4>${escapeHtml(card.name)} <b>${card.rating}</b></h4>
      <p class="team-hovercard-meta">${escapeHtml(card.club)} · ${escapeHtml(card.league)} · ${escapeHtml(card.nationality)}</p>
      ${played.length > 1 ? `<p class="team-hovercard-played"><span>Postes joués</span>${played.map((code, index) => `<i class="${index === 0 ? "is-main" : ""}" title="${escapeHtml(positionName(code))}">${escapeHtml(positionLabel(code))}</i>`).join("")}</p>` : ""}
      <dl class="team-hovercard-stats">${stats}</dl>
      <button type="button" class="team-hovercard-sheet" data-hover-sheet>Voir Fiche <span aria-hidden="true">↗</span></button>`;
    hoverCardId = card.id;
    hoverCard.hidden = false;
    // Next to the card, flipped to the other side when it would leave the window.
    const rect = slot.getBoundingClientRect();
    const box = hoverCard.getBoundingClientRect();
    const margin = 10;
    const gap = 2; // almost touching the slot, so the mouse can reach the button
    let left = rect.right + gap;
    if (left + box.width > window.innerWidth - margin) left = rect.left - gap - box.width;
    left = Math.max(margin, Math.min(left, window.innerWidth - box.width - margin));
    const top = Math.max(margin, Math.min(rect.top + rect.height / 2 - box.height / 2, window.innerHeight - box.height - margin));
    hoverCard.style.left = `${left}px`;
    hoverCard.style.top = `${top}px`;
    hoverSlot = slot;
  }

  root.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse") return;
    const slot = event.target.closest(".team-slot");
    if (slot && slot === hoverSlot) clearTimeout(leaveTimer);
    if (!slot || slot === hoverSlot || dialog.open) return;
    hideHoverCard();
    if (slot.classList.contains("is-empty")) return;
    hoverTimer = setTimeout(() => showHoverCard(slot), HOVER_DELAY_MS);
  });
  root.addEventListener("pointerout", (event) => {
    const slot = event.target.closest(".team-slot");
    if (!slot || slot.contains(event.relatedTarget) || hoverCard.contains(event.relatedTarget)) return;
    // A short grace period lets the mouse travel to the "Voir Fiche" button.
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(hideHoverCard, 250);
  });
  hoverCard.addEventListener("pointerenter", () => clearTimeout(leaveTimer));
  hoverCard.addEventListener("pointerleave", (event) => {
    if (hoverSlot && hoverSlot.contains(event.relatedTarget)) return;
    hideHoverCard();
  });
  hoverCard.addEventListener("click", (event) => {
    if (!event.target.closest("[data-hover-sheet]")) return;
    const id = hoverCardId;
    hideHoverCard();
    if (id) onOpenCard(id);
  });
  root.addEventListener("pointerdown", hideHoverCard);
  document.addEventListener("scroll", hideHoverCard, true);

  // --- roles tab ---------------------------------------------------------------------
  function renderRoles() {
    const cards = cardsById();
    const slots = formationSlots(lineup.formation);
    const starters = lineup.starters.map((id, index) => ({ card: cards.get(id), label: slots[index].label })).filter((entry) => entry.card);
    if (!starters.length) {
      rolesEl.innerHTML = `<p class="empty-state">Place d’abord des titulaires dans l’onglet Composition.</p>`;
      return;
    }
    rolesEl.innerHTML = ROLE_KEYS.map((key) => `
      <label class="team-role">
        <span class="team-role-name">${ROLE_LABELS[key]}</span>
        <select data-role="${key}">
          <option value="">${key === "captain" ? "Aucun capitaine" : "Choisi par le match"}</option>
          ${starters.map(({ card, label }) => `<option value="${escapeHtml(card.id)}"${roles[key] === card.id ? " selected" : ""}>${escapeHtml(label)} · ${escapeHtml(card.name)} (${card.rating})</option>`).join("")}
        </select>
      </label>`).join("") + `<p class="team-roles-note">Sans choix, le match prend le joueur le plus à même de tirer. Si ton tireur est sorti (blessé ou expulsé), un autre prend sa place.</p>`;
  }

  function setMode(next) {
    mode = next;
    modeTabs.querySelectorAll("[data-mode]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.mode === mode)));
    layoutEl.hidden = mode === "roles";
    rolesEl.hidden = mode !== "roles";
    if (mode === "roles") renderRoles();
  }
  modeTabs.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (button) setMode(button.dataset.mode);
  });
  rolesEl.addEventListener("change", async (event) => {
    const select = event.target.closest("[data-role]");
    if (!select || !currentTeam()) return;
    const before = roles;
    roles = { ...roles };
    if (select.value) roles[select.dataset.role] = select.value; else delete roles[select.dataset.role];
    render();
    setStatus("Enregistrement…");
    saving = saving.then(async () => {
      try {
        const saved = await requestJson(`/api/teams/${currentId}/roles`, { method: "PUT", body: JSON.stringify({ captain: roles.captain ?? null, freeKick: roles.freeKick ?? null, penalty: roles.penalty ?? null }) });
        teams = teams.map((team) => (team.id === saved.id ? saved : team));
        setStatus("Rôles enregistrés.");
      } catch (error) {
        roles = before;
        render();
        setStatus(error.message, true);
        setToast(`Rôles non enregistrés : ${error.message}`, true);
        renderRoles();
      }
    });
  });

  // --- events -----------------------------------------------------------------------
  // Click on a card = pick a replacement from the collection. Drag a card onto another spot = swap them.
  const DRAG_DISTANCE = 6;
  let drag = null;
  let ignoreClick = false;

  function slotAt(x, y) {
    return document.elementsFromPoint(x, y).map((el) => el.closest?.(".team-slot")).find((el) => el && root.contains(el)) || null;
  }

  function endDrag() {
    if (!drag) return;
    drag.ghost?.remove();
    drag.source.classList.remove("is-dragging");
    root.querySelectorAll(".is-drop-target").forEach((el) => el.classList.remove("is-drop-target"));
    root.classList.remove("is-dragging-card");
    drag = null;
  }

  root.addEventListener("pointerdown", (event) => {
    const slot = event.target.closest(".team-slot");
    if (!slot || slot.classList.contains("is-empty") || (event.pointerType === "mouse" && event.button !== 0)) return;
    drag = { source: slot, id: event.pointerId, x: event.clientX, y: event.clientY, started: false, ghost: null, over: null };
  });

  document.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.started) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_DISTANCE) return;
      drag.started = true;
      const rect = drag.source.getBoundingClientRect();
      drag.ghost = drag.source.cloneNode(true);
      drag.ghost.classList.add("team-drag-ghost");
      drag.ghost.removeAttribute("style");
      drag.ghost.style.cssText = `width:${rect.width}px;height:${rect.height}px;`;
      document.body.append(drag.ghost);
      drag.source.classList.add("is-dragging");
      root.classList.add("is-dragging-card");
      hideHoverCard();
    }
    event.preventDefault();
    drag.ghost.style.left = `${event.clientX}px`;
    drag.ghost.style.top = `${event.clientY}px`;
    const over = slotAt(event.clientX, event.clientY);
    const next = over && over !== drag.source ? over : null;
    if (next !== drag.over) {
      drag.over?.classList.remove("is-drop-target");
      next?.classList.add("is-drop-target");
      drag.over = next;
    }
  }, { passive: false });

  document.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { started, source, over } = drag;
    endDrag();
    if (!started) return;
    ignoreClick = true;
    setTimeout(() => { ignoreClick = false; }, 0);
    if (!over) return;
    const from = { zone: source.dataset.zone, index: Number(source.dataset.index) };
    const to = { zone: over.dataset.zone, index: Number(over.dataset.index) };
    const moving = lineup[from.zone][from.index];
    const other = lineup[to.zone][to.index];
    const bad = !fitsSpot(moving, to.zone, to.index) ? moving : !fitsSpot(other, from.zone, from.index) ? other : null;
    if (bad) return setStatus(noFit(bad), true);
    update(swapSlots(lineup, from, to));
  });
  document.addEventListener("pointercancel", endDrag);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") endDrag(); });

  root.addEventListener("click", (event) => {
    const slot = event.target.closest(".team-slot");
    if (!slot || ignoreClick) return;
    openPicker(slot.dataset.zone, Number(slot.dataset.index));
  });
  pickerList.addEventListener("click", (event) => {
    const pick = event.target.closest(".team-pick");
    if (!pick || !target) return;
    const { zone, index } = target;
    closePicker();
    // A card already in the team swaps with the spot's occupant: the occupant must fit the freed spot.
    const from = findCard(lineup, pick.dataset.card);
    const displaced = lineup[zone][index];
    if (from && displaced && !fitsSpot(displaced, from.zone, from.index)) return setStatus(noFit(displaced), true);
    update(placeCard(lineup, zone, index, pick.dataset.card));
  });
  pickerRemove.addEventListener("click", () => {
    const { zone, index } = target;
    closePicker();
    update(removeCard(lineup, zone, index));
  });
  pickerClose.addEventListener("click", closePicker);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) closePicker(); });
  pickerSearch.addEventListener("input", renderPicker);
  pickerGroup.addEventListener("change", renderPicker);
  formationSelect.addEventListener("change", () => update(regroupLineup(lineup, formationSelect.value, (id, label) => { const card = cardsById().get(id); return Boolean(card && canPlay(card, label)); })));
  autoButton.addEventListener("click", () => {
    const next = autoLineup(getCards(), lineup.formation);
    update(next);
    const filled = next.starters.filter(Boolean).length;
    setToast(filled === STARTERS ? "Équipe remplie avec tes meilleurs joueurs à chaque poste." : `Équipe remplie : ${filled}/${STARTERS} titulaires, il te manque des joueurs à certains postes.`);
  });
  clearButton.addEventListener("click", () => update({ ...emptyLineup(), formation: lineup.formation }));

  async function teamAction(task) {
    try {
      await saving;
      await task();
    } catch (error) {
      setToast(error.message, true);
    }
  }

  teamTabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-team]");
    if (!tab || tab.dataset.team === currentId) return;
    teamAction(async () => {
      currentId = tab.dataset.team;
      adopt(currentTeam());
      setStatus("");
      render();
    });
  });
  leagueButton.addEventListener("click", () => teamAction(async () => {
    const saved = await requestJson(`/api/teams/${currentId}/league`, { method: "POST" });
    teams = teams.map((team) => ({ ...team, isLeague: team.id === saved.id }));
    render();
    setToast(`« ${saved.name} » jouera ta ligue.`);
  }));
  deleteButton.addEventListener("click", () => teamAction(async () => {
    const team = currentTeam();
    if (!team || !window.confirm(`Supprimer l’équipe « ${team.name} » ?`)) return;
    await requestJson(`/api/teams/${team.id}`, { method: "DELETE" });
    teams = teams.filter((item) => item.id !== team.id);
    currentId = (teams.find((item) => item.isLeague) || teams[0]).id;
    adopt(currentTeam());
    render();
    setToast("Équipe supprimée.");
  }));

  function openNameDialog(mode) {
    nameMode = mode;
    nameTitle.textContent = mode === "rename" ? "Renommer l’équipe" : mode === "copy" ? "Dupliquer l’équipe" : "Nouvelle équipe";
    nameInput.value = mode === "rename" ? currentTeam().name : mode === "copy" ? `${currentTeam().name} 2`.slice(0, 30) : `Équipe ${teams.length + 1}`;
    nameDialog.showModal();
    nameInput.select();
  }
  newButton.addEventListener("click", () => openNameDialog("new"));
  renameButton.addEventListener("click", () => openNameDialog("rename"));
  copyButton.addEventListener("click", () => openNameDialog("copy"));
  root.querySelector("#teamNameCancel").addEventListener("click", () => nameDialog.close());
  nameForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    const mode = nameMode;
    nameDialog.close();
    teamAction(async () => {
      if (mode === "rename") {
        const saved = await requestJson(`/api/teams/${currentId}/rename`, { method: "POST", body: JSON.stringify({ name }) });
        teams = teams.map((team) => (team.id === saved.id ? saved : team));
      } else {
        const body = mode === "copy" ? { name, copyFrom: currentId } : { name };
        const created = await requestJson("/api/teams", { method: "POST", body: JSON.stringify(body) });
        teams = [...teams, created];
        currentId = created.id;
        adopt(created);
        setToast(`Équipe « ${created.name} » créée.`);
      }
      render();
    });
  });

  formationSelect.innerHTML = FORMATION_ORDER.map((name) => `<option value="${name}">${name}</option>`).join("");
  fillPositionSelect(pickerGroup);

  return {
    // Loads the saved team the first time, then just redraws (the collection may have changed).
    async show() {
      render();
      if (loaded) return;
      await loadSaved();
    },
    reset() {
      loaded = false;
      teams = [];
      currentId = null;
      lineup = emptyLineup();
    }
  };
}
