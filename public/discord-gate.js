// Linking a Discord account is optional: the dialog is offered once, "Plus tard" closes it, and the link
// stays available in the settings.
const SKIP_KEY = "matchlight.discordSkipped";
const MESSAGES = {
  error: "La liaison avec Discord a échoué. Réessaie.",
  taken: "Ce compte Discord est déjà lié à un autre club."
};

export function createDiscordGate({ requestJson }) {
  const dialog = document.querySelector("#discordGate");
  const note = dialog.querySelector("#discordGateNote");
  const section = document.querySelector("#settingsDiscord");
  const skip = () => { try { localStorage.setItem(SKIP_KEY, "1"); } catch { /* private mode */ } };
  const skipped = () => { try { return localStorage.getItem(SKIP_KEY) === "1"; } catch { return false; } };
  dialog.querySelector("[data-discord-later]").addEventListener("click", () => {
    skip();
    dialog.close();
  });
  dialog.addEventListener("cancel", skip);

  // The settings show the Discord state, with a link button while the account is not linked.
  function showInSettings(status) {
    if (!section) return;
    section.hidden = !status.enabled;
    section.querySelector("[data-discord-state]").textContent = status.linked
      ? `Compte lié${status.username ? ` : ${status.username}` : ""}.`
      : "Non lié : tu ne seras pas mentionné dans les messages Discord.";
    section.querySelector("[data-discord-link]").hidden = Boolean(status.linked);
  }

  // Always resolves to true: the game opens whether or not the account is linked.
  async function ensureLinked() {
    let status;
    try {
      status = await requestJson("/api/discord/status");
    } catch {
      return true; // an unreachable server is handled by the rest of the app
    }
    showInSettings(status);
    if (!status.enabled || status.linked) return true;
    const result = new URLSearchParams(location.search).get("discord");
    if (skipped() && !MESSAGES[result]) return true;
    note.textContent = MESSAGES[result] || "";
    note.hidden = !MESSAGES[result];
    if (!dialog.open) dialog.showModal();
    return true;
  }

  return { ensureLinked };
}
