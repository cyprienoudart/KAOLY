// Sanity bounds on what the LLM extracted from a dictation, before any pricing.
// Pure: bounds come in as data (read from the history by lib/bornes.ts).
import type { Extraction } from "./chiffrage";

export interface Bornes {
  quantite_max: number;
  duree_max_min: number;
  sources: string[];
}

/** Bounds = the largest values ever recorded in the history (no dictation may exceed them). */
export function bornesHistoriques(quantites: number[], durees: number[], sources: string[]): Bornes {
  const finies = (xs: number[]) => xs.filter((x) => Number.isFinite(x) && x > 0);
  const q = finies(quantites);
  const d = finies(durees);
  if (q.length === 0 || d.length === 0) throw new Error("Bornes : historique vide, la dictée ne peut pas être contrôlée.");
  return { quantite_max: Math.max(...q), duree_max_min: Math.max(...d), sources };
}

export function dateIsoValide(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Problems that make the dictation unpriceable (422), in French, one per field. */
export function controlerExtraction(e: Extraction, b: Bornes): string[] {
  const pb: string[] = [];
  for (const p of e.pieces) {
    if (!Number.isFinite(p.quantite) || p.quantite <= 0 || p.quantite > b.quantite_max) {
      pb.push(`Quantité ${p.quantite} pour « ${p.designation} » hors bornes (0 < q ≤ ${b.quantite_max}, maximum de l'historique).`);
    }
  }
  if (e.duree_minutes !== null && (!Number.isFinite(e.duree_minutes) || e.duree_minutes <= 0 || e.duree_minutes > b.duree_max_min)) {
    pb.push(`Durée ${e.duree_minutes} min hors bornes (0 < durée ≤ ${b.duree_max_min} min, maximum de l'historique).`);
  }
  if (e.date_intervention !== null && !dateIsoValide(e.date_intervention)) {
    pb.push(`Date d'intervention « ${e.date_intervention} » illisible (AAAA-MM-JJ attendu).`);
  }
  return pb;
}
