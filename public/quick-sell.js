// Quick sale: the game buys a card back at once, at a fixed price by rarity.
// Galerie cards are never bought back.
export const QUICK_SELL_PRICES = { COMMON: 25, RARE: 150, ELITE: 400, ICONIC: 6000 };
export const quickSellPrice = (rarity) => QUICK_SELL_PRICES[rarity] || 0;
