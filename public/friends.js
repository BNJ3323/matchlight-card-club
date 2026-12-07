// Friends: a button next to the credits opens the list, the request form (by pseudo) and the
// pending requests to accept or decline. The rules and limits live in the database.
const BADGE_REFRESH_MS = 60_000;

export function createFriendsView({ requestJson, setToast, escapeHtml }) {
  const button = document.querySelector("#friendsButton");
  const badge = document.querySelector("#friendsBadge");
  const dialog = document.querySelector("#friendsDialog");
  const body = dialog.querySelector("#friendsBody");
  const form = dialog.querySelector("#friendsForm");
  const input = dialog.querySelector("#friendsName");
  const feedback = dialog.querySelector("#friendsFeedback");
  const esc = escapeHtml;
  let data = { friends: [], incoming: [], outgoing: [] };
  let timer = null;
  let busy = false;

  function setBadge() {
    const count = data.incoming.length;
    badge.hidden = count === 0;
    badge.textContent = String(count);
    button.setAttribute("aria-label", count ? `Amis, ${count} demande${count > 1 ? "s" : ""} en attente` : "Amis");
  }

  function dot(online) {
    return `<span class="online-dot${online ? " is-online" : ""}" role="img" aria-label="${online ? "En ligne" : "Hors ligne"}" title="${online ? "En ligne" : "Hors ligne"}"></span>`;
  }

  function render() {
    const section = (title, rows, empty) => `<section class="friends-section"><h3>${title}</h3>${rows.length ? `<ul class="friends-list">${rows.join("")}</ul>` : `<p class="league-copy">${empty}</p>`}</section>`;
    const incoming = data.incoming.map((row) => `<li><span class="friends-name">${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="primary-button" data-accept="${esc(row.id)}">Accepter</button>
      <button type="button" class="team-clear" data-decline="${esc(row.id)}">Refuser</button></span></li>`);
    const friends = data.friends.map((row) => `<li><span class="friends-name">${dot(row.online)}${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="team-clear" data-remove="${esc(row.id)}" aria-label="Retirer ${esc(row.name)} de mes amis">Retirer</button></span></li>`);
    const outgoing = data.outgoing.map((row) => `<li><span class="friends-name">${esc(row.name)}</span>
      <span class="friends-actions"><button type="button" class="team-clear" data-remove="${esc(row.id)}" aria-label="Annuler la demande à ${esc(row.name)}">Annuler</button></span></li>`);
    body.innerHTML = (data.incoming.length ? section(`Demandes reçues (${data.incoming.length})`, incoming, "") : "")
      + section(`Mes amis (${data.friends.length})`, friends, "Pas encore d’ami. Envoie une demande avec son pseudo.")
      + (data.outgoing.length ? section("Demandes envoyées", outgoing, "") : "");
  }

  function showFeedback(message, isError = false) {
    feedback.textContent = message;
    feedback.hidden = !message;
    feedback.classList.toggle("is-ok", Boolean(message) && !isError);
  }

  async function refresh({ quiet = false } = {}) {
    try {
      data = await requestJson("/api/friends");
      setBadge();
      if (dialog.open) render();
    } catch (error) {
      if (!quiet) setToast(error.message, true);
    }
  }

  async function act(task) {
    if (busy) return;
    busy = true;
    try {
      await task();
      await refresh();
    } catch (error) {
      setToast(error.message, true);
    } finally {
      busy = false;
    }
  }

  button.addEventListener("click", async () => {
    showFeedback("");
    input.value = "";
    render();
    dialog.showModal();
    await refresh();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest("[data-close]")) return dialog.close();
    const accept = event.target.closest("[data-accept]");
    if (accept) return act(async () => {
      await requestJson(`/api/friends/${accept.dataset.accept}/accept`, { method: "POST", body: "{}" });
      setToast("Demande acceptée.");
    });
    const decline = event.target.closest("[data-decline]");
    if (decline) return act(async () => {
      await requestJson(`/api/friends/${decline.dataset.decline}/decline`, { method: "POST", body: "{}" });
      setToast("Demande refusée.");
    });
    const remove = event.target.closest("[data-remove]");
    if (remove && window.confirm("Retirer cette personne ?")) {
      act(async () => { await requestJson(`/api/friends/${remove.dataset.remove}`, { method: "DELETE" }); });
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (name.length < 3) return showFeedback("Entre le pseudo complet du joueur (3 à 20 caractères).", true);
    if (busy) return;
    busy = true;
    form.querySelector("button").disabled = true;
    try {
      const result = await requestJson("/api/friends/request", { method: "POST", body: JSON.stringify({ name }) });
      input.value = "";
      showFeedback(result.status === "accepted" ? `${result.name} t’avait déjà ajouté : vous êtes amis.` : `Demande envoyée à ${result.name}.`);
      await refresh();
    } catch (error) {
      showFeedback(error.message, true);
    } finally {
      busy = false;
      form.querySelector("button").disabled = false;
    }
  });

  return {
    enable() {
      button.hidden = false;
      refresh({ quiet: true });
      clearInterval(timer);
      timer = setInterval(() => refresh({ quiet: true }), BADGE_REFRESH_MS);
    },
    disable() {
      button.hidden = true;
      clearInterval(timer);
      timer = null;
      data = { friends: [], incoming: [], outgoing: [] };
      setBadge();
      if (dialog.open) dialog.close();
    }
  };
}
