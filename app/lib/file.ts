import { TYPES_EXPORTABLES } from "./journal-regles.ts";
import { trierFile } from "./tri.ts";
import { alleger, type Action, type ActionLegere, type ActionType, type Equipe, type Site } from "./types.ts";

// Server-side queue page: filter, sort, slice. Litigation is its own tab (0 € expected), and so are the
// data fixes (R-DON), which are not cash to recover: they never count in the daily queue nor its totals.
export const TAILLE_PAGE = 50;
export const ONGLETS = ["courantes", "bon", "relance", "renouvellement", "devis", "garantie", "contentieux", "donnees"] as const;
export type Onglet = (typeof ONGLETS)[number];
export const SITES = ["tous", "Paris", "Lyon"] as const;
export type FiltreSite = (typeof SITES)[number];

/** Who the queue is for: a team, or one post of a team (data/out/recette/equipes.json). null = everyone. */
export interface Destinataire {
  equipe: string | null;
  poste: string | null;
}

export interface Filtre extends Destinataire {
  onglet: Onglet;
  site: FiltreSite;
}

export interface TotauxFile {
  nb: number;
  /** Cash expected from the actions (EUR TTC), summed from actions.json. */
  euros_attendus: number;
  /** Face amounts, never added across HT and TTC. */
  montants: { base: "HT" | "TTC"; montant: number }[];
}

export interface PageFile extends Filtre {
  page: number;
  pages: number;
  total: number;
  comptes: Record<Onglet, number>;
  /** The recovery actions of the team or post on this site, every tab but « Données » (data fixes). */
  totaux: TotauxFile;
  /** Actions per team post (key: clePoste) on the selected site, every tab included (data fixes too): the picker counts. */
  parPoste: Record<string, number>;
  lignes: ActionLegere[];
  /** Ids of the exportable actions (bons) inside the filter, so the export only offers what is shown. */
  exportables: string[];
}

/** Team and post picker, built from equipes.json. */
/** Structure only: the counts shown next to each post come from paginer (PageFile.parPoste), on the same site filter as the list. */
export type Equipes = { equipe: string; postes: { poste: string }[] }[];

/** Key of a post in PageFile.parPoste: one post can serve two teams (the Lyon report entry: Cash and Données). */
export function clePoste(equipe: string, poste: string): string {
  return `${equipe} · ${poste}`;
}

export function equipesDe(table: Equipe[]): Equipes {
  const out: Equipes = [];
  for (const e of table) {
    let g = out.find((x) => x.equipe === e.equipe);
    if (!g) out.push((g = { equipe: e.equipe, postes: [] }));
    g.postes.push({ poste: e.poste });
  }
  return out;
}

/** A data fix (R-DON): no money moves, it lives in the « Données » tab only. */
export function estCorrectionDonnees(a: Pick<Action, "type">): boolean {
  return a.type === "donnees";
}

/** The cash recovery actions: every action but the data fixes (daily queue count, states bar, totals). */
export function aRecuperer<T extends Pick<Action, "type">>(actions: T[]): T[] {
  return actions.filter((a) => !estCorrectionDonnees(a));
}

function dansOnglet(a: Pick<Action, "type">, o: Onglet): boolean {
  return o === "courantes" ? a.type !== "contentieux" && !estCorrectionDonnees(a) : a.type === (o as ActionType);
}

function pourDestinataire(a: Pick<Action, "site" | "equipe" | "poste">, f: Destinataire & { site: FiltreSite }): boolean {
  return site(f.site, a) && (f.equipe === null || a.equipe === f.equipe) && (f.poste === null || a.poste === f.poste);
}

function site(s: FiltreSite, a: Pick<Action, "site">): boolean {
  return s === "tous" || a.site === (s as Site);
}

/** Reads the query string. Unknown team or post falls back to everyone, like an unknown tab or site. */
export function lireParametres(sp: Record<string, string | string[] | undefined>, equipes: Equipes): Filtre & { page: number } {
  const un = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const onglet = (ONGLETS as readonly string[]).includes(un("type") ?? "") ? (un("type") as Onglet) : "courantes";
  const s = (SITES as readonly string[]).includes(un("site") ?? "") ? (un("site") as FiltreSite) : "tous";
  const page = Math.max(1, Number.parseInt(un("page") ?? "1", 10) || 1);
  const groupe = equipes.find((e) => e.equipe === un("equipe"));
  // A post alone is enough (each post belongs to one team); with a team, it must be one of its posts.
  const proprietaire = equipes.find((e) => e.postes.some((p) => p.poste === un("poste")) && (!groupe || e === groupe));
  const poste = proprietaire ? un("poste")! : null;
  const equipe = proprietaire?.equipe ?? groupe?.equipe ?? null;
  return { onglet, site: s, equipe, poste, page };
}

export function lienFile(f: Partial<Filtre>, page = 1): string {
  const p = new URLSearchParams();
  if (f.equipe) p.set("equipe", f.equipe);
  if (f.poste) p.set("poste", f.poste);
  if (f.onglet && f.onglet !== "courantes") p.set("type", f.onglet);
  if (f.site && f.site !== "tous") p.set("site", f.site);
  if (page > 1) p.set("page", String(page));
  const q = p.toString();
  return q ? `/file?${q}` : "/file";
}

export function totaux(actions: Pick<Action, "euros_attendus" | "montant" | "montant_base">[]): TotauxFile {
  const parBase = new Map<"HT" | "TTC", number>();
  let euros = 0;
  for (const a of actions) {
    euros += a.euros_attendus;
    parBase.set(a.montant_base, (parBase.get(a.montant_base) ?? 0) + a.montant);
  }
  const arrondi = (x: number) => Math.round(x * 100) / 100;
  return {
    nb: actions.length,
    euros_attendus: arrondi(euros),
    montants: (["HT", "TTC"] as const).filter((b) => parBase.has(b)).map((b) => ({ base: b, montant: arrondi(parBase.get(b)!) })),
  };
}

export function paginer(actions: Action[], filtre: Filtre, page: number): PageFile {
  const duSite = actions.filter((a) => site(filtre.site, a));
  const vues = duSite.filter((a) => pourDestinataire(a, filtre));
  const parPoste: Record<string, number> = {};
  for (const a of duSite) parPoste[clePoste(a.equipe, a.poste)] = (parPoste[clePoste(a.equipe, a.poste)] ?? 0) + 1;
  const comptes = Object.fromEntries(ONGLETS.map((o) => [o, vues.filter((a) => dansOnglet(a, o)).length])) as Record<Onglet, number>;
  const tri = trierFile(vues.filter((a) => dansOnglet(a, filtre.onglet)));
  const pages = Math.max(1, Math.ceil(tri.length / TAILLE_PAGE));
  const p = Math.min(page, pages);
  return {
    ...filtre,
    page: p,
    pages,
    total: tri.length,
    comptes,
    totaux: totaux(aRecuperer(vues)),
    parPoste,
    lignes: tri.slice((p - 1) * TAILLE_PAGE, p * TAILLE_PAGE).map(alleger),
    exportables: vues.filter((a) => TYPES_EXPORTABLES.has(a.type)).map((a) => a.id),
  };
}

export function dansFiltre(a: Pick<Action, "type" | "site" | "equipe" | "poste">, filtre: Filtre): boolean {
  return dansOnglet(a, filtre.onglet) && pourDestinataire(a, filtre);
}
