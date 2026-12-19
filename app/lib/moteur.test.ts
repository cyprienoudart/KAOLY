// Live check of an LLM draft: same cases as data/moteur/test_verificateur.py, so both sides hold the same rule.
import assert from "node:assert/strict";
import { test } from "node:test";
import { message, schemaSortie, verifier } from "./moteur.ts";
import type { EvenementMoteur, SortieLlm } from "./types.ts";

const POSTE = "Comptable (agence Lyon)";
const POSTES = new Set([POSTE]);

const EVENEMENT: EvenementMoteur = {
  id: "mail-1",
  source: "mail",
  date: "2026-11-28T09:14:00",
  site: "Lyon",
  fil: "T-881",
  client_id: "411LY0128",
  client_nom: "Brasserie des Terreaux",
  texte: "Bonjour, la facture LY-F2026-01412 du 15/10 est erronée, merci de corriger.",
  ids_cites: ["LY-F2026-01412"],
  type_regle: "litige_facture",
  poste: POSTE,
  equipe: "Cash",
  dossier: {
    contrat: null,
    interventions: [],
    facture: { numero: "LY-F2026-01412", date: "2026-10-15", montant_ttc: "1 368,00", montant_ht: 1140.0 },
    devis: null,
    fil: [],
  },
  euros_en_jeu: null,
  euros_detail: null,
  preuve: { fichier: "data/raw/data/messagerie/courriels.jsonl", ligne: 1 },
  llm: null,
  verification: null,
  pre_calcule: true,
};

function sortie(champs: Partial<SortieLlm> = {}): SortieLlm {
  return {
    type: "litige_facture",
    urgence: 2,
    equipement: "",
    demande: "corriger la facture",
    brouillon:
      "Bonjour, nous reprenons la facture LY-F2026-01412 du 15/10/2026 (1 140,00 € HT, 1368 € TTC). Cdt, Service comptable - Brévane",
    action_preparee: "Vérifier LY-F2026-01412",
    ...champs,
  };
}

const rejets = (champs: Partial<SortieLlm> = {}, e: EvenementMoteur = EVENEMENT) => verifier(e, sortie(champs), POSTES).rejets;

test("a draft faithful to the dossier passes", () => {
  assert.deepEqual(verifier(EVENEMENT, sortie(), POSTES), { ok: true, rejets: [] });
});

test("a number absent from the dossier is rejected", () => {
  assert.deepEqual(rejets({ brouillon: "Bonjour, un avoir de 450 € vous sera adressé. Cdt" }), ["brouillon : nombre 450 absent du dossier"]);
});

test("French-formatted numbers compare by value", () => {
  assert.deepEqual(rejets({ brouillon: "Montant : 1\u202f368,00 €" }), []);
  assert.equal(rejets({ brouillon: "Montant : 1\u202f369,00 €" }).length, 1);
});

test("an invented id is rejected", () => {
  assert.deepEqual(rejets({ brouillon: "Votre facture LY-F2026-09999 est annulée." }), ["brouillon : id LY-F2026-09999 absent du dossier"]);
});

test("an absent date is rejected, a date without year matches the day", () => {
  assert.deepEqual(rejets({ brouillon: "Passage prévu le 28/11." }), []);
  assert.deepEqual(rejets({ brouillon: "Passage prévu le 15 octobre." }), []);
  assert.deepEqual(rejets({ brouillon: "Passage prévu le 3 décembre 2026." }), ["brouillon : date 03/12/2026 absent du dossier"]);
});

test("an absent time is rejected", () => {
  assert.deepEqual(rejets({ brouillon: "Le technicien passera à 9h14." }), []);
  assert.deepEqual(rejets({ brouillon: "Le technicien passera à 14h30." }), ["brouillon : heure 14h30 absent du dossier"]);
});

test("every text field is checked", () => {
  assert.deepEqual(rejets({ action_preparee: "Émettre un avoir de 80 €" }), ["action_preparee : nombre 80 absent du dossier"]);
});

test("a job title outside the playbook is rejected", () => {
  const e = { ...EVENEMENT, poste: "Chargée de clientèle SAV (Vénissieux)" };
  assert.deepEqual(rejets({}, e), ["poste « Chargée de clientèle SAV (Vénissieux) » absent des postes du playbook (salaries.csv)"]);
});

test("a type disagreement goes to a human; a pasted mail has no rule type to disagree with", () => {
  assert.deepEqual(rejets({ type: "panne" }), ["type LLM panne ≠ type règle litige_facture : à revoir par un humain"]);
  assert.deepEqual(rejets({ type: "panne" }, { ...EVENEMENT, type_regle: null }), []);
});

test("the output schema limits the types and the urgency", () => {
  const s = schemaSortie(["panne", "litige_facture"]);
  assert.ok(s.safeParse(sortie()).success);
  assert.ok(!s.safeParse(sortie({ type: "inconnu" })).success);
  assert.ok(!s.safeParse({ ...sortie(), urgence: 5 }).success);
});

test("the message carries the dossier, not the computed fields", () => {
  const envoye = JSON.parse(message({ ...EVENEMENT, llm: { ...sortie(), fournisseur: "groq", modele: "m" }, verification: { ok: true, rejets: [] } }));
  assert.equal(envoye.dossier.facture.numero, "LY-F2026-01412");
  assert.ok(!("llm" in envoye) && !("verification" in envoye) && !("euros_en_jeu" in envoye));
});
