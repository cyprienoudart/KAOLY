import assert from "node:assert/strict";
import { test } from "node:test";
import { construireTitre, montantsRecuperables, NATURES_DU, NATURES_VENTES } from "./titre.ts";
import type { Nature } from "./types.ts";

const action = (nature: Nature, montant: number, montant_base: "HT" | "TTC", euros_attendus: number) => ({ nature, montant, montant_base, euros_attendus });

const file = [
  action("a_facturer", 100, "HT", 117),
  action("a_encaisser", 1000, "TTC", 3),
  action("a_vendre", 5000, "HT", 2000),
  action("a_renouveler", 1200, "HT", 786),
  action("a_reclamer", 400, "HT", 290),
  action("a_decider", 9000, "TTC", 0),
];

test("cash due line counts only invoices to issue and to collect", () => {
  const t = construireTitre(file);
  assert.deepEqual(t.du, { actions: 2, euros: 120, base: "TTC" });
});

test("probable sales line counts only quotes and renewals", () => {
  const t = construireTitre(file);
  assert.deepEqual(t.ventes, { actions: 2, euros: 2786, base: "TTC" });
});

test("no nature is counted in both cash due and probable sales", () => {
  assert.equal(NATURES_DU.some((n) => NATURES_VENTES.includes(n)), false);
});

test("VAT-neutral warranty claims (HT) never enter a TTC line", () => {
  for (const n of ["a_reclamer", "a_decider"] as Nature[]) {
    assert.equal(NATURES_DU.includes(n), false, n);
    assert.equal(NATURES_VENTES.includes(n), false, n);
  }
  const t = construireTitre(file);
  assert.deepEqual(t.garanties, { actions: 1, euros: 400, base: "HT" });
  assert.deepEqual(t.contentieux, { actions: 1, euros: 9000, base: "TTC" });
});

test("an amount in the wrong base is refused, never summed", () => {
  assert.throws(() => construireTitre([action("a_reclamer", 400, "TTC", 290)]), /TTC dans une ligne HT/);
});

test("the states bar never counts a data fix (R-DON) as money to recover", () => {
  const a = (id: string, type: "bon" | "donnees", nature: Nature) => ({ id, type, nature, montant: 10, montant_base: "HT" as const });
  assert.deepEqual(montantsRecuperables([a("B", "bon", "a_facturer"), a("D", "donnees", "a_corriger")]).map((x) => x.id), ["B"]);
});
