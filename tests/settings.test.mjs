import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THEMES } from "../public/settings.js";
import { getVolume } from "../public/sound.js";
import { getLanguage, translate } from "../public/i18n.js";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const sql = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");

test("the site colours are valid and distinct", () => {
  assert.ok(THEMES.length >= 5);
  assert.equal(new Set(THEMES.map((theme) => theme.id)).size, THEMES.length);
  for (const theme of THEMES) {
    assert.match(theme.c1, /^#[0-9a-f]{6}$/i);
    assert.match(theme.c2, /^#[0-9a-f]{6}$/i);
  }
  for (const theme of THEMES) {
    assert.match(theme.bg, /^#[0-9a-f]{6}$/i);
    assert.match(theme.bg2, /^#[0-9a-f]{6}$/i);
  }
  assert.equal(THEMES[0].bg, "#0b0706", "the orange background is the current one");
  assert.equal(THEMES[0].c1, "#e0562a", "orange stays the default");
});

test("the default language is French and the volume starts in range", () => {
  assert.equal(getLanguage(), "fr");
  assert.equal(translate("Déconnexion"), "Déconnexion");
  assert.ok(getVolume() >= 0 && getVolume() <= 100);
});

test("the settings screen offers the gear button, colours, language, volume and account deletion", () => {
  for (const id of ["settingsButton", "settingsDialog", "settingsThemes", "settingsLanguage", "settingsVolume", "settingsDeleteStart", "settingsDeleteInput"]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /<option value="en">/);
});

test("account deletion is not callable by anonymous visitors and checks the confirmation word", () => {
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.matchlight_account_delete\(text\) FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.matchlight_account_delete\(text\) TO authenticated;/);
  assert.match(sql, /p_confirm IS DISTINCT FROM 'SUPPRIMER'/);
});
