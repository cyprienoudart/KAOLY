import type { ActionLegere } from "./types";

// Queue order: priority (desc), then days left (asc, none last), then id for stability.
export function trierFile<T extends ActionLegere>(actions: T[]): T[] {
  return [...actions].sort(
    (a, b) =>
      b.priorite - a.priorite ||
      (a.jours_restants ?? Number.POSITIVE_INFINITY) - (b.jours_restants ?? Number.POSITIVE_INFINITY) ||
      a.id.localeCompare(b.id),
  );
}
