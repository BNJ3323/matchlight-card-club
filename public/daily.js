// Daily login reward: a seven-day calendar shown once a day, with a single button to collect.
export function createDailyReward({ requestJson, setToast, onClaim = () => {} }) {
  const dialog = document.querySelector("#dailyDialog");
  const days = dialog.querySelector("#dailyDays");
  const button = dialog.querySelector("#dailyClaim");
  const note = dialog.querySelector("#dailyNote");
  const closeButton = dialog.querySelector("[data-close]");
  let status = null;
  let busy = false;
  let closed = () => {};

  function render(current, { claimed }) {
    days.innerHTML = current.rewards.map((reward, index) => {
      const day = index + 1;
      const state = day < current.day || (day === current.day && claimed) ? "is-done" : day === current.day ? "is-today" : "";
      return `<li class="daily-day ${state}" data-day="${day}"${day === current.day ? ' aria-current="step"' : ""}>
        <span class="daily-day-label">Jour ${day}</span>
        <strong>${reward.toLocaleString("fr-FR")}</strong>
        <span class="daily-day-unit">crédits</span>
      </li>`;
    }).join("");
    button.disabled = claimed;
    button.textContent = claimed ? "Déjà récupéré aujourd’hui" : `Récupérer ${current.reward.toLocaleString("fr-FR")} crédits`;
    note.textContent = claimed
      ? "Reviens demain pour continuer ta série."
      : current.day === 1
        ? "Connecte-toi chaque jour : la récompense grimpe jusqu’à 500 crédits le septième jour."
        : `Série en cours : jour ${current.day} sur 7. Un jour manqué remet la série à zéro.`;
  }

  async function claim() {
    if (busy || !status) return;
    busy = true;
    button.disabled = true;
    try {
      const result = await requestJson("/api/daily/claim", { method: "POST", body: "{}" });
      status = { ...status, day: result.day, reward: result.reward || status.reward };
      render(status, { claimed: true });
      if (result.claimed) setToast(`+${result.reward.toLocaleString("fr-FR")} crédits : jour ${result.day} de ta série.`);
      onClaim(result);
      window.setTimeout(() => dialog.open && dialog.close(), 1400);
    } catch (error) {
      setToast(error.message || "Récompense indisponible.", true);
      button.disabled = false;
    } finally {
      busy = false;
    }
  }

  button.addEventListener("click", claim);
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => closed());

  // Resolves when the player has dismissed the calendar (or straight away when there is nothing to collect).
  async function promptIfNeeded() {
    try {
      status = await requestJson("/api/daily");
    } catch {
      return;
    }
    if (status.claimedToday) return;
    render(status, { claimed: false });
    await new Promise((resolve) => {
      closed = resolve;
      dialog.showModal();
      button.focus();
    });
  }

  return { promptIfNeeded };
}
