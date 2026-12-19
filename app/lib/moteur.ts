import { z } from "zod";
import type { EvenementMoteur, Playbook, SortieLlm, Verification } from "./types";

// Live side of the engine (data/moteur/llm.py and verificateur.py run the same chain on the stock):
// the prompt comes from playbook.json only, the LLM extracts and drafts, the code checks that every
// number, id, date and time of its text exists in the facts it was given.

export const URGENCES = [1, 2, 3] as const;

const FAITS_ENVOYES = [
  "id", "source", "date", "site", "fil", "client_id", "client_nom", "texte", "ids_cites", "type_regle", "poste", "equipe", "dossier",
] as const;
const FAITS = ["date", "fil", "client_id", "client_nom", "texte", "ids_cites", "dossier"] as const;
const CHAMPS_TEXTE = ["equipement", "demande", "brouillon", "action_preparee"] as const;

export function schemaSortie(types: string[]): z.ZodType<SortieLlm> {
  return z.object({
    type: z.enum(types as [string, ...string[]]),
    urgence: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    equipement: z.string(),
    demande: z.string(),
    brouillon: z.string(),
    action_preparee: z.string(),
  });
}

export function message(e: EvenementMoteur): string {
  return JSON.stringify(Object.fromEntries(FAITS_ENVOYES.map((k) => [k, e[k]])));
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const rangMois = (nom: string) => Math.max(MOIS.indexOf(nom), MONTHS.indexOf(nom)) + 1;

// Python's \b on str is Unicode-aware; these bounds give JavaScript the same word edges.
const AVANT = String.raw`(?<![\p{L}\p{N}_])`;
const APRES = String.raw`(?![\p{L}\p{N}_])`;
const IDENTIFIANT = new RegExp(String.raw`${AVANT}(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]+(?:-[A-Z0-9]+)*${APRES}`, "gu");
const DATE_ISO = new RegExp(String.raw`${AVANT}(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?`, "gu");
const DATE_FR = new RegExp(String.raw`${AVANT}(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?${APRES}`, "gu");
const DATE_LONGUE = new RegExp(String.raw`${AVANT}(\d{1,2})(?:er|st|nd|rd|th)?\s+(${[...MOIS, ...MONTHS].join("|")})(?:\s+(\d{4}))?${APRES}`, "giu");
const HEURE = new RegExp(String.raw`${AVANT}(\d{1,2})\s?[h:]\s?(\d{2})${APRES}`, "gu");
const NOMBRE = /\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/gu;

/** An element of a text the check compares: its key for equality, its label for the reason. */
interface Element {
  cle: string;
  libelle: string;
}

const deux = (n: number) => String(n).padStart(2, "0");
const nombreEl = (n: number): Element => ({ cle: `nombre:${n}`, libelle: `number ${n}` });

export function nombreFr(texte: string): number {
  let t = texte.trim().replace(/[\u00a0\u202f ]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  return Number(t);
}

function annee(texte: string | undefined): number | null {
  if (texte === undefined) return null;
  const a = Number(texte);
  return a < 100 ? a + 2000 : a;
}

function jour(a: number | null, mois: number, j: number, source: boolean): Element[] {
  const d = new Date(Date.UTC(a ?? 2000, mois - 1, j));
  if (mois < 1 || mois > 12 || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== j) return [];
  const sansAnnee = { cle: `jour:${mois}-${j}`, libelle: `date ${deux(j)}/${deux(mois)}` };
  if (a === null) return [sansAnnee];
  const complete = [{ cle: `date:${a}-${mois}-${j}`, libelle: `date ${deux(j)}/${deux(mois)}/${a}` }, nombreEl(a)];
  return source ? [sansAnnee, ...complete] : complete;
}

/** Numbers, ids, dates and times of a text, each match removed before the next pattern reads it. */
export function elements(texte: string, source: boolean): Element[] {
  const trouves: Element[] = [];
  const retirer = (motif: RegExp, lire: (m: RegExpMatchArray) => Element[]) => {
    for (const m of texte.matchAll(motif)) trouves.push(...lire(m));
    texte = texte.replace(motif, " ");
  };
  const heure = (h: string, mn: string): Element => ({ cle: `heure:${Number(h)}:${Number(mn)}`, libelle: `time ${Number(h)}h${mn}` });
  retirer(DATE_ISO, (m) => [...jour(Number(m[1]), Number(m[2]), Number(m[3]), source), ...(m[4] ? [heure(m[4], m[5])] : [])]);
  retirer(IDENTIFIANT, (m) => [{ cle: `id:${m[0]}`, libelle: `id ${m[0]}` }]);
  retirer(DATE_FR, (m) => jour(annee(m[3]), Number(m[2]), Number(m[1]), source));
  retirer(DATE_LONGUE, (m) => jour(annee(m[3]), rangMois(m[2].toLowerCase()), Number(m[1]), source));
  retirer(HEURE, (m) => [heure(m[1], m[2])]);
  retirer(NOMBRE, (m) => [nombreEl(nombreFr(m[0]))]);
  return trouves;
}

export function faits(valeur: unknown): Set<string> {
  if (valeur === null || valeur === undefined || typeof valeur === "boolean") return new Set();
  if (typeof valeur === "number") return new Set([nombreEl(valeur).cle]);
  if (typeof valeur === "string") return new Set(elements(valeur, true).map((e) => e.cle));
  const valeurs = Array.isArray(valeur) ? valeur : Object.values(valeur as object);
  return new Set(valeurs.flatMap((v) => [...faits(v)]));
}

export function verifier(e: EvenementMoteur, llm: SortieLlm, postes: Set<string>): Verification {
  const sources = faits(Object.fromEntries(FAITS.map((k) => [k, e[k]])));
  const rejets: string[] = [];
  for (const champ of CHAMPS_TEXTE) {
    const vus = new Set<string>();
    for (const el of elements(llm[champ], false)) {
      if (sources.has(el.cle) || vus.has(el.cle)) continue;
      vus.add(el.cle);
      rejets.push(`${champ}: ${el.libelle} not in the file`);
    }
  }
  if (!postes.has(e.poste)) rejets.push(`role “${e.poste}” missing from the playbook roles (salaries.csv)`);
  if (e.type_regle !== null && llm.type !== e.type_regle) {
    rejets.push(`LLM type ${llm.type} ≠ rule type ${e.type_regle}: to be reviewed by a human`);
  }
  return { ok: rejets.length === 0, rejets };
}

export const postesDu = (p: Playbook) => new Set(p.postes.map((x) => x.poste));
export const typesDu = (p: Playbook) => p.types.map((t) => t.id);
