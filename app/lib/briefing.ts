// The CEO's spoken morning brief, built from data/out/recette/brief.json (data/recette/brief.py).
// Every figure comes from that file: the deterministic template only formats them, and an LLM
// rewording is kept only if it says exactly the template's figures (verifierMiseEnPhrases).

import { BASE } from "./format.ts";
import type { Brief } from "./types.ts";

const entierFmt = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const entier = (n: number) => entierFmt.format(n);

function jour(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A data title starts a sentence; after "First decision:" it goes on in lower case.
const minuscule = (t: string) => t.charAt(0).toLocaleLowerCase("en-GB") + t.slice(1);

const ORDINAUX = ["First", "Second", "Third", "Fourth", "Fifth"];

/** The deterministic brief: what reaches the CEO, then what the teams carry without her. */
export function gabarit(b: Brief): string {
  const phrases: string[] = [`Brief for ${jour(b.date_reference)}.`];
  const n = b.decisions.length;
  if (n === 0) phrases.push("No decision awaits you today: everything has gone to the teams.");
  else phrases.push(`${n} decision${n > 1 ? "s await" : " awaits"} you; the rest has already gone to the teams.`);
  b.decisions.forEach((d, i) => {
    const rang = ORDINAUX[i] ? `${ORDINAUX[i]} decision` : "Next decision";
    phrases.push(`${rang}: ${minuscule(d.titre)}. At stake: ${entier(d.montant)} € ${BASE[d.montant_base]}.`);
  });
  const actives = b.equipes.filter((e) => e.nb_actions > 0);
  if (actives.length > 0) {
    const parts = actives.map((e) => `${e.equipe}, ${entier(e.nb_actions)} actions`);
    phrases.push(`Teams: ${parts.join("; ")}.`);
  }
  phrases.push("The details are in the daily queue.");
  return phrases.join(" ");
}

const ESPACE = "[\\s\\u00a0\\u202f]+";
const HORS_TAXES = new RegExp(`€${ESPACE}(?:HT|ex${ESPACE}VAT)\\b`, "g");
const TOUTES_TAXES = new RegExp(`€${ESPACE}(?:TTC|inc${ESPACE}VAT)\\b`, "g");

/** What the speech engine reads: digit groups joined ("498,553" read as one number), units spelt out. */
export function versParole(texte: string): string {
  return texte
    .replace(/(\d)[,\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1")
    .replace(/\bk€/g, " thousand euros")
    .replace(HORS_TAXES, "euros excluding VAT")
    .replace(TOUTES_TAXES, "euros including VAT")
    .replace(/€/g, "euros")
    .replace(/\s*%/g, " per cent")
    .replace(/\s*;\s*/g, ", ");
}

// A number as written in English ("498,553", "36.9"), in French ("498 553", "36,9") or in data ("36.9"),
// not inside an identifier ("DV26"). A comma followed by exactly three digits groups thousands.
const NOMBRE = /(?<![\p{L}\d])\d{1,3}(?:[,\u00a0\u202f ]\d{3})+(?:[.,]\d+)?(?![\d])|(?<![\p{L}\d])\d+(?:[.,]\d+)?(?![\d])/gu;

const cle = (n: number) => String(Number(n.toFixed(2)));

function valeur(ecrit: string): number {
  const groupes = /^\d{1,3}(?:[,\u00a0\u202f ]\d{3})+/.exec(ecrit)?.[0] ?? "";
  const reste = ecrit.slice(groupes.length);
  return Number(groupes.replace(/[,\u00a0\u202f ]/g, "") + reste.replace(",", "."));
}

/** Every number written in a text, as canonical keys ("498,553" → "498553", "36,9" → "36.9"). */
export function nombresDuTexte(texte: string): string[] {
  return [...texte.matchAll(NOMBRE)].map((m) => cle(valeur(m[0])));
}

/**
 * Every number brief.json holds: numeric values (as is, and rounded to the unit and to one decimal,
 * the only roundings the brief speaks) and the numbers written inside its texts.
 */
export function nombresDuBrief(b: unknown): Set<string> {
  const out = new Set<string>();
  const visiter = (v: unknown) => {
    if (typeof v === "number") {
      out.add(cle(v));
      out.add(cle(Math.round(v)));
      out.add(cle(Math.round(v * 10) / 10));
    } else if (typeof v === "string") nombresDuTexte(v).forEach((k) => out.add(k));
    else if (Array.isArray(v)) v.forEach(visiter);
    else if (v && typeof v === "object") Object.values(v).forEach(visiter);
  };
  visiter(b);
  return out;
}

/** Numbers of the text that brief.json does not hold (empty: every figure is sourced). */
export function nombresHorsBrief(texte: string, b: Brief): string[] {
  const permis = nombresDuBrief(b);
  return [...new Set(nombresDuTexte(texte))].filter((k) => !permis.has(k));
}

// The unit written right after a number: euros with their VAT base, percent, or nothing (a count, a date).
const UNITE = new RegExp(
  `^[\\s\\u00a0\\u202f]*(?:(€|euros?)(?:${ESPACE}(HT|hors${ESPACE}taxes|ex${ESPACE}VAT|excluding${ESPACE}VAT|TTC|toutes${ESPACE}taxes${ESPACE}comprises|inc${ESPACE}VAT|including${ESPACE}VAT)\\b)?|(%|per${ESPACE}cent\\b|pour${ESPACE}cent\\b))`,
  "iu",
);

function unite(suite: string): string {
  const m = suite.match(UNITE);
  if (!m) return "";
  if (m[3]) return "%";
  if (!m[2]) return "€";
  return /^(HT|hors|ex)/i.test(m[2]) ? `€ ${BASE.HT}` : `€ ${BASE.TTC}`;
}

/** The figures of a text in reading order, each with its unit ("498,553 € ex VAT" → "498553 € ex VAT"). */
export function chiffresOrdonnes(texte: string): string[] {
  return [...texte.matchAll(NOMBRE)].map((m) => {
    const n = cle(valeur(m[0]));
    const u = unite(texte.slice((m.index ?? 0) + m[0].length));
    return u ? `${n} ${u}` : n;
  });
}

// Numbers spelt in words would escape the digit check: the rewording must keep figures in digits.
const NOMBRES_EN_LETTRES =
  /\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|half|double|triple|dozens?)\b/iu;

// Hedges turn an exact figure into an estimate. "more than" and "less than" belong to some data titles:
// a hedge is refused only when the rewording says it more often than the template.
const APPROXIMATIONS = [
  "about", "around", "approximately", "roughly", "nearly", "almost", "close to", "in the region of", "more or less",
  "just over", "just under", "more than", "less than", "at least", "at most", "up to",
  "environ", "près de", "presque", "plus de", "moins de", "~", "≈",
];

function compter(texte: string, expression: string): number {
  const echap = expression.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s\\u00a0\\u202f]+");
  const bornes = /^\p{L}/u.test(expression) ? `(?<![\\p{L}])${echap}(?![\\p{L}])` : echap;
  return (texte.match(new RegExp(bornes, "giu")) ?? []).length;
}

/**
 * Why an LLM rewording of the template is refused, or null if it is kept: it must say the template's
 * figures in the same order with the same units (so each amount stays with its decision and its VAT
 * base), all of them from brief.json, none in words, and add no hedge ("about"…).
 */
export function verifierMiseEnPhrases(texte: string, reference: string, b: Brief): string | null {
  if (texte.trim().length === 0) return "empty text";
  const horsBrief = nombresHorsBrief(texte, b);
  if (horsBrief.length > 0) return `figure${horsBrief.length > 1 ? "s" : ""} missing from brief.json: ${horsBrief.join(", ")}`;
  const attendus = chiffresOrdonnes(reference);
  const dits = chiffresOrdonnes(texte);
  const i = attendus.findIndex((c, k) => dits[k] !== c);
  if (i >= 0 || dits.length !== attendus.length) {
    const k = i >= 0 ? i : attendus.length;
    return `figures differ from the template from #${k + 1}: expected "${attendus[k] ?? "nothing"}", read "${dits[k] ?? "nothing"}"`;
  }
  const lettres = texte.match(NOMBRES_EN_LETTRES);
  if (lettres) return `number spelt in words ("${lettres[0]}")`;
  const approx = APPROXIMATIONS.find((a) => compter(texte, a) > compter(reference, a));
  if (approx) return `hedge added ("${approx}")`;
  return null;
}

export const CONSIGNE_MISE_EN_PHRASES =
  "You prepare the spoken morning brief for the CEO of a commercial refrigeration company (Paris and Lyon). " +
  "You are given a factual text. Rewrite it as natural sentences to be read aloud, in British English, addressing her directly, briefly. " +
  "Absolute rules: you compute nothing; you repeat every number of the text as is, in digits and with its unit, " +
  "in the same order, without rounding, changing, converting or spelling it in words, without \"about\" or \"nearly\"; " +
  "you keep \"ex VAT\" or \"inc VAT\" after each amount; you add no number; you drop none. " +
  "Proper names and quoted data titles may stay as they are. If you cannot follow these rules, return the text unchanged.";

export type OrigineBriefing =
  | { origine: "llm"; fournisseur: string; modele: string }
  | { origine: "gabarit"; motif: string };

export interface ReponseBriefing {
  date_reference: string;
  texte: string;
  parole: string;
  source: OrigineBriefing;
}

/** An LLM attempt: its text and who wrote it, or why there is none. */
export type EssaiLlm = { texte: string; fournisseur: string; modele: string } | { erreur: string };

/** The text read: the LLM rewording if it passes the figure check, otherwise the template, saying why. */
export function choisirTexte(b: Brief, essai: EssaiLlm): ReponseBriefing {
  const reference = gabarit(b);
  const repli = (motif: string): ReponseBriefing => ({
    date_reference: b.date_reference,
    texte: reference,
    parole: versParole(reference),
    source: { origine: "gabarit", motif },
  });
  if ("erreur" in essai) return repli(`rewording unavailable (${essai.erreur.replace(/\.\s*$/, "")})`);
  const refus = verifierMiseEnPhrases(essai.texte, reference, b);
  if (refus) return repli(`rewording rejected, ${refus}`);
  const texte = essai.texte.trim();
  return {
    date_reference: b.date_reference,
    texte,
    parole: versParole(texte),
    source: { origine: "llm", fournisseur: essai.fournisseur, modele: essai.modele },
  };
}
