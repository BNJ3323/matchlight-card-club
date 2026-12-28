// Musique du site : 22 pistes originales jouées en direct avec Web Audio (aucun fichier, aucun droit d'auteur),
// toutes sur le thème football / soirée de match. Chaque piste dure de 2 min à 2 min 30 (intro, thème, creux, fin).
// Le joueur peut couper la musique, choisir les pistes qui passent (ou pas) et lancer une piste précise.
// Le volume est celui du réglage Son (voir sound.js, qui partage le contexte audio).
import { getAudio, getVolume } from "./sound.js";

const note = (midi) => 440 * 2 ** ((midi - 69) / 12);
const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10]
};
// Motifs sur 16 doubles-croches (1 mesure) : degrés d'accord de l'arpège (-1 = silence), batterie, basse.
const ARPS = {
  sparse: [0, -1, 2, -1, 1, -1, 3, -1, 0, -1, 2, -1, 1, -1, 3, -1],
  busy: [0, 1, 2, 3, 2, 1, 2, 1, 0, 1, 2, 3, 2, 1, 3, 2],
  weave: [0, 2, 1, 3, 2, 3, 1, 2, 0, 2, 1, 3, 2, 3, 1, 2],
  fall: [3, -1, 2, -1, 1, -1, 0, -1, 3, -1, 2, -1, 1, -1, 0, -1],
  sync: [0, -1, -1, 2, -1, -1, 1, -1, 3, -1, -1, 2, -1, -1, 1, -1]
};
const idx = (...steps) => Array.from({ length: 16 }, (_, i) => (steps.includes(i) ? 1 : 0));
const DRUMS = {
  none: { kick: idx(), clap: idx(), hat: idx() },
  tick: { kick: idx(), clap: idx(), hat: idx(0, 4, 8, 12) },
  half: { kick: idx(0, 10), clap: idx(8), hat: idx(0, 4, 8, 12) },
  four: { kick: idx(0, 4, 8, 12), clap: idx(4, 12), hat: idx(2, 6, 10, 14) },
  stomp: { kick: idx(0, 2, 8, 10), clap: idx(4, 12), hat: idx(0, 2, 4, 6, 8, 10, 12, 14) },
  break: { kick: idx(0, 6, 10), clap: idx(4, 12), hat: idx(2, 3, 6, 7, 10, 11, 14, 15) }
};
const BASS = {
  whole: idx(0), pulse: idx(0, 4, 8, 12), eighths: idx(0, 2, 4, 6, 8, 10, 12, 14), offbeat: idx(0, 2, 6, 8, 10, 14)
};

// [id, nom, tempo, tonique MIDI, mode, progression (degrés), arpège, batterie, basse, timbre, volume]
const SPECS = [
  ["veillee", "Veillée de stade", 78, 45, "minor", [0, 5, 2, 6], "weave", "none", "whole", "triangle", 0.9],
  ["coup-envoi", "Coup d’envoi", 118, 45, "minor", [0, 5, 2, 6], "busy", "four", "eighths", "sawtooth", 0.55],
  ["tirage", "Tirage au sort", 96, 50, "minor", [0, 5, 1, 4], "sparse", "tick", "pulse", "square", 0.45],
  ["tunnel", "Tunnel des joueurs", 100, 48, "minor", [0, 0, 5, 6], "sync", "half", "pulse", "sawtooth", 0.5],
  ["tribune", "Tribune en fusion", 126, 52, "minor", [0, 6, 5, 6], "busy", "stomp", "eighths", "sawtooth", 0.5],
  ["prolongations", "Prolongations", 88, 55, "minor", [0, 5, 6, 4], "fall", "tick", "whole", "triangle", 0.8],
  ["tir-au-but", "Tir au but", 72, 50, "minor", [0, 3, 4, 0], "sparse", "none", "pulse", "sine", 1],
  ["coupe", "Soirée de coupe", 112, 50, "major", [0, 4, 5, 3], "weave", "four", "eighths", "square", 0.45],
  ["aube", "Pelouse au lever du jour", 66, 53, "major", [0, 3, 0, 4], "sparse", "none", "whole", "triangle", 0.95],
  ["vestiaire", "Vestiaire", 92, 57, "dorian", [0, 3, 0, 4], "sync", "half", "pulse", "triangle", 0.8],
  ["supporters", "Chant des supporters", 108, 55, "major", [0, 3, 4, 3], "weave", "stomp", "eighths", "sawtooth", 0.5],
  ["contre-attaque", "Contre-attaque", 138, 54, "minor", [0, 5, 2, 6], "busy", "four", "eighths", "sawtooth", 0.5],
  ["mercato", "Mercato", 104, 59, "minor", [0, 2, 5, 4], "sync", "break", "offbeat", "square", 0.42],
  ["but-en-or", "But en or", 120, 48, "major", [0, 4, 5, 3], "busy", "four", "eighths", "sawtooth", 0.5],
  ["remontada", "Remontada", 132, 45, "minor", [0, 6, 5, 6], "busy", "stomp", "eighths", "sawtooth", 0.52],
  ["ballon-d-or", "Ballon d’or", 76, 51, "major", [0, 4, 5, 2], "weave", "tick", "whole", "triangle", 0.85],
  ["derby", "Derby", 122, 50, "minor", [0, 6, 0, 4], "sync", "break", "offbeat", "sawtooth", 0.5],
  ["minute-de-gloire", "Minute de gloire", 96, 55, "mixolydian", [0, 6, 3, 0], "weave", "half", "pulse", "square", 0.45],
  ["nuit-europeenne", "Nuit européenne", 84, 57, "minor", [0, 2, 6, 5], "fall", "tick", "whole", "triangle", 0.85],
  ["coup-franc", "Coup franc", 110, 52, "dorian", [0, 3, 6, 3], "sync", "break", "pulse", "sawtooth", 0.5],
  ["pack-legendaire", "Pack légendaire", 90, 48, "minor", [0, 2, 3, 4], "fall", "half", "whole", "square", 0.45],
  ["derniere-journee", "Dernière journée", 100, 58, "major", [0, 5, 3, 4], "weave", "four", "pulse", "triangle", 0.8]
];

