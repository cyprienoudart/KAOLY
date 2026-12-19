import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DECISIONS } from "./journal-chain.ts";
import { LIBELLE_DECISION, LIBELLE_EVENEMENT, libelleEvenement } from "./libelles.ts";

test("every playbook type has a human label", () => {
  const playbook = JSON.parse(readFileSync(new URL("../../data/out/moteur/playbook.json", import.meta.url), "utf8")) as { types: { id: string }[] };
  const manquants = playbook.types.map((t) => t.id).filter((id) => !(id in LIBELLE_EVENEMENT));
  assert.deepEqual(manquants, []);
});

test("known code gets its label, unknown code stays readable", () => {
  assert.equal(libelleEvenement("garantie_fournisseur"), "Garantie fabricant");
  assert.equal(libelleEvenement("nouveau_type_x"), "Nouveau type x");
});

test("no label is a raw code", () => {
  for (const [code, libelle] of Object.entries(LIBELLE_EVENEMENT)) assert.notEqual(libelle, code);
});

test("every journal decision has a label", () => {
  assert.deepEqual(DECISIONS.filter((d) => !LIBELLE_DECISION[d]), []);
});
