import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// i18n.js reads the page when the language changes: a tiny stand-in is enough for the translator itself.
globalThis.document = { documentElement: {}, body: {}, dispatchEvent() {}, title: "", createTreeWalker: () => ({ nextNode: () => null }) };
globalThis.CustomEvent = class {};
globalThis.NodeFilter = {};
globalThis.localStorage = { setItem() {} };
globalThis.MutationObserver = class { observe() {} disconnect() {} };
const { setLanguage, translate } = await import("../public/i18n.js");

test("French stays as it is, English translates texts built around a name or a number", () => {
  setLanguage("fr", { save: false });
  assert.equal(translate("Demande envoyée à Bob."), "Demande envoyée à Bob.");
  setLanguage("en", { save: false });
  assert.equal(translate("Demande envoyée à Bob."), "Request sent to Bob.");
  assert.equal(translate("Ce défi demande exactement 11 joueurs."), "This challenge requires exactly 11 players.");
  assert.equal(translate("Défi Rare + réussi !"), "Rare Challenge + completed!");
  assert.equal(translate("Passe décisive : Mbappé"), "Assist: Mbappé");
  assert.equal(translate("BUT SUR COUP FRANC"), "FREE-KICK GOAL");
  assert.equal(translate("Mbappé"), "Mbappé", "names are never translated");
});

test("both kinds of apostrophe find the same translation", () => {
  setLanguage("en", { save: false });
  assert.equal(translate("Ce défi n'existe pas."), "This challenge does not exist.");
  assert.equal(translate("Ce défi n’existe pas."), "This challenge does not exist.");
});

test("every message the database can send to a player has an English version", () => {
  setLanguage("en", { save: false });
  const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  const missing = new Set();
  for (const match of schema.matchAll(/RAISE EXCEPTION\s+'((?:[^']|'')*)'/g)) {
    const message = match[1].replaceAll("''", "'");
    if (message.includes("%") || !/[àâçéèêëîïôùûüœ]|\b(?:Tu|Ton|Ta|Tes|Ce|Cette|Cet|Le|La|Les|Un|Une)\b/.test(message)) continue;
    if (translate(message) === message) missing.add(message);
  }
  assert.deepEqual([...missing], []);
});
