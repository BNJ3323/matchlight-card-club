// Bets on real matches (Ligue 1, Liga, Premier League, Bundesliga, Serie A), paid with game credits only.
// Fixtures, scores and standings come from football-data.org (free plan). The free plan has no
// bookmaker odds, so we price each match ourselves from the league table.
export const COMPETITIONS = [
  { code: "FL1", name: "Ligue 1" },
  { code: "PD", name: "Liga" },
  { code: "PL", name: "Premier League" },
  { code: "BL1", name: "Bundesliga" },
  { code: "SA", name: "Serie A" }
];
export const MAX_STAKE = 1000;
export const MARGIN = 0.08; // the "house" keeps 8 %: implied probabilities add up to 108 %
export const MIN_ODDS = 1.1;
export const MAX_ODDS = 15;

const API = "https://api.football-data.org/v4";
const DAY = 86_400_000;
const GRID = 9; // scores 0..8 for each side are enough for league football

function poisson(lambda) {
  const out = [Math.exp(-lambda)];
  for (let k = 1; k < GRID; k += 1) out.push((out[k - 1] * lambda) / k);
  return out;
}

// Rows are the TOTAL standing table: { team: { id }, playedGames, goalsFor, goalsAgainst }.
// Attack and defence are goals per game against the league average, pulled towards 1 early in
// the season (few games played), and the home side gets a small boost.
export function matchProbabilities(rows, homeId, awayId) {
  const played = rows.reduce((sum, row) => sum + (row.playedGames || 0), 0);
  const goals = rows.reduce((sum, row) => sum + (row.goalsFor || 0), 0);
  const average = played > 0 ? goals / played : 1.35;
  const strength = (id) => {
    const row = rows.find((item) => item.team?.id === id);
    const games = row?.playedGames || 0;
    if (!row || games === 0 || average === 0) return { attack: 1, defence: 1 };
    const weight = games / (games + 6);
    const attack = row.goalsFor / games / average;
    const defence = row.goalsAgainst / games / average;
    return { attack: 1 + weight * (attack - 1), defence: 1 + weight * (defence - 1) };
  };
  const home = strength(homeId);
  const away = strength(awayId);
  const lambdaHome = Math.min(4, Math.max(0.3, average * 1.12 * home.attack * away.defence));
  const lambdaAway = Math.min(4, Math.max(0.3, (average / 1.12) * away.attack * home.defence));
  const goalsHome = poisson(lambdaHome);
  const goalsAway = poisson(lambdaAway);
  let h = 0;
  let d = 0;
  let a = 0;
  for (let i = 0; i < GRID; i += 1) {
    for (let j = 0; j < GRID; j += 1) {
      const p = goalsHome[i] * goalsAway[j];
      if (i > j) h += p;
      else if (i === j) d += p;
      else a += p;
    }
  }
  const sum = h + d + a;
  return { home: h / sum, draw: d / sum, away: a / sum };
}

export function oddsFromProbabilities({ home, draw, away }) {
  const price = (p) => Math.min(MAX_ODDS, Math.max(MIN_ODDS, Math.round(100 / (p * (1 + MARGIN))) / 100));
  return { home: price(home), draw: price(draw), away: price(away) };
}

export const matchOdds = (rows, homeId, awayId) => oddsFromProbabilities(matchProbabilities(rows, homeId, awayId));

// What the sync sends to the database for one competition.
export function buildMatchRows(competition, matchesJson, standingsJson) {
  const table = standingsJson?.standings?.find((item) => item.type === "TOTAL")?.table ?? [];
  return (matchesJson?.matches ?? [])
    .filter((m) => m?.id && m.homeTeam?.id && m.awayTeam?.id && m.utcDate)
    .map((m) => {
      const odds = matchOdds(table, m.homeTeam.id, m.awayTeam.id);
      const full = m.score?.fullTime ?? {};
      return {
        id: m.id,
        competition: competition.code,
        competitionName: competition.name,
        home: m.homeTeam.shortName || m.homeTeam.name,
        away: m.awayTeam.shortName || m.awayTeam.name,
        kickoff: m.utcDate,
        status: m.status,
        homeGoals: Number.isInteger(full.home) ? full.home : null,
        awayGoals: Number.isInteger(full.away) ? full.away : null,
        oddsHome: odds.home,
        oddsDraw: odds.draw,
        oddsAway: odds.away
      };
    });
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// Reads fixtures (2 days back to 8 days ahead) and standings for the five leagues: 10 calls,
// exactly the free plan's 10 calls a minute. One broken competition does not stop the others.
export async function fetchRealMatches({ token, fetchImpl = fetch, now = Date.now(), onError = () => {} }) {
  const get = async (path) => {
    const response = await fetchImpl(`${API}${path}`, { headers: { "X-Auth-Token": token } });
    if (!response.ok) throw new Error(`football-data.org ${response.status} on ${path.split("?")[0]}`);
    return response.json();
  };
  const range = `dateFrom=${isoDay(now - 2 * DAY)}&dateTo=${isoDay(now + 8 * DAY)}`;
  const rows = [];
  for (const competition of COMPETITIONS) {
    try {
      const matches = await get(`/competitions/${competition.code}/matches?${range}`);
      const standings = await get(`/competitions/${competition.code}/standings`).catch((error) => {
        onError(error);
        return null;
      });
      rows.push(...buildMatchRows(competition, matches, standings));
    } catch (error) {
      onError(error);
    }
  }
  return rows;
}

// Keeps the data fresh without a background job: a free Render service goes to sleep, so the sync
// runs when someone opens the bets and the last one is older than `maxAgeMs`.
export function createRealMatchSync({ token, fetchImpl = fetch, store, maxAgeMs = 10 * 60_000, now = () => Date.now(), log = console.warn }) {
  let lastRun = 0;
  let running = null;
  return {
    enabled: Boolean(token),
    async ensureFresh() {
      if (!token) return false;
      if (running) return running;
      if (now() - lastRun < maxAgeMs) return false;
      running = (async () => {
        try {
          const rows = await fetchRealMatches({ token, fetchImpl, now: now(), onError: (error) => log(`[bets] ${error.message}`) });
          if (rows.length) await store(rows);
          lastRun = now();
          return rows.length > 0;
        } catch (error) {
          log(`[bets] ${error.message}`);
          lastRun = now() - maxAgeMs + 60_000; // try again in a minute
          return false;
        } finally {
          running = null;
        }
      })();
      return running;
    }
  };
}

export function validateBet(payload) {
  const matchId = Number(payload?.matchId);
  const stake = Number(payload?.stake);
  const pick = payload?.pick;
  if (!Number.isSafeInteger(matchId) || matchId <= 0) throw Object.assign(new Error("Choisis un match."), { status: 400 });
  if (!["H", "D", "A"].includes(pick)) throw Object.assign(new Error("Choisis un résultat."), { status: 400 });
  if (!Number.isInteger(stake) || stake < 1 || stake > MAX_STAKE) {
    throw Object.assign(new Error(`La mise doit être entre 1 et ${MAX_STAKE} crédits.`), { status: 400 });
  }
  return { matchId, pick, stake };
}
