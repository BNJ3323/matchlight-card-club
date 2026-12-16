// Volume of the site (0 to 100, kept on this device). The site has no sounds yet: playTone is ready for
// the first ones and is already used to let the player hear the level when moving the slider.
const KEY = "matchlight.volume";
let volume = 70;
try {
  const saved = localStorage.getItem(KEY);
  if (saved !== null && Number.isFinite(Number(saved))) volume = Math.min(100, Math.max(0, Math.round(Number(saved))));
} catch { /* private mode */ }

let context = null;
export const getVolume = () => volume;

export function setVolume(next, { save = true } = {}) {
  volume = Math.min(100, Math.max(0, Math.round(Number(next) || 0)));
  if (save) try { localStorage.setItem(KEY, String(volume)); } catch { /* ignore */ }
  document.dispatchEvent(new CustomEvent("matchlight:volume", { detail: volume }));
}

// A short soft tone at the current volume; does nothing when the volume is 0.
export function playTone(frequency = 660, seconds = 0.12) {
  if (volume <= 0) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  context ||= new AudioContextClass();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const peak = 0.25 * (volume / 100) ** 2;
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), context.currentTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + seconds);
  oscillator.frequency.value = frequency;
  oscillator.connect(gain).connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + seconds + 0.02);
}
