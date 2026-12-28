# Matchlight

Matchlight is an original football-card collection game demo for a CDA project. It includes real Ligue 1, Premier League, La Liga, Bundesliga, and Serie A player and club names for seasons 2016/17–2026/27, with fictional game ratings, rarity, and attributes. It uses no official card images or logos and is not an official or exhaustive football-card catalog.

## Run locally

Requires Node.js 22.13 or newer. Local mode uses Node's built-in SQLite module. Supabase mode uses the Supabase Auth and Data APIs; it does not connect to PostgreSQL with a database password.

```powershell
npm start
```

Open `http://127.0.0.1:4173`. By default, the server creates `data/matchlight.sqlite` on first run. Stop it with `Ctrl+C`.

## Supabase accounts and cloud storage

1. In the Supabase Dashboard, open **SQL Editor**, create a query, paste the complete contents of `supabase/schema.sql`, and run it once. This creates the tables, secure RPC functions, and a database-enforced limit of 20 non-deleted Auth accounts. Existing accounts count toward the limit, including unconfirmed accounts. Re-running the schema on an existing project is safe and preserves game data. No database password or `DATABASE_URL` is needed.
2. In **Project Settings → API Keys**, copy the project URL and publishable/anon key. A server-only **secret key** is needed to seed/migrate the catalog and use the admin import. Keep it in `.env` only; never put it in browser code or share it.
3. Copy `.env.example` to `.env`. Set `STORAGE_MODE=supabase`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY`. For catalog seeding, set `SUPABASE_SECRET_KEY`; older projects can use the legacy `SUPABASE_SERVICE_ROLE_KEY` instead. Set `SUPABASE_CATALOG_ADMIN_EMAIL` and `MIGRATION_USER_EMAIL` to the email used for your Matchlight account.
4. Import the built-in player catalog:

   ```powershell
   npm.cmd run supabase:seed
   ```

5. Start Matchlight, create an account from the sign-in screen, and confirm the email if Supabase requests it:

   ```powershell
   npm.cmd start
   ```

6. To copy the current local club into that cloud account, stop the server and run:

   ```powershell
   npm.cmd run supabase:migrate
   ```

   The one-time migration copies the catalog, wallet, pack history, daily pack usage, and collection copies. It refuses to run again or merge into an account that already has pack/collection activity. The local SQLite file is left unchanged.

Email/password authentication is handled by Supabase Auth. Each account's wallet, daily quota, packs, and collection are kept separate. Normal game operations use authenticated, user-scoped Supabase RPCs; the server-only secret key is limited to catalog administration and one-time migration.

   ## Deploy for free on Render

   The included `render.yaml` configures a free Node web service. Create a **Blueprint** in Render from the private GitHub repository and provide `SUPABASE_URL` and `SUPABASE_ANON_KEY` when prompted. Use the project URL (without `/rest/v1/`) and the publishable/anon key. The server-only secret key is not needed for normal gameplay; add `SUPABASE_SECRET_KEY` and `SUPABASE_CATALOG_ADMIN_EMAIL` as Render environment variables only if the hosted app needs catalog administration.

   After Render creates the public URL, update Supabase **Authentication → URL Configuration**: set **Site URL** to the Render URL and add that URL (and its `/**` path) to the allowed redirect URLs. Keep `.env` and all secret keys out of GitHub; `.gitignore` excludes local environment files and SQLite data.

   Render's free web services sleep after 15 minutes without traffic and may take a little while to wake. They have no persistent disk, so this deployment uses Supabase for cloud game data.

Run the API tests with:

```powershell
node --test
```

## Play

The demo club starts with 1,200 credits. It has a stock of five free packs that refills by one every ten minutes; each pack contains three player pulls and does not spend credits. Additional packs cost 100 credits each. Pulls from the Ligue 1, Premier League, La Liga, Bundesliga, or Serie A rosters join the persistent collection. The pack tears open and reveals cards in rarity order; the light, foil split, and card entrance intensify for rarer pulls. Reduced-motion preferences are respected. The collection view supports text, position, and rarity filters. Every visible catalog row opens a complete player-card sheet, and each card in the collection does the same. Pack history, free-pack stock, wallet changes, and duplicate pulls are stored in SQLite locally or in Supabase for cloud accounts.

## Import a card catalog

Use the **Catalogue** view to import a JSON file. The root object must contain a `cards` array (up to 20,000 entries and 16 MB per upload). An existing card `id` is updated; new players, clubs, and card versions are inserted in one database transaction. Invalid batches are rejected without partial writes. Source fields such as `sourceTitle`, `sourceRevision`, and `sourceUrl` are retained when provided.

`data/premier-league-rosters-2016-2027.json`, `data/ligue-1-rosters-2016-2027.json`, and `data/la-liga-rosters-2016-2027.json` are the import-ready, attributed rosters; `data/bundesliga-rosters-2016-2027.json` and `data/serie-a-rosters-2016-2027.json` were rebuilt from English Wikipedia club-season squad articles (CC BY-SA 4.0; a few club seasons have no page and are missing; ratings of ~440 stars follow `data/rating-boosts-bundesliga-serie-a.json`). They contain 6,734 Premier League, 6,833 Ligue 1, 6,326 La Liga, 6,953 Bundesliga, and 7,343 Serie A player-season/club cards, each covering 11 seasons; 2026/27 is an in-progress snapshot. Ratings are fictional game values. About 356 well-known players have a hand-set rating per season (`data/rating-overrides.json`): 147 applied once by `scripts/apply-realistic-ratings.mjs`, and 209 mid-level stars raised by `scripts/apply-rating-boosts.mjs` from the career curves in `data/rating-boosts.json` (never lowering a rating or a rarity); every other player is generated and capped below 77, so only reviewed players reach 78+. Rarity follows each card's own rating: 86+ is ELITE (shown as Projecteur), 76–85 is RARE and the rest COMMON (Fondation), so a player can be rarer in his best seasons. Goalkeeper attributes use the FIFA-style names below, with generated values rather than official ratings. `data/demo-cards.json` is an empty import template; the live catalog starts without fictional demo players. Outfield cards use this stats shape:

```json
{
  "stats": {
    "pace": 72,
    "shooting": 41,
    "passing": 78,
    "dribbling": 67,
    "defending": 81,
    "physical": 76
  }
}
```

Positions: source groups `GK`, `DF`, `MF`, and `FW`, plus tactical positions `CB`, `LB`, `RB`, `CDM`, `CM`, `CAM`, `LW`, `RW`, `ST`. Rarities: `COMMON`, `RARE`, `ELITE`. Ratings are whole numbers from 40 to 99; the six game stats are whole numbers from 0 to 99.

Goalkeeper `stats` use `diving`, `handling`, `kicking`, `reflexes`, `speed`, and `positioning`, displayed as Plongeon, Jeu à la main, Jeu au pied, Réflexes, Vitesse, and Placement. The importer still accepts older goalkeeper cards that use the outfield stat keys.

## Data attribution

All three league rosters are derived from [OpenFootballBase-Data 1.30.0](https://github.com/florentfougeres/OpenFootballBase-Data/releases/tag/data-1.30.0), based on Wikipedia (CC BY-SA 4.0) and Wikidata (CC0). The datasets are filtered to the selected seasons and exclude image and logo fields. See [DATA-ATTRIBUTION.md](DATA-ATTRIBUTION.md) for attribution and license details. The source title, revision, URL, language, and confidence are preserved per roster entry and in catalog exports.

## Relational model

Both database modes separate `players`, `clubs`, and `cards`. In local SQLite mode, `accounts` and `wallets` hold the demo club. In Supabase mode, each `accounts` row references a Supabase Auth user; wallets, pack history, free-pack stock, and collection copies are keyed to that user's UUID. Source provenance is stored with each card. Foreign keys, rating/stat checks, scoped API queries, and transactions protect consistency.

## API

- `GET /api/state` — wallet and collection/catalog counts, plus the free-pack stock and the wait for the next one
- `GET /api/catalog?search=&position=&rarity=` — filter available cards and return both source attribution records
- `GET /api/collection` — owned card totals and duplicate counts
- `POST /api/catalog/import` — atomically upsert `{ "cards": [...] }`
- `POST /api/packs/open` — open `{ "source": "daily" }` for a free pack or `{ "source": "paid" }` for a 100-credit pack; an omitted source defaults to `paid`
- Supabase mode adds `/api/auth/signup`, `/api/auth/login`, `/api/auth/session`, and `/api/auth/logout`; session tokens are stored in HttpOnly cookies.
- `GET /api/lineup` and `PUT /api/lineup` read and save the team sheet shown in the **Équipe** tab: a formation (`4-3-3`, `4-4-2`, `4-2-3-1`, `3-5-2`, `3-4-3`, `5-3-2`), 11 starters and 7 substitutes, as arrays of card ids (`null` for an empty slot). The server only accepts cards you own, each card once and each player once. In Supabase mode the `lineups` table and the `matchlight_lineup` / `matchlight_save_lineup` functions come from the "Team sheet" section at the end of `supabase/schema.sql`.
- `GET /api/league`, `POST /api/league/join` and `GET /api/league/matches/:id` power the **Ligue** tab (Supabase mode only). Every new account waits in an unlimited queue; each time 20 clubs are waiting a league is created and starts on the following Monday (Europe/Paris): 19 rounds, everyone meets everyone once, 10 matches per round, two rounds a week: odd rounds on Wednesday, even rounds on Sunday (15:00, 17:00, 19:00, 20:30, 22:00, two matches per slot). Teams are frozen one hour before each match (the lineup cannot be saved until the match is played) and the match is simulated at kick-off from the frozen teams: expected goals depend on the strength difference (88 % starters average, 12 % bench average). A club without 11 starters, goalkeeper first, loses 0-3 (double forfeit: 0-0). Everything runs lazily inside `matchlight_league_tick()`, called by the league and lineup functions, so no scheduler is needed. The opponent's team is shown once the round is frozen. Local SQLite mode has a single club and no league.

## Security alerts

The server watches for suspicious activity and e-mails the admin: many failed sign-ins on one address, too many sign-ups, a write request coming from another site, a flood of requests from one account, an oversized request, a burst of malformed addresses, a non-admin trying an admin action, and internal server errors. Every event is also written to the server log.

Mail goes out through the [Resend](https://resend.com) HTTP API (hosts such as Render block SMTP). Create a free Resend account, create an API key, then set `RESEND_API_KEY` on the server. The recipient is `SECURITY_ALERT_EMAIL`, or `SUPABASE_CATALOG_ADMIN_EMAIL` when it is not set. With Resend's default test sender, the recipient must be the e-mail address of the Resend account itself; to write to another address, verify your own domain in Resend and set `SECURITY_ALERT_FROM`. Without a key, nothing is sent.

To avoid floods, an alert is mailed at most once per hour for the same type and target, and at most ten mails go out per hour. Passwords and tokens never appear in an alert.

## Discord link and pings

Set `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` (and the OAuth2 redirect `https://<site>/api/discord/callback` in the Discord developer portal) and every account must link its Discord (scope `identify`) before playing; until they are set nothing is required. With `DISCORD_WEBHOOK_PINGS` (a channel webhook; add `DISCORD_WEBHOOK_LEAGUE` to send the league kick-offs to a second channel) and `SUPABASE_SECRET_KEY`, the server mentions the player when a friend challenges them or accepts a challenge, and five minutes before a league match kicks off.

## Paris sur les vrais matchs

L’onglet Paris (Ligue 1, Liga, Premier League) est actif quand la variable `FOOTBALL_DATA_TOKEN` est définie (token gratuit sur football-data.org, à mettre dans les variables secrètes de Render, jamais dans le code). Les matchs et scores sont recopiés dans Supabase au plus toutes les 10 minutes quand quelqu’un ouvre l’onglet ; les cotes sont calculées depuis le classement (`real-bets.mjs`) avec 8 % de marge. Un pari par match, 1 à 1 000 crédits, fermé au coup d’envoi, payé automatiquement à la fin du match (remboursé si reporté ou annulé).
