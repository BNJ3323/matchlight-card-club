// "Are you human?" check, asked after every 10 packs. The question and its answer live on the server;
// this module only shows the question and sends the answer.
import { looksHuman } from "/human-signals.js";

// The page quietly counts real (trusted) clicks, key presses and pointer moves. When the check is due,
// those are sent to the server: if they look human nothing is shown, otherwise the question appears.
const seen = { trusted: 0, moves: 0 };
const startedAt = Date.now();
for (const type of ["pointerdown", "keydown", "touchstart", "wheel"]) {
  addEventListener(type, (event) => { if (event.isTrusted) seen.trusted += 1; }, { passive: true, capture: true });
}
addEventListener("pointermove", (event) => { if (event.isTrusted) { seen.moves += 1; if (seen.moves % 5 === 0) seen.trusted += 1; } }, { passive: true, capture: true });
const readSignals = () => ({ trusted: seen.trusted, moves: seen.moves, ageMs: Date.now() - startedAt, webdriver: navigator.webdriver === true });

export function createHumanCheck({ requestJson }) {
  const dialog = document.querySelector("#humanDialog");
  const form = dialog.querySelector("#humanForm");
  const question = dialog.querySelector("#humanQuestion");
  const input = dialog.querySelector("#humanAnswer");
  const feedback = dialog.querySelector("#humanFeedback");
  const submit = dialog.querySelector("#humanSubmit");
  let resolveAsk = null;

  function finish(result) {
    const done = resolveAsk;
    resolveAsk = null;
    if (dialog.open) dialog.close();
    if (done) done(result);
  }

  async function load() {
    submit.disabled = true;
    feedback.hidden = true;
    question.textContent = "…";
    try {
      question.textContent = (await requestJson("/api/human-check")).question;
      input.value = "";
      input.focus();
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    } finally {
      submit.disabled = false;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!input.value.trim()) return;
    submit.disabled = true;
    try {
      const result = await requestJson("/api/human-check", { method: "POST", body: JSON.stringify({ answer: Number(input.value) }) });
      if (result.ok) return finish(true);
      question.textContent = result.question;
      feedback.textContent = "Ce n’est pas la bonne réponse. Essaie avec cette nouvelle question.";
      feedback.hidden = false;
      input.value = "";
      input.focus();
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  dialog.querySelector("[data-close]").addEventListener("click", () => finish(false));
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); finish(false); });

  return {
    // Resolves true once the answer is right, false if the player closes the dialog.
    async ask() {
      if (resolveAsk) return false;
      if (looksHuman(readSignals())) {
        try {
          const result = await requestJson("/api/human-check", { method: "POST", body: JSON.stringify({ signals: readSignals() }) });
          if (result.ok) return true;
        } catch { /* fall back to the question */ }
      }
      return new Promise((resolve) => {
        resolveAsk = resolve;
        dialog.showModal();
        load();
      });
    }
  };
}
