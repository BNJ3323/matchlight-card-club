import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { flagCode, shirtName } from "../public/flags.js";

test("nationalities written in French, English, FIFA codes or 'Drapeau de…' give the same flag", () => {
  for (const value of ["France", "FRA", "Drapeau de la France"]) assert.equal(flagCode(value), "fr");
  for (const value of ["Espagne", "Spain", "ESP", "SPA"]) assert.equal(flagCode(value), "es");
  for (const value of ["Angleterre", "England", "ENG", "Drapeau de l'Angleterre"]) assert.equal(flagCode(value), "gb-eng");
  assert.equal(flagCode("Côte d'Ivoire"), "ci");
  assert.equal(flagCode("République démocratique du Congo"), "cd");
});

test("unknown or missing nationalities have no flag", () => {
  for (const value of ["Non renseign?e", "Not reported", "", null, undefined]) assert.equal(flagCode(value), null);
});

test("English country names from Wikidata and Bretagne have a flag file", () => {
  for (const [name, code] of [["Algeria", "dz"], ["Morocco", "ma"], ["Czech Republic", "cz"], ["Bosnia and Herzegovina", "ba"], ["Turkey", "tr"], ["Ecuador", "ec"], ["Bretagne", "fr"], ["England", "gb-eng"]]) {
    assert.equal(flagCode(name), code, name);
    assert.ok(existsSync(new URL(`../public/flags/${code}.webp`, import.meta.url)), name);
  }
});

test("every flag the table can return exists as a file", () => {
  for (const value of ["France", "Espagne", "ENG", "SCO", "WAL", "NIR", "Kosovo", "Serbie", "Mexique", "Martinique"]) {
    assert.ok(existsSync(new URL(`../public/flags/${flagCode(value)}.webp`, import.meta.url)), value);
  }
});

test("the shirt shows the surname in capitals", () => {
  assert.equal(shirtName("Kylian Mbappé"), "MBAPPÉ");
  assert.equal(shirtName("Neymar"), "NEYMAR");
  assert.equal(shirtName("Virgil van Dijk"), "VAN DIJK");
  assert.equal(shirtName("Frenkie de Jong"), "DE JONG");
  assert.equal(shirtName("Vinícius Júnior"), "VINÍCIUS JR");
  assert.equal(shirtName(""), "");
});
