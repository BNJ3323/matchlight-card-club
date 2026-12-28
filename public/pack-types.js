// The packs on sale. The server and the SQL function (supabase/schema.sql) apply these same
// prices and sizes, so change them in both places; tests/packs.test.mjs checks they agree.
// Rating bracket of the best card in an Ultimate pack, with its chance in percent. The other
// nine cards never rate above the bracket's ceiling, so these odds describe the whole pack.
export const ULTIMATE_ODDS = [
  { min: 85, max: 99, chance: 15 },
  { min: 80, max: 84, chance: 25 },
  { min: 76, max: 79, chance: 60 }
];

export function pickUltimateBracket(roll = Math.random() * 100) {
  let threshold = 0;
  for (const bracket of ULTIMATE_ODDS) {
    threshold += bracket.chance;
    if (roll < threshold) return bracket;
  }
  return ULTIMATE_ODDS[ULTIMATE_ODDS.length - 1];
}

export const PACK_TYPES = [
  {
    id: "standard",
    name: "Jour de match",
    shopName: "Pack supplémentaire",
    size: 3,
    cost: 100,
    prefixes: ["pl-", "l1-", "es-", "de-", "it-"],
    blurb: "3 joueurs de Ligue 1, Premier League, La Liga, Bundesliga ou Serie A.",
    shop: false
  },
  {
    id: "laliga",
    name: "La Liga",
    size: 3,
    cost: 450,
    prefixes: ["es-"],
    blurb: "3 joueurs du championnat espagnol.",
    shop: true
  },
  {
    id: "premier-league",
    name: "Premier League",
    size: 3,
    cost: 450,
    prefixes: ["pl-"],
    blurb: "3 joueurs du championnat anglais.",
    shop: true
  },
  {
    id: "ligue-1",
    name: "Ligue 1",
    size: 3,
    cost: 450,
    prefixes: ["l1-"],
    blurb: "3 joueurs du championnat français.",
    shop: true
  },
  {
    id: "bundesliga",
    name: "Bundesliga",
    size: 3,
    cost: 450,
    prefixes: ["de-"],
    blurb: "3 joueurs du championnat allemand.",
    shop: true
  },
  {
    id: "serie-a",
    name: "Serie A",
    size: 3,
    cost: 450,
    prefixes: ["it-"],
    blurb: "3 joueurs du championnat italien.",
    shop: true
  },
  {
    id: "ultimate",
    name: "Ultime",
    size: 10,
    cost: 1000,
    prefixes: ["pl-", "l1-", "es-", "de-", "it-"],
    odds: ULTIMATE_ODDS,
    blurb: "10 joueurs, 5 championnats. Meilleure carte : 15 % à 85+, 25 % à 80-84, 60 % à 76-79.",
    shop: true
  },
  {
    id: "icon",
    name: "Icône",
    size: 1,
    cost: 10000,
    prefixes: ["ic-"],
    blurb: "1 Icône garantie : une légende du football, rareté Iconique.",
    shop: true
  }
];

export function findPackType(id) {
  return PACK_TYPES.find((pack) => pack.id === id) || null;
}
