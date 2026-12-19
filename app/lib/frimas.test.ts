import assert from "node:assert/strict";
import { test } from "node:test";
import { decouper, delaiApres, montantBase, oublisDuJour, PAGE_MAX, plusGros, propositionPour, PROPOSITIONS, sceneBriefing, sceneOublis, sceneValide, versOubli } from "./frimas.ts";
import type { Rappel } from "./types.ts";

const rappel = (id: string, date: string, action: string, montant: number, base: "HT" | "TTC", client: string) =>
  ({ id: `${action}@${date}`, date, action, montant, montant_base: base, client: { id: id, nom: client }, texte: `Tu as oublié : ${client}.` }) as Rappel;

test("pages keep whole sentences and never exceed the box", () => {
  const texte = "Quatre signatures ce matin. 290 k€ en jeu. Le contrat de la Brasserie du Canal arrive à échéance dans six jours, la relance est rédigée.";
  const pages = decouper(texte, 60);
  assert.ok(pages.every((p) => p.length <= 60), pages.join(" | "));
  assert.equal(pages.join(" "), texte);
  assert.equal(pages[0], "Quatre signatures ce matin. 290 k€ en jeu.");
});

test("a sentence longer than a page is cut at a word, nothing lost", () => {
  const phrase = "mot ".repeat(80).trim() + ".";
  const pages = decouper(phrase);
  assert.ok(pages.length > 1);
  assert.ok(pages.every((p) => p.length <= PAGE_MAX));
  assert.equal(pages.join(" "), phrase);
});

test("the brief scene greets, tells, then offers the way out", () => {
  const scene = sceneBriefing("Quatre signatures ce matin.");
  assert.equal(scene[1].texte, "Quatre signatures ce matin.");
  const fin = scene[scene.length - 1];
  assert.deepEqual(fin.choix?.map((c) => c.href), ["/bras-droit", undefined]);
});

test("punctuation slows the typewriter", () => {
  assert.ok(delaiApres(".") > delaiApres(",") && delaiApres(",") > delaiApres("a"));
});

test("forgotten items: the week up to the reference day, still open, newest first", () => {
  const rappels = [
    rappel("c1", "2026-11-30", "REL-1", 58437.77, "TTC", "Primeur Express Bis 92"),
    rappel("c2", "2026-11-27", "REN-2", 2000, "HT", "Le Diplomate Nord 41"),
    rappel("c3", "2026-11-26", "BON-3", 300, "HT", "Fermé depuis"),
    rappel("c4", "2026-11-24", "REN-4", 900, "HT", "Trop ancien"),
    rappel("c5", "2026-12-02", "REN-5", 900, "HT", "Pas encore"),
  ];
  const ouvertes = [{ id: "REL-1" }, { id: "REN-2" }, { id: "REN-4" }, { id: "REN-5" }];
  const oublis = oublisDuJour(rappels, ouvertes, "2026-12-01");
  assert.deepEqual(oublis.map((r) => r.action), ["REL-1", "REN-2"]);
});

test("the worried scene keeps each amount with its own base, never a sum of HT and TTC", () => {
  const oublis = [
    versOubli(rappel("c1", "2026-11-30", "REL-1", 58437.77, "TTC", "Primeur Express Bis 92")),
    versOubli(rappel("c2", "2026-11-27", "REN-2", 2000, "HT", "Le Diplomate Nord 41")),
  ];
  const scene = sceneOublis(oublis);
  assert.equal(scene.length, 3);
  assert.ok(scene.every((p) => p.humeur === "inquiet"));
  assert.match(scene[0].texte, /deux oublis/);
  assert.equal(scene[1].texte, "Tu as oublié : Primeur Express Bis 92.");
  assert.equal(scene[1].choix?.[0].libelle, `Ouvrir Primeur Express Bis 92 · ${montantBase(58437.77, "TTC")}`);
  assert.equal(scene[1].choix?.[0].href, "/action/REL-1");
  assert.equal(scene[1].choix?.[1].suite, true);
  assert.equal(scene[2].choix?.[0].libelle, `Ouvrir Le Diplomate Nord 41 · ${montantBase(2000, "HT")}`);
  assert.equal(scene[2].choix?.[1].suite, false);
  assert.equal(montantBase(58437.77, "TTC").replace(/\s/g, " "), "58 437,77 € TTC");
  assert.equal(montantBase(2000, "HT").replace(/\s/g, " "), "2 000,00 € HT");
  assert.ok(!scene.some((p) => /60 437/.test(p.texte.replace(/\s/g, " "))));
  assert.deepEqual(sceneOublis([]), []);
});

test("after a Valider: the amount with its base and the customer, or no amount when none is proven", () => {
  const [page] = sceneValide({ client: "Le Diplomate Nord 41", montant: 2000, base: "HT" });
  assert.equal(page.humeur, "joie");
  assert.equal(page.texte.replace(/\s/g, " "), "Et voilà, 2 000,00 € HT pour Le Diplomate Nord 41, inscrit au journal.");
  assert.equal(sceneValide({ client: null, montant: 120, base: "HT" })[0].texte.replace(/\s/g, " "), "Et voilà, 120,00 € HT, inscrit au journal.");
  const [sans] = sceneValide({ client: "Primeur Express Bis 92", montant: null, base: "HT" });
  assert.equal(sans.texte, "Et voilà, validé pour Primeur Express Bis 92, inscrit au journal (aucun montant prouvé).");
});

test("the typewriter is fast: a page of the box types in well under two seconds", () => {
  const page = "a".repeat(PAGE_MAX - 10) + ". Fin, la suite.";
  const total = [...page].reduce((t, c) => t + delaiApres(c), 0);
  assert.ok(total < 1500, String(total));
});

test("page suggestions: the largest open items, decided ones left out, links to their action", () => {
  const actions = [
    { id: "A", client: "Petit", montant: 100, base: "HT" as const },
    { id: "B", client: "Gros TTC", montant: 9000, base: "TTC" as const },
    { id: "C", client: "Décidé", montant: 50000, base: "HT" as const },
    { id: "D", client: "Moyen", montant: 2000, base: "HT" as const },
    { id: "E", client: "Mini", montant: 10, base: "HT" as const },
  ];
  const pistes = plusGros(actions, new Set(["C"]));
  assert.deepEqual(pistes.map((p) => p.id), ["B", "D", "A"]);
  const [file] = propositionPour("/file", pistes);
  assert.match(file.texte, /trois plus gros/);
  assert.deepEqual(file.choix?.map((c) => c.href), ["/action/B", "/action/D", "/action/A", undefined]);
  assert.equal(file.choix?.[0].libelle.replace(/\s/g, " "), "Gros TTC · 9 000,00 € TTC");
  assert.equal(propositionPour("/bras-droit", pistes)[0].choix?.[0].href, "/action/B");
  assert.equal(propositionPour("/terrain", [])[0].choix?.[0].href, "/terrain");
  assert.deepEqual(propositionPour("/file", []), []);
  assert.deepEqual(propositionPour("/journal", pistes), []);
  assert.ok(Object.keys(PROPOSITIONS).every((k) => k.startsWith("/")));
});
