// The settings dialog: site colour, language, sound volume and account deletion.
import { getLanguage, setLanguage, t } from "./i18n.js";
import { getVolume, playTone, setVolume } from "./sound.js";

export const THEMES = [
  { id: "orange", name: "Orange", c1: "#e0562a", c2: "#ffc94d" },
  { id: "red", name: "Rouge", c1: "#c8102e", c2: "#f2b600" },
  { id: "blue", name: "Bleu", c1: "#2a6fd0", c2: "#9fdcff" },
  { id: "green", name: "Vert", c1: "#1f8f55", c2: "#bff5d4" },
  { id: "purple", name: "Violet", c1: "#7a3fd1", c2: "#d9b8ff" },
  { id: "gold", name: "Or", c1: "#b8860b", c2: "#ffe08a" }
];
const THEME_KEY = "matchlight.theme";

export function applyTheme(id, { save = true } = {}) {
  const theme = THEMES.find((entry) => entry.id === id) || THEMES[0];
  const style = document.documentElement.style;
  style.setProperty("--c1", theme.c1);
  style.setProperty("--c2", theme.c2);
  style.setProperty("--cobalt", theme.c1);
  style.setProperty("--rose", theme.c2);
  style.setProperty("--dawn", `color-mix(in srgb, ${theme.c2} 55%, white)`);
  document.documentElement.dataset.theme = theme.id;
  if (save) try { localStorage.setItem(THEME_KEY, theme.id); } catch { /* private mode */ }
  return theme.id;
}

export function loadTheme() {
  let saved = "orange";
  try { saved = localStorage.getItem(THEME_KEY) || "orange"; } catch { /* ignore */ }
  return applyTheme(saved, { save: false });
}

export function createSettings({ requestJson, setToast, onDeleted }) {
  const button = document.querySelector("#settingsButton");
  const dialog = document.querySelector("#settingsDialog");
  const themes = dialog.querySelector("#settingsThemes");
  const language = dialog.querySelector("#settingsLanguage");
  const volume = dialog.querySelector("#settingsVolume");
  const volumeValue = dialog.querySelector("#settingsVolumeValue");
  const deleteForm = dialog.querySelector("#settingsDeleteForm");
  const deleteStart = dialog.querySelector("#settingsDeleteStart");
  const deleteInput = dialog.querySelector("#settingsDeleteInput");
  const deleteSubmit = dialog.querySelector("#settingsDeleteSubmit");

  function paint() {
    const current = document.documentElement.dataset.theme || "orange";
    themes.innerHTML = THEMES.map((theme) => `<button type="button" class="theme-swatch" data-theme-id="${theme.id}" aria-pressed="${theme.id === current}" aria-label="${theme.name}" style="--sw1:${theme.c1};--sw2:${theme.c2}"><i></i><span>${theme.name}</span></button>`).join("");
    language.value = getLanguage();
    volume.value = String(getVolume());
    volumeValue.textContent = `${getVolume()} %`;
  }

  function resetDelete() {
    deleteForm.hidden = true;
    deleteStart.hidden = false;
    deleteInput.value = "";
    deleteSubmit.disabled = true;
  }

  button.addEventListener("click", () => {
    paint();
    resetDelete();
    dialog.showModal();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest("[data-close]")) dialog.close();
    const swatch = event.target.closest("[data-theme-id]");
    if (swatch) {
      applyTheme(swatch.dataset.themeId);
      paint();
    }
  });
  language.addEventListener("change", () => setLanguage(language.value));
  volume.addEventListener("input", () => {
    setVolume(volume.value);
    volumeValue.textContent = `${getVolume()} %`;
  });
  volume.addEventListener("change", () => playTone());

  deleteStart.addEventListener("click", () => {
    deleteStart.hidden = true;
    deleteForm.hidden = false;
    deleteInput.focus();
  });
  // The word to type depends on the language, the server always checks the French one.
  const word = () => (getLanguage() === "en" ? "DELETE" : "SUPPRIMER");
  deleteInput.addEventListener("input", () => {
    deleteSubmit.disabled = deleteInput.value.trim().toUpperCase() !== word();
  });
  deleteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (deleteInput.value.trim().toUpperCase() !== word()) return;
    deleteSubmit.disabled = true;
    try {
      await requestJson("/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "SUPPRIMER" }) });
      dialog.close();
      await onDeleted();
      setToast(t("Ton compte a été supprimé."));
    } catch (error) {
      setToast(error.message, true);
      deleteSubmit.disabled = false;
    }
  });
}
