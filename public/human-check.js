// "Are you human?" check, asked after every 10 packs. The question and its answer live on the server;
// this module only shows the question and sends the answer.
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
    ask() {
      if (resolveAsk) return Promise.resolve(false);
      return new Promise((resolve) => {
        resolveAsk = resolve;
        dialog.showModal();
        load();
      });
    }
  };
}
