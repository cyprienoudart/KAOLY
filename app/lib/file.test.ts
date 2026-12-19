import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aRecuperer, clePoste, equipesDe, libelleChamp, lienFile, lireParametres, paginer, TAILLE_PAGE, vueFile } from "./file.ts";
import type { Action, Equipe } from "./types.ts";

const lire = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../data/out/recette/${f}`, import.meta.url), "utf8")) as T;
const actions = lire<Action[]>("actions.json");
const table = lire<Equipe[]>("equipes.json");
const equipes = equipesDe(table);

const params = (url: string) => Object.fromEntries(new URL(url, "http://x").searchParams);

test("each post sees only its actions, with the totals of equipes.json", () => {
  for (const e of table) {
    const p = paginer(actions, { onglet: "courantes", site: "tous", equipe: e.equipe, poste: e.poste }, 1);
    const recup = aRecuperer(actions.filter((a) => e.actions.includes(a.id)));
    assert.equal(p.totaux.nb, recup.length, e.poste);
    assert.equal(p.totaux.euros_attendus, e.euros_attendus, e.poste);
    if (recup.length && e.montant_base) assert.deepEqual(p.totaux.montants, [{ base: e.montant_base, montant: e.montant }], e.poste);
    for (const a of p.lignes) assert.equal(a.poste, e.poste);
    const ids = new Set(e.actions);
    for (const id of p.exportables) assert.ok(ids.has(id), `${id} exportable outside ${e.poste}`);
  }
});

test("a team sees the sum of its posts", () => {
  for (const g of equipes) {
    const p = paginer(actions, { onglet: "courantes", site: "tous", equipe: g.equipe, poste: null }, 1);
    assert.equal(p.totaux.nb, aRecuperer(actions.filter((a) => a.equipe === g.equipe)).length, g.equipe);
  }
  const tous = paginer(actions, { onglet: "courantes", site: "tous", equipe: null, poste: null }, 1);
  assert.equal(tous.totaux.nb, aRecuperer(actions).length);
});

test("data fixes (R-DON) have their own tab and never count in the daily queue", () => {
  const donnees = actions.filter((a) => a.type === "donnees");
  assert.ok(donnees.length > 0, "actions.json carries R-DON actions");
  const tous = paginer(actions, { onglet: "courantes", site: "tous", equipe: null, poste: null }, 1);
  assert.equal(tous.totaux.nb, actions.length - donnees.length);
  assert.equal(tous.comptes.courantes, actions.filter((a) => a.type !== "contentieux").length - donnees.length);
  assert.equal(tous.comptes.donnees, donnees.length);
  const onglet = paginer(actions, { onglet: "donnees", site: "tous", equipe: null, poste: null }, 1);
  assert.equal(onglet.total, donnees.length);
  assert.ok(onglet.lignes.every((a) => a.type === "donnees"));
  assert.equal(aRecuperer(actions).length, actions.length - donnees.length);
});

test("the count next to each post follows the site filter, like the list", () => {
  for (const s of ["tous", "Paris", "Lyon"] as const) {
    const p = paginer(actions, { onglet: "courantes", site: s, equipe: null, poste: null }, 1);
    for (const e of table) {
      const vue = paginer(actions, { onglet: "courantes", site: s, equipe: e.equipe, poste: e.poste }, 1);
      // The picker counts every action of the post: recovery (totaux) plus data fixes (Données tab).
      assert.equal(p.parPoste[clePoste(e.equipe, e.poste)] ?? 0, vue.totaux.nb + vue.comptes.donnees, `${e.equipe} · ${e.poste} (${s})`);
    }
  }
  // Lyon report entry has no Paris action: its count on Paris must be 0, not the all-sites figure.
  const paris = paginer(actions, { onglet: "courantes", site: "Paris", equipe: null, poste: null }, 1);
  for (const eq of ["Cash", "Données"]) assert.equal(paris.parPoste[clePoste(eq, "Assistante d'exploitation (saisie des rapports)")] ?? 0, 0);
});

test("team and post survive the URL, pagination included", () => {
  const e = table.find((x) => x.nb_actions > TAILLE_PAGE)!;
  const filtre = { onglet: "courantes" as const, site: "Paris" as const, equipe: e.equipe, poste: e.poste };
  assert.deepEqual(lireParametres(params(lienFile(filtre, 2)), equipes), { ...filtre, page: 2 });
});

test("a post alone finds its team; unknown or mismatched values fall back to everyone", () => {
  const [a, b] = equipes;
  assert.deepEqual(lireParametres({ poste: a.postes[0].poste }, equipes).equipe, a.equipe);
  const mixte = lireParametres({ equipe: b.equipe, poste: a.postes[0].poste }, equipes);
  assert.deepEqual([mixte.equipe, mixte.poste], [b.equipe, null]);
  const inconnu = lireParametres({ equipe: "Nope", poste: "Nope" }, equipes);
  assert.deepEqual([inconnu.equipe, inconnu.poste], [null, null]);
});

test("the whole queue goes to the list (paged on screen), same rows and order as the server pages, light rows only", () => {
  const filtre = { onglet: "courantes" as const, site: "tous" as const, equipe: null, poste: null };
  const v = vueFile(actions, filtre);
  assert.equal(v.lignes.length, v.total);
  assert.ok(v.total > TAILLE_PAGE);
  assert.deepEqual(v.lignes.slice(0, TAILLE_PAGE).map((a) => a.id), paginer(actions, filtre, 1).lignes.map((a) => a.id));
  for (const l of v.lignes) assert.equal("raison" in l || "preuves" in l || "brouillon" in l, false);
});

test("proof fields get readable labels, people-written columns keep theirs", () => {
  assert.equal(libelleChamp("devis_id"), "N° de devis");
  assert.equal(libelleChamp("client_ref"), "Client");
  assert.equal(libelleChamp("N° pièce"), "N° pièce");
  assert.equal(libelleChamp("fluide"), "Fluide");
  for (const a of actions) for (const p of a.preuves) for (const k of Object.keys(p.champs)) assert.ok(!libelleChamp(k).includes("_"), k);
});
