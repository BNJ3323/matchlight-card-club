// Neutral player silhouette wearing the club's shirt colours and the player's shirt number for that season.
// No face, no skin tone, no logo: every player is drawn the same way.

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

export function shirtNumber(cardId) {
  return numberByKey?.get(String(cardId).slice(-(kits?.keyLength || 10))) ?? null;
}

function paintAttributes(card) {
  const { primary, secondary, numberColor } = kitColors(card.clubId);
  return `style="--kit-primary:${primary};--kit-secondary:${secondary};--kit-number:${numberColor};--kit-skin:${NEUTRAL}"`;
}

// `crop: "bust"` zooms on the head and chest for small round avatars.
export function kitMarkup(card, { crop = "full" } = {}) {
  const number = shirtNumber(card.id);
  const viewBox = crop === "bust" ? "6 8 88 88" : "0 0 100 120";
  return `<svg class="kit kit-${crop}" viewBox="${viewBox}" preserveAspectRatio="xMidYMax meet" data-kit-club="${card.clubId}" data-kit-card="${card.id}" ${paintAttributes(card)} aria-hidden="true" focusable="false">
    <path class="kit-skin" d="M13 76 L22 80 L17 102 L8 98 Z M87 76 L78 80 L83 102 L92 98 Z"/>
    <rect class="kit-skin" x="44" y="33" width="12" height="14" rx="3"/>
    <circle class="kit-skin" cx="50" cy="23" r="13"/>
    <path class="kit-shirt" d="M32 44 Q50 54 68 44 L88 55 L79 79 L70 73 L70 116 L30 116 L30 73 L21 79 L12 55 Z"/>
    <path class="kit-trim" d="M36 45 Q50 57 64 45 L60 41 Q50 50 40 41 Z M12 55 L19 59 L15 70 L8 66 Z M88 55 L81 59 L85 70 L92 66 Z"/>
    <text class="kit-number" x="50" y="86" text-anchor="middle">${number ?? ""}</text>
  </svg>`;
}

// Fills in the numbers and colours of silhouettes drawn before the data arrived.
export function applyKits(root = document) {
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
