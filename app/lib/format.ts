// British formatting: €1,140.00, dates dd/mm/yyyy.
const euroFmt = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const euroRondFmt = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nombreFmt = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });

export const BASE: Record<"HT" | "TTC", string> = { HT: "ex VAT", TTC: "inc VAT" };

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
  return new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
}

export const LIBELLE_TYPE: Record<string, string> = {
  bon: "Job to invoice",
  relance: "Reminder",
  renouvellement: "Renewal",
  contentieux: "Debt recovery",
  devis: "Quote",
  garantie: "Manufacturer warranty",
  donnees: "Data",
};

export const LIBELLE_NATURE: Record<string, string> = {
  a_facturer: "to invoice",
  a_encaisser: "to collect",
  a_renouveler: "to renew",
  a_decider: "to decide (court order or write-off)",
  a_vendre: "to sell (quote to send or chase)",
  a_reclamer: "to claim (manufacturer credit note)",
  a_corriger: "to fix (data)",
};

/** "Tuesday 1 December 2026" from an ISO date (the day of the week is computed, never typed). */
export function jourFr(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
