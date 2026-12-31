// Quick sale: the game buys a card back at once. Fondation and Rare have a fixed price by rarity;
// Projecteur and Iconique are priced by rating. Galerie cards are never bought back.
export const QUICK_SELL_PRICES = { COMMON: 25, RARE: 150 };
export const QUICK_SELL_BY_RATING = { 95: 3000, 94: 2000, 93: 1000, 92: 900, 91: 800, 90: 700, 89: 650, 88: 600, 87: 550, 86: 500 };
export const quickSellPrice = (rarity, rating) => {
  if (rarity === "ELITE" || rarity === "ICONIC") {
    const note = Math.min(95, Math.max(86, Math.round(Number(rating) || 86)));
    return QUICK_SELL_BY_RATING[note];
  }
  return QUICK_SELL_PRICES[rarity] || 0;
};
