import { TYPES_EXPORTABLES } from "./journal-regles";
import { trierFile } from "./tri";
import { alleger, type Action, type ActionLegere, type ActionType, type Site } from "./types";

// Server-side queue page: filter, sort, slice. Litigation is its own tab (0 € expected).
export const TAILLE_PAGE = 50;
export const ONGLETS = ["courantes", "bon", "relance", "renouvellement", "devis", "garantie", "contentieux"] as const;
export type Onglet = (typeof ONGLETS)[number];
export const SITES = ["tous", "Paris", "Lyon"] as const;
export type FiltreSite = (typeof SITES)[number];

export interface PageFile {
  onglet: Onglet;
  site: FiltreSite;
  page: number;
  pages: number;
  total: number;
  comptes: Record<Onglet, number>;
  lignes: ActionLegere[];
  /** Ids of the exportable actions (bons), so the export only offers what the server will accept. */
  exportables: string[];
}

function dansOnglet(a: Pick<Action, "type">, o: Onglet): boolean {
  return o === "courantes" ? a.type !== "contentieux" : a.type === (o as ActionType);
}

export function lireParametres(sp: Record<string, string | string[] | undefined>) {
  const un = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const onglet = (ONGLETS as readonly string[]).includes(un("type") ?? "") ? (un("type") as Onglet) : "courantes";
  const site = (SITES as readonly string[]).includes(un("site") ?? "") ? (un("site") as FiltreSite) : "tous";
  const page = Math.max(1, Number.parseInt(un("page") ?? "1", 10) || 1);
  return { onglet, site, page };
}

export function paginer(actions: Action[], onglet: Onglet, site: FiltreSite, page: number): PageFile {
  const duSite = actions.filter((a) => site === "tous" || a.site === (site as Site));
  const comptes = Object.fromEntries(ONGLETS.map((o) => [o, duSite.filter((a) => dansOnglet(a, o)).length])) as Record<Onglet, number>;
  const tri = trierFile(duSite.filter((a) => dansOnglet(a, onglet)));
  const pages = Math.max(1, Math.ceil(tri.length / TAILLE_PAGE));
  const p = Math.min(page, pages);
  return {
    onglet,
    site,
    page: p,
    pages,
    total: tri.length,
    comptes,
    lignes: tri.slice((p - 1) * TAILLE_PAGE, p * TAILLE_PAGE).map(alleger),
    exportables: actions.filter((a) => TYPES_EXPORTABLES.has(a.type)).map((a) => a.id),
  };
}

export function dansFiltre(a: Pick<Action, "type" | "site">, onglet: Onglet, site: FiltreSite): boolean {
  return dansOnglet(a, onglet) && (site === "tous" || a.site === site);
}
