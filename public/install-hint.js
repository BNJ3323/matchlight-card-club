// iPhone and iPad have no installable app file: the game is added to the home screen from Safari. This
// shows the steps once, as a small dismissible banner, to players on iOS who have not done it yet.
const KEY = "matchlight.installHintDismissed";

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const dismissed = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };

export function showInstallHint() {
  if (!isIos() || isInstalled() || dismissed() || document.querySelector("#installHint")) return;
  const banner = document.createElement("aside");
  banner.id = "installHint";
  banner.className = "install-hint";
  banner.setAttribute("role", "note");
  banner.innerHTML = `<p><strong>Installe Matchlight sur ton iPhone</strong><br>
    Dans Safari, touche Partager <span aria-hidden="true">⎋</span> puis « Sur l'écran d'accueil ».</p>
    <button type="button" class="team-clear" aria-label="Fermer">OK</button>`;
  banner.querySelector("button").addEventListener("click", () => {
    try { localStorage.setItem(KEY, "1"); } catch { /* private mode */ }
    banner.remove();
  });
  document.body.append(banner);
}
