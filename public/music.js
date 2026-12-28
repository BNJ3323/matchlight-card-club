// Musique du site : les morceaux du dossier « Musique Matchlight » (public/music/musique-NN.mp3), tous égalisés au
// même volume (-16 LUFS). Le joueur peut couper la musique, choisir les morceaux qui passent (ou pas) et en lancer un.
// Le volume est celui du réglage Son (sound.js, qui partage le contexte audio).
import { getAudio, getVolume } from "./sound.js";

export const TRACK_COUNT = 19;
export const musicTracks = Array.from({ length: TRACK_COUNT }, (_, i) => ({
  id: `musique-${String(i + 1).padStart(2, "0")}`,
  name: `Musique ${i + 1}`,
  file: `/music/musique-${String(i + 1).padStart(2, "0")}.mp3`
}));

const ON_KEY = "matchlight.music.on";
const OFF_KEY = "matchlight.music.off.v2"; // morceaux désactivés par le joueur
let musicOn = true;
let disabled = new Set();
try {
  musicOn = localStorage.getItem(ON_KEY) !== "0";
  disabled = new Set(JSON.parse(localStorage.getItem(OFF_KEY) || "[]"));
} catch { /* private mode */ }

let player = null; // <audio> en cours
let playing = null; // morceau en cours
let routed = false;

export const isMusicOn = () => musicOn;
export const isTrackEnabled = (id) => !disabled.has(id);
export const getPlayingId = () => playing?.id || "";

function changed() {
  document.dispatchEvent(new CustomEvent("matchlight:music", { detail: { on: musicOn, playing: getPlayingId() } }));
}
function save() {
  try {
    localStorage.setItem(ON_KEY, musicOn ? "1" : "0");
    localStorage.setItem(OFF_KEY, JSON.stringify([...disabled]));
  } catch { /* ignore */ }
}

const enabledTracks = () => musicTracks.filter((t) => !disabled.has(t.id));

function nextAfter(track) {
  const from = musicTracks.indexOf(track);
  for (let i = 1; i <= musicTracks.length; i += 1) {
    const candidate = musicTracks[(from + i) % musicTracks.length];
    if (!disabled.has(candidate.id)) return candidate;
  }
  return null;
}

function halt() {
  if (player) {
    player.onended = null;
    player.pause();
    player.removeAttribute("src");
    player.load();
  }
  player = null;
  playing = null;
}

function play(track) {
  halt();
  const el = new Audio(track.file);
  el.preload = "auto";
  player = el;
  playing = track;
  // Passe par le contexte audio partagé : même volume réglable, même limiteur que les bruitages.
  const shared = getAudio();
  if (shared) {
    try { shared.context.createMediaElementSource(el).connect(shared.music); routed = true; } catch { /* repli : volume direct */ }
  }
  if (!routed) el.volume = Math.min(1, (getVolume() / 100) ** 1.5);
  el.onended = () => {
    const next = nextAfter(track);
    if (next && musicOn) play(next); else { halt(); changed(); }
  };
  tryPlay();
  changed();
}

// Le navigateur refuse de lancer du son avant le premier geste de la personne : on réessaie à chaque geste.
function tryPlay() {
  if (!player || !musicOn || document.hidden) return;
  getAudio()?.context.resume?.();
  player.play().catch(() => { /* bloqué pour l'instant : on réessaie au prochain geste */ });
}

function start() {
  if (!musicOn || player) return;
  const list = enabledTracks();
  if (!list.length || getVolume() <= 0) return;
  play(list[Math.floor(Math.random() * list.length)]);
}

export function setMusicOn(value) {
  musicOn = Boolean(value);
  save();
  if (musicOn) start(); else { halt(); }
  changed();
}

export function setTrackEnabled(id, value) {
  if (value) disabled.delete(id); else disabled.add(id);
  save();
  if (!value && playing?.id === id) {
    const next = nextAfter(playing);
    if (next && musicOn) play(next); else { halt(); changed(); }
  } else if (value && musicOn && !player) start();
  changed();
}

export function playNow(id) {
  const track = musicTracks.find((t) => t.id === id);
  if (!track) return;
  musicOn = true;
  save();
  play(track);
}

// La musique démarre dès l'arrivée sur le jeu, sans bouton dédié. Si le navigateur la bloque (pas encore de geste),
// elle part au premier clic, toucher ou touche.
export function initMusic() {
  start();
  const retry = () => tryPlay();
  for (const type of ["pointerup", "click", "keydown", "touchend"]) window.addEventListener(type, retry, true);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) player?.pause(); else tryPlay();
  });
  document.addEventListener("matchlight:volume", () => {
    if (getVolume() <= 0) player?.pause();
    else if (player) { if (!routed) player.volume = Math.min(1, (getVolume() / 100) ** 1.5); tryPlay(); }
    else start();
  });
}
