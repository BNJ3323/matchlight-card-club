// One-time gifts (the Pack de Noël): offered at the next login once the server says one is waiting.
// The server decides when a gift opens and who gets it; this only asks, shows a small window and collects.
export function createGift({ requestJson, setToast, onOpen }) {
  const dialog = document.querySelector("#giftDialog");
  const title = dialog.querySelector("#giftTitle");
  const button = dialog.querySelector("#giftClaim");
  const closeButton = dialog.querySelector("[data-close]");
  let current = null;
  let busy = false;
  let closed = () => {};

  async function claim() {
    if (busy || !current) return;
    busy = true;
    button.disabled = true;
    try {
      const result = await requestJson("/api/gift/claim", { method: "POST", body: JSON.stringify({ gift: current.id }) });
      dialog.close();
      onOpen(result, current);
    } catch (error) {
      setToast(error.message || "Cadeau indisponible.", true);
      button.disabled = false;
    } finally {
      busy = false;
    }
  }

  button.addEventListener("click", claim);
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => closed());

  // Resolves once the window is closed (straight away when no gift is waiting).
  async function promptIfNeeded() {
    try {
      current = (await requestJson("/api/gift"))?.gift || null;
    } catch {
      return;
    }
    if (!current) return;
    title.textContent = "Joyeux Noël !";
    button.textContent = `Ouvrir mon ${current.name}`;
    button.disabled = false;
    await new Promise((resolve) => {
      closed = resolve;
      dialog.showModal();
      button.focus();
    });
  }

  return { promptIfNeeded };
}
