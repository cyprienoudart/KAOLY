import type { Rappel } from "./types.ts";

// Pure logic of the replay clock on /rejeu: which day it is, which reminders that day fires.
// Days are ISO strings (yyyy-mm-dd), compared as strings; months are yyyy-mm, as in rappels.json.

export interface Horloge {
  mois: string;
  jour: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Every day of a yyyy-mm month, in order. */
export function joursDuMois(mois: string): string[] {
  const [a, m] = mois.split("-").map(Number);
  const nb = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return Array.from({ length: nb }, (_, i) => iso(new Date(Date.UTC(a, m - 1, i + 1))));
}

/** The reminders of a month, in firing order (day, then the largest estimate first, then action id). */
export function rappelsDuMois(rappels: Rappel[], mois: string): Rappel[] {
  return rappels
    .filter((r) => r.mois === mois)
    .sort((x, y) => x.date.localeCompare(y.date) || y.euros_attendus - x.euros_attendus || x.action.localeCompare(y.action));
}

/** Reminders already fired when the clock shows `jour`. */
export function declenches(rappels: Rappel[], jour: string): Rappel[] {
  return rappels.filter((r) => r.date <= jour);
}

/** Reminders fired by moving the clock from `avant` (exclusive, null = nothing fired yet) to `apres` (inclusive). */
export function nouveaux(rappels: Rappel[], avant: string | null, apres: string): Rappel[] {
  return rappels.filter((r) => (avant === null || r.date > avant) && r.date <= apres);
}

/** Start of the replay: first day of the first month. */
export function debut(mois: string[]): Horloge {
  return { mois: mois[0], jour: joursDuMois(mois[0])[0] };
}

/** One day later; past a month end the clock moves to the next month; null after the last day of the replay. */
export function lendemain(h: Horloge, mois: string[]): Horloge | null {
  const jours = joursDuMois(h.mois);
  const i = jours.indexOf(h.jour);
  if (i < jours.length - 1) return { mois: h.mois, jour: jours[i + 1] };
  const j = mois.indexOf(h.mois);
  if (j < mois.length - 1) return { mois: mois[j + 1], jour: joursDuMois(mois[j + 1])[0] };
  return null;
}

/** Stable id of a reminder (an action can be reminded on several days). */
export const cleRappel = (r: Pick<Rappel, "action" | "date">) => `rappel-${r.action}-${r.date}`;
