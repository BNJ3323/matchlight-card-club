// The packs on sale. The server and the SQL function (supabase/schema.sql) apply these same
// prices and sizes, so change them in both places; tests/packs.test.mjs checks they agree.
export const MIN_RATING_ULTIMATE = 75;

export const PACK_TYPES = [
  {
    id: "standard",
    name: "Jour de match",
    shopName: "Pack supplémentaire",
    size: 3,
    cost: 350,
    prefixes: ["pl-", "l1-", "es-"],
    blurb: "3 joueurs de Ligue 1, de Premier League ou de La Liga.",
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
    id: "ultimate",
    name: "Ultime",
    size: 10,
    cost: 1000,
    prefixes: ["pl-", "l1-", "es-"],
    minRating: MIN_RATING_ULTIMATE,
    blurb: "10 joueurs, tous championnats, dont au moins un à 75 de note ou plus.",
    shop: true
  }
];

export function findPackType(id) {
  return PACK_TYPES.find((pack) => pack.id === id) || null;
}
