// Written chat under the home headline: everyone who is signed in sees the same room.
const POLL_MS = 4000;

export function createChat({ requestJson, setToast, escapeHtml, onBonus }) {
  const root = document.querySelector("#chatBox");
  const log = root.querySelector("#chatLog");
  const form = root.querySelector("#chatForm");
  const input = root.querySelector("#chatInput");
  let timer = null;
  let last = 0;
  let busy = false;
  let started = false;

  const clock = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const itemMarkup = (m) => `<li class="chat-line${m.mine ? " is-mine" : ""}"><time>${clock(m.at)}</time> <strong>${escapeHtml(m.name)}</strong> <span>${escapeHtml(m.body)}</span></li>`;

  async function poll() {
    if (busy || document.hidden || !root.offsetParent) return;
    busy = true;
    try {
      const { messages: received } = await requestJson(`/api/chat?after=${last}`);
      // Two checks can overlap (timer + sending): keep only what is really new.
      const messages = received.filter((m) => m.id > last);
      if (messages.length) {
        const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40 || !last;
        log.insertAdjacentHTML("beforeend", messages.map(itemMarkup).join(""));
        while (log.children.length > 120) log.firstElementChild.remove();
        last = messages[messages.length - 1].id;
        if (stick) log.scrollTop = log.scrollHeight;
      } else if (!started) {
        log.innerHTML = `<li class="chat-empty">Personne n’a encore écrit. Lance la discussion.</li>`;
      }
      if (messages.length) log.querySelector(".chat-empty")?.remove();
      started = true;
    } catch {
      // the next check tries again
    } finally {
      busy = false;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    input.disabled = true;
    try {
      const result = await requestJson("/api/chat", { method: "POST", body: JSON.stringify({ body }) });
      input.value = "";
      if (result.bonus) {
        setToast(`+${result.bonus} crédits (${result.uses}/${result.max})`);
        onBonus?.();
      }
      while (busy) await new Promise((resolve) => setTimeout(resolve, 50));
      await poll();
      log.scrollTop = log.scrollHeight;
    } catch (error) {
      setToast(error.message, true);
    } finally {
      input.disabled = false;
      input.focus();
    }
  });

  return {
    enable() {
      root.hidden = false;
      clearInterval(timer);
      timer = setInterval(poll, POLL_MS);
      poll();
    },
    disable() {
      root.hidden = true;
      clearInterval(timer);
      timer = null;
      last = 0;
      started = false;
      log.innerHTML = "";
    }
  };
}
