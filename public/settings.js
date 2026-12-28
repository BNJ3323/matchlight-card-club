// The settings dialog: site colour, language, sound volume, music and account deletion.
import { getLanguage, setLanguage, t } from "./i18n.js";
import { getVolume, playTone, setVolume } from "./sound.js";
import { isMusicOn, isTrackEnabled, getPlayingId, musicTracks, playNow, setMusicOn, setTrackEnabled } from "./music.js";

export const THEMES = [
  { id: "orange", name: "Orange", c1: "#e0562a", c2: "#ffc94d", bg: "#0b0706", bg2: "#0b0f19" },
  { id: "red", name: "Rouge", c1: "#c8102e", c2: "#f2b600", bg: "#0d0607", bg2: "#130a0d" },
  { id: "blue", name: "Bleu", c1: "#2a6fd0", c2: "#9fdcff", bg: "#060a14", bg2: "#0a1020" },
  { id: "green", name: "Vert", c1: "#1f8f55", c2: "#bff5d4", bg: "#050d09", bg2: "#09130e" },
  { id: "purple", name: "Violet", c1: "#7a3fd1", c2: "#d9b8ff", bg: "#0a0613", bg2: "#100a1d" },
  { id: "gold", name: "Or", c1: "#b8860b", c2: "#ffe08a", bg: "#0d0a04", bg2: "#150f06" }
];
const THEME_KEY = "matchlight.theme";
const CUSTOM_KEY = "matchlight.theme.custom";
const DEFAULT_CUSTOM = { c1: "#e0562a", c2: "#ffc94d" };

export function hslToHex(h, s, l) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[0, 8, 4].map((n) => channel(n).toString(16).padStart(2, "0")).join("")}`;
}

function saturationOf(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
}

// A palette of 60 colours: 12 hues in 4 lightness levels, then greys and white.
export const PALETTE = [
  ...[34, 48, 62, 78].flatMap((lightness) => Array.from({ length: 12 }, (unused, i) => hslToHex(i * 30, 82, lightness))),
  "#ffffff", "#e3e6ee", "#b8bdcc", "#8a90a3", "#5b6174", "#2f3446"
];

export function customTheme({ c1, c2 }) {
  // The page backgrounds are very dark tints of the main colour.
  const hue = hueOf(c1);
  const sat = Math.round(Math.min(saturationOf(c1), 0.5) * 100);
  return { id: "custom", name: "Personnalisé", c1, c2, bg: hslToHex(hue, sat, 3.5), bg2: hslToHex(hue, sat, 7) };
}

export function loadCustom() {
  try {
    const saved = JSON.parse(localStorage.getItem(CUSTOM_KEY));
    if (/^#[0-9a-f]{6}$/i.test(saved?.c1) && /^#[0-9a-f]{6}$/i.test(saved?.c2)) return saved;
  } catch { /* ignore */ }
  return { ...DEFAULT_CUSTOM };
}

export function saveCustom(colors) {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(colors)); } catch { /* private mode */ }
}

// Hue of a colour in degrees, to tint the stadium picture (which is drawn in a sepia tone).
function hueOf(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export function applyTheme(id, { save = true } = {}) {
  const theme = id === "custom" ? customTheme(loadCustom()) : THEMES.find((entry) => entry.id === id) || THEMES[0];
  const style = document.documentElement.style;
  style.setProperty("--c1", theme.c1);
  style.setProperty("--c2", theme.c2);
  style.setProperty("--cobalt", theme.c1);
  style.setProperty("--rose", theme.c2);
  style.setProperty("--bg", theme.bg);
  style.setProperty("--bg2", theme.bg2);
  style.setProperty("--hero-filter", `sepia(1) saturate(2.4) hue-rotate(${Math.round(hueOf(theme.c1) - 36)}deg) brightness(.95)`);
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
  const customBox = dialog.querySelector("#settingsCustom");
  const primaryGrid = dialog.querySelector("#settingsPrimary");
  const secondaryGrid = dialog.querySelector("#settingsSecondary");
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
    const custom = loadCustom();
    themes.insertAdjacentHTML("beforeend", `<button type="button" class="theme-swatch" data-theme-id="custom" aria-pressed="${current === "custom"}" aria-label="Personnalisé" style="--sw1:${custom.c1};--sw2:${custom.c2}"><i></i><span>${t("Personnalisé")}</span></button>`);
    customBox.hidden = current !== "custom";
    for (const [key, grid] of [["c1", primaryGrid], ["c2", secondaryGrid]]) {
      grid.innerHTML = PALETTE.map((color) => `<button type="button" class="color-dot" data-color="${color}" data-key="${key}" aria-pressed="${color === custom[key]}" aria-label="${color}" style="--dot:${color}"></button>`).join("");
    }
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
    const dot = event.target.closest("[data-color]");
    if (dot) {
      saveCustom({ ...loadCustom(), [dot.dataset.key]: dot.dataset.color });
      applyTheme("custom");
      paint();
      return;
    }
    const swatch = event.target.closest("[data-theme-id]");
    if (swatch) {
      applyTheme(swatch.dataset.themeId);
      paint();
    }
  });
  language.addEventListener("change", () => setLanguage(language.value));
  const musicOn = dialog.querySelector("#settingsMusicOn");
  const musicList = dialog.querySelector("#settingsMusicList");
  const fmt = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  function renderMusic() {
    musicOn.checked = isMusicOn();
    const playing = getPlayingId();
    musicList.innerHTML = musicTracks.map((track) => `<li class="${track.id === playing ? "is-playing" : ""}">
      <label><input type="checkbox" data-track="${track.id}" ${isTrackEnabled(track.id) ? "checked" : ""}> <span>${track.name}</span> <small>${fmt(track.seconds)}</small></label>
      <button type="button" class="settings-music-play" data-play="${track.id}" aria-label="Lire ${track.name}">▶</button></li>`).join("");
  }
  renderMusic();
  musicOn.addEventListener("change", () => setMusicOn(musicOn.checked));
  musicList.addEventListener("change", (event) => {
    const box = event.target.closest("[data-track]");
    if (box) setTrackEnabled(box.dataset.track, box.checked);
  });
  musicList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-play]");
    if (button) playNow(button.dataset.play);
  });
  dialog.querySelector("#settingsMusicAll").addEventListener("click", () => { musicTracks.forEach((t) => setTrackEnabled(t.id, true)); renderMusic(); });
  dialog.querySelector("#settingsMusicNone").addEventListener("click", () => { musicTracks.forEach((t) => setTrackEnabled(t.id, false)); renderMusic(); });
  document.addEventListener("matchlight:music", renderMusic);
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
