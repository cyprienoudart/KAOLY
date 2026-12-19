import type { EquipeBrief, PosteBrief } from "./types";

// What the CEO page shows per team, read from brief.json. HT (bons, devis, renouvellements,
// garanties) and TTC (reste dû des relances, créances) are separate totals: never added.

export interface Montant {
  valeur: number;
  base: "HT" | "TTC";
}

/** The team's non-zero amounts, one per base, never summed together. */
export function montantsEquipe(e: Pick<EquipeBrief, "montant_ht" | "montant_ttc">): Montant[] {
  const m: Montant[] = [];
  if (e.montant_ht !== 0) m.push({ valeur: e.montant_ht, base: "HT" });
  if (e.montant_ttc !== 0) m.push({ valeur: e.montant_ttc, base: "TTC" });
  return m;
}

/** The posts that actually hold a queue today (at least one action), busiest first. */
export function postesActifs(postes: PosteBrief[]): PosteBrief[] {
  return postes.filter((p) => p.nb_actions > 0).sort((a, b) => b.nb_actions - a.nb_actions);
}

export type ContenuCarte = { etat: "vide" } | { etat: "sans_montant" } | { etat: "montants"; montants: Montant[] };

/** What a team card shows: nothing queued, actions without any amount (data fixes), or its HT and TTC totals. */
export function contenuCarte(e: Pick<EquipeBrief, "nb_actions" | "montant_ht" | "montant_ttc">): ContenuCarte {
  if (e.nb_actions === 0) return { etat: "vide" };
  const montants = montantsEquipe(e);
  return montants.length > 0 ? { etat: "montants", montants } : { etat: "sans_montant" };
}
