// Dictation bounds: out-of-range quantities, durations and dates are refused before pricing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bornesHistoriques, controlerExtraction, dateIsoValide } from "./dictee-regles.ts";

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
});
