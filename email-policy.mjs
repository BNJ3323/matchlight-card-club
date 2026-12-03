// Refuses sign-ups with throwaway or alias addresses, the usual way to farm free daily packs
// with many accounts. The same list is mirrored in supabase/schema.sql (trigger on auth.users),
// so an account cannot be created by calling Supabase directly either; a test keeps both in sync.
export const DISPOSABLE_DOMAINS = [
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamail.biz", "guerrillamail.de",
  "sharklasers.com", "grr.la", "guerrillamailblock.com", "pokemail.net", "spam4.me", "10minutemail.com", "10minutemail.net",
  "10minutemail.co.uk", "20minutemail.com", "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net", "tempmailo.com",
  "tempmail.dev", "tempmailaddress.com", "throwawaymail.com", "trashmail.com", "trashmail.net", "trashmail.de", "trash-mail.com",
  "yopmail.com", "yopmail.fr", "yopmail.net", "cool.fr.nf", "jetable.fr.nf", "nospam.ze.tc", "nomail.xl.cx", "mega.zik.dj",
  "speed.1s.fr", "courriel.fr.nf", "moncourrier.fr.nf", "monemail.fr.nf", "monmail.fr.nf", "jetable.org", "getnada.com",
  "nada.email", "dispostable.com", "maildrop.cc", "mailnesia.com", "mailcatch.com", "mintemail.com", "mohmal.com",
  "fakeinbox.com", "fakemail.net", "fakemailgenerator.com", "emailondeck.com", "burnermail.io", "mailsac.com", "inboxbear.com",
  "getairmail.com", "discard.email", "discardmail.com", "discardmail.de", "spamgourmet.com", "spambox.us", "spamex.com",
  "mytemp.email", "mytrashmail.com", "tmpmail.org", "tmpmail.net", "tmail.ws", "tempinbox.com", "tempr.email", "tempail.com",
  "emailfake.com", "email-fake.com", "crazymailing.com", "dropmail.me", "harakirimail.com", "incognitomail.com", "instantemailaddress.com",
  "mailforspam.com", "mailnull.com", "meltmail.com", "mt2015.com", "mvrht.net", "owlymail.com", "rcpt.at", "relay.firefox.com",
  "33mail.com", "anonaddy.com", "simplelogin.com", "duck.com", "privaterelay.appleid.com", "linshiyouxiang.net", "bccto.me",
  "mailpoof.com", "moakt.com", "tempmailer.com", "tempmailin.com", "fexpost.com", "emlhub.com", "inboxkitten.com", "luxusmail.org",
  "cuvox.de", "armyspy.com", "dayrep.com", "einrot.com", "fleckens.hu", "gustr.com", "jourrapide.com", "rhyta.com", "superrito.com",
  "teleworm.us", "yomail.info", "zippymail.info", "binkmail.com", "bobmail.info", "chammy.info", "devnullmail.com", "letthemeatspam.com",
  "mailtothis.com", "safetymail.info", "sogetthis.com", "spamhereplease.com", "thisisnotmyrealemail.com", "tradermail.info"
];

const FORMAT = /^[^\s@]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i;

// Returns a short reason code when the address looks like a cheat account, or null when it is fine.
export function suspiciousEmail(rawEmail) {
  const email = String(rawEmail ?? "").trim().toLowerCase();
  const match = FORMAT.exec(email);
  if (!match) return "format";
  const domain = match[1];
  const local = email.slice(0, email.lastIndexOf("@"));
  if (DISPOSABLE_DOMAINS.some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`))) return "jetable";
  if (local.includes("+")) return "alias";
  if (local.length > 40) return "trop-long";
  return null;
}

export const SUSPICIOUS_MESSAGE =
  "Cette adresse courriel n’est pas acceptée (adresse jetable, alias avec « + » ou format invalide). Utilise ton adresse personnelle.";

export function disposableDomainsSql() {
  return DISPOSABLE_DOMAINS.map((domain) => `'${domain}'`).join(", ");
}
