import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { clePoste, equipesDe, lienFile, lireParametres, paginer, TAILLE_PAGE } from "./file.ts";
import type { Action, Equipe } from "./types.ts";

const lire = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../data/out/recette/${f}`, import.meta.url), "utf8")) as T;
const actions = lire<Action[]>("actions.json");
const table = lire<Equipe[]>("equipes.json");
const equipes = equipesDe(table);

const params = (url: string) => Object.fromEntries(new URL(url, "http://x").searchParams);

test("each post sees only its actions, with the totals of equipes.json", () => {
  for (const e of table) {
    const p = paginer(actions, { onglet: "courantes", site: "tous", equipe: e.equipe, poste: e.poste }, 1);
    assert.equal(p.totaux.nb, e.nb_actions, e.poste);
    assert.equal(p.totaux.euros_attendus, e.euros_attendus, e.poste);
    if (e.montant_base) assert.deepEqual(p.totaux.montants, [{ base: e.montant_base, montant: e.montant }], e.poste);
    for (const a of p.lignes) assert.equal(a.poste, e.poste);
    const ids = new Set(e.actions);
    for (const id of p.exportables) assert.ok(ids.has(id), `${id} exportable outside ${e.poste}`);
  }
});

test("a team sees the sum of its posts", () => {
  for (const g of equipes) {
    const p = paginer(actions, { onglet: "courantes", site: "tous", equipe: g.equipe, poste: null }, 1);
    const nb = table.filter((e) => e.equipe === g.equipe).reduce((s, e) => s + e.nb_actions, 0);
    assert.equal(p.totaux.nb, nb, g.equipe);
  }
  const tous = paginer(actions, { onglet: "courantes", site: "tous", equipe: null, poste: null }, 1);
  assert.equal(tous.totaux.nb, actions.length);
});

test("the count next to each post follows the site filter, like the list", () => {
  for (const s of ["tous", "Paris", "Lyon"] as const) {
    const p = paginer(actions, { onglet: "courantes", site: s, equipe: null, poste: null }, 1);
    for (const e of table) {
      const vue = paginer(actions, { onglet: "courantes", site: s, equipe: e.equipe, poste: e.poste }, 1);
      assert.equal(p.parPoste[clePoste(e.equipe, e.poste)] ?? 0, vue.totaux.nb, `${e.equipe} · ${e.poste} (${s})`);
    }
  }
  // Lyon report entry has no Paris action: its count on Paris must be 0, not the all-sites figure.
  const paris = paginer(actions, { onglet: "courantes", site: "Paris", equipe: null, poste: null }, 1);
  for (const equipe of ["Cash", "Données"]) assert.equal(paris.parPoste[clePoste(equipe, "Assistante d'exploitation (saisie des rapports)")] ?? 0, 0);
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

test("a post that serves two teams keeps one count per team", () => {
  const partages = table.filter((e) => table.some((x) => x.poste === e.poste && x.equipe !== e.equipe));
  assert.ok(partages.length > 0);
  const p = paginer(actions, { onglet: "courantes", site: "tous", equipe: null, poste: null }, 1);
  for (const e of partages) {
    const vue = paginer(actions, { onglet: "courantes", site: "tous", equipe: e.equipe, poste: e.poste }, 1);
    assert.equal(p.parPoste[clePoste(e.equipe, e.poste)] ?? 0, vue.totaux.nb, `${e.equipe} · ${e.poste}`);
  }
});
