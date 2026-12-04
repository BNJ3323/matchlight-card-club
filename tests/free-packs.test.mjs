import { test } from "node:test";
import assert from "node:assert/strict";
import { FREE_PACK_INTERVAL_MS as TEN_MIN, FREE_PACK_LIMIT, freePackStatus, refillFreePacks, takeFreePack } from "../free-packs.mjs";

const T0 = 1_000_000_000_000;

test("a full stock stays at 5 and has no countdown", () => {
  const status = freePackStatus({ stock: 5, refilledAt: T0 - 99 * TEN_MIN }, T0);
  assert.deepEqual(status, { dailyPacksRemaining: 5, dailyPacksLimit: 5, nextFreePackInSeconds: null });
});

test("five packs can be taken in a row, then none until ten minutes pass", () => {
  let state = { stock: FREE_PACK_LIMIT, refilledAt: T0 };
  for (let i = 4; i >= 0; i--) {
    state = takeFreePack(state, T0);
    assert.equal(state.stock, i);
  }
  assert.equal(takeFreePack(state, T0 + TEN_MIN - 1), null);
  assert.equal(freePackStatus(state, T0).nextFreePackInSeconds, 600);
  const later = takeFreePack(state, T0 + TEN_MIN);
  assert.equal(later.stock, 0);
});

test("one pack comes back every ten minutes and the stock never exceeds 5", () => {
  const state = { stock: 0, refilledAt: T0 };
  assert.equal(refillFreePacks(state, T0 + 25 * 60_000).stock, 2);
  assert.equal(freePackStatus(state, T0 + 25 * 60_000).nextFreePackInSeconds, 300);
  assert.equal(refillFreePacks(state, T0 + 24 * 3600_000).stock, 5);
});

test("taking from a full stock starts the timer from now", () => {
  const taken = takeFreePack({ stock: 5, refilledAt: T0 - 3 * TEN_MIN }, T0);
  assert.equal(taken.stock, 4);
  assert.equal(taken.nextInMs, TEN_MIN);
});