const TRACKS = SPECS.map(([id, name, bpm, root, mode, prog, arp, drums, bass, wave, gain]) => {
  const scale = MODES[mode];
  const degree = (d) => root + scale[d % 7] + 12 * Math.floor(d / 7);
  const chords = prog.map((d) => [0, 2, 4, 6].map((k) => degree(d + k)));
  // 2 min 15 environ, en nombre de mesures multiple de 4 (la grille d'accords fait 4 mesures).
  const bars = Math.round(135 / (240 / bpm) / 4) * 4;
  return { id, name, bpm, chords, arp: ARPS[arp], drums: DRUMS[drums], bass: BASS[bass], bassDrive: bass === "eighths", wave, gain, bars };
});
export const musicTracks = TRACKS.map(({ id, name, bpm, bars }) => ({ id, name, seconds: Math.round(bars * 240 / bpm) }));

const ON_KEY = "matchlight.music.on";
const OFF_KEY = "matchlight.music.off"; // pistes désactivées par le joueur
let musicOn = true;
let disabled = new Set();
try {
  musicOn = localStorage.getItem(ON_KEY) !== "0";
  disabled = new Set(JSON.parse(localStorage.getItem(OFF_KEY) || "[]"));
} catch { /* private mode */ }

let master = null;
let echo = null;
let timer = null;
let current = null; // { track, step, bar, nextTime }
const audio = () => getAudio();

export const isMusicOn = () => musicOn;
export const isTrackEnabled = (id) => !disabled.has(id);
export const getPlayingId = () => current?.track.id || "";

function changed() {
  document.dispatchEvent(new CustomEvent("matchlight:music", { detail: { on: musicOn, playing: getPlayingId() } }));
}
function save() {
  try {
    localStorage.setItem(ON_KEY, musicOn ? "1" : "0");
    localStorage.setItem(OFF_KEY, JSON.stringify([...disabled]));
  } catch { /* ignore */ }
}

export function setMusicOn(value) {
  musicOn = Boolean(value);
  save();
  if (musicOn) start(); else stop();
  changed();
}

export function setTrackEnabled(id, value) {
  if (value) disabled.delete(id); else disabled.add(id);
  save();
  // Si on retire la piste en cours, on passe tout de suite à la suivante.
  if (!value && current?.track.id === id) { stop(); start(); }
  else if (value && musicOn && !timer) start();
  changed();
}

export function playNow(id) {
  const track = TRACKS.find((t) => t.id === id);
  if (!track) return;
  musicOn = true;
  save();
  stop();
  begin(track);
  changed();
}

function nextTrack(after) {
  const enabled = TRACKS.filter((t) => !disabled.has(t.id));
  if (!enabled.length) return null;
  const from = TRACKS.indexOf(after);
  for (let i = 1; i <= TRACKS.length; i += 1) {
    const candidate = TRACKS[(from + i) % TRACKS.length];
    if (!disabled.has(candidate.id)) return candidate;
  }
  return null;
}

function setup() {
  const shared = audio();
  if (!shared) return false;
  if (master) return true;
  const { context: ctx, music } = shared;
  master = ctx.createGain();
  master.gain.value = 1;
  echo = ctx.createDelay(1);
  echo.delayTime.value = 0.32;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2200;
  echo.connect(tone).connect(feedback).connect(echo);
  tone.connect(master);
  master.connect(music);
  return true;
}

