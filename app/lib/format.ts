// French formatting: 1 140,00 € (narrow no-break space), dates dd/mm/yyyy.
const euroFmt = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const euroRondFmt = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nombreFmt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

export const euros = (n: number) => euroFmt.format(n);
export const eurosRonds = (n: number) => euroRondFmt.format(n);
export const nombre = (n: number) => nombreFmt.format(n);

export function dateFr(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [a, m, j] = iso.slice(0, 10).split("-");
  return `${j}/${m}/${a}`;
}

export function moisFr(ym: string): string {
  const [a, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
}

export const LIBELLE_TYPE: Record<string, string> = {
  bon: "Bon à facturer",
  relance: "Relance",
  renouvellement: "Renouvellement",
  contentieux: "Contentieux",
  devis: "Devis",
  garantie: "Garantie fabricant",
  donnees: "Données",
};

export const LIBELLE_NATURE: Record<string, string> = {
  a_facturer: "à facturer",
  a_encaisser: "à encaisser",
  a_renouveler: "à renouveler",
  a_decider: "à décider (injonction ou perte)",
  a_vendre: "à vendre (devis à envoyer ou relancer)",
  a_reclamer: "à réclamer (avoir fabricant)",
  a_corriger: "à corriger (données)",
};

/** « mardi 1 décembre 2026 » from an ISO date (the day of the week is computed, never typed). */
export function jourFr(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
