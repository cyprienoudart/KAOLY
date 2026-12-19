import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSIGNES_MAX, consignesApprises, promptAvecConsignes } from "./consignes.ts";
import type { EntreeStockee } from "./journal-chain.ts";

const entree = (seq: number, action_id: string, decision: EntreeStockee["decision"], motif?: string): EntreeStockee => ({
  seq,
  horodatage: `2026-12-19T10:00:${String(seq).padStart(2, "0")}Z`,
  acteur: "Marion",
  action_id,
  decision,
  motif,
  montant: null,
  payload_hash: "",
  prev_hash: "",
  hash: "",
  payload: null,
});

const evenements = [
  { id: "M-1", type_regle: "panne", llm: null },
  { id: "M-2", type_regle: "demande_devis", llm: { type: "relance_intervention", urgence: 2, equipement: "", demande: "", brouillon: "", action_preparee: "" } },
  { id: "P-1", type_regle: "proposition_contrat", llm: null },
];

test("only a motivated discard on an engine event becomes a rule, typed by the LLM first", () => {
  const c = consignesApprises(
    [
      entree(1, "M-1", "ecarter", "  Jamais de relance avant 48 h  "),
      entree(2, "M-2", "ecarter", "Client en litige : ne pas proposer de devis"),
      entree(3, "M-1", "valider"),
      entree(4, "FA-123", "ecarter", "action de la recette, pas du moteur"),
      entree(5, "P-1", "ecarter", " "),
    ],
    evenements,
  );
  assert.deepEqual(
    c.map((x) => [x.evenement_id, x.type, x.texte]),
    [
      ["M-1", "panne", "Jamais de relance avant 48 h"],
      ["M-2", "relance_intervention", "Client en litige : ne pas proposer de devis"],
    ],
  );
});

test("keeps the most recent rules only", () => {
  const entrees = Array.from({ length: CONSIGNES_MAX + 5 }, (_, i) => entree(i + 1, "M-1", "ecarter", `motif ${i + 1}`));
  const c = consignesApprises(entrees, evenements);
  assert.equal(c.length, CONSIGNES_MAX);
  assert.equal(c.at(-1)?.texte, `motif ${CONSIGNES_MAX + 5}`);
});

test("the prompt is unchanged without rules and carries each rule otherwise", () => {
  assert.equal(promptAvecConsignes("BASE", []), "BASE");
  const p = promptAvecConsignes("BASE", consignesApprises([entree(1, "M-1", "ecarter", "Toujours tutoyer ce client")], evenements));
  assert.ok(p.startsWith("BASE\n"));
  assert.match(p, /\[panne\] Toujours tutoyer ce client \(écarté sur M-1 le 2026-12-19\)/);
});
