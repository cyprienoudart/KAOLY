import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { construire, demandeDepuis, reconnaitreClient, verifierMail, type Equipement, type Lecture } from "./document.ts";
import type { ClientIndex, Croissance, Grille } from "./types.ts";

const lire = <T>(chemin: string): T => JSON.parse(readFileSync(new URL(`../../data/out/${chemin}`, import.meta.url), "utf8")) as T;
const grille = lire<Grille>("recette/grille.json");
const clients = lire<ClientIndex[]>("recette/clients.json");
const croissance = lire<Croissance>("moteur/croissance.json");

const parcDe = (n: number): Equipement[] =>
  Array.from({ length: n }, (_, i) => ({ id: `EQ-${i}`, type: "Vitrine", marque: "M", modele: "X", fluide: "R290", charge_kg: 1, contrat_id: null }));

const lecture = (l: Partial<Lecture>): Lecture => ({
  type: "contrat", client: "", ville: null, formule: null, objet: "Contrat d'entretien", pieces: [], duree_minutes: null, controle_etancheite: false, ...l,
});

test("CLI-15472: the contract price equals the engine's proposal, formula from the engine when the client names none", () => {
  const prop = croissance.evenements.find((e) => e.client_id === "CLI-15472")!.proposition;
  const client = reconnaitreClient(clients, "Bonjour, ici CLI-15472", { client: "", ville: null }).trouve!;
  const { demande } = demandeDepuis(lecture({ client: client.nom }), client, grille, prop.formule);
  const d = construire(grille, client, parcDe(prop.equipements), demande);
  assert.equal(d.formule, prop.formule);
  assert.equal(d.total_ht, prop.prix_annuel_ht);
});

test("a named formula wins over the engine's proposal", () => {
  const client = clients.find((c) => c.contrat === null)!;
  const { demande } = demandeDepuis(lecture({ formule: "premium" }), client, grille, "Confort");
  const f = grille.regles_contrat.formules.Premium;
  assert.equal(construire(grille, client, parcDe(3), demande).total_ht, f.prix_base + 3 * f.prix_par_equipement);
});

test("devis outside contract: travel, labour by started half hour, catalogue part, leak check", () => {
  const client = clients.find((c) => c.contrat === null && c.site === "Paris")!;
  const piece = grille.pieces[0];
  const { demande, inconnues } = demandeDepuis(
    lecture({ type: "devis", pieces: [{ designation: piece.libelle, ref: piece.ref, quantite: 2 }, { designation: "licorne dorée", ref: null, quantite: 1 }], duree_minutes: 70, controle_etancheite: true }),
    client, grille, null,
  );
  const d = construire(grille, client, [], demande, inconnues);
  const mo = grille.main_oeuvre.Paris;
  const attendu = grille.deplacement.Paris + 1.5 * mo.taux_horaire_ht + 2 * piece.prix_vente_ht + grille.forfaits.find((f) => f.site === "Paris")!.prix_ht;
  assert.equal(d.total_ht, Math.round(attendu * 100) / 100);
  assert.deepEqual(d.non_chiffre, ["licorne dorée : absente du catalogue, à chiffrer à la main"]);
});

test("the mail check rejects a figure absent from the document and accepts the document's own", () => {
  const client = clients.find((c) => c.contrat === null)!;
  const { demande } = demandeDepuis(lecture({ formule: "Essentiel" }), client, grille, null);
  const d = construire(grille, client, parcDe(2), demande);
  const juste = verifierMail(d, { objet: "Votre contrat", corps: `Total : ${d.total_ht} € HT pour 2 équipements.` }, "");
  assert.deepEqual(juste, { ok: true, rejets: [] });
  const faux = verifierMail(d, { objet: "Votre contrat", corps: "Remise de 15 % accordée." }, "");
  assert.equal(faux.ok, false);
});
