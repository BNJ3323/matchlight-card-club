// Pure helpers of the "Ligue" tab (no DOM), shared with the tests.
export const capitalize = (text) => text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);

export function formatCountdown(ms) {
  if (ms <= 0) return "en cours";
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `dans ${days} j ${hours} h`;
  if (hours > 0) return `dans ${hours} h ${String(minutes % 60).padStart(2, "0")}`;
  return `dans ${Math.max(1, minutes)} min`;
}

// What the team needs before the freeze, in words.
export function readinessMessage(team) {
  if (!team) return { ok: false, text: "Compose ton équipe." };
  const missing = 11 - (team.startersCount ?? 0);
  if (missing > 0) {
    return { ok: false, text: `Il manque ${missing} titulaire${missing > 1 ? "s" : ""} : sans onze complet, le match est perdu 0-3.` };
  }
  if (!team.complete) {
    return { ok: false, text: "Ton gardien (premier poste) doit être un gardien de but, sinon le match est perdu 0-3." };
  }
  const bench = team.benchCount ?? 0;
  return {
    ok: true,
    text: bench < 7
      ? `Onze complet. Il te manque ${7 - bench} remplaçant${7 - bench > 1 ? "s" : ""} : ce n’est pas bloquant.`
      : "Onze complet et banc garni."
  };
}
