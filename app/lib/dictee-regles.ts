import type { Meta } from "./types.ts";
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
  if (q.length === 0 || d.length === 0) throw new Error("Bounds: empty history, the dictation cannot be checked.");
  return { quantite_max: Math.max(...q), duree_max_min: Math.max(...d), sources };
}

export function dateIsoValide(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Problems that make the dictation unpriceable (422), one per field. */
export function controlerExtraction(e: Extraction, b: Bornes): string[] {
  const pb: string[] = [];
  for (const p of e.pieces) {
    if (!Number.isFinite(p.quantite) || p.quantite <= 0 || p.quantite > b.quantite_max) {
      pb.push(`Quantity ${p.quantite} for “${p.designation}” out of bounds (0 < q ≤ ${b.quantite_max}, the history's maximum).`);
    }
  }
  if (e.duree_minutes !== null && (!Number.isFinite(e.duree_minutes) || e.duree_minutes <= 0 || e.duree_minutes > b.duree_max_min)) {
    pb.push(`Time ${e.duree_minutes} min out of bounds (0 < time ≤ ${b.duree_max_min} min, the history's maximum).`);
  }
  // The contract in force and the 6-week cut-off depend on the visit date: never assume "today".
  if (e.date_intervention === null) {
    pb.push("Visit date not said: give it (\"visit on 27 November\"), nothing is priced without it.");
  } else if (!dateIsoValide(e.date_intervention)) {
    pb.push(`Visit date “${e.date_intervention}” unreadable (YYYY-MM-DD expected).`);
  }
  return pb;
}

/**
 * A dictated bon is for a visit that can still be invoiced: no earlier than the cut-off counted back
 * from the data's reference date, no later than today.
 */
export function controlerDateFenetre(date: string, dateReference: string, clotureJours: number, aujourdhui: string): string | null {
  const debut = new Date(`${dateReference}T00:00:00Z`);
  debut.setUTCDate(debut.getUTCDate() - clotureJours);
  const min = debut.toISOString().slice(0, 10);
  if (date < min || date > aujourdhui) {
    return `Visit date ${date} outside the window: between ${min} (${clotureJours} days before ${dateReference}) and today (${aujourdhui}).`;
  }
  return null;
}

export interface ContratDate {
  id: string;
  formule: string;
  debut: string;
  fin: string | null;
}

/** Same rule as data/recette/chiffrage.py Couverture.actif: debut <= d and (no end or d <= fin). */
export function contratActifLe<T extends ContratDate>(candidats: T[], date: string): T | null {
  return candidats.find((c) => c.debut <= date && (c.fin === null || date <= c.fin)) ?? null;
}

/**
 * Expected cash of a bon, HT x (1 + VAT) x observed payment rate of the site's intervention invoices,
 * exactly as data/recette/detecteurs.py euros_attendus, with the rates build.py writes to meta.json.
 */
export function eurosAttendusBon(montantHt: number, site: "Paris" | "Lyon", taux: Meta["taux"]): number {
  return Math.round(montantHt * (1 + taux.tva) * taux.paiement_bons[site] * 100) / 100;
}
