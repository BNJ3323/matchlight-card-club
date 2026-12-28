// Builds public/kits.json: shirt colours per club and the shirt number of each card's season.
// Usage: node scripts/build-kits.mjs squad-numbers.json
// squad-numbers.json is a list of { season, source_title, player, shirt_number } rows exported from the
// OpenFootballBase-Data squad tables (the same release the rosters come from).
import { readFileSync, writeFileSync } from "node:fs";

const CLUB_COLOURS = {
  // La Liga
  "Athletic Bilbao": ["#D5001C", "#FFFFFF"], "Atlético Madrid": ["#CB3524", "#FFFFFF"], "CA Osasuna": ["#D91A21", "#0A1F44"],
  "CD Leganés": ["#1F4FA0", "#FFFFFF"], "Celta de Vigo": ["#8AC3EE", "#FFFFFF"], "Deportivo Alavés": ["#0761AF", "#FFFFFF"],
  "Deportivo de La Coruña": ["#0A3E91", "#FFFFFF"], "FC Barcelona": ["#A50044", "#004D98"], "Granada CF": ["#C8102E", "#FFFFFF"],
  "Málaga CF": ["#5FA8D3", "#FFFFFF"], "RCD Espanyol": ["#0A5CA8", "#FFFFFF"], "Real Betis": ["#0BB363", "#FFFFFF"],
  "Real Madrid CF": ["#FFFFFF", "#FEBE10"], "Real Sociedad": ["#0067B1", "#FFFFFF"], "SD Eibar": ["#A6192E", "#1F4E9E"],
  "Sevilla FC": ["#FFFFFF", "#D4001F"], "Sporting de Gijón": ["#D5001C", "#FFFFFF"], "UD Las Palmas": ["#FFD500", "#0B4EA2"],
  "Valencia CF": ["#FFFFFF", "#111111"], "Villarreal CF": ["#FBE122", "#0B4EA2"], "Getafe CF": ["#005999", "#FFFFFF"],
  "Girona FC": ["#D91A21", "#FFFFFF"], "Levante UD": ["#B4122B", "#0B3C8E"], "Rayo Vallecano": ["#FFFFFF", "#E4002B"],
  "Real Valladolid": ["#5B2D86", "#FFFFFF"], "SD Huesca": ["#0E3A8A", "#B4122B"], "RCD Mallorca": ["#E20613", "#111111"],
  "Cádiz CF": ["#FFD500", "#0A3D91"], "Elche CF": ["#FFFFFF", "#00A651"], "UD Almería": ["#D2171F", "#FFFFFF"],
  "Real Oviedo": ["#0A4DA2", "#FFFFFF"], "Racing de Santander": ["#00A651", "#FFFFFF"],
  // Ligue 1
  "AS Monaco FC": ["#E2001A", "#FFFFFF"], "AS Nancy": ["#FFFFFF", "#D7172F"], "AS Saint-Étienne": ["#00A650", "#FFFFFF"],
  "Angers SCO": ["#111111", "#FFFFFF"], "Dijon FCO": ["#D31D2A", "#FFFFFF"], "En Avant de Guingamp": ["#D5001C", "#111111"],
  "FC Girondins de Bordeaux": ["#0B1F4B", "#FFFFFF"], "FC Lorient": ["#F58220", "#111111"], "FC Metz": ["#8B1538", "#FFFFFF"],
  "FC Nantes": ["#FFD500", "#00A651"], "Lille OSC": ["#D50032", "#0B1F4B"], "Montpellier HSC": ["#002E6D", "#F58220"],
  "OGC Nice": ["#D50000", "#111111"], "Olympique Lyonnais": ["#FFFFFF", "#0A3A8C"], "Olympique de Marseille": ["#FFFFFF", "#2FAEE0"],
  "Paris Saint-Germain F.C.": ["#004170", "#E30613"], "SC Bastia": ["#0B4EA2", "#FFFFFF"], "Stade Malherbe Caen": ["#0B4EA2", "#D50032"],
  "Stade Rennais F.C.": ["#D50000", "#111111"], "Toulouse FC": ["#5B2D86", "#FFFFFF"], "Amiens SC": ["#FFFFFF", "#111111"],
  "Racing Club de Strasbourg Alsace": ["#0A6CB5", "#FFFFFF"], "Troyes AC": ["#0B4EA2", "#FFFFFF"], "Nîmes Olympique": ["#FFFFFF", "#D50032"],
  "Stade de Reims": ["#D50032", "#FFFFFF"], "Stade Brestois 29": ["#D50032", "#FFFFFF"], "RC Lens": ["#E2001A", "#FFD500"],
  "Clermont Foot": ["#C8102E", "#0B4EA2"], "AC Ajaccio": ["#D50032", "#FFFFFF"], "AJ Auxerre": ["#FFFFFF", "#0B4EA2"],
  "Le Havre AC": ["#5CA3D9", "#0B2A5B"], "Paris FC": ["#0A1F44", "#6FB1E6"], "Le Mans FC": ["#FFD500", "#D50032"],
  // Premier League
  "AFC Bournemouth": ["#DA291C", "#111111"], "Arsenal F.C.": ["#EF0107", "#FFFFFF"], "Burnley F.C.": ["#6C1D45", "#99D6EA"],
  "Chelsea F.C.": ["#034694", "#FFFFFF"], "Crystal Palace F.C.": ["#1B458F", "#C4122E"], "Everton F.C.": ["#003399", "#FFFFFF"],
  "Hull City A.F.C.": ["#F5A12D", "#111111"], "Leicester City F.C.": ["#003090", "#FFFFFF"], "Liverpool F.C.": ["#C8102E", "#FFFFFF"],
  "Manchester City F.C.": ["#6CABDD", "#FFFFFF"], "Manchester United F.C.": ["#DA291C", "#111111"], "Middlesbrough F.C.": ["#E21A23", "#FFFFFF"],
  "Southampton F.C.": ["#D71920", "#FFFFFF"], "Stoke City F.C.": ["#E03A3E", "#FFFFFF"], "Sunderland A.F.C.": ["#EB172B", "#FFFFFF"],
  "Swansea City A.F.C.": ["#FFFFFF", "#111111"], "Tottenham Hotspur F.C.": ["#FFFFFF", "#132257"], "Watford F.C.": ["#FBEE23", "#111111"],
  "West Bromwich Albion F.C.": ["#122F67", "#FFFFFF"], "West Ham United F.C.": ["#7A263A", "#1BB1E7"], "Brighton & Hove Albion F.C.": ["#0057B8", "#FFFFFF"],
  "Huddersfield Town A.F.C.": ["#0E63AD", "#FFFFFF"], "Newcastle United F.C.": ["#1A1A1A", "#FFFFFF"], "Cardiff City F.C.": ["#0070B5", "#FFFFFF"],
  "Fulham F.C.": ["#FFFFFF", "#111111"], "Wolverhampton Wanderers F.C.": ["#FDB913", "#111111"], "Aston Villa F.C.": ["#670E36", "#95BFE5"],
  "Norwich City F.C.": ["#FFF200", "#00A650"], "Sheffield United F.C.": ["#EE2737", "#FFFFFF"], "Leeds United F.C.": ["#FFFFFF", "#1D428A"],
  "Brentford F.C.": ["#E30613", "#FFFFFF"], "Nottingham Forest F.C.": ["#DD0000", "#FFFFFF"], "Luton Town F.C.": ["#F78F1E", "#11255A"],
  "Ipswich Town F.C.": ["#0044AA", "#FFFFFF"], "Coventry City F.C.": ["#5CBFEB", "#11255A"],
  // Bundesliga
  "1. FC Heidenheim": ["#E2001A", "#0B4EA2"], "1. FC Köln": ["#FFFFFF", "#ED1C24"],
  "1. FC Nuremberg": ["#A50F1E", "#111111"], "Arminia Bielefeld": ["#005CA9", "#FFFFFF"],
  "Bayer Leverkusen": ["#E32221", "#111111"], "Bayern Munich": ["#DC052D", "#FFFFFF"],
  "Borussia Dortmund": ["#FDE100", "#111111"], "Borussia Mönchengladbach": ["#FFFFFF", "#00A651"],
  "Darmstadt 98": ["#0A5CA8", "#FFFFFF"], "Eintracht Francfort": ["#E1000F", "#111111"],
  "FC Augsbourg": ["#BA3733", "#FFFFFF"], "FC Ingolstadt": ["#C8102E", "#111111"],
  "FC St. Pauli": ["#6B3A1E", "#FFFFFF"], "Fortuna Düsseldorf": ["#E4002B", "#FFFFFF"],
  "Greuther Fürth": ["#FFFFFF", "#1B7F3B"], "Hambourg SV": ["#FFFFFF", "#005CA9"],
  "Hanovre 96": ["#FFFFFF", "#00923F"], "Hertha Berlin": ["#005CA9", "#FFFFFF"],
  "Mainz 05": ["#C3141E", "#FFFFFF"], "RB Leipzig": ["#FFFFFF", "#DD0741"],
  "SC Fribourg": ["#E2001A", "#111111"], "SC Paderborn": ["#0B4EA2", "#111111"],
  "SV Elversberg": ["#FFFFFF", "#111111"], "Schalke 04": ["#004D9D", "#FFFFFF"],
  "TSG Hoffenheim": ["#1961B5", "#FFFFFF"], "Union Berlin": ["#EB1923", "#FFFFFF"],
  "VfB Stuttgart": ["#FFFFFF", "#E32219"], "VfL Bochum": ["#005CA9", "#FFFFFF"],
  "VfL Wolfsburg": ["#65B32E", "#FFFFFF"], "Werder Brême": ["#1D9053", "#FFFFFF"],
  // Serie A
  "AC Milan": ["#FB090B", "#111111"], "AS Roma": ["#8E1F2F", "#F0BC42"], "Atalanta": ["#1E71B8", "#111111"],
  "Bologne": ["#1A2F5E", "#C8102E"], "Brescia": ["#FFFFFF", "#0A5CA8"], "Bénévent": ["#FFD500", "#C8102E"],
  "Cagliari": ["#C8102E", "#0A2A5E"], "Chievo Vérone": ["#FFD500", "#0A5CA8"], "Crotone": ["#C8102E", "#0A2A5E"],
  "Crémone": ["#C8C8C8", "#C8102E"], "Côme": ["#0D4F9E", "#FFFFFF"], "Empoli": ["#0A6CB5", "#FFFFFF"],
  "Fiorentina": ["#5B2D86", "#FFFFFF"], "Frosinone": ["#F2C200", "#0A5CA8"], "Genoa": ["#A8182E", "#0A2A5E"],
  "Hellas Vérone": ["#F2C200", "#0A2A5E"], "Inter Milan": ["#0068A8", "#111111"],
  "Juventus": ["#FFFFFF", "#111111"], "Lazio": ["#87D8F7", "#FFFFFF"], "Lecce": ["#F2C200", "#D5001C"],
  "Monza": ["#E4002B", "#FFFFFF"], "Naples": ["#12A0D7", "#FFFFFF"], "Palerme": ["#F4A6C0", "#111111"],
  "Parme": ["#FFFFFF", "#FFD500"], "Pescara": ["#FFFFFF", "#6FB1E6"], "SPAL": ["#8CC8E8", "#FFFFFF"],
  "Salernitana": ["#7B1F2E", "#FFFFFF"], "Sampdoria": ["#0A5CA8", "#FFFFFF"], "Sassuolo": ["#00A65A", "#111111"],
  "Spezia": ["#FFFFFF", "#111111"], "Torino": ["#8B1A2B", "#FFFFFF"], "Udinese": ["#FFFFFF", "#111111"],
  "Venise": ["#111111", "#F58220"]
};

