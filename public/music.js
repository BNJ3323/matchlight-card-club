// Musique du site : trois boucles originales jouées en direct avec Web Audio (aucun fichier, aucun droit d'auteur).
// Ambiance football / soirée de match : "Veillée de stade" (nappes chaudes), "Coup d'envoi" (rythmée, façon hymne)
// et "Tirage au sort" (tension douce, pour les ouvertures de packs). Le volume est celui du réglage Son.
import { getVolume } from "./sound.js";

const KEY = "matchlight.music";
const note = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Chaque piste : tempo, accords (une mesure chacun, racines MIDI), motif d'arpège (degrés de l'accord par croche),
// et ce qu'elle joue (nappe, basse, kick, charleston, clap).
const TRACKS = [
  {
    id: "veillee", name: "Veillée de stade", bpm: 78, bars: 44, // ≈ 2 min 15
    chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]],
    arp: [0, 2, 1, 3, 2, 3, 1, 2], pad: true, bass: "root", kick: false, hat: false, clap: false, wave: "triangle", gain: 0.9
  },
  {
    id: "coup-envoi", name: "Coup d’envoi", bpm: 118, bars: 64, // ≈ 2 min 10
    chords: [[57, 60, 64, 69], [53, 57, 60, 65], [48, 52, 55, 60], [55, 59, 62, 67]],
    arp: [0, 1, 2, 1, 3, 2, 1, 2, 0, 1, 2, 3, 2, 1, 2, 1], pad: true, bass: "drive", kick: true, hat: true, clap: true, wave: "sawtooth", gain: 0.55
  },
  {
    id: "tirage", name: "Tirage au sort", bpm: 96, bars: 52, // ≈ 2 min 10
    chords: [[50, 53, 57, 60], [50, 53, 56, 60], [46, 50, 53, 58], [45, 49, 52, 57]],
    arp: [0, 3, 1, 3, 2, 3, 1, 3], pad: true, bass: "root", kick: false, hat: true, clap: false, wave: "square", gain: 0.45
  }
];

export const musicTracks = TRACKS.map(({ id, name }) => ({ id, name }));

let choice = "auto"; // "off" | "auto" (enchaîne les pistes) | id de piste
try { choice = localStorage.getItem(KEY) || "auto"; } catch { /* private mode */ }
if (choice !== "off" && choice !== "auto" && !TRACKS.some((t) => t.id === choice)) choice = "auto";

let ctx = null;
let master = null;
let echo = null;
let timer = null;
let current = null; // { track, step, nextTime, barCount }
let unlocked = false;

export const getMusicChoice = () => choice;

export function setMusicChoice(next) {
  choice = next === "off" || TRACKS.some((t) => t.id === next) ? next : "auto";
  try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
  restart();
}

const level = () => 0.28 * (getVolume() / 100) ** 2;

function setup() {
  if (ctx) return true;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return false;
  ctx = new AudioContextClass();
  master = ctx.createGain();
  master.gain.value = level();
  // Petit écho pour donner de l'espace, comme dans un grand stade vide.
  echo = ctx.createDelay(1);
  echo.delayTime.value = 0.32;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2200;
  echo.connect(tone).connect(feedback).connect(echo);
  tone.connect(master);
  master.connect(ctx.destination);
  return true;
}

