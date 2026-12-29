// Neutral player silhouette wearing the club's shirt colours and the player's shirt number for that season.
// No face, no skin tone, no logo: every player is drawn the same way.
// Full-size shirts carry the player's surname above the number, on a waving flag of his nationality.
import { flagCode, shirtName } from "./flags.js";

const NEUTRAL = "#7d869c";
const FALLBACK_KIT = ["#3a4258", "#8f96ad"];

let kits = null;
let numberByKey = null;
let loading = null;

function luminance(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift) => {
    const c = ((value >> shift) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

export function kitColors(clubId) {
  const [primary, secondary] = kits?.colors?.[clubId] || FALLBACK_KIT;
  const numberColor = luminance(primary) > 0.4 ? "#0b1020" : "#ffffff";
  return { primary, secondary, numberColor };
}

// Colours of a card: frame and sash from the club's two shirt colours. Light colours get a weaker tint
// so the text stays readable on the dark background.
export function cardThemeVars(clubId) {
  const { primary, secondary } = kitColors(clubId);
  const tint = (hex) => (luminance(hex) < 0.2 ? 52 : luminance(hex) < 0.5 ? 34 : 24);
  return { "--c1": primary, "--c2": secondary, "--m1": `${tint(primary)}%`, "--m2": `${tint(secondary)}%` };
}

export function cardThemeStyle(clubId) {
  return Object.entries(cardThemeVars(clubId)).map(([name, value]) => `${name}:${value}`).join(";");
}

// Gallery cards wear the number of the season card they are based on.
const GALLERY_BASE = {
  "ga-iker-muniain-2021-22": "es-2021-22-iker-muniain-30636a525d6029",
  "ga-steve-mandanda-2019-20": "l1-2019-20-steve-mandanda-504b15c48ff09061",
  "ga-raphael-varane-2022-23": "pl-2022-23-rapha-l-varane-04e1bad8776151ab"
};

export function shirtNumber(cardId) {
  const id = GALLERY_BASE[cardId] || String(cardId);
  return numberByKey?.get(id.slice(-(kits?.keyLength || 10))) ?? null;
}

function paintAttributes(card) {
  const { primary, secondary, numberColor } = kitColors(card.clubId);
  return `style="--kit-primary:${primary};--kit-secondary:${secondary};--kit-number:${numberColor};--kit-skin:${NEUTRAL}"`;
}


// Waving flag: vertical strips of the same picture, each moved up and down with its own delay
// (still when idle, moving on hover / in the detail sheet / when a pack is opened; see styles.css).
const FLAG_STRIPS = 30;
const WAVE_SECONDS = 3.2;

export function flagMarkup(card) {
  const code = flagCode(card.nationality);
  if (!code) return "";
  const n = FLAG_STRIPS;
  const strips = [];
  for (let i = 0; i < n; i += 1) {
    const x = i / n;
    const phase = 5.2 * x;
    const amplitude = (0.45 + 0.7 * x).toFixed(2);
    const still = Math.sin(phase).toFixed(3);
    const slope = Math.cos(phase).toFixed(3);
    const delay = (((phase / (2 * Math.PI)) % 1) * WAVE_SECONDS - WAVE_SECONDS).toFixed(3);
    const position = (((0.2 + x) / (1.4 - 1 / n)) * 100).toFixed(2);
    strips.push(`<i style="left:${(x * 100).toFixed(3)}%;--a:${amplitude};--k:${still};--c:${slope};--d:${delay}s;background-position-x:${position}%"></i>`);
  }
  return `<div class="flag-bg" style="--flag:url(/flags/${code}.webp);--strip-w:${(100 / n + 0.4).toFixed(3)}%;--strip-bg:${n * 140}%" aria-hidden="true">${strips.join("")}<b class="flag-shade"></b></div>`;
}

// `crop: "bust"` zooms on the head and chest for small round avatars.
export function kitMarkup(card, { crop = "full" } = {}) {
  const number = shirtNumber(card.id);
  const viewBox = crop === "bust" ? "6 8 88 88" : crop === "mini" ? "8 10 84 106" : "0 0 100 120";
  const full = crop === "full";
  const name = full ? shirtName(card.name) : "";
  const nameLength = Math.min(34, name.length * 5.2);
  const nameText = name ? `<text class="kit-name" x="50" y="61" text-anchor="middle"${name.length * 5.2 > 34 ? ` textLength="${nameLength.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : ""}>${name.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>` : "";
  return `${full ? flagMarkup(card) : ""}<svg class="kit kit-${crop}" viewBox="${viewBox}" preserveAspectRatio="xMidYMax meet" data-kit-club="${card.clubId}" data-kit-card="${card.id}" ${paintAttributes(card)} aria-hidden="true" focusable="false">
    <path class="kit-skin" d="M13 76 L22 80 L17 102 L8 98 Z M87 76 L78 80 L83 102 L92 98 Z"/>
    <rect class="kit-skin" x="44" y="33" width="12" height="14" rx="3"/>
    <circle class="kit-skin" cx="50" cy="23" r="13"/>
    <path class="kit-shirt" d="M32 44 Q50 54 68 44 L88 55 L79 79 L70 73 L70 116 L30 116 L30 73 L21 79 L12 55 Z"/>
    <path class="kit-trim" d="M36 45 Q50 57 64 45 L60 41 Q50 50 40 41 Z M12 55 L19 59 L15 70 L8 66 Z M88 55 L81 59 L85 70 L92 66 Z"/>
    ${nameText}
    <text class="kit-number" x="50" y="88" text-anchor="middle">${number ?? ""}</text>
  </svg>`;
}

// Fills in the numbers and colours of silhouettes drawn before the data arrived.
export function applyKits(root = document) {
  for (const card of root.querySelectorAll(".player-card[data-club], .team-slot[data-club]")) {
    for (const [name, value] of Object.entries(cardThemeVars(card.dataset.club))) card.style.setProperty(name, value);
  }
  for (const svg of root.querySelectorAll("svg.kit")) {
    const { primary, secondary, numberColor } = kitColors(svg.dataset.kitClub);
    svg.style.setProperty("--kit-primary", primary);
    svg.style.setProperty("--kit-secondary", secondary);
    svg.style.setProperty("--kit-number", numberColor);
    const text = svg.querySelector(".kit-number");
    const number = shirtNumber(svg.dataset.kitCard);
    if (text && number != null) text.textContent = String(number);
  }
}

export function loadKits() {
  loading ||= fetch("/kits.json", { cache: "no-cache" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("kits"))))
    .then((data) => {
      kits = data;
      numberByKey = new Map();
      for (const [number, keys] of Object.entries(data.numbers || {})) {
        for (const key of keys) numberByKey.set(key, Number(number));
      }
      applyKits();
    })
    .catch(() => {});
  return loading;
}
