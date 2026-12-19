// The spoken brief says only figures of brief.json: the template is checked on the real file, and an LLM
// rewording that adds, drops, changes or spells out a figure is refused for the template.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { choisirTexte, gabarit, nombresDuTexte, nombresHorsBrief, verifierMiseEnPhrases, versParole, type Brief } from "./briefing.ts";

const BRIEF: Brief = JSON.parse(readFileSync(new URL("../../data/out/recette/brief.json", import.meta.url), "utf8"));
const REF = gabarit(BRIEF);
const LLM = { fournisseur: "gemini", modele: "m" };

test("French and data number writings are read as the same figures", () => {
  assert.deepEqual(nombresDuTexte("498\u202f553 € HT, 36,9 %, 36.9 %, 20 000 €, DV26-01721, le 25/11/2026"), [
    "498553", "36.9", "36.9", "20000", "1721", "25", "11", "2026",
  ]);
});

test("every figure of the template on the real brief.json exists in brief.json", () => {
  assert.ok(nombresDuTexte(REF).length >= 5, REF);
  assert.deepEqual(nombresHorsBrief(REF, BRIEF), []);
  assert.equal(verifierMiseEnPhrases(REF, REF, BRIEF), null);
});

test("the template says each CEO decision with its stake, as brief.json gives it", () => {
  for (const d of BRIEF.decisions) {
    assert.ok(REF.toLowerCase().includes(d.titre.toLowerCase()), d.id);
    assert.ok(nombresDuTexte(REF).includes(String(Math.round(d.montant))), `${d.id} : ${d.montant}`);
  }
});

test("a figure brief.json does not hold is refused, even when the template has none to compare", () => {
  const faux = REF.replace(/\d[\d\u202f]*(?= € HT\.)/, "123\u202f456");
  assert.notEqual(faux, REF);
  assert.match(verifierMiseEnPhrases(faux, REF, BRIEF) ?? "", /absent de brief\.json : 123456/);
});

test("a figure of brief.json the template does not say is refused (added)", () => {
  const dec = BRIEF.decisions[0];
  const ajout = `${REF} Le plus gros devis fait ${Math.round(dec.actions[0].montant)} € HT.`;
  assert.match(verifierMiseEnPhrases(ajout, REF, BRIEF) ?? "", /ajouté/);
});

test("a dropped figure is refused", () => {
  const sansEquipes = REF.replace(/ Côté équipes : [^.]*\./, "");
  assert.notEqual(sansEquipes, REF);
  assert.match(verifierMiseEnPhrases(sansEquipes, REF, BRIEF) ?? "", /omis/);
});

test("a figure spelt in words is refused", () => {
  assert.match(verifierMiseEnPhrases(`${REF} Soit trois dossiers.`, REF, BRIEF) ?? "", /en lettres/);
});

test("a faithful rewording is kept and read; a refused one falls back to the template, saying why", () => {
  const reformule = `Bonjour Marion. ${REF.replace("Le détail est dans la file du jour.", "Tout le détail vous attend dans la file du jour.")}`;
  const ok = choisirTexte(BRIEF, { texte: reformule, ...LLM });
  assert.equal(ok.source.origine, "llm");
  assert.equal(ok.texte, reformule);

  const ko = choisirTexte(BRIEF, { texte: "Bonjour, 4 décisions aujourd'hui.", ...LLM });
  assert.equal(ko.texte, REF);
  assert.equal(ko.source.origine, "gabarit");
  assert.match(ko.source.origine === "gabarit" ? ko.source.motif : "", /^mise en phrases rejetée/);

  const sans = choisirTexte(BRIEF, { erreur: "GEMINI_API_KEY absente" });
  assert.equal(sans.texte, REF);
  assert.deepEqual(sans.source, { origine: "gabarit", motif: "mise en phrases indisponible (GEMINI_API_KEY absente)" });
});

test("what is spoken keeps the displayed figures, digit groups joined and units spelt out", () => {
  const parole = versParole("En jeu : 498\u202f553 € HT ; 59 267 € TTC, 36,9 %, 1 200 000 €.");
  assert.equal(parole, "En jeu : 498553 euros hors taxes, 59267 euros toutes taxes comprises, 36,9 pour cent, 1200000 euros.");
  assert.deepEqual(nombresDuTexte(versParole(REF)), nombresDuTexte(REF));
});
