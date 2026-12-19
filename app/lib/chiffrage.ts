// Deterministic pricing of a dictated bon. The LLM only extracts facts from the text;
// every euro below comes from grille.json (rate card, contract rules, catalogue) and
// clients.json, with the same rules as data/recette/chiffrage.py.
import type { Action, ClientIndex, Grille, LigneCalcul, PieceGrille } from "./types";

export interface Extraction {
  client: string;
  ville: string | null;
  equipement: string;
  travaux: string;
  pieces: { designation: string; ref: string | null; quantite: number }[];
  duree_minutes: number | null;
  date_intervention: string | null;
  retour: boolean;
  bon_papier: string | null;
}

export function normaliser(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mots(s: string): Set<string> {
  return new Set(normaliser(s).split(" ").filter((m) => m.length > 1));
}

function similarite(a: string, b: string): number {
  const A = mots(a);
  const B = mots(b);
  if (A.size === 0 || B.size === 0) return 0;
  let commun = 0;
  for (const m of A) if (B.has(m)) commun++;
  return commun / Math.max(A.size, B.size);
}

export interface Rapprochement<T> {
  trouve: T | null;
  score: number;
  candidats: { valeur: T; score: number }[];
}

const SEUIL_CLIENT = 0.6;
const SEUIL_PIECE = 0.6;

export function rapprocherClient(clients: ClientIndex[], nom: string, ville: string | null): Rapprochement<ClientIndex> {
  const cible = normaliser(nom);
  const notes = clients
    .map((c) => {
      let score = normaliser(c.nom) === cible ? 1 : similarite(c.nom, nom);
      if (ville && normaliser(c.ville).includes(normaliser(ville))) score += 0.05;
      return { valeur: c, score };
    })
    .sort((a, b) => b.score - a.score);
  const meilleur = notes[0];
  const ex = notes[1];
  // Ambiguous when the runner-up scores the same: the human picks, we do not guess.
  const net = meilleur && meilleur.score >= SEUIL_CLIENT && (!ex || ex.score < meilleur.score);
  return { trouve: net ? meilleur.valeur : null, score: meilleur?.score ?? 0, candidats: notes.slice(0, 3) };
}

export function rapprocherPiece(pieces: PieceGrille[], designation: string, ref: string | null): Rapprochement<PieceGrille> {
  if (ref) {
    const exacte = pieces.find((p) => p.ref.toUpperCase() === ref.toUpperCase());
    if (exacte) return { trouve: exacte, score: 1, candidats: [{ valeur: exacte, score: 1 }] };
  }
  const notes = pieces.map((p) => ({ valeur: p, score: similarite(p.libelle, designation) })).sort((a, b) => b.score - a.score);
  const m = notes[0];
  const net = m && m.score >= SEUIL_PIECE && notes[1]?.score !== m.score;
  return { trouve: net ? m.valeur : null, score: m?.score ?? 0, candidats: notes.slice(0, 3) };
}

/** Billed hours: started steps of pas_min, at least minimum_min (grille_tarifaire_2026.md). */
export function mainOeuvre(minutes: number, taux: number, pasMin: number, minimumMin: number) {
  if (minutes <= 0) return { heures: 0, montant: 0 };
  const pas = Math.max(Math.ceil(minimumMin / pasMin), Math.ceil(minutes / pasMin));
  const heures = (pas * pasMin) / 60;
  return { heures, montant: Math.round(heures * taux * 100) / 100 };
}

export interface Chiffrage {
  formule: string | null;
  lignes: LigneCalcul[];
  inclus: string[];
  non_chiffre: string[];
  total: number;
}

export function chiffrer(
  grille: Grille,
  site: string,
  formule: string | null,
  extraction: Extraction,
  pieces: { piece: PieceGrille; quantite: number }[],
): Chiffrage {
  const srcGrille = grille.sources.find((s) => s.includes("grille_tarifaire")) ?? grille.sources[0];
  const srcCatalogue = grille.sources.find((s) => s.includes("catalogue")) ?? grille.sources[0];
  const srcContrat = grille.regles_contrat.source;
  const mo = grille.main_oeuvre[site];
  const dep = grille.deplacement[site];
  if (!mo || dep === undefined) throw new Error(`Site « ${site} » absent de grille.json`);
  const f = formule ? grille.regles_contrat.formules[formule] : null;
  if (formule && !f) throw new Error(`Formule « ${formule} » absente de grille.json`);

  const lignes: LigneCalcul[] = [];
  const inclus: string[] = [];
  const nonChiffre: string[] = [];

  if (extraction.retour) {
    inclus.push(`Déplacement : retour jamais refacturé (${srcContrat})`);
  } else if (f?.deplacement_inclus) {
    inclus.push(`Déplacement : inclus dans la formule ${formule} (${srcContrat})`);
  } else {
    lignes.push({ libelle: "Déplacement (forfait)", quantite: 1, prix_unitaire: dep, total: dep, source: srcGrille });
  }

  const moDue = extraction.retour ? f === null : !f?.main_oeuvre_incluse;
  if (!moDue) {
    inclus.push(`Main-d'œuvre : incluse (${extraction.retour ? "retour sous contrat" : `formule ${formule}`}, ${srcContrat})`);
  } else if (extraction.duree_minutes === null) {
    nonChiffre.push("Main-d'œuvre : durée non dictée, à compléter");
  } else {
    const { heures, montant } = mainOeuvre(extraction.duree_minutes, mo.taux_horaire_ht, mo.pas_min, mo.minimum_min);
    if (montant > 0) {
      lignes.push({
        libelle: `Main-d'œuvre (${extraction.duree_minutes} min sur site, par ${mo.pas_min} min entamées, ${mo.minimum_min} min minimum)`,
        quantite: heures,
        prix_unitaire: mo.taux_horaire_ht,
        total: montant,
        source: srcGrille,
      });
    }
  }

  for (const { piece, quantite } of pieces) {
    if (f?.pieces_incluses) {
      inclus.push(`${piece.libelle} (${piece.ref}) : incluse dans la formule ${formule}`);
    } else {
      lignes.push({
        libelle: `${piece.libelle} (${piece.ref})`,
        quantite,
        prix_unitaire: piece.prix_vente_ht,
        total: Math.round(quantite * piece.prix_vente_ht * 100) / 100,
        source: srcCatalogue,
      });
    }
  }

  const total = Math.round(lignes.reduce((s, l) => s + l.total, 0) * 100) / 100;
  return { formule, lignes, inclus, non_chiffre: nonChiffre, total };
}

const JOUR = 86_400_000;

export function ajouterJours(iso: string, n: number): string {
  return new Date(Date.parse(iso.slice(0, 10) + "T00:00:00Z") + n * JOUR).toISOString().slice(0, 10);
}

export function joursEntre(de: string, a: string): number {
  return Math.round((Date.parse(a.slice(0, 10) + "T00:00:00Z") - Date.parse(de.slice(0, 10) + "T00:00:00Z")) / JOUR);
}

/**
 * Export line in the site's accounting format, built from the columns of an existing
 * action of the same format in actions.json (no column set duplicated here). The VAT
 * ratio is the one of that reference bon (export debit TTC / amount HT).
 */
export function ligneExport(reference: Action, client: ClientIndex, piece: string, libelle: string, dateIso: string, totalHt: number) {
  const ref = reference.export;
  if (!ref) throw new Error(`Action de référence ${reference.id} sans ligne d'export.`);
  const val = (col: string) => ref.ligne[ref.colonnes.indexOf(col)];
  const debitRef = Number(val("Débit").replace(",", "."));
  const tauxTtc = debitRef / reference.montant;
  const debit = (Math.round(totalHt * tauxTtc * 100) / 100).toFixed(2).replace(".", ",");
  const [a, m, j] = dateIso.slice(0, 10).split("-");
  const valeurs: Record<string, string> = {
    Date: `${j}/${m}/${a}`,
    Journal: val("Journal") ?? "",
    "Code journal": val("Code journal") ?? "",
    Compte: val("Compte") ?? "",
    "Compte tiers": client.id,
    "N° compte": client.id,
    "N° pièce": piece,
    Libellé: libelle,
    Débit: debit,
    Crédit: "",
  };
  return { format: ref.format, colonnes: ref.colonnes, ligne: ref.colonnes.map((c) => valeurs[c] ?? ""), taux_ttc: tauxTtc };
}
