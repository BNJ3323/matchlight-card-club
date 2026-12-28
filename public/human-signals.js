// Silent "are you human" check: the page counts the real (trusted) clicks, key presses and pointer moves
// it has seen; a script that drives the API directly, or an automated browser, has none of them.
// A player who passes is never asked anything; anyone else gets the small question as before.
export const MIN_TRUSTED_EVENTS = 5;
export const MIN_PAGE_AGE_MS = 15000;

export function looksHuman(signals) {
  if (!signals || typeof signals !== "object") return false;
  const { trusted, moves, ageMs, webdriver } = signals;
  if (webdriver === true) return false;
  if (!Number.isFinite(trusted) || !Number.isFinite(ageMs)) return false;
  return trusted >= MIN_TRUSTED_EVENTS && ageMs >= MIN_PAGE_AGE_MS && (Number.isFinite(moves) ? moves >= 0 : true);
}
