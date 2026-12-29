// Language of the site: French (default) or English. The texts of the pages are written in French; in
// English they are swapped from this dictionary, also for what the pages draw later on.
import { MORE, PATTERNS_MORE, FRAGMENTS } from "./i18n-more.js";

const EN = {
  "Matchlight — Club de cartes": "Matchlight — Card club",
  "CUE EN COURS": "NOW SHOWING",
  "Pack découverte · notes et attributs de jeu fictifs": "Discovery pack · fictional ratings and attributes",
  "La scène se prépare.": "Setting the stage.",
  "TON CLUB, TES TIRAGES": "YOUR CLUB, YOUR PULLS",
  "Un club à ton nom.": "A club with your name.",
  "Connecte-toi pour retrouver tes crédits, tes packs du jour et chaque carte de ta collection.": "Sign in to find your credits, your daily packs and every card in your collection.",
  "ACCÈS AU CLUB": "CLUB ACCESS",
  "Adresse courriel": "Email address",
  "Mot de passe": "Password",
  "Se connecter": "Sign in",
  "ou": "or",
  "Continuer avec Google": "Continue with Google",
  "Nouveau sur Matchlight ?": "New to Matchlight?",
  "Créer un compte": "Create an account",
  "Crédits, packs et collection restent séparés entre les comptes.": "Credits, packs and collection are kept separate between accounts.",
  "CRÉDITS": "CREDITS",
  "Crédits disponibles": "Available credits",
  "Déconnexion": "Sign out",
  "TON CLUB": "YOUR CLUB",
  "Le plateau": "The stage",
  "Collection": "Collection",
  "Équipe": "Team",
  "Ligue": "League",
  "Calendrier": "Calendar",
  "Coupe": "Cup",
  "Marché": "Market",
  "Échanges": "Trades",
  "Paris": "Bets",
  "Pronostique les vrais matchs.": "Predict the real matches.",
  "Ligue 1, Liga et Premier League. Mise de 1 à 1 000 crédits, un pari par match, fermé au coup d’envoi. Aucun argent réel : uniquement tes crédits de jeu.": "Ligue 1, Liga and Premier League. Stake 1 to 1,000 credits, one bet per match, closed at kick-off. No real money: game credits only.",
  "Mes paris": "My bets",
  "Parier": "Bet",
  "Mise": "Stake",
  "Championnat": "League",
  "Défis": "Challenges",
  "Catalogue": "Catalogue",
  "ÉTAT DU CLUB": "CLUB STATUS",
  "SOUS LES PROJECTEURS": "UNDER THE SPOTLIGHTS",
  "Trois championnats, sans images ni logos officiels.": "Three leagues, with no official images or logos.",
  "Boutique du club": "Club shop",
  "À toi de choisir le pack qui fera progresser ton club": "Pick the pack that will make your club grow",
  "Envoyer": "Send",
  "Message": "Message",
  "MESSAGE PRIVÉ": "PRIVATE MESSAGE",
  "Écris ton message": "Write your message",
  "Classement des clubs": "Club ranking",
  "Tous": "All",
  "Mes amis": "My friends",
  "Note de club : total des 18 meilleures cartes, une par joueur.": "Club rating: total of the 18 best cards, one per player.",
  "BOUTIQUE DE PACKS": "PACK SHOP",
  "Choisis ton pack.": "Choose your pack.",
  "1 pack gratuit toutes les 10 minutes, 5 en réserve au maximum ; les packs supplémentaires coûtent 100 crédits.": "1 free pack every 10 minutes, up to 5 in reserve; extra packs cost 100 credits.",
  "NOUVEAUX JOUEURS · PACK": "NEW PLAYERS · PACK",
  "La lumière tombe sur eux.": "The light falls on them.",
  "Voir ma collection": "See my collection",
  "ARCHIVE DU CLUB": "CLUB ARCHIVE",
  "Cartes possédées": "Cards owned",
  "Tes doublons sont conservés dans le club": "Your duplicates are kept in the club",
  "cartes en collection": "cards in collection",
  "Rechercher une carte": "Search a card",
  "Filtrer par poste": "Filter by position",
  "Tous les postes": "All positions",
  "Filtrer par rareté": "Filter by rarity",
  "Toutes raretés": "All rarities",
  "Fondation": "Foundation",
  "Rare": "Rare",
  "Projecteur": "Spotlight",
  "Iconique": "Iconic",
  "Trier les cartes": "Sort cards",
  "Tri : note décroissante": "Sort: rating, high to low",
  "Ordre d’arrivée": "Order received",
  "Note : croissante": "Rating: low to high",
  "Afficher plus": "Show more",
  "Aucune carte ici pour l’instant. Ouvre un pack pour éclairer la collection.": "No cards here yet. Open a pack to light up the collection.",
  "Retour à la collection": "Back to the collection",
  "Vente rapide": "Quick sale",
  "Confirmer la vente ?": "Confirm the sale?",
  "Doublon vendu": "Duplicate sold",
  "Mettre en vente": "Put up for sale",
  "Prix en crédits": "Price in credits",
  "COMPOSITION": "LINE-UP",
  "Ton onze de départ.": "Your starting eleven.",
  "Choisis une formation, place tes cartes et prépare ton banc.": "Pick a formation, place your cards and prepare your bench.",
  "+ Nouvelle équipe": "+ New team",
  "Renommer": "Rename",
  "Dupliquer": "Duplicate",
  "Supprimer": "Delete",
  "Utiliser pour la ligue": "Use for the league",
  "Nouvelle équipe": "New team",
  "Annuler": "Cancel",
  "Valider": "Confirm",
  "Formation": "Formation",
  "Vider l’équipe": "Empty the team",
  "Remplir automatiquement": "Fill automatically",
  "Remplaçants": "Substitutes",
  "Choisir un joueur": "Pick a player",
  "Retirer ce joueur de l’équipe": "Remove this player from the team",
  "CHAMPIONNAT": "CHAMPIONSHIP",
  "Ton championnat.": "Your championship.",
  "CALENDRIER": "CALENDAR",
  "Le calendrier.": "The calendar.",
  "Tous les matchs du championnat, journée par journée, et ton parcours.": "Every match of the championship, round by round, and your run.",
  "MARCHÉ": "MARKET",
  "Le marché des joueurs.": "The player market.",
  "Acheter": "Buy",
  "Mes annonces": "My listings",
  "Toutes les raretés": "All rarities",
  "Élite": "Elite",
  "Commune": "Common",
  "Plus récentes": "Most recent",
  "Prix croissant": "Price: low to high",
  "Prix décroissant": "Price: high to low",
  "Meilleure note": "Best rating",
  "Voir plus d’annonces": "See more listings",
  "ÉCHANGES": "TRADES",
  "Échange des cartes avec ta ligue.": "Trade cards with your league.",
  "DÉFIS DE CRÉATION": "BUILD CHALLENGES",
  "Compose une équipe, gagne un joueur.": "Build a team, win a player.",
  "Cartes disponibles": "Available cards",
  "Filtrer par ligue": "Filter by league",
  "Toutes les ligues": "All leagues",
  "Icônes": "Icons",
  "Note minimale": "Minimum rating",
  "Note maximale": "Maximum rating",
  "Passer l’animation": "Skip the animation",
  "Déchirer le pack": "Tear the pack",
  "CONNEXION QUOTIDIENNE": "DAILY LOGIN",
  "Ta récompense du jour.": "Your reward for today.",
  "Récupérer": "Collect",
  "VÉRIFICATION": "CHECK",
  "Tu es bien un humain ?": "Are you really human?",
  "DISCORD": "DISCORD",
  "Lie ton compte Discord": "Link your Discord account",
  "Lier mon compte Discord": "Link my Discord account",
  "Nous ne lisons que ton pseudo et ton identifiant Discord.": "We only read your username and Discord ID.",
  "AMIS": "FRIENDS",
  "Tes amis": "Your friends",
  "Amis": "Friends",
  "Ajouter un ami par son pseudo": "Add a friend by username",
  "TON PSEUDO": "YOUR USERNAME",
  "Comment t’appelles-tu ?": "What’s your name?",
  "Pseudo": "Username",
  "Valider mon pseudo": "Confirm my username",
  "Fermer": "Close",
  "Chargement…": "Loading…",
  // Live matches
  "EN DIRECT": "LIVE",
  "FIN DU MATCH": "FULL TIME",
  "MATCHS EN DIRECT": "LIVE MATCHES",
  "Regarder": "Watch",
  "Mon match": "My match",
  "Fermer le direct": "Close the live view",
  "Revenir à mon match": "Back to my match",
  "Aucun but pour l’instant.": "No goals yet.",
  "Pause utilisée": "Pause used",
  "Pause (30 s)": "Pause (30 s)",
  "Reprendre": "Resume",
  "Match en pause": "Match paused",
  "Rejoindre la file": "Join the queue",
  "Composer mon équipe": "Build my team",
  "Changer": "Change",
  // Settings
  "Paramètres": "Settings",
  "Thème": "Theme",
  "Personnalisé": "Custom",
  "Couleur principale": "Main colour",
  "Couleur secondaire": "Second colour",
  "Couleur du site": "Site colour",
  "Langue": "Language",
  "Son": "Sound",
  "Volume du site": "Site volume",
  "Compte": "Account",
  "Supprimer mon compte": "Delete my account",
  "Supprimer définitivement": "Delete permanently",
  "Cette action est définitive : ta collection, tes crédits, tes équipes et tes amis seront perdus.": "This cannot be undone: your collection, credits, teams and friends will be lost.",
  "Écris SUPPRIMER pour confirmer": "Type DELETE to confirm",
  "Orange": "Orange", "Rouge": "Red", "Bleu": "Blue", "Vert": "Green", "Violet": "Purple", "Or": "Gold",
  "Ton compte a été supprimé.": "Your account has been deleted.",
  "Français": "Français", "English": "English"
};

