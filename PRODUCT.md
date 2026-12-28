# Product

<!-- impeccable:product-schema 1 -->

## Platform
web

## Users
The primary user is the developer presenting a CDA project and its evaluators, who need to inspect a complete, working web application. Football fans are secondary users who can try its card-collection loop.

## Product Purpose
Demonstrate a full-stack football-card collecting game backed by a real relational database. Success means the application can be tried end to end and its cards can be imported into a persistent catalog.

## Positioning
An original, playable card-collection demo whose catalog is importable and whose collection and pack-opening activity is persisted in a relational database.

## Operating Context
The application is a web project built and presented for a CDA evaluation. It should be straightforward to run locally and demonstrate without external accounts or licensed content.

## Capabilities and Constraints
- Include a collection and pack-opening loop backed by persistent relational storage.
- Make pack opening the primary playable interaction; each pull joins the persistent collection.
- Provide import-ready Premier League, Ligue 1, La Liga, Bundesliga, and Serie A roster catalogs, with no fictional players in the live catalog.
- Use sourced real player and club identities for all three leagues from seasons 2016/17–2026/27, with source attribution.
- Clearly mark generated ratings, rarity, and gameplay attributes as fictional; do not present them as official ratings or statistics.
- Show FIFA-style goalkeeper attributes and estimate roster rarity from a documented in-game popularity index.
- Do not reproduce EA branding, official FUT card art or logos, or an unlicensed historical card catalog.
- Give each account five free packs per local calendar day, with additional packs available for 100 credits each; persist daily usage and paid pack history in SQLite.
- Local mode uses SQLite; optional Supabase mode provides email/password accounts and PostgreSQL-backed, user-scoped game state.
- Supabase credentials remain server-side in environment variables; browser sessions use HttpOnly cookies.

## Brand Commitments
Use an original working title and identity. Football-card collecting is the genre reference, not permission to use third-party branding or artwork.

## Evidence on Hand
Premier League, Ligue 1, and La Liga squad entries are derived from OpenFootballBase-Data release 1.30.0, sourced from Wikipedia (CC BY-SA 4.0) and Wikidata (CC0). The 2026/27 roster is an in-progress snapshot. Gameplay ratings, rarity, and attributes are generated for this project; no official card images or logos are included. Pack animations stage the three pulls in ascending rarity and adapt their light and reveal to the rarest card.

## Product Principles
- Make the end-to-end game demonstrable without setup beyond running the web app.
- Persist game and catalog data in a relational database.
- Preserve attribution for sourced player and club identities.
- Keep generated gameplay values unmistakably illustrative and make the catalog practical to extend through import.
