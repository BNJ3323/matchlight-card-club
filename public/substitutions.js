// Live changes in my league match: a small panel in two steps (who goes out, who comes in).
// The server decides everything (limit, who is on the pitch, goalkeepers); this only shows the choices.
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isKeeper = (player) => player?.position === "GK";

function playerButton(player, attrs, { selected = false, disabled = false, badge = "" } = {}) {
  return `<button type="button" class="sub-player" ${attrs} aria-pressed="${selected}" ${disabled ? "disabled" : ""}>
    <em>${esc(player.position)}</em><span>${esc(player.name)}</span><b>${esc(player.rating ?? "")}</b>${badge}</button>`;
}

// ui: { open, out, in } kept by the screen between two redraws.
export function substitutionsMarkup(squad, ui, { minute }) {
  if (!squad) return "";
  const left = squad.limit - squad.used;
  const head = `<header class="subs-head"><strong>Changements</strong>
    <span class="subs-count" aria-label="${squad.used} changements faits sur ${squad.limit}">${squad.used} / ${squad.limit} faits</span></header>
    <p class="subs-note">${squad.redCards
      ? "Carton rouge : tu as un changement en plus pour remettre ton équipe en place. Le joueur exclu ne peut pas être remplacé."
      : "Tu peux faire 5 changements. Le remplaçant joue dès la minute suivante."}</p>`;
  if (minute > 88) return `<section class="subs">${head}<p class="subs-note">Il est trop tard pour un changement.</p></section>`;
  if (!ui.open) {
    return `<section class="subs">${head}
      <button type="button" class="secondary-button" data-sub-open ${left <= 0 ? "disabled" : ""}>${left <= 0 ? "Plus de changement" : "Faire un changement"}</button></section>`;
  }
  const out = squad.onPitch.find((player) => player.id === ui.out);
  const incoming = squad.bench.find((player) => player.id === ui.in);
  const fits = (player) => !out || isKeeper(player) === isKeeper(out);
  return `<section class="subs is-open">${head}
    <p class="subs-step"><b>1</b> Qui sort du terrain ?</p>
    <div class="subs-grid">${squad.onPitch.map((player) => playerButton(player, `data-sub-out="${esc(player.id)}"`, {
      selected: player.id === ui.out, badge: player.booked ? `<i title="Carton jaune">🟨</i>` : "" })).join("")}</div>
    <p class="subs-step"><b>2</b> Qui entre ?</p>
    ${squad.bench.length ? `<div class="subs-grid">${squad.bench.map((player) => playerButton(player, `data-sub-in="${esc(player.id)}"`, {
      selected: player.id === ui.in, disabled: !fits(player) })).join("")}</div>` : `<p class="subs-note">Plus personne sur le banc.</p>`}
    ${out && incoming ? `<p class="subs-summary"><b>${esc(out.name)}</b> sort, <b>${esc(incoming.name)}</b> entre.</p>` : `<p class="subs-note">Choisis un joueur qui sort puis un remplaçant (un gardien ne peut être remplacé que par un gardien).</p>`}
    <div class="subs-actions">
      <button type="button" class="primary-button" data-sub-confirm ${out && incoming ? "" : "disabled"}>Valider le changement</button>
      <button type="button" class="team-clear" data-sub-cancel>Annuler</button>
    </div></section>`;
}
