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

/** /file filtered on a team (and a post), the server-side parameters of the queue page. */
export function lienFile(equipe: string, poste?: string): string {
  const q = new URLSearchParams({ equipe });
  if (poste) q.set("poste", poste);
  return `/file?${q.toString()}`;
}