const PATTERNS = [
  [/^(\d+) joueurs?$/, (m) => `${m[1]} player${m[1] === "1" ? "" : "s"}`],
  [/^Annuler le pari · (\d+:\d{2})$/, (m) => `Cancel bet · ${m[1]}`],
  [/^Pari annulé : ([\d\s\u202f\u00a0]+) crédits remboursés\.$/, (m) => `Bet cancelled: ${m[1]} credits refunded.`],
  [/^Vendre ce doublon · \+([\d\s\u202f\u00a0]+) crédits$/, (m) => `Sell this duplicate · +${m[1]} credits`],
  [/^Doublon vendu : \+([\d\s\u202f\u00a0]+) crédits\.$/, (m) => `Duplicate sold: +${m[1]} credits.`],
  [/^Compte lié(?: : (.+))?\.$/, (m) => `Account linked${m[1] ? `: ${m[1]}` : ""}.`],
  [/^JOURNÉE (\d+)$/, (m) => `ROUND ${m[1]}`],
  [/^(.*)JOURNÉE (\d+)$/, (m) => `${EN[m[1].trim()] || m[1]}ROUND ${m[2]}`],
  [/^reprise dans (\d+) s$/, (m) => `resumes in ${m[1]} s`],
  [/^Remplacé par (.+)$/, (m) => `Replaced by ${m[1]}`],
  [/^(.+) \(remplacé par (.+)\)$/, (m) => `${m[1]} (replaced by ${m[2]})`]
];
// Apostrophes are compared as ’ (the pages and the server mix ' and ’).
const normalize = (value) => value.replace(/\s+/g, " ").replace(/'/g, "’");
const EN_KEYS = new Map(Object.entries({ ...MORE, ...EN }).map(([fr, en]) => [normalize(fr), en]));
PATTERNS.push(...PATTERNS_MORE);
// Pieces of sentences, longest first, found inside a text built around a name or a number.
const FRAGMENT_MAP = new Map(FRAGMENTS.map(([fr, en]) => [normalize(fr), en]));
const FRAGMENT_RE = new RegExp([...FRAGMENT_MAP.keys()].sort((a, b) => b.length - a.length).map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
// The same text is translated again and again (every redraw): remember the answers.
const CACHE_LIMIT = 4000;
const cache = new Map();

let lang = "fr";
const originals = new WeakMap(); // text node -> { fr, en }
const ATTRS = ["aria-label", "placeholder", "title", "alt"];

export function translate(text) {
  if (lang === "fr" || typeof text !== "string") return text;
  const trimmed = text.trim();
  if (!trimmed) return text;
  let out = cache.get(trimmed);
  if (out === undefined) {
    const clean = normalize(trimmed);
    out = EN_KEYS.get(clean) ?? null;
    if (out == null) for (const [re, fn] of PATTERNS) { const m = clean.match(re); if (m) { out = fn(m); break; } }
    if (out == null && clean.length < 400) {
      const pieced = clean.replace(FRAGMENT_RE, (piece) => FRAGMENT_MAP.get(piece));
      if (pieced !== clean) out = pieced;
    }
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(trimmed, out);
  }
  return out == null ? text : text.replace(trimmed, out);
}
export const t = translate;
export const getLanguage = () => lang;

function textNode(node) {
  if (node.parentElement?.closest("script, style, [data-no-translate]")) return;
  const known = originals.get(node);
  if (lang === "fr") {
    if (known && node.nodeValue === known.en) node.nodeValue = known.fr;
    originals.delete(node);
    return;
  }
  if (known && node.nodeValue === known.en) return;
  const english = translate(node.nodeValue);
  if (english !== node.nodeValue) {
    originals.set(node, { fr: node.nodeValue, en: english });
    node.nodeValue = english;
  } else if (known) originals.delete(node);
}

const attrStore = new WeakMap(); // element -> { attr: { fr, en } }
function attributes(el) {
  for (const attr of ATTRS) {
    const value = el.getAttribute?.(attr);
    if (value == null) continue;
    const saved = attrStore.get(el)?.[attr];
    if (lang === "fr") {
      if (saved && value === saved.en) el.setAttribute(attr, saved.fr);
      if (saved) delete attrStore.get(el)[attr];
      continue;
    }
    if (saved && value === saved.en) continue;
    const english = translate(value);
    if (english !== value) {
      const entry = attrStore.get(el) || {};
      entry[attr] = { fr: value, en: english };
      attrStore.set(el, entry);
      el.setAttribute(attr, english);
    }
  }
}

function walk(root) {
  if (root.nodeType === 3) return textNode(root);
  if (root.nodeType !== 1) return;
  attributes(root);
  const tree = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = tree.nextNode(); node; node = tree.nextNode()) {
    if (node.nodeType === 3) textNode(node); else attributes(node);
  }
}

let observer = null;
function observe() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    observer.disconnect();
    for (const record of records) {
      if (record.type === "characterData") textNode(record.target);
      else if (record.type === "attributes") attributes(record.target);
      else record.addedNodes.forEach(walk);
    }
    if (lang === "en") connect();
  });
  connect();
}
function connect() {
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export function setLanguage(next, { save = true } = {}) {
  lang = next === "en" ? "en" : "fr";
  document.documentElement.lang = lang;
  if (save) try { localStorage.setItem("matchlight.lang", lang); } catch { /* private mode */ }
  document.title = lang === "en" ? EN["Matchlight — Club de cartes"] : "Matchlight — Club de cartes";
  observe();
  observer.disconnect();
  walk(document.body);
  // In French there is nothing to translate: watching every DOM change would only cost time
  // (the live matches re-render all the time).
  if (lang === "en") connect();
  document.dispatchEvent(new CustomEvent("matchlight:language", { detail: lang }));
}

export function initLanguage() {
  let saved = "fr";
  try { saved = localStorage.getItem("matchlight.lang") || "fr"; } catch { /* ignore */ }
  setLanguage(saved, { save: false });
}
