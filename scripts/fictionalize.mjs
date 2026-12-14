// One-off: turns the real identities into nicknames.
//  - every player name gets one letter changed (the same way for the same real name),
//  - every club name becomes the club's nickname,
//  - the competitions become "Ligue française / anglaise / espagnole".
// Usage: node scripts/fictionalize.mjs   (safe to run twice: files already converted are skipped)
// The same letter rule lives in SQL (supabase/schema.sql, function matchlight_fiction_name).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export const LEAGUE_NAMES = { "Ligue 1": "Ligue française", "Premier League": "Ligue anglaise", "La Liga": "Ligue espagnole" };

export const CLUB_NICKNAMES = {
  "AFC Bournemouth": "Les Cherries", "Arsenal F.C.": "Les Gunners", "Aston Villa F.C.": "Les Villans", "Brentford F.C.": "Les Bees",
  "Brighton & Hove Albion F.C.": "Les Seagulls", "Burnley F.C.": "Les Clarets", "Cardiff City F.C.": "Les Bluebirds", "Chelsea F.C.": "Les Blues",
  "Coventry City F.C.": "Les Sky Blues", "Crystal Palace F.C.": "Les Eagles", "Everton F.C.": "Les Toffees", "Fulham F.C.": "Les Cottagers",
  "Huddersfield Town A.F.C.": "Les Terriers", "Hull City A.F.C.": "Les Tigers", "Ipswich Town F.C.": "Les Tractor Boys", "Leeds United F.C.": "Les Whites",
  "Leicester City F.C.": "Les Foxes", "Liverpool F.C.": "Les Reds", "Luton Town F.C.": "Les Hatters", "Manchester City F.C.": "Les Citizens",
  "Manchester United F.C.": "Les Red Devils", "Middlesbrough F.C.": "Les Smoggies", "Newcastle United F.C.": "Les Magpies", "Norwich City F.C.": "Les Canaries",
  "Nottingham Forest F.C.": "Les Tricky Trees", "Sheffield United F.C.": "Les Blades", "Southampton F.C.": "Les Saints", "Stoke City F.C.": "Les Potters",
  "Sunderland A.F.C.": "Les Black Cats", "Swansea City A.F.C.": "Les Swans", "Tottenham Hotspur F.C.": "Les Spurs", "Watford F.C.": "Les Hornets",
  "West Bromwich Albion F.C.": "Les Baggies", "West Ham United F.C.": "Les Hammers", "Wolverhampton Wanderers F.C.": "Les Wolves",
  "AC Ajaccio": "Les Ajacciens", "AJ Auxerre": "L’AJA", "AS Monaco FC": "Les Monégasques", "AS Nancy": "Les Chardons", "AS Saint-Étienne": "Les Verts",
  "Amiens SC": "Les Licornes", "Angers SCO": "Les Scoistes", "Clermont Foot": "Les Clermontois", "Dijon FCO": "Les Lions", "En Avant de Guingamp": "Les Costarmoricains",
  "FC Girondins de Bordeaux": "Les Girondins", "FC Lorient": "Les Merlus", "FC Metz": "Les Grenats", "FC Nantes": "Les Canaris", "Le Havre AC": "Les Ciel et Marine",
  "Le Mans FC": "Les Manceaux", "Lille OSC": "Les Dogues", "Montpellier HSC": "La Paillade", "Nîmes Olympique": "Les Crocos", "OGC Nice": "Les Aiglons",
  "Olympique Lyonnais": "Les Gones", "Olympique de Marseille": "Les Phocéens", "Paris FC": "Les Blanc et Bleu", "Paris Saint-Germain F.C.": "Les Parisiens",
  "RC Lens": "Les Sang et Or", "Racing Club de Strasbourg Alsace": "Le Racing", "SC Bastia": "Les Turchini", "Stade Brestois 29": "Les Pirates",
  "Stade Malherbe Caen": "Les Normands", "Stade Rennais F.C.": "Les Rouge et Noir", "Stade de Reims": "Les Rouge et Blanc", "Toulouse FC": "Le Téfécé", "Troyes AC": "Les Troyens",
  "Athletic Bilbao": "Los Leones", "Atlético Madrid": "Los Colchoneros", "CA Osasuna": "Los Rojillos", "CD Leganés": "Los Pepineros", "Celta de Vigo": "Los Celestes",
  "Cádiz CF": "Los Submarinos Amarillos", "Deportivo Alavés": "Los Babazorros", "Deportivo de La Coruña": "Los Blanquiazules", "Elche CF": "Los Franjiverdes",
  "FC Barcelona": "Los Culés", "Getafe CF": "Los Azulones", "Girona FC": "Los Gironins", "Granada CF": "Los Nazaríes", "Levante UD": "Los Granotes",
  "Málaga CF": "Los Boquerones", "RCD Espanyol": "Los Periquitos", "RCD Mallorca": "Los Bermellones", "Racing de Santander": "Los Racinguistas",
  "Rayo Vallecano": "Los Franjirrojos", "Real Betis": "Los Verdiblancos", "Real Madrid CF": "Los Blancos", "Real Oviedo": "Los Carbayones",
  "Real Sociedad": "Los Txuri-urdin", "Real Valladolid": "Los Pucelanos", "SD Eibar": "Los Armeros", "SD Huesca": "Los Oscenses", "Sevilla FC": "Los Nervionenses",
  "Sporting de Gijón": "Los Mareones", "UD Almería": "Los Rojiblancos", "UD Las Palmas": "Los Canarios", "Valencia CF": "Los Che", "Villarreal CF": "Los Amarillos"
};

const VOWELS = "aeiouy";
const CONSONANTS = "bcdfghjklmnpqrstvwxz";

export function fictionName(name) {
  const seed = parseInt(createHash("md5").update(name).digest("hex").slice(0, 7), 16);
  const positions = [];
  for (let i = 1; i < name.length; i += 1) {
    if (/[A-Za-z]/.test(name[i]) && /[A-Za-zÀ-ſ]/.test(name[i - 1])) positions.push(i);
  }
  if (positions.length === 0) return name;
  const at = positions[seed % positions.length];
  const letter = name[at];
  const lower = letter.toLowerCase();
  const list = VOWELS.includes(lower) ? VOWELS : CONSONANTS;
  const step = 1 + (Math.floor(seed / 1000) % (list.length - 1));
  const next = list[(list.indexOf(lower) + step) % list.length];
  return name.slice(0, at) + (letter === lower ? next : next.toUpperCase()) + name.slice(at + 1);
}

const FILES = ["premier-league", "ligue-1", "la-liga"].map((slug) => `data/${slug}-rosters-2016-2027.json`).concat("data/icons-catalog.json");

if (process.argv[1]?.endsWith("fictionalize.mjs")) {
  for (const file of FILES) {
    const url = new URL(`../${file}`, import.meta.url);
    const data = JSON.parse(readFileSync(url, "utf8"));
    if (data.source?.fictionalized) { console.log(`${file}: already converted`); continue; }
    for (const card of data.cards) {
      card.name = fictionName(card.name);
      if (CLUB_NICKNAMES[card.club]) card.club = CLUB_NICKNAMES[card.club];
      const league = LEAGUE_NAMES[card.league];
      if (league) {
        card.edition = card.edition.replace(card.league, league);
        card.league = league;
      }
    }
    data.source = { ...data.source, fictionalized: "player names changed by one letter; clubs shown by nickname; competitions renamed" };
    writeFileSync(url, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`${file}: ${data.cards.length} cards converted`);
  }
}
