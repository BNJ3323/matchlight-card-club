// Pack opening ritual: walk the stadium tunnel, tear the pack, turn the three cards one by one.
// The pack is only opened (and paid for) once the tear is done, so cancelling before costs nothing.

const GLOW = { COMMON: "#eef3e8", RARE: "#6fe39a", ELITE: "#ffc94d", ICONIC: "#9fefff" };
const TEAR_DONE = 0.85;
const MIN_WAIT_MS = 900;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPackRitual({ renderCard, rarityLabel, appRoot }) {
  const root = document.querySelector("#packRitual");
  const find = (selector) => root.querySelector(selector);
  const pack = find(".rt-pack");
  const strip = find(".rt-strip");
  const deck = find(".rt-deck");
  const hint = find("#rtHint");
  const live = find("#rtLive");
  const pips = find(".rt-pips");
  const mainButton = find('[data-rt="main"]');
  const cancelButton = find('[data-rt="cancel"]');
  const skipButton = find('[data-rt="skip"]');
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let state = null;
  let drag = null;

  const setDepth = (value) => root.style.setProperty("--depth", String(value));
  const setGlow = (rarity) => root.style.setProperty("--glow", GLOW[rarity] || GLOW.COMMON);
  const setRing = (depth) => root.style.setProperty("--ring", `${((depth * 900) % 96).toFixed(1)}px`);
  function walk(depth) {
    setDepth(depth);
    setRing(depth);
  }
  function setTear(value) {
    state.tear = value;
    root.style.setProperty("--tear", String(value));
    walk(0.04 + value * 0.06);
  }

  function resetScene() {
    root.dataset.phase = "tear";
    delete root.dataset.burst;
    root.style.setProperty("--tear", "0");
    setGlow("COMMON");
    walk(0.04);
    pack.classList.remove("is-torn");
    deck.innerHTML = "";
    deck.hidden = true;
    pips.hidden = true;
    skipButton.hidden = true;
    cancelButton.hidden = false;
    mainButton.hidden = false;
    mainButton.textContent = "Déchirer le pack";
    hint.textContent = "Fais glisser le haut du pack vers la droite pour le déchirer.";
  }

  const packName = find(".rt-pack-name");
  const packFoot = find(".rt-pack-foot span");
  function label(pack) {
    root.dataset.pack = pack.id;
    packName.textContent = pack.name;
    packFoot.textContent = `${pack.size} ${pack.size > 1 ? "joueurs" : "joueur"}`;
  }

  function show() {
    root.hidden = false;
    appRoot.inert = true;
    document.body.classList.add("rt-lock");
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("is-open")));
    mainButton.focus({ preventScroll: true });
  }

  function hide() {
    root.classList.remove("is-open");
    appRoot.inert = false;
    document.body.classList.remove("rt-lock");
    const opener = state?.opener;
    setTimeout(() => { root.hidden = true; }, reduced() ? 0 : 450);
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  }

  function end(result, error) {
    const finished = state;
    state = null;
    hide();
    if (error) finished.reject(error);
    else finished.resolve(result);
  }

  // --- tearing -------------------------------------------------------------------------
  strip.addEventListener("pointerdown", (event) => {
    if (state?.phase !== "tear") return;
    drag = { id: event.pointerId, x: event.clientX, width: pack.getBoundingClientRect().width };
    strip.setPointerCapture(event.pointerId);
    root.classList.add("is-dragging");
  });
  strip.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    setTear(clamp((event.clientX - drag.x) / (drag.width * 0.75), 0, 1));
  });
  const release = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    root.classList.remove("is-dragging");
    if (state.tear >= TEAR_DONE) completeTear();
    else setTear(0);
  };
  strip.addEventListener("pointerup", release);
  strip.addEventListener("pointercancel", release);

  function completeTear() {
    if (state.phase !== "tear") return;
    state.phase = "wait";
    root.dataset.phase = "wait";
    setTear(1);
    pack.classList.add("is-torn");
    cancelButton.hidden = true;
    mainButton.hidden = true;
    hint.textContent = "Ouverture du pack…";
    navigator.vibrate?.(25);
    const wait = reduced() ? 0 : MIN_WAIT_MS;
    Promise.all([Promise.resolve().then(() => state.open()), delay(wait)])
      .then(([result]) => reveal(result))
      .catch((error) => end(null, error));
  }

  // --- cards ---------------------------------------------------------------------------
  function reveal(result) {
    state.result = result;
    state.cards = result.cards;
    state.index = 0;
    state.flipped = false;
    state.phase = "cards";
    root.dataset.phase = "cards";
    deck.hidden = false;
    deck.innerHTML = state.cards.map((card, index) => `
      <div class="rt-card" data-index="${index}" data-rarity="${card.rarity}">
        <div class="rt-inner">
          <button type="button" class="rt-back" aria-label="Retourner la carte ${index + 1} sur ${state.cards.length}"></button>
          <div class="rt-face" aria-hidden="true">${renderCard(card)}</div>
        </div>
      </div>`).join("");
    pips.innerHTML = state.cards.map(() => "<span></span>").join("");
    pips.hidden = false;
    skipButton.hidden = false;
    walk(0.16);
    layout();
    requestAnimationFrame(() => deck.querySelectorAll(".rt-card").forEach((el) => el.classList.add("is-in")));
    cueTop();
  }

  function layout() {
    deck.querySelectorAll(".rt-card").forEach((el, index) => {
      const offset = index - state.index;
      el.style.setProperty("--k", String(Math.min(2, Math.max(0, offset))));
      el.classList.toggle("is-gone", offset < 0);
      el.classList.toggle("is-top", offset === 0);
      const back = el.querySelector(".rt-back");
      back.tabIndex = offset === 0 && !state.flipped ? 0 : -1;
      back.disabled = offset !== 0;
    });
    pips.querySelectorAll("span").forEach((el, index) => {
      el.classList.toggle("is-done", index < state.index || (index === state.index && state.flipped));
      el.classList.toggle("is-current", index === state.index && !state.flipped);
    });
  }

  function cueTop() {
    setGlow("COMMON");
    hint.textContent = state.index === 0 ? "Touche la carte pour la retourner." : `Carte ${state.index + 1} sur ${state.cards.length}. Touche pour retourner.`;
    mainButton.hidden = true;
    deck.querySelector(".rt-card.is-top .rt-back")?.focus({ preventScroll: true });
  }

  function flip() {
    if (state?.phase !== "cards" || state.flipped) return;
    const card = state.cards[state.index];
    const last = state.index === state.cards.length - 1;
    state.flipped = true;
    deck.querySelector(".rt-card.is-top").classList.add("is-flipped");
    setGlow(card.rarity);
    walk(clamp(0.2 + (state.index + 1) * 0.15 + (card.rarity === "ICONIC" ? 0.2 : card.rarity === "ELITE" ? 0.15 : card.rarity === "RARE" ? 0.06 : 0), 0, 0.85));
    delete root.dataset.burst;
    void root.offsetWidth;
    root.dataset.burst = card.rarity;
    if (card.rarity !== "COMMON") navigator.vibrate?.(card.rarity === "ICONIC" ? [60, 40, 60, 40, 140] : card.rarity === "ELITE" ? [40, 40, 90] : 40);
    const label = rarityLabel(card);
    const spoken = label.charAt(0) + label.slice(1).toLowerCase();
    hint.textContent = `${spoken} · carte ${state.index + 1} sur ${state.cards.length}`;
    live.textContent = `Carte ${state.index + 1} sur ${state.cards.length} : ${card.name}, note ${card.rating}, ${label}.`;
    deck.querySelector(".rt-card.is-top .rt-face").removeAttribute("aria-hidden");
    layout();
    mainButton.textContent = last ? "Terminer" : "Carte suivante";
    mainButton.hidden = false;
    setTimeout(() => state?.phase === "cards" && mainButton.focus({ preventScroll: true }), reduced() ? 0 : 500);
  }

  function next() {
    if (state?.phase !== "cards" || !state.flipped) return;
    if (state.index === state.cards.length - 1) return finish();
    state.index += 1;
    state.flipped = false;
    layout();
    cueTop();
  }

  function finish() {
    if (!state || state.phase === "done" || !state.result) return;
    state.phase = "done";
    root.dataset.phase = "done";
    setGlow("COMMON");
    walk(1);
    setTimeout(() => end(state.result), reduced() ? 0 : 450);
  }

  // --- controls ------------------------------------------------------------------------
  deck.addEventListener("click", (event) => {
    if (event.target.closest(".rt-card.is-top .rt-back")) flip();
  });
  mainButton.addEventListener("click", () => {
    if (state?.phase === "tear") {
      setTear(1);
      completeTear();
    } else if (state?.phase === "cards") {
      next();
    }
  });
  cancelButton.addEventListener("click", () => state?.phase === "tear" && end(null));
  skipButton.addEventListener("click", finish);
  root.addEventListener("keydown", (event) => {
    if (!state) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (state.phase === "tear") end(null);
      else if (state.phase === "cards") finish();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...root.querySelectorAll("button:not([hidden]):not(:disabled):not([tabindex='-1'])")]
      .filter((el) => el.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  return {
    // Resolves with what `open()` returned once the player has seen the cards (or skipped),
    // with null if they cancelled before tearing, and rejects if opening the pack failed.
    play({ open, pack = { id: "standard", name: "Jour de match", size: 3 } }) {
      if (state) return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        state = { phase: "tear", tear: 0, open, resolve, reject, opener: document.activeElement, cards: [], index: 0, flipped: false, result: null };
        resetScene();
        label(pack);
        show();
      });
    }
  };
}