function voice({ time, freq, length, type = "triangle", peak = 0.2, attack = 0.02, cutoff = 3000, send = 0.25 }) {
  const { context: ctx } = audio();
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
  const { context: ctx } = audio();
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
  const { context: ctx } = audio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(140, time);
  osc.frequency.exponentialRampToValueAtTime(42, time + 0.13);
  gain.gain.setValueAtTime(0.7, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
  osc.connect(gain).connect(master);
  osc.start(time);
  osc.stop(time + 0.25);
}

// Structure : intro de 4 mesures (nappes seules), thème, creux sans batterie au milieu, fin de 4 mesures.
function section(track, bar) {
  if (bar < 4) return "intro";
  if (bar >= track.bars - 4) return "outro";
  const mid = Math.floor(track.bars / 2);
  if (bar >= mid && bar < mid + 4) return "break";
  return "main";
}

function playStep(track, bar, step, time, sixteenth) {
  const part = section(track, bar);
  const drums = part === "main";
  const lead = part === "intro" || part === "outro" ? 0.5 : part === "break" ? 0.7 : 1;
  const chord = track.chords[bar % track.chords.length];
  const degree = track.arp[step];
  if (degree >= 0) voice({ time, freq: note(chord[degree] + 12), length: sixteenth * 4.2, type: track.wave, peak: 0.09 * track.gain * lead, attack: 0.01, cutoff: 2600, send: 0.35 });
  if (step === 0) chord.slice(0, 3).forEach((m) => voice({ time, freq: note(m), length: sixteenth * 16.5, type: "sine", peak: 0.12 * track.gain, attack: sixteenth * 6, cutoff: 1400, send: 0.4 }));
  if (track.bass[step] && part !== "intro") {
    voice({ time, freq: note(chord[0] - 24), length: sixteenth * (track.bassDrive ? 3.2 : 6), type: track.bassDrive ? "sawtooth" : "sine", peak: (track.bassDrive ? 0.2 : 0.26) * track.gain, attack: 0.008, cutoff: track.bassDrive ? 420 : 500, send: 0 });
  }
  if (drums) {
    if (track.drums.kick[step]) kick(time);
    if (track.drums.clap[step]) noise({ time, length: 0.14, peak: 0.2, highpass: 1400, send: 0.25 });
    if (track.drums.hat[step]) noise({ time, length: 0.045, peak: 0.09, highpass: 6500 });
  }
}

function schedule() {
  const shared = audio();
  if (!shared || !current) return;
  const { context: ctx } = shared;
  const sixteenth = 60 / current.track.bpm / 4;
  while (current.nextTime < ctx.currentTime + 0.35) {
    playStep(current.track, current.bar, current.step, current.nextTime, sixteenth);
    current.nextTime += sixteenth;
    current.step += 1;
    if (current.step < 16) continue;
    current.step = 0;
    current.bar += 1;
    if (current.bar >= current.track.bars) {
      // Fin de piste : la suivante parmi celles que le joueur a gardées (ou la même s'il n'en reste qu'une).
      const next = nextTrack(current.track);
      if (!next) { stop(); changed(); return; }
      current = { track: next, step: 0, bar: 0, nextTime: current.nextTime };
      changed();
      return;
    }
  }
}

function begin(track) {
  if (!setup()) return;
  const { context: ctx } = audio();
  ctx.resume?.();
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(1, ctx.currentTime);
  current = { track, step: 0, bar: 0, nextTime: ctx.currentTime + 0.1 };
  timer = setInterval(schedule, 120);
}

function start() {
  if (!musicOn || document.hidden || timer) return;
  const enabled = TRACKS.filter((t) => !disabled.has(t.id));
  if (!enabled.length) return;
  begin(enabled[Math.floor(Math.random() * enabled.length)]);
  changed();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  current = null;
  const shared = audio();
  if (shared && master) {
    master.gain.cancelScheduledValues(shared.context.currentTime);
    master.gain.setTargetAtTime(0, shared.context.currentTime, 0.08);
  }
}

// La musique démarre dès l'arrivée sur le jeu. Le navigateur garde le son bloqué jusqu'au premier geste de la
// personne (n'importe quel clic, touche ou toucher, pas un bouton précis) : on prépare donc tout tout de suite
// et le son part à l'instant où il est autorisé.
export function initMusic() {
  start();
  const resume = () => {
    const shared = audio();
    if (!shared) return;
    shared.context.resume?.().then?.(() => {
      if (shared.context.state === "running") for (const type of ["pointerup", "click", "keydown", "touchend"]) window.removeEventListener(type, resume, true);
    });
  };
  for (const type of ["pointerup", "click", "keydown", "touchend"]) window.addEventListener(type, resume, true);
  document.addEventListener("visibilitychange", () => {
    const shared = audio();
    if (document.hidden) shared?.context.suspend?.();
    else { shared?.context.resume?.(); start(); }
  });
  document.addEventListener("matchlight:volume", () => {
    if (getVolume() > 0) start();
  });
}
