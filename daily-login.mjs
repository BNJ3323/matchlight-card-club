// Daily login reward: day 1..7 of a streak of consecutive days, then it starts over.
// The Supabase database holds the same table (matchlight_login_reward); a test keeps both in step.
export const LOGIN_REWARDS = [50, 100, 100, 250, 250, 250, 500];

// What the next claim would be, given the last claimed day and the streak reached then.
export function nextLoginDay({ lastClaim, streak }, today, yesterday) {
  if (!lastClaim || lastClaim < yesterday) return { day: 1, claimedToday: false };
  if (lastClaim === today) return { day: streak, claimedToday: true };
  return { day: (streak % 7) + 1, claimedToday: false };
}
