import { setVisibleInterval } from "/ticker.js";
// Written chat under the home headline: everyone who is signed in sees the same room.
const POLL_MS = 4000;

export function createChat({ requestJson, setToast, escapeHtml, onBonus, onBuzz, onReward }) {
  const root = document.querySelector("#chatBox");
  const log = root.querySelector("#chatLog");
  const form = root.querySelector("#chatForm");
  const input = root.querySelector("#chatInput");
  let timer = null;
  let last = 0;
  let busy = false;
  let started = false;

  const clock = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  // Rocket: a full-screen blast that flies in, flashes and throws burning sparks.
  function explode() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:900;pointer-events:none";
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    document.body.append(canvas);
    document.body.animate([{ transform: "translate(0)" }, { transform: "translate(-9px,5px)" }, { transform: "translate(8px,-6px)" }, { transform: "translate(-5px,-4px)" }, { transform: "translate(0)" }], { duration: 600, delay: 450 });
    const ctx = canvas.getContext("2d");
    const hit = { x: innerWidth * (0.3 + Math.random() * 0.4), y: innerHeight * (0.3 + Math.random() * 0.35) };
    const sparks = Array.from({ length: 220 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2 + Math.random() * 15;
      return { x: hit.x, y: hit.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 2 + Math.random() * 6, hue: 10 + Math.random() * 45, max: 40 + Math.random() * 60 };
    });
    const start = performance.now();
    const FLIGHT = 450;
    (function frame(now) {
      const t = now - start;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.globalCompositeOperation = "lighter";
      if (t < FLIGHT) {
        const k = t / FLIGHT;
        const x = hit.x * k, y = innerHeight + (hit.y - innerHeight) * k;
        const grad = ctx.createLinearGradient(x, y, x - hit.x * 0.25, y + (innerHeight - hit.y) * 0.25);
        grad.addColorStop(0, "rgba(255,230,150,1)"); grad.addColorStop(1, "rgba(255,90,0,0)");
        ctx.strokeStyle = grad; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - hit.x * 0.25, y + (innerHeight - hit.y) * 0.25); ctx.stroke();
      } else {
        const e = (t - FLIGHT) / 1000;
        const flash = Math.max(0, 1 - e * 3.2);
        ctx.fillStyle = `rgba(255,236,190,${flash * 0.85})`;
        ctx.fillRect(0, 0, innerWidth, innerHeight);
        const ball = ctx.createRadialGradient(hit.x, hit.y, 0, hit.x, hit.y, 40 + e * 340);
        ball.addColorStop(0, `rgba(255,240,200,${Math.max(0, 1 - e * 1.4)})`);
        ball.addColorStop(0.45, `rgba(255,120,20,${Math.max(0, 0.8 - e * 1.1)})`);
        ball.addColorStop(1, "rgba(120,20,0,0)");
        ctx.fillStyle = ball; ctx.beginPath(); ctx.arc(hit.x, hit.y, 40 + e * 340, 0, Math.PI * 2); ctx.fill();
        for (const sp of sparks) {
          const life = (t - FLIGHT) / 16;
          if (life > sp.max) continue;
          sp.vx *= 0.97; sp.vy = sp.vy * 0.97 + 0.18; sp.x += sp.vx; sp.y += sp.vy;
          ctx.fillStyle = `hsla(${sp.hue},100%,60%,${1 - life / sp.max})`;
          ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.size * (1 - life / sp.max), 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
      if (t < FLIGHT + 1700) requestAnimationFrame(frame); else canvas.remove();
    })(start);
  }

  // Secret effects: the whole site turns yellow for a minute; my players are hidden for a few seconds.
  let pipiTimer = null;
  function pipi(milliseconds) {
    if (milliseconds <= 0) return;
    document.documentElement.classList.add("theme-pipi");
    clearTimeout(pipiTimer);
    pipiTimer = setTimeout(() => document.documentElement.classList.remove("theme-pipi"), milliseconds);
  }
  let blindTimer = null;
  function blind(seconds) {
    document.body.classList.add("is-blind");
    clearTimeout(blindTimer);
    blindTimer = setTimeout(() => document.body.classList.remove("is-blind"), seconds * 1000);
  }

  const itemMarkup = (m) => m.kind
    ? `<li class="chat-line is-system"><time>${clock(m.at)}</time> ${m.kind === "rocket" ? "🚀" : "💛"} <strong>${escapeHtml(m.name)}</strong> ${escapeHtml(m.body)}</li>`
    : itemMarkup0(m);
  const itemMarkup0 = (m) => `<li class="chat-line${m.mine ? " is-mine" : ""}"><time>${clock(m.at)}</time> <strong>${escapeHtml(m.name)}</strong> <span>${escapeHtml(m.body)}</span></li>`;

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
        // Only rockets launched while I am here blow up, not the ones in the history.
        if (started && messages.some((m) => m.kind === "rocket")) explode();
        // A yellow minute also catches whoever opens the page while it is still running.
        const lastPipi = messages.filter((m) => m.kind === "pipi").pop();
        if (lastPipi) pipi(Math.min(60000, 60000 - (Date.now() - Date.parse(lastPipi.at))));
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
      } else if (result.cards) {
        onReward?.(result);
      } else if (result.buzz) {
        setToast(result.buzz.length ? `Bzzz ! Ils quittent le club : ${result.buzz.join(", ")}.` : "Bzzz ! Tu n’as personne que le buzz puisse emporter.");
        onBuzz?.();
      } else if (result.blind) {
        blind(result.blind);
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
      timer = setVisibleInterval(poll, POLL_MS);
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
