// Dictation bounds: out-of-range quantities, durations and dates are refused before pricing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bornesHistoriques, contratActifLe, controlerDateFenetre, controlerExtraction, dateIsoValide, eurosAttendusBon } from "./dictee-regles.ts";

const B = bornesHistoriques([1, 2, 4, -1], [30, 899, -817], ["test"]);
const base = {
  client: "Le Zinc",
  ville: null,
  equipement: "armoire",
  travaux: "condensateur remplacé",
  pieces: [{ designation: "Condensateur", ref: "CONDO-UNI-100", quantite: 1 }],
  duree_minutes: 163,
  date_intervention: "2026-11-27",
  retour: false,
  bon_papier: null,
};

test("bounds are the history maxima, ignoring non-positive noise", () => {
  assert.equal(B.quantite_max, 4);
  assert.equal(B.duree_max_min, 899);
});

test("a normal dictation passes", () => {
  assert.deepEqual(controlerExtraction(base, B), []);
});

test("an inflated quantity is refused", () => {
  assert.equal(controlerExtraction({ ...base, pieces: [{ ...base.pieces[0], quantite: 10000 }] }, B).length, 1);
  assert.equal(controlerExtraction({ ...base, pieces: [{ ...base.pieces[0], quantite: -2 }] }, B).length, 1);
});

test("an out-of-range duration is refused", () => {
  assert.equal(controlerExtraction({ ...base, duree_minutes: 10000 }, B).length, 1);
  assert.equal(controlerExtraction({ ...base, duree_minutes: 0 }, B).length, 1);
});

test("a non-ISO date is refused, not thrown", () => {
  assert.equal(dateIsoValide("27/11/26"), false);
  assert.equal(dateIsoValide("2026-02-30"), false);
  assert.equal(dateIsoValide("2026-11-27"), true);
  assert.equal(controlerExtraction({ ...base, date_intervention: "hier" }, B).length, 1);
  assert.equal(controlerExtraction({ ...base, date_intervention: null }, B).length, 1);
});

test("visit date must sit between reference - cut-off and today", () => {
  assert.equal(controlerDateFenetre("2026-10-20", "2026-12-01", 42, "2026-12-19") === null, true);
  assert.notEqual(controlerDateFenetre("2026-10-19", "2026-12-01", 42, "2026-12-19"), null);
  assert.notEqual(controlerDateFenetre("2026-12-20", "2026-12-01", 42, "2026-12-19"), null);
});

test("a contract counts only between its start and its end", () => {
  const c = [{ id: "CT-1", formule: "Essentiel", debut: "2026-11-15", fin: "2027-11-14" }];
  assert.equal(contratActifLe(c, "2026-11-10"), null);
  assert.equal(contratActifLe(c, "2026-11-15")?.id, "CT-1");
  assert.equal(contratActifLe([{ ...c[0], fin: "2026-11-01" }], "2026-11-10"), null);
  assert.equal(contratActifLe([{ ...c[0], fin: null }], "2030-01-01")?.id, "CT-1");
});

test("expected cash of a bon = HT x (1 + VAT) x site payment rate, from meta.json rates", () => {
  const taux = { tva: 0.2, paiement_bons: { Paris: 0.974, Lyon: 0.9696 } };
  assert.equal(eurosAttendusBon(456, "Lyon", taux), Math.round(456 * 1.2 * 0.9696 * 100) / 100);
  assert.equal(eurosAttendusBon(100, "Paris", taux), 116.88);
});
