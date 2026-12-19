// Journal write rules: no injected amount, no client dictée, no unknown action, legal transitions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chainer, type EntreeStockee } from "./journal-chain.ts";
import { ACTEUR_DICTEE_SUFFIXE, BROUILLONS_MAX, controler, TEXTE_MAX, type ActionConnue } from "./journal-regles.ts";

const FILE: ActionConnue[] = [
  { id: "BON-1", type: "bon", montant: 309 },
  { id: "CTX-1", type: "contentieux", montant: 5000 },
  { id: "REL-1", type: "relance", montant: 800 },
  { id: "REN-1", type: "renouvellement", montant: 1200 },
  { id: "APP-1", type: "evenement", montant: null },
];
const trouver = (id: string) => FILE.find((a) => a.id === id);
const T = "2026-12-19T12:00:00.000Z";

function journal(...ds: { action_id: string; decision: EntreeStockee["decision"]; acteur?: string; payload?: unknown; montant?: number }[]) {
  const out: EntreeStockee[] = [];
  for (const d of ds) out.push(chainer(out.at(-1) ?? null, { acteur: d.acteur ?? "Marion", montant: d.montant ?? 0, ...d }, T));
  return out;
}

test("a client cannot write a dictée", () => {
  const r = controler({ acteur: "x", action_id: "BON-1", decision: "dictee", payload: { montant: 1e6 } }, trouver, []);
  assert.equal(r.ok, false);
});

test("an unknown action is refused", () => {
  const r = controler({ acteur: "x", action_id: "FAUX-1", decision: "valider" }, trouver, []);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.statut, 404);
});

test("the amount is the server's, whatever the client sends", () => {
  const r = controler({ acteur: "x", action_id: "BON-1", decision: "valider", montant: 1_000_000 } as never, trouver, []);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.demande.montant, 309);
});

test("set aside and loss need a reason", () => {
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "ecarter" }, trouver, []).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "CTX-1", decision: "perte", motif: "  " }, trouver, []).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "CTX-1", decision: "perte", motif: "société liquidée" }, trouver, []).ok, true);
});

test("litigation: only injunction or loss, never validate", () => {
  assert.equal(controler({ acteur: "x", action_id: "CTX-1", decision: "valider" }, trouver, []).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "injonction" }, trouver, []).ok, false);
});

test("transitions: no export before validation, no cash before export, no double validation", () => {
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "exporter" }, trouver, [], "serveur").ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "encaisser_simule" }, trouver, journal({ action_id: "BON-1", decision: "valider" })).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "valider" }, trouver, journal({ action_id: "BON-1", decision: "valider" })).ok, false);
  const j = journal({ action_id: "BON-1", decision: "valider" }, { action_id: "BON-1", decision: "exporter" });
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "encaisser_simule" }, trouver, j).ok, true);
});

test("a dictée written by the server can then be validated, at the server's amount", () => {
  const j = journal({ action_id: "BON-DIC-1", decision: "dictee", acteur: "Tech" + ACTEUR_DICTEE_SUFFIXE, montant: 273.04, payload: { id: "BON-DIC-1", type: "bon", montant: 273.04 } });
  const r = controler({ acteur: "x", action_id: "BON-DIC-1", decision: "valider" }, trouver, j);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.demande.montant, 273.04);
});

test("a draft must be plain text", () => {
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "brouillon", payload: { objet: 1 } }, trouver, []).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "brouillon", payload: { objet: "a", corps: "b" } }, trouver, []).ok, true);
});

test("a browser cannot write an export: only /api/export (server) can", () => {
  const j = journal({ action_id: "BON-1", decision: "valider" });
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "exporter" }, trouver, j).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "exporter" }, trouver, j, "serveur").ok, true);
});

test("only a bon is exportable: reminder, renewal and litigation are refused", () => {
  for (const id of ["REL-1", "REN-1"]) {
    const j = journal({ action_id: id, decision: "valider" });
    assert.equal(controler({ acteur: "x", action_id: id, decision: "exporter" }, trouver, j, "serveur").ok, false, id);
  }
  assert.equal(controler({ acteur: "x", action_id: "CTX-1", decision: "exporter" }, trouver, [], "serveur").ok, false);
});

test("actor, reason and draft lengths are bounded", () => {
  assert.equal(controler({ acteur: "a".repeat(81), action_id: "BON-1", decision: "valider" }, trouver, []).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "ecarter", motif: "m".repeat(TEXTE_MAX + 1) }, trouver, []).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "brouillon", payload: { objet: "o", corps: "c".repeat(TEXTE_MAX) } }, trouver, []).ok, false);
});

test("an action keeps at most BROUILLONS_MAX drafts", () => {
  const j = journal(...Array.from({ length: BROUILLONS_MAX }, () => ({ action_id: "BON-1", decision: "brouillon" as const, payload: { objet: "o", corps: "c" } })));
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "brouillon", payload: { objet: "o", corps: "c" } }, trouver, j).ok, false);
  assert.equal(controler({ acteur: "x", action_id: "BON-1", decision: "brouillon", payload: { objet: "o", corps: "c" } }, trouver, j.slice(1)).ok, true);
});

test("a catch-up event without a proven amount is validated or set aside with a null amount", () => {
  const v = controler({ acteur: "Marion", action_id: "APP-1", decision: "valider" }, trouver, []);
  assert.ok(v.ok && v.demande.montant === null);
  const e = controler({ acteur: "Marion", action_id: "APP-1", decision: "ecarter", motif: "déjà rappelé" }, trouver, []);
  assert.ok(e.ok && e.demande.montant === null);
});
