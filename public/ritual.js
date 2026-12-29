import { sfx } from "./sound.js";
// Pack opening ritual: walk the stadium tunnel, tear the pack, turn the three cards one by one.
// The pack is only opened (and paid for) once the tear is done, so cancelling before costs nothing.

const GLOW = { COMMON: "#eef3e8", RARE: "#3dff8a", ELITE: "#ffc533", ICONIC: "#9fefff", GALLERY: "#b98cff" };
const TEAR_DONE = 0.85;
const MIN_WAIT_MS = 900;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `salePrice(card)` gives what the game pays for a duplicate pulled from the pack (0 = not for sale) and
// `onSell(card)` makes the sale; the player picks, card by card, whether to sell.
export function createPackRitual({ renderCard, rarityLabel, appRoot, onReveal = () => {}, salePrice = () => 0, onSell = async () => {} }) {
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
  const sellButton = document.createElement("button");
  sellButton.type = "button";
  sellButton.className = "rt-sell";
  sellButton.hidden = true;
  mainButton.before(sellButton);
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fx = find(".rt-fx");
  let state = null;
  let drag = null;

  // --- sparks: a small additive particle burst drawn on a canvas over the scene -------------
  let sparks = [];
  let sparkFrame = 0;
  function burstAt(rect, color, count, { spread = 1, up = 0 } = {}) {
    if (reduced() || !rect) return;
    const box = root.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (fx.width !== Math.round(box.width * dpr)) { fx.width = Math.round(box.width * dpr); fx.height = Math.round(box.height * dpr); }
    const cx = rect.left + rect.width / 2 - box.left;
    const cy = rect.top + rect.height / 2 - box.top;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (1.5 + Math.random() * 7) * spread;
      sparks.push({
        x: cx + (Math.random() - .5) * rect.width * .5, y: cy + (Math.random() - .5) * rect.height * .2,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - up,
        life: 0, max: 34 + Math.random() * 44, size: 1.2 + Math.random() * 2.8, color
      });
    }
    if (!sparkFrame) sparkFrame = requestAnimationFrame(drawSparks);
  }
  function drawSparks() {
    const dpr = fx.width / (root.clientWidth || 1);
    const ctx = fx.getContext("2d");
    ctx.clearRect(0, 0, fx.width, fx.height);
    ctx.globalCompositeOperation = "lighter";
    sparks = sparks.filter((spark) => spark.life < spark.max);
    for (const spark of sparks) {
      spark.life += 1;
      spark.vx *= .965; spark.vy = spark.vy * .965 + .12;
      spark.x += spark.vx; spark.y += spark.vy;
      const fade = Math.max(0, 1 - spark.life / spark.max);
      ctx.globalAlpha = fade;
      ctx.fillStyle = spark.color;
      ctx.beginPath();
      ctx.arc(spark.x * dpr, spark.y * dpr, spark.size * fade * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
    sparkFrame = sparks.length ? requestAnimationFrame(drawSparks) : 0;
    if (!sparks.length) ctx.clearRect(0, 0, fx.width, fx.height);
  }

  // The pack leans toward the finger or cursor.
  root.addEventListener("pointermove", (event) => {
    if (state?.phase !== "tear" || reduced()) return;
    const box = root.getBoundingClientRect();
    root.style.setProperty("--tilt-x", `${(((event.clientX - box.left) / box.width) - .5) * 22}deg`);
    root.style.setProperty("--tilt-y", `${(-((event.clientY - box.top) / box.height) + .5) * 16}deg`);
  });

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
    delete root.dataset.lit;
    root.style.setProperty("--tilt-x", "0deg");
    root.style.setProperty("--tilt-y", "0deg");
    root.style.setProperty("--tear", "0");
    setGlow("COMMON");
    walk(0.04);
    pack.classList.remove("is-torn");
    deck.innerHTML = "";
    deck.hidden = true;
    pips.hidden = true;
    skipButton.hidden = true;
    cancelButton.hidden = false;
    sellButton.hidden = true;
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
    sfx("rip");
    burstAt(pack.getBoundingClientRect() && { left: pack.getBoundingClientRect().left, top: pack.getBoundingClientRect().top + pack.getBoundingClientRect().height * .14, width: pack.getBoundingClientRect().width, height: 4 }, "#eef3e8", 46, { spread: 1.1, up: 3 });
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
    state.shown = new Set();
    state.index = 0;
    state.flipped = false;
    state.phase = "cards";
    root.dataset.phase = "cards";
    deck.hidden = false;
    deck.innerHTML = state.cards.map((card, index) => `
      <div class="rt-card" data-index="${index}" data-rarity="${card.rarity}">
        <div class="rt-inner">
          <button type="button" class="rt-back" aria-label="Retourner la carte ${index + 1} sur ${state.cards.length}"><span class="rt-emblem" aria-hidden="true">\u2605</span><span class="rt-wordmark" aria-hidden="true">MATCHLIGHT</span></button>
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

  function updateSell() {
    const card = state?.phase === "cards" && state.flipped ? state.cards[state.index] : null;
    const price = card ? salePrice(card) : 0;
    sellButton.hidden = !(card && price > 0);
    if (sellButton.hidden) return;
    sellButton.disabled = Boolean(card.sold);
    sellButton.textContent = card.sold ? "Doublon vendu" : `Vendre ce doublon · +${price.toLocaleString("fr-FR")} crédits`;
  }

  sellButton.addEventListener("click", async () => {
    const card = state?.cards?.[state.index];
    if (!card || card.sold || !salePrice(card)) return;
    sellButton.disabled = true;
    try {
      await onSell(card);
      card.sold = true;
    } catch { /* the app shows the error; the card stays in the collection */ }
    updateSell();
  });

  function cueTop() {
    sellButton.hidden = true;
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
    announce(state.index);
    deck.querySelector(".rt-card.is-top").classList.add("is-flipped");
    sfx("reveal", card.rarity);
    setGlow(card.rarity);
    walk(clamp(0.2 + (state.index + 1) * 0.15 + (card.rarity === "ICONIC" ? 0.2 : card.rarity === "GALLERY" ? 0.17 : card.rarity === "ELITE" ? 0.15 : card.rarity === "RARE" ? 0.06 : 0), 0, 0.85));
    delete root.dataset.burst;
    void root.offsetWidth;
    root.dataset.burst = card.rarity;
    root.dataset.lit = card.rarity;
    burstAt(deck.getBoundingClientRect(), GLOW[card.rarity] || GLOW.COMMON, { COMMON: 16, RARE: 40, ELITE: 74, ICONIC: 120, GALLERY: 90 }[card.rarity] || 16, { spread: card.rarity === "ICONIC" ? 1.5 : 1, up: 1 });
    if (card.rarity !== "COMMON") navigator.vibrate?.(card.rarity === "ICONIC" ? [60, 40, 60, 40, 140] : card.rarity === "ELITE" ? [40, 40, 90] : 40);
    const label = rarityLabel(card);
    const spoken = label.charAt(0) + label.slice(1).toLowerCase();
    hint.textContent = `${spoken} · carte ${state.index + 1} sur ${state.cards.length}`;
    live.textContent = `Carte ${state.index + 1} sur ${state.cards.length} : ${card.name}, note ${card.rating}, ${label}.`;
    deck.querySelector(".rt-card.is-top .rt-face").removeAttribute("aria-hidden");
    layout();
    mainButton.textContent = last ? "Terminer" : "Carte suivante";
    mainButton.hidden = false;
    updateSell();
    setTimeout(() => state?.phase === "cards" && mainButton.focus({ preventScroll: true }), reduced() ? 0 : 500);
  }

  function next() {
    if (state?.phase !== "cards" || !state.flipped) return;
    if (state.index === state.cards.length - 1) return finish();
    state.index += 1;
    state.flipped = false;
    delete root.dataset.lit;
    layout();
    cueTop();
  }

  // Tells the app a card has been shown (once per card): that is when the big pulls are announced.
  function announce(index) {
    if (!state?.cards || state.shown.has(index)) return;
    state.shown.add(index);
    try { onReveal(state.cards[index], state.result); } catch { /* the announcement never gets in the way */ }
  }

  function finish() {
    if (!state || state.phase === "done" || !state.result) return;
    state.cards.forEach((_, index) => announce(index));
    state.phase = "done";
    sellButton.hidden = true;
    root.dataset.phase = "done";
    setGlow("COMMON");
    walk(1);
    setTimeout(() => end(state.result), reduced() ? 0 : 450);
  }

  // --- controls ------------------------------------------------------------------------
  deck.addEventListener("click", (event) => {
    if (event.target.closest(".rt-card.is-top .rt-back")) flip();
    // Touching a card that is already turned goes on to the next one.
    else if (state?.flipped && event.target.closest(".rt-card.is-top.is-flipped")) next();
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
