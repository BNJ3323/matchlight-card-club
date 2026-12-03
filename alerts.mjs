// E-mail alerts for suspicious activity. Mail goes out through the Resend HTTP API (hosts such as
// Render block SMTP). Without RESEND_API_KEY and a recipient, events are only written to the log.

const COOLDOWN_MS = 60 * 60_000; // one mail per kind and subject per hour
const MAX_MAILS_PER_HOUR = 10;
const RESEND_URL = "https://api.resend.com/emails";

const TITLES = {
  "login-throttled": "Beaucoup de connexions ratées sur un compte",
  "signup-throttled": "Beaucoup d'inscriptions avec la même adresse",
  "api-flood": "Un compte envoie un nombre anormal de requêtes",
  "cross-origin-write": "Requête d'écriture venue d'un autre site",
  "admin-denied": "Action réservée à l'administrateur tentée par un autre compte",
  "oversized-body": "Requête anormalement volumineuse",
  "bad-requests": "Série de requêtes mal formées",
  "server-error": "Erreur interne du serveur"
};

// Keep every value on one line, bounded, and free of control characters.
function clean(value, max = 200) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
}

export function describeRequest(request) {
  if (!request) return {};
  return {
    chemin: clean(`${request.method || ""} ${(request.url || "").split("?")[0]}`),
    ip: clean(request.headers?.["x-forwarded-for"] || request.socket?.remoteAddress, 120),
    navigateur: clean(request.headers?.["user-agent"], 160)
  };
}

export function createSecurityAlerts({ env = {}, fetchImpl = fetch, now = Date.now, log = console } = {}) {
  const apiKey = env.RESEND_API_KEY || "";
  const recipient = (env.SECURITY_ALERT_EMAIL || env.SUPABASE_CATALOG_ADMIN_EMAIL || "").trim();
  // Resend's test sender can only write to the account owner's own address, which suits one admin.
  const sender = env.SECURITY_ALERT_FROM || "Matchlight <onboarding@resend.dev>";
  const enabled = Boolean(apiKey && recipient);
  const lastSent = new Map();
  let sentThisHour = [];

  async function deliver(kind, subject, details) {
    const lines = [
      `${TITLES[kind] || kind}.`,
      "",
      ...Object.entries(details).map(([key, value]) => `${key} : ${clean(value)}`),
      "",
      "Heure (Paris) : " + new Date(now()).toLocaleString("fr-FR", { timeZone: "Europe/Paris" }),
      "",
      "Aucune action n'est nécessaire si tu reconnais cette activité. Un seul mail est envoyé par type d'alerte et par cible chaque heure."
    ];
    try {
      const response = await fetchImpl(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: sender, to: [recipient], subject, text: lines.join("\n") })
      });
      if (!response.ok) log.warn?.(`[sécurité] Envoi du mail d'alerte refusé (${response.status}).`);
    } catch {
      log.warn?.("[sécurité] Envoi du mail d'alerte impossible.");
    }
  }

  return {
    enabled,
    // Returns true when a mail was sent. `target` says what the alert is about (an account, a path…)
    // so that one noisy target does not hide the others.
    alert(kind, target, details = {}) {
      const safeTarget = clean(target, 120);
      log.warn?.(`[sécurité] ${kind} — ${safeTarget} — ${JSON.stringify(Object.fromEntries(Object.entries(details).map(([key, value]) => [key, clean(value)])))}`);
      if (!enabled) return false;
      const time = now();
      const key = `${kind}|${safeTarget}`;
      if (time - (lastSent.get(key) ?? -Infinity) < COOLDOWN_MS) return false;
      sentThisHour = sentThisHour.filter((sentAt) => time - sentAt < COOLDOWN_MS);
      if (sentThisHour.length >= MAX_MAILS_PER_HOUR) return false;
      lastSent.set(key, time);
      sentThisHour.push(time);
      if (lastSent.size > 1000) {
        for (const [oldKey, sentAt] of lastSent) if (time - sentAt >= COOLDOWN_MS) lastSent.delete(oldKey);
      }
      void deliver(kind, `[Matchlight] Alerte sécurité : ${TITLES[kind] || kind}`, { Cible: safeTarget, ...details });
      return true;
    }
  };
}
