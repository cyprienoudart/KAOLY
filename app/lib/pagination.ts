/** Rows per step for server-paged lists (VoirPlus), the same step as ListePaginee. */
export const PAS = 20;

/** Rows shown: `?n=` from the URL, rounded up to whole steps, at least one step. */
export function nombreVisible(brut: string | string[] | undefined, pas = PAS): number {
  const n = Number(Array.isArray(brut) ? brut[0] : brut);
  return Number.isFinite(n) && n > pas ? Math.ceil(n / pas) * pas : pas;
}
