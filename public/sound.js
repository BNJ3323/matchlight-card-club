// Volume of the site (0 to 100, kept on this device) and the sound effects. The audio context is shared with the
// music (music.js): two buses (music, effects) go through one compressor so a loud effect never clips the music (the music files are all levelled to -16 LUFS).
const KEY = "matchlight.volume";
let volume = 70;
try {
  const saved = localStorage.getItem(KEY);
  if (saved !== null && Number.isFinite(Number(saved))) volume = Math.min(100, Math.max(0, Math.round(Number(saved))));
} catch { /* private mode */ }

let context = null;
let musicGain = null;
let sfxGain = null;
export const getVolume = () => volume;

const musicLevel = () => 0.95 * (volume / 100) ** 1.5;
const sfxLevel = () => 0.95 * (volume / 100) ** 2;

function applyLevels() {
  if (!context) return;
  musicGain.gain.setTargetAtTime(musicLevel(), context.currentTime, 0.04);
  sfxGain.gain.setTargetAtTime(sfxLevel(), context.currentTime, 0.04);
}

export function setVolume(next, { save = true } = {}) {
  volume = Math.min(100, Math.max(0, Math.round(Number(next) || 0)));
  if (save) try { localStorage.setItem(KEY, String(volume)); } catch { /* ignore */ }
  applyLevels();
  document.dispatchEvent(new CustomEvent("matchlight:volume", { detail: volume }));
}

// The shared audio context (created on first use; the browser keeps it suspended until the first user gesture).
export function getAudio() {
  if (context) return { context, music: musicGain, sfx: sfxGain };
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  context = new AudioContextClass();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 12;
  limiter.ratio.value = 6;
  limiter.connect(context.destination);
  musicGain = context.createGain();
  sfxGain = context.createGain();
  musicGain.connect(limiter);
  sfxGain.connect(limiter);
  musicGain.gain.value = musicLevel();
  sfxGain.gain.value = sfxLevel();
  return { context, music: musicGain, sfx: sfxGain };
}

function blip({ at = 0, freq, to = freq, seconds = 0.12, type = "triangle", peak = 0.5, attack = 0.008 }) {
  const audio = getAudio();
  if (!audio || volume <= 0) return;
  const { context: ctx, sfx } = audio;
  ctx.resume?.();
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  osc.connect(gain).connect(sfx);
  osc.start(t);
  osc.stop(t + seconds + 0.03);
}

function hiss({ at = 0, seconds = 0.3, from = 600, to = 5000, peak = 0.4 }) {
  const audio = getAudio();
  if (!audio || volume <= 0) return;
  const { context: ctx, sfx } = audio;
  ctx.resume?.();
  const t = ctx.currentTime + at;
  const size = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + seconds * 0.25);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  source.connect(filter).connect(gain).connect(sfx);
  source.start(t);
}

const chord = (freqs, { at = 0, seconds = 0.7, type = "triangle", peak = 0.3 } = {}) =>
  freqs.forEach((freq, i) => blip({ at: at + i * 0.012, freq, seconds, type, peak }));

// A short soft tone at the current volume (heard when moving the volume slider).
export function playTone(frequency = 660, seconds = 0.14) {
  blip({ freq: frequency, seconds, peak: 0.6 });
}

const EFFECTS = {
  click: () => blip({ freq: 1100, to: 780, seconds: 0.06, type: "triangle", peak: 0.35 }),
  success: () => { blip({ freq: 660, seconds: 0.16, peak: 0.5 }); blip({ at: 0.09, freq: 990, seconds: 0.26, peak: 0.5 }); },
  error: () => { blip({ freq: 220, to: 150, seconds: 0.28, type: "sawtooth", peak: 0.35 }); blip({ at: 0.1, freq: 170, to: 110, seconds: 0.3, type: "sawtooth", peak: 0.3 }); },
  rip: () => { hiss({ seconds: 0.4, from: 500, to: 6500, peak: 0.7 }); blip({ freq: 140, to: 60, seconds: 0.25, type: "sine", peak: 0.7 }); },
  goal: () => { hiss({ seconds: 1.2, from: 300, to: 2500, peak: 0.5 }); chord([392, 523, 659, 784], { seconds: 0.9, type: "sawtooth", peak: 0.18 }); },
  // Revealing a card: the better the rarity, the bigger the sound.
  reveal: (rarity) => {
    if (rarity === "RARE") { blip({ freq: 523, seconds: 0.18, peak: 0.5 }); blip({ at: 0.1, freq: 659, seconds: 0.18, peak: 0.5 }); blip({ at: 0.2, freq: 784, seconds: 0.5, peak: 0.5 }); return; }
    if (rarity === "ELITE") { chord([262, 330, 392, 523], { seconds: 1.1, type: "sawtooth", peak: 0.2 }); [1046, 1319, 1568].forEach((f, i) => blip({ at: 0.15 + i * 0.09, freq: f, seconds: 0.5, peak: 0.35 })); hiss({ seconds: 0.7, from: 2000, to: 9000, peak: 0.25 }); return; }
    if (rarity === "ICONIC" || rarity === "GALLERY") {
      const base = rarity === "GALLERY" ? 294 : 262;
      chord([base, base * 1.25, base * 1.5, base * 2], { seconds: 1.8, type: "sawtooth", peak: 0.22 });
      chord([base * 4, base * 5, base * 6], { at: 0.25, seconds: 1.4, type: "sine", peak: 0.3 });
      hiss({ seconds: 1.1, from: 1500, to: 10000, peak: 0.35 });
      blip({ freq: 90, to: 45, seconds: 0.6, type: "sine", peak: 0.8 });
      return;
    }
    blip({ freq: 440, to: 520, seconds: 0.14, peak: 0.45 });
    blip({ freq: 70, to: 50, seconds: 0.18, type: "sine", peak: 0.5 });
  }
};

// sfx("click"), sfx("reveal", "ELITE")… does nothing when the volume is 0.
export function sfx(name, arg) {
  if (volume <= 0) return;
  try { EFFECTS[name]?.(arg); } catch { /* audio not available */ }
}

// Plays the goal sound when the number of goals shown for a match goes up (never for goals already there when
// the match screen opens). `key` identifies the match.
const goalCounts = new Map();
export function goalSfx(key, count) {
  const before = goalCounts.get(key);
  goalCounts.set(key, count);
  if (before !== undefined && count > before) sfx("goal");
}
