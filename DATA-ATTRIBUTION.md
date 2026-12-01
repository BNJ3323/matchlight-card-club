# Data attribution

The real player, club, competition, and season identities in `data/premier-league-rosters-2016-2027.json`, `data/ligue-1-rosters-2016-2027.json`, and `data/la-liga-rosters-2016-2027.json` are derived from [OpenFootballBase-Data release 1.30.0](https://github.com/florentfougeres/OpenFootballBase-Data/releases/tag/data-1.30.0).

OpenFootballBase-Data attributes its underlying roster data to Wikipedia contributors under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) and Wikidata under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The bundled JSON retains source titles, revision identifiers, URLs, source language, and confidence values for each roster entry.

The data was filtered to attested Premier League (`ENG-PL`), Ligue 1 (`FRA-L1`), and La Liga (`ESP-LL`) squad entries for seasons 2016/17 through 2026/27. Club labels were joined from the source release; nationality labels use the source's French country names where available, and 140 missing values are shown as `Non renseignée`. No image or logo fields were included. The 2026/27 season is an in-progress snapshot.

Ratings and the six gameplay attributes are generated for this project. Goalkeepers use Plongeon, Jeu à la main, Jeu au pied, Réflexes, Vitesse, and Placement; these are fictional gameplay values, not official ratings or statistics. Rarity is an estimated game tier based on the number of seasons a player appears in and their peak generated rating, not an external popularity measurement. Matchlight includes no official card artwork or club logos.

When redistributing the derived roster, preserve the attribution and comply with the applicable CC BY-SA 4.0 share-alike requirements.
