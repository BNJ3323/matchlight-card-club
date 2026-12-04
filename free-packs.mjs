// Free packs: a stock of 5 that refills by one every 10 minutes.
// The timer only runs while the stock is below the limit. Mirrors matchlight_free_packs in supabase/schema.sql.
export const FREE_PACK_LIMIT = 5;
export const FREE_PACK_INTERVAL_MS = 10 * 60 * 1000;

// state: { stock, refilledAt (ms) }. Returns the state brought up to `now`, plus the wait for the next pack.
export function refillFreePacks(state, now = Date.now()) {
  let { stock, refilledAt } = state;
  if (stock >= FREE_PACK_LIMIT) {
    return { stock: FREE_PACK_LIMIT, refilledAt: now, nextInMs: null };
  }
  const steps = Math.max(0, Math.floor((now - refilledAt) / FREE_PACK_INTERVAL_MS));
  stock = Math.min(FREE_PACK_LIMIT, stock + steps);
  refilledAt = stock >= FREE_PACK_LIMIT ? now : refilledAt + steps * FREE_PACK_INTERVAL_MS;
  return { stock, refilledAt, nextInMs: stock >= FREE_PACK_LIMIT ? null : Math.max(1, FREE_PACK_INTERVAL_MS - (now - refilledAt)) };
}

// Spends one pack. Returns the new state, or null when none is left.
export function takeFreePack(state, now = Date.now()) {
  const current = refillFreePacks(state, now);
  if (current.stock <= 0) return null;
  const refilledAt = current.stock >= FREE_PACK_LIMIT ? now : current.refilledAt;
  return refillFreePacks({ stock: current.stock - 1, refilledAt }, now);
}

export function freePackStatus(state, now = Date.now()) {
  const current = refillFreePacks(state, now);
  return {
    dailyPacksRemaining: current.stock,
    dailyPacksLimit: FREE_PACK_LIMIT,
    nextFreePackInSeconds: current.nextInMs === null ? null : Math.ceil(current.nextInMs / 1000)
  };
}
