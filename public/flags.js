// Nationality (as stored in the database: French or English country names, FIFA/ISO codes, "Drapeau de …")
// -> flag file in /flags. Unknown or missing nationalities have no flag.

const NAMES = {
  france: "fr", espagne: "es", spain: "es", angleterre: "gb-eng", england: "gb-eng", ecosse: "gb-sct", scotland: "gb-sct",
  "pays de galles": "gb-wls", wales: "gb-wls", "irlande du nord": "gb-nir", "northern ireland": "gb-nir",
  irlande: "ie", "republique d'irlande": "ie", "republic of ireland": "ie",
  argentine: "ar", argentina: "ar", bresil: "br", brazil: "br", portugal: "pt", senegal: "sn", maroc: "ma",
  "cote d'ivoire": "ci", "ivory coast": "ci", belgique: "be", belgium: "be", mali: "ml", italie: "it", italy: "it",
  "pays-bas": "nl", netherlands: "nl", uruguay: "uy", cameroun: "cm", cameroon: "cm", serbie: "rs", serbia: "rs",
  algerie: "dz", allemagne: "de", germany: "de", ghana: "gh", danemark: "dk", denmark: "dk", "etats-unis": "us",
  "united states": "us", suisse: "ch", switzerland: "ch", croatie: "hr", croatia: "hr", suede: "se", colombie: "co",
  nigeria: "ng", turquie: "tr", japon: "jp", japan: "jp", guinee: "gn", guinea: "gn", pologne: "pl", poland: "pl",
  mexique: "mx", "republique democratique du congo": "cd", "rd congo": "cd", rdc: "cd", tunisie: "tn", tunisia: "tn",
  venezuela: "ve", norvege: "no", norway: "no", grece: "gr", greece: "gr", "bosnie-herzegovine": "ba", roumanie: "ro",
  romania: "ro", chili: "cl", tchequie: "cz", ukraine: "ua", slovaquie: "sk", georgie: "ge", gabon: "ga",
  equateur: "ec", autriche: "at", austria: "at", comores: "km", "coree du sud": "kr", "south korea": "kr",
  "burkina faso": "bf", paraguay: "py", congo: "cg", "republique du congo": "cg", benin: "bj", slovenie: "si",
  togo: "tg", albanie: "al", russie: "ru", perou: "pe", hongrie: "hu", mauritanie: "mr", israel: "il",
  "cap-vert": "cv", "cape verde": "cv", finlande: "fi", angola: "ao", luxembourg: "lu", kosovo: "xk", egypte: "eg",
  haiti: "ht", islande: "is", "republique centrafricaine": "cf", centrafrique: "cf", "republica centroafricana": "cf",
  armenie: "am", canada: "ca", jamaica: "jm", "guinee-bissau": "gw", madagascar: "mg",
  montenegro: "me", mozambique: "mz", "arabie saoudite": "sa", "macedoine du nord": "mk", macedoine: "mk",
  "costa rica": "cr", zimbabwe: "zw", estonie: "ee", zambie: "zm", indonesie: "id", "afrique du sud": "za",
  "south africa": "za", australie: "au", chine: "cn", "republique populaire de chine": "cn", gambie: "gm",
  "trinite-et-tobago": "tt", "nueva zelanda": "nz", "nouvelle-zelande": "nz", guadeloupe: "gp", martinique: "mq",
  qatar: "qa", andorre: "ad", irak: "iq", somalia: "so", honduras: "hn", tchad: "td", tanzanie: "tz", bulgarie: "bg",
  thailande: "th", bretagne: "fr", algeria: "dz", australia: "au", "bosnia and herzegovina": "ba", bulgaria: "bg",
  chile: "cl", "czech republic": "cz", "dominican republic": "do", ecuador: "ec", kenya: "ke", lithuania: "lt",
  morocco: "ma", "north macedonia": "mk", panama: "pa", "sierra leone": "sl", turkey: "tr"
};

