// The pseudo dialog: asked at the first sign-in after the feature shipped (and for every new
// account) until the player either picks a pseudo or keeps the start of their e-mail address.
export function createProfileDialog({ requestJson, setToast, escapeHtml, onChange = () => {} }) {
  const dialog = document.querySelector("#profileDialog");
  const form = dialog.querySelector("#profileForm");
  const input = dialog.querySelector("#profileName");
  const keepButton = dialog.querySelector("#profileKeep");
  const feedback = dialog.querySelector("#profileFeedback");
  const intro = dialog.querySelector("#profileIntro");
  const closeButton = dialog.querySelector("[data-close]");
  let profile = null;
  let busy = false;

  function setBusy(value) {
    busy = value;
    form.querySelectorAll("button").forEach((button) => { button.disabled = value; });
    input.disabled = value;
  }

  function showError(message) {
    feedback.textContent = message;
    feedback.hidden = !message;
  }

  async function save(body) {
    if (busy) return;
    setBusy(true);
    showError("");
    try {
      profile = await requestJson("/api/profile", { method: "POST", body: JSON.stringify(body) });
      dialog.close();
      setToast(`Pseudo enregistré : ${profile.name}.`);
      onChange(profile);
    } catch (error) {
      showError(error.message);
      input.focus();
    } finally {
      setBusy(false);
    }
  }

  function show(first) {
    intro.textContent = first
      ? "C’est le nom que les autres joueurs voient dans la file d’attente, le classement et les matchs. Choisis un pseudo, ou garde le début de ton adresse e-mail."
      : "C’est le nom que les autres joueurs voient dans la file d’attente, le classement et les matchs.";
    input.value = profile.confirmed ? profile.name : "";
    keepButton.hidden = !first;
    keepButton.textContent = `Garder « ${profile.emailName} »`;
    closeButton.hidden = first;
    showError("");
    dialog.dataset.first = String(first);
    if (!dialog.open) dialog.showModal();
    input.focus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    save({ name: input.value });
  });
  keepButton.addEventListener("click", () => save({ keepEmail: true }));
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    // The first prompt can be dismissed with Escape: it simply comes back at the next sign-in.
    if (busy) event.preventDefault();
  });

  return {
    async promptIfNeeded() {
      try {
        profile = await requestJson("/api/profile");
        if (!profile.confirmed) show(true);
        return profile;
      } catch {
        return null; // the pseudo is never worth blocking the game
      }
    },
    async open() {
      try {
        profile = await requestJson("/api/profile");
        show(false);
      } catch (error) {
        setToast(error.message, true);
      }
    },
    get name() { return profile?.name ?? ""; }
  };
}
