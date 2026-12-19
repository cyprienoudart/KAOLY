import assert from "node:assert/strict";
import { test } from "node:test";
import { contenuCarte, montantsEquipe, postesActifs } from "./bras-droit.ts";

test("HT and TTC stay two amounts, never one sum", () => {
  assert.deepEqual(montantsEquipe({ montant_ht: 17289.24, montant_ttc: 961048.99 }), [
    { valeur: 17289.24, base: "HT" },
    { valeur: 961048.99, base: "TTC" },
  ]);
  assert.deepEqual(montantsEquipe({ montant_ht: 120, montant_ttc: 0 }), [{ valeur: 120, base: "HT" }]);
  assert.deepEqual(montantsEquipe({ montant_ht: 0, montant_ttc: 0 }), []);
});

test("only posts with actions, busiest first", () => {
  const p = (poste: string, nb_actions: number) => ({ poste, site: "Gennevilliers", nb_actions, montant: 0, montant_base: null, euros_attendus: 0 });
  assert.deepEqual(
    postesActifs([p("a", 0), p("b", 3), p("c", 10)]).map((x) => x.poste),
    ["c", "b"],
  );
});

test("the recoverable bar leaves out decisions and sales", async () => {
  const { montantsRecuperables } = await import("./titre.ts");
  const a = (id: string, nature: string) => ({ id, nature, montant: 1, montant_base: "HT" }) as Parameters<typeof montantsRecuperables>[0][number];
  assert.deepEqual(
    montantsRecuperables([a("1", "a_facturer"), a("2", "a_decider"), a("3", "a_vendre"), a("4", "a_renouveler")]).map((x) => x.id),
    ["1", "4"],
  );
});

test("a team with actions but no amount is not shown as an empty queue", () => {
  assert.deepEqual(contenuCarte({ nb_actions: 124, montant_ht: 0, montant_ttc: 0 }), { etat: "sans_montant" });
  assert.deepEqual(contenuCarte({ nb_actions: 0, montant_ht: 0, montant_ttc: 0 }), { etat: "vide" });
  assert.deepEqual(contenuCarte({ nb_actions: 2, montant_ht: 10, montant_ttc: 0 }), { etat: "montants", montants: [{ valeur: 10, base: "HT" }] });
});