function voice({ time, freq, length, type = "triangle", peak = 0.2, attack = 0.02, cutoff = 3000, send = 0.25 }) {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  filter.type = "lowpass";
  filter.frequency.value = cutoff;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(peak, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  osc.connect(filter).connect(gain);
  gain.connect(master);
  if (send > 0) {
    const s = ctx.createGain();
    s.gain.value = send;
    gain.connect(s).connect(echo);
  }
  osc.start(time);
  osc.stop(time + length + 0.05);
}

function noise({ time, length, peak, highpass, send = 0 }) {
  const size = Math.max(1, Math.floor(ctx.sampleRate * length));
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = "highpass";
  filter.frequency.value = highpass;
  gain.gain.setValueAtTime(peak, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  source.connect(filter).connect(gain).connect(master);
  if (send > 0) {
    const s = ctx.createGain();
    s.gain.value = send;
    gain.connect(s).connect(echo);
  }
  source.start(time);
}

function kick(time) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(140, time);
  osc.frequency.exponentialRampToValueAtTime(42, time + 0.13);
  gain.gain.setValueAtTime(0.55, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
  osc.connect(gain).connect(master);
  osc.start(time);
  osc.stop(time + 0.25);
}

// Joue une croche (1/8) de la piste : pas 0..(8 par mesure).
// Structure d'une piste (de 2 à 2 min 30) : intro de 4 mesures (nappes seules), puis le thème, un
// creux sans batterie au milieu, et une outro de 4 mesures. Renvoie "intro" | "main" | "break" | "outro".
function section(track, bar) {
  if (bar < 4) return "intro";
  if (bar >= track.bars - 4) return "outro";
  const mid = Math.floor(track.bars / 2);
  if (bar >= mid && bar < mid + 4) return "break";
  return "main";
}

function playStep(track, bar, step, time, eighth) {
  const part = section(track, bar);
  const drums = part === "main";
  const lead = part === "intro" || part === "outro" ? 0.5 : part === "break" ? 0.7 : 1;
  const chord = track.chords[bar % track.chords.length];
  const perBar = track.arp.length === 16 ? 16 : 8;
  const sixteenth = perBar === 16;
  const stepLen = sixteenth ? eighth / 2 : eighth;
  const degree = track.arp[step % track.arp.length];
  voice({ time, freq: note(chord[degree] + 12), length: stepLen * 2.4, type: track.wave, peak: 0.07 * track.gain * lead, attack: 0.01, cutoff: 2600, send: 0.35 });

  const beat = sixteenth ? step % 4 === 0 : step % 2 === 0;
  if (step === 0 && track.pad) {
    chord.slice(0, 3).forEach((m) => voice({ time, freq: note(m), length: stepLen * perBar * 1.05, type: "sine", peak: 0.09 * track.gain, attack: stepLen * 3, cutoff: 1400, send: 0.4 }));
  }
  if (beat && track.bass === "root") {
    if (step % (sixteenth ? 8 : 4) === 0) voice({ time, freq: note(chord[0] - 24), length: stepLen * 3.6, type: "sine", peak: 0.2 * track.gain, attack: 0.015, cutoff: 500, send: 0 });
  }
  if (track.bass === "drive" && part !== "intro" && (sixteenth ? step % 2 === 0 : beat)) {
    voice({ time, freq: note(chord[0] - 24), length: stepLen * 1.7, type: "sawtooth", peak: 0.15 * track.gain, attack: 0.005, cutoff: 420, send: 0 });
  }
  if (track.kick && drums && (sixteenth ? step % 4 === 0 : beat)) kick(time);
  if (track.clap && drums && sixteenth && (step === 4 || step === 12)) noise({ time, length: 0.14, peak: 0.16, highpass: 1400, send: 0.25 });
  if (track.hat && drums && (sixteenth ? step % 2 === 1 : !beat)) noise({ time, length: 0.045, peak: 0.07, highpass: 6500 });
}

function schedule() {
  if (!ctx || !current) return;
  const { track } = current;
  const perBar = track.arp.length === 16 ? 16 : 8;
  const eighth = 60 / track.bpm / 2;
  const stepLen = perBar === 16 ? eighth / 2 : eighth;
  while (current.nextTime < ctx.currentTime + 0.35) {
    playStep(track, current.bar, current.step, current.nextTime, eighth);
    current.nextTime += stepLen;
    current.step += 1;
    if (current.step >= perBar) {
      current.step = 0;
      current.bar += 1;
      if (current.bar >= track.bars) {
        // Fin de piste : en mode « auto » on passe à la suivante, sinon on reprend la même.
        const next = choice === "auto" ? TRACKS[(TRACKS.indexOf(track) + 1) % TRACKS.length] : track;
        current = { track: next, step: 0, bar: 0, nextTime: current.nextTime };
        return;
      }
    }
  }
}

function start() {
  if (choice === "off" || !unlocked || document.hidden || getVolume() <= 0) return;
  if (!setup()) return;
  ctx.resume?.();
  master.gain.setTargetAtTime(level(), ctx.currentTime, 0.05);
  if (timer) return;
  const track = TRACKS.find((t) => t.id === choice) || TRACKS[0];
  current = { track, step: 0, bar: 0, nextTime: ctx.currentTime + 0.1 };
  timer = setInterval(schedule, 120);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  current = null;
  if (ctx && master) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    ctx.suspend?.();
  }
}

function restart() {
  stop();
  if (ctx) master.gain.value = level();
  start();
}

// Le navigateur n'autorise le son qu'après un geste : on démarre dès le premier clic ou la première touche.
export function initMusic() {
  const unlock = () => {
    unlocked = true;
    start();
    for (const type of ["pointerdown", "keydown", "touchstart"]) window.removeEventListener(type, unlock, true);
  };
  for (const type of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(type, unlock, true);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  document.addEventListener("matchlight:volume", () => {
    if (getVolume() <= 0) return stop();
    if (!timer) return start();
    master.gain.setTargetAtTime(level(), ctx.currentTime, 0.05);
  });
}