const CODES = {
  FRA: "fr", ESP: "es", SPA: "es", ENG: "gb-eng", SCO: "gb-sct", WAL: "gb-wls", NIR: "gb-nir", IRL: "ie", IRE: "ie",
  BRA: "br", NED: "nl", NLD: "nl", BEL: "be", SEN: "sn", GER: "de", DEU: "de", CIV: "ci", POR: "pt", PRT: "pt",
  USA: "us", ITA: "it", CMR: "cm", SWE: "se", ARG: "ar", DEN: "dk", DNK: "dk", NGA: "ng", NGR: "ng", NOR: "no",
  GHA: "gh", CAN: "ca", POL: "pl", MAR: "ma", COL: "co", AUT: "at", ALG: "dz", DZA: "dz", AUS: "au", MLI: "ml",
  JPN: "jp", JAP: "jp", GRE: "gr", GRC: "gr", SUI: "ch", CHE: "ch", SWI: "ch", JAM: "jm", COD: "cd", DRC: "cd",
  EGY: "eg", CHI: "cl", CZE: "cz", SRB: "rs", SER: "rs", TUR: "tr", SVK: "sk", ECU: "ec", TUN: "tn", CRO: "hr",
  HRV: "hr", GUI: "gn", GIN: "gn", UKR: "ua", FIN: "fi", BFA: "bf", MNE: "me", DOM: "do", HUN: "hu", URU: "uy",
  URY: "uy", KOR: "kr", EQG: "gq", GNQ: "gq", BIH: "ba", ALB: "al", MTQ: "mq", ISL: "is", CGO: "cg", COG: "cg",
  CPV: "cv", CRC: "cr", BEN: "bj", KOS: "xk", KVX: "xk", GNB: "gw", RSA: "za", GAB: "ga", PAR: "py", PRY: "py",
  TOG: "tg", TGO: "tg", MEX: "mx", ZIM: "zw", RUS: "ru", KEN: "ke", VEN: "ve", ISR: "il", BER: "bm", NZL: "nz",
  HAI: "ht", CUR: "cw", CUW: "cw", CAF: "cf", CTA: "cf", SVN: "si", SLO: "si", COM: "km", LUX: "lu", IRN: "ir",
  LBY: "ly", NIG: "ne", MAD: "mg", MDG: "mg", EST: "ee", ANG: "ao", PAN: "pa", ZAM: "zm", ROU: "ro", ROM: "ro",
  HON: "hn", LVA: "lv", ARM: "am", IRQ: "iq", THA: "th", GLP: "gp", BLR: "by", SLE: "sl", GRN: "gd", MLT: "mt",
  LTU: "lt", SYR: "sy", CUB: "cu", MSR: "ms", UZB: "uz", TRI: "tt", SUR: "sr", PRI: "pr", PER: "pe", NMK: "mk",
  MTN: "mr", GAM: "gm", GMB: "gm", PHI: "ph", BDI: "bi", SKN: "kn", UAE: "ae", RDC: "cd"
};

function plain(value) {
  return String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const cache = new Map();

export function flagCode(nationality) {
  const key = String(nationality ?? "");
  if (cache.has(key)) return cache.get(key);
  let text = plain(key).replace(/^drapeau (?:de la |de l'|des |du |d'|de )/, "");
  let code = NAMES[text] ?? CODES[key.trim().toUpperCase()] ?? CODES[text.toUpperCase()] ?? null;
  cache.set(key, code);
  return code;
}

const PARTICLES = new Set(["de", "da", "do", "dos", "das", "di", "del", "della", "van", "von", "der", "den", "ten", "ter", "le", "la", "el", "al", "bin", "mac", "dal", "du", "des", "op", "zu"]);

// Name printed on the back of the shirt: the surname, with particles ("van Dijk") and "Jr" kept.
export function shirtName(fullName) {
  const words = String(fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  let end = words.length;
  let suffix = "";
  if (end > 1 && /^(jr\.?|junior|júnior|filho)$/i.test(words[end - 1])) { suffix = " JR"; end -= 1; }
  let start = end - 1;
  while (start > 0 && PARTICLES.has(words[start - 1].toLowerCase())) start -= 1;
  return (words.slice(start, end).join(" ") + suffix).toLocaleUpperCase("fr-FR");
}
