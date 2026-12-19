import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { message } from "./moteur.ts";
import { controler, Detecteur, DonneePersonnelle, Table, type Repertoire } from "./pseudo.ts";
import type { Rattrapage } from "./types.ts";

const MOTEUR = path.join(process.cwd(), "..", "data", "out", "moteur");
const REP = JSON.parse(readFileSync(path.join(MOTEUR, "repertoire.json"), "utf8")) as Repertoire;
const STOCK = JSON.parse(readFileSync(path.join(MOTEUR, "rattrapage.json"), "utf8")) as Rattrapage;
const DETECTEUR = new Detecteur(REP);
const MOT = /[\p{L}\p{N}]+/gu;
const N_GRAMMES = 6;

const normal = (texte: string) => [...texte.matchAll(MOT)].map((m) => m[0].toLowerCase());

function groupes(texte: string): Set<string> {
  const mots = normal(texte);
  const out = new Set<string>();
  for (let n = 1; n <= N_GRAMMES; n++) for (let i = 0; i + n <= mots.length; i++) out.add(mots.slice(i, i + n).join(" "));
  return out;
}

test("a real case file sent by the app keeps no known name, email, phone or customer id", () => {
  const connus = new Set([...REP.noms.CLIENT, ...REP.noms.PERSONNE].map((n) => normal(n).join(" ")));
  const ids = new Set(REP.ids_clients);
  const restes: string[] = [];
  let retires = 0;
  for (const e of STOCK.evenements) {
    const table = new Table(DETECTEUR);
    const envoye = table.masquer(message(e));
    retires += new Set(envoye.match(/\[[A-Z_]+_\d+\]/g) ?? []).size;
    for (const g of groupes(envoye)) if (connus.has(g)) restes.push(`${e.id} nom`);
    for (const m of envoye.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/g) ?? []) if (ids.has(m)) restes.push(`${e.id} id client`);
    if (/@[A-Za-z0-9-]+\./.test(envoye)) restes.push(`${e.id} email`);
    if (/\b0[1-9](?:[ .-]?\d{2}){4}\b/.test(envoye)) restes.push(`${e.id} téléphone`);
    controler(DETECTEUR, envoye);
  }
  assert.equal(STOCK.evenements.length, 685);
  assert.ok(retires > 0);
  assert.deepEqual(restes, []);
});

test("tokens are stable within a call and match the Python side", () => {
  const table = new Table(DETECTEUR);
  assert.equal(
    table.masquer("Bonjour, ici Pascal Roux, joignable au 06 12 34 56 78 ou pascal@exemple.fr."),
    "Bonjour, ici [PERSONNE_1], joignable au [TEL_1] ou [EMAIL_1].",
  );
  assert.equal(table.masquer("Rappeler pascal@exemple.fr et Pascal Roux."), "Rappeler [EMAIL_1] et [PERSONNE_1].");
  assert.equal(
    new Table(DETECTEUR).masquer("IBAN FR76 3000 6000 0112 3456 7890 189, livrer au 12 rue de la Paix, Paris"),
    "IBAN [IBAN_1], livrer au [ADRESSE_1], Paris",
  );
});

test("amounts, dates and business ids stay in clear", () => {
  const texte = "Facture FA-2026-00123 du 15/10/2026, 1 140,00 € HT, devis DV-2026-0042, contrat CT-IDF-0487.";
  assert.equal(new Table(DETECTEUR).masquer(texte), texte);
});

test("the answer is reidentified locally, field by field", () => {
  const table = new Table(DETECTEUR);
  const envoye = table.masquer("Panne chez Pausa Café Rungis (CLI-10000).");
  assert.equal(envoye, "Panne chez [CLIENT_1] ([ID_CLIENT_1]).");
  assert.deepEqual(table.reidentifier({ brouillon: "Bonjour [CLIENT_1]", ids: ["[ID_CLIENT_1]", "[CLIENT_9]"], n: 2 }), {
    brouillon: "Bonjour Pausa Café Rungis",
    ids: ["CLI-10000", "[CLIENT_9]"],
    n: 2,
  });
});

test("the output check names the kinds found, never the values", () => {
  assert.throws(
    () => controler(DETECTEUR, "écrire à jeanne.martin@exemple.fr"),
    (e) => e instanceof DonneePersonnelle && /EMAIL/.test(e.message) && !e.message.includes("jeanne"),
  );
});
