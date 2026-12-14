// "Défi de création": hand in a squad of cards, get a one-card reward. The SQL function
// matchlight_challenge_submit (supabase/schema.sql) applies these same rules, so change both;
// tests/challenges.test.mjs checks they agree.
export const CHALLENGES = [
  { id: "foundation", name: "Défi Fondation", need: 11, from: "COMMON", to: "RARE", min: 75, max: 80, reward: "1 joueur Rare de 75 à 80" },
  { id: "foundation-plus", name: "Défi Fondation +", need: 22, from: "COMMON", to: "RARE", min: 0, max: 99, reward: "1 joueur Rare (toutes notes)" },
  { id: "rare", name: "Défi Rare", need: 11, from: "RARE", to: "ELITE", min: 86, max: 90, reward: "1 joueur Projecteur de 86 à 90" },
  { id: "rare-plus", name: "Défi Rare +", need: 22, from: "RARE", to: "ELITE", min: 0, max: 99, reward: "1 joueur Projecteur (toutes notes)" },
  { id: "projector", name: "Défi Projecteur", need: 5, from: "ELITE", to: "ELITE", min: 0, max: 99, reward: "1 joueur Projecteur au hasard" }
];