// Cards are keyed by the last characters of their id (a hash), which keeps the file small.
export const KEY_LENGTH = 10;
const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const squads = JSON.parse(readFileSync(process.argv[2], "utf8"));
const byKey = new Map();
for (const row of squads) {
  const key = `${row.season}|${row.source_title}|${fold(row.player)}`;
  if (!byKey.has(key)) byKey.set(key, row.shirt_number);
}

const colors = {};
const numbers = new Map(); // short card key -> number
const missingClubs = new Set();
for (const league of ["la-liga", "ligue-1", "premier-league", "bundesliga", "serie-a"]) {
  const { cards } = JSON.parse(readFileSync(new URL(`../data/${league}-rosters-2016-2027.json`, import.meta.url), "utf8"));
  for (const card of cards) {
    const pair = CLUB_COLOURS[card.club];
    if (pair) colors[card.clubId] = pair;
    else missingClubs.add(card.club);
    const season = card.edition.split(" - ").pop();
    const number = byKey.get(`${season}|${card.sourceTitle}|${fold(card.name)}`);
    if (Number.isInteger(number) && number >= 1 && number <= 99) {
      const short = card.id.slice(-KEY_LENGTH);
      if (numbers.has(short) && numbers.get(short).id !== card.id) throw new Error(`Key collision on ${short}`);
      numbers.set(short, { id: card.id, number });
    }
  }
}
if (missingClubs.size) throw new Error(`No colours for: ${[...missingClubs].join(", ")}`);
// Grouped by number: { "10": ["a1b2c3d4e5", ...] }
const grouped = {};
for (const [short, { number }] of numbers) (grouped[number] ||= []).push(short);
writeFileSync(new URL("../public/kits.json", import.meta.url), JSON.stringify({ keyLength: KEY_LENGTH, colors, numbers: grouped }));
console.log(`${Object.keys(colors).length} clubs, ${numbers.size} numbers`);
