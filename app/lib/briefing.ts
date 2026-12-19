// The CEO's spoken morning brief, built from data/out/recette/brief.json (data/recette/brief.py).
// Every figure comes from that file: the deterministic template only formats them, and an LLM
// rewording is kept only if it says exactly the template's figures (verifierMiseEnPhrases).

export interface ActionBrief {
  id: string;
  titre: string;
  montant: number;
  montant_base: "HT" | "TTC";
  raison: string;
  poste: string;
  source: { fichier: string; ligne: number };
}

export interface DecisionBrief {
  id: string;
  regle: string;
  titre: string;
  question: string;
  nb_actions: number;
  montant: number;
  montant_base: "HT" | "TTC";
  enjeu_ht: number;
  actions: ActionBrief[];
}

export interface EquipeBrief {
  equipe: string;
  nb_actions: number;
  montant_ht: number;
  montant_ttc: number;
  euros_attendus: number;
  postes: { poste: string; site: string; nb_actions: number; montant: number; montant_base: "HT" | "TTC" | null; euros_attendus: number }[];
}

export interface Brief {
  date_reference: string;
  commande: string;
  seuil_devis: { valeur: number; base: "HT" | "TTC"; fichier: string; ligne: number; justification: string };
  max_decisions: number;
  decisions: DecisionBrief[];
  equipes: EquipeBrief[];
  fuites: { avertissement: string; constats: { id: string; titre: string; chiffre: number; unite: string }[] };
}

const entierFmt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const entier = (n: number) => entierFmt.format(n);

