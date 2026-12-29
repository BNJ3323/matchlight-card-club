// The packs on sale. The server and the SQL function (supabase/schema.sql) apply these same
// prices and sizes, so change them in both places; tests/packs.test.mjs checks they agree.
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
    guaranteed: "ELITE",
    blurb: "10 joueurs, 5 championnats, dont 1 Projecteur garanti.",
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
