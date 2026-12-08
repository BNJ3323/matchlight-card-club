// Every club must be linked to a Discord account: until it is, this dialog stays on screen.
const MESSAGES = {
  error: "La liaison avec Discord a échoué. Réessaie.",
  taken: "Ce compte Discord est déjà lié à un autre club."
};

export function createDiscordGate({ requestJson }) {
  const dialog = document.querySelector("#discordGate");
  const note = dialog.querySelector("#discordGateNote");
  // Escape must not close it: there is nothing to see behind it until the link is done.
  dialog.addEventListener("cancel", (event) => event.preventDefault());

  // Resolves to true when the account is linked (or when Discord is not required here).
  async function ensureLinked() {
    let status;
    try {
      status = await requestJson("/api/discord/status");
    } catch {
      return true; // an unreachable server is handled by the rest of the app
    }
    if (!status.enabled || status.linked) return true;
    const result = new URLSearchParams(location.search).get("discord");
    note.textContent = MESSAGES[result] || "";
    note.hidden = !MESSAGES[result];
    if (!dialog.open) dialog.showModal();
    return false;
  }

  return { ensureLinked };
}