function jour(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A data title starts a sentence; after « Première décision : » it goes on in lower case.
const minuscule = (t: string) => t.charAt(0).toLocaleLowerCase("fr-FR") + t.slice(1);

const ORDINAUX = ["Première", "Deuxième", "Troisième", "Quatrième", "Cinquième"];

/** The deterministic brief: what reaches the CEO, then what the teams carry without her. */
export function gabarit(b: Brief): string {
  const phrases: string[] = [`Briefing du ${jour(b.date_reference)}.`];
  const n = b.decisions.length;
  if (n === 0) phrases.push("Aucune décision ne vous attend aujourd'hui : tout est parti aux équipes.");
  else phrases.push(`${n} décision${n > 1 ? "s vous attendent" : " vous attend"} ; le reste est déjà parti aux équipes.`);
  b.decisions.forEach((d, i) => {
    const rang = ORDINAUX[i] ? `${ORDINAUX[i]} décision` : "Décision suivante";
    phrases.push(`${rang} : ${minuscule(d.titre)}. En jeu : ${entier(d.montant)} € ${d.montant_base}.`);
  });
  const actives = b.equipes.filter((e) => e.nb_actions > 0);
  if (actives.length > 0) {
    const parts = actives.map((e) => `${e.equipe}, ${entier(e.nb_actions)} actions et ${entier(e.euros_attendus)} € TTC attendus`);
    phrases.push(`Côté équipes : ${parts.join(" ; ")}.`);
  }
  phrases.push("Le détail est dans la file du jour.");
  return phrases.join(" ");
}

/** What the speech engine reads: digit groups joined (« 498 553 » read as one number), units spelt out. */
export function versParole(texte: string): string {
  return texte
    .replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1")
    .replace(/\bk€/g, " mille euros")
    .replace(/€\s*HT\b/g, "euros hors taxes")
    .replace(/€\s*TTC\b/g, "euros toutes taxes comprises")
    .replace(/€/g, "euros")
    .replace(/\s*%/g, " pour cent")
    .replace(/\s*;\s*/g, ", ");
}

// A number as written in French (« 498 553 », « 36,9 ») or in data (« 36.9 »), not inside an identifier (« DV26 »).
const NOMBRE = /(?<![\p{L}\d])\d{1,3}(?:[\u00a0\u202f ]\d{3})+(?:,\d+)?(?![\d])|(?<![\p{L}\d])\d+(?:[.,]\d+)?(?![\d])/gu;

const cle = (n: number) => String(Number(n.toFixed(2)));

/** Every number written in a text, as canonical keys (« 498 553 » → "498553", « 36,9 » → "36.9"). */
export function nombresDuTexte(texte: string): string[] {
  return [...texte.matchAll(NOMBRE)].map((m) => cle(Number(m[0].replace(/[\u00a0\u202f ]/g, "").replace(",", "."))));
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

// The unit written right after a number: euros with their base, percent, or nothing (a count, a date).
const UNITE = /^[\s\u00a0\u202f]*(?:(€|euros?)(?:[\s\u00a0\u202f]+(HT|hors[\s\u00a0\u202f]+taxes|TTC|toutes[\s\u00a0\u202f]+taxes[\s\u00a0\u202f]+comprises)\b)?|(%|pour[\s\u00a0\u202f]+cent\b))/iu;

function unite(suite: string): string {
  const m = suite.match(UNITE);
  if (!m) return "";
  if (m[3]) return "%";
  if (!m[2]) return "€";
  return /^(HT|hors)/i.test(m[2]) ? "€ HT" : "€ TTC";
}

/** The figures of a text in reading order, each with its unit (« 498 553 € HT » → "498553 € HT"). */
export function chiffresOrdonnes(texte: string): string[] {
  return [...texte.matchAll(NOMBRE)].map((m) => {
    const n = cle(Number(m[0].replace(/[\u00a0\u202f ]/g, "").replace(",", ".")));
    const u = unite(texte.slice((m.index ?? 0) + m[0].length));
    return u ? `${n} ${u}` : n;
  });
}

// Numbers spelt in words would escape the digit check: the rewording must keep figures in digits.
const NOMBRES_EN_LETTRES =
  /\b(z[ée]ro|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|cents?|mille|millions?|milliards?|demie?|moiti[ée]|double|triple|dizaines?|centaines?|milliers?)\b/iu;

// Hedges turn an exact figure into an estimate. « plus de » and « moins de » belong to some data titles
// (« plus de 180 jours ») : a hedge is refused only when the rewording says it more often than the template.
const APPROXIMATIONS = [
  "environ", "près de", "pres de", "presque", "quasi", "quasiment", "à peu près", "a peu pres", "approximativement",
  "autour de", "aux alentours de", "de l'ordre de", "grosso modo", "un peu plus de", "un peu moins de", "plus de",
  "moins de", "au moins", "au plus", "jusqu'à", "plus ou moins", "~", "≈",
];

function compter(texte: string, expression: string): number {
  const echap = expression.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s\\u00a0\\u202f]+");
  const bornes = /^\p{L}/u.test(expression) ? `(?<![\\p{L}])${echap}(?![\\p{L}])` : echap;
  return (texte.match(new RegExp(bornes, "giu")) ?? []).length;
}

/**
 * Why an LLM rewording of the template is refused, or null if it is kept: it must say the template's
 * figures in the same order with the same units (so each amount stays with its decision and its HT/TTC
 * base), all of them from brief.json, none in words, and add no hedge (« environ »…).
 */
export function verifierMiseEnPhrases(texte: string, reference: string, b: Brief): string | null {
  if (texte.trim().length === 0) return "texte vide";
  const horsBrief = nombresHorsBrief(texte, b);
  if (horsBrief.length > 0) return `chiffre${horsBrief.length > 1 ? "s" : ""} absent${horsBrief.length > 1 ? "s" : ""} de brief.json : ${horsBrief.join(", ")}`;
  const attendus = chiffresOrdonnes(reference);
  const dits = chiffresOrdonnes(texte);
  const i = attendus.findIndex((c, k) => dits[k] !== c);
  if (i >= 0 || dits.length !== attendus.length) {
    const k = i >= 0 ? i : attendus.length;
    return `chiffres différents du gabarit à partir du n° ${k + 1} : attendu « ${attendus[k] ?? "rien"} », lu « ${dits[k] ?? "rien"} »`;
  }
  const lettres = texte.match(NOMBRES_EN_LETTRES);
  if (lettres) return `nombre écrit en lettres (« ${lettres[0]} »)`;
  const approx = APPROXIMATIONS.find((a) => compter(texte, a) > compter(reference, a));
  if (approx) return `approximation ajoutée (« ${approx} »)`;
  return null;
}

export const CONSIGNE_MISE_EN_PHRASES =
  "Tu prépares le briefing oral du matin de la présidente d'une entreprise de froid commercial (Paris et Lyon). " +
  "On te donne un texte factuel. Réécris-le en phrases naturelles à dire à voix haute, en français, en vouvoyant, en restant bref. " +
  "Règles absolues : tu ne calcules rien ; tu reprends chaque nombre du texte tel quel, en chiffres et avec son unité, " +
  "dans le même ordre, sans l'arrondir, le modifier, le convertir ni l'écrire en lettres, sans « environ » ni « près de » ; " +
  "tu gardes « HT » ou « TTC » après chaque montant ; tu n'ajoutes aucun nombre ; tu n'en retires aucun. " +
  "Si tu ne peux pas respecter ces règles, renvoie le texte inchangé.";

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
  if ("erreur" in essai) return repli(`mise en phrases indisponible (${essai.erreur.replace(/\.\s*$/, "")})`);
  const refus = verifierMiseEnPhrases(essai.texte, reference, b);
  if (refus) return repli(`mise en phrases rejetée, ${refus}`);
  const texte = essai.texte.trim();
  return {
    date_reference: b.date_reference,
    texte,
    parole: versParole(texte),
    source: { origine: "llm", fournisseur: essai.fournisseur, modele: essai.modele },
  };
}
