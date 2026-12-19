/** Frimas, the right-hand creature: what it says, cut into dialogue pages. No React, so it is testable. */

import { euros } from "./format.ts";
import { actionsOuvertes } from "./rappels.ts";
import type { Rappel } from "./types.ts";

export type Humeur = "neutre" | "joie" | "inquiet" | "surpris";
/** A choice: a link, the next page (`suite`), or "later" (neither). */
export type Choix = { libelle: string; href?: string; suite?: boolean };
export type Page = { texte: string; humeur: Humeur; choix?: Choix[] };

/** Longest page, in characters: three lines of the dialogue box on a phone. */
export const PAGE_MAX = 150;

/** Cuts a text into pages at sentence ends; a sentence longer than a page is cut at a word. */
export function decouper(texte: string, max = PAGE_MAX): string[] {
  const phrases = texte.trim().split(/(?<=[.!?…:])\s+/).filter(Boolean);
  const morceaux: string[] = [];
  for (const phrase of phrases) {
    let reste = phrase;
    while (reste.length > max) {
      const coupe = reste.lastIndexOf(" ", max);
      const i = coupe > 0 ? coupe : max;
      morceaux.push(reste.slice(0, i).trim());
      reste = reste.slice(i).trim();
    }
    if (reste) morceaux.push(reste);
  }
  const pages: string[] = [];
  for (const m of morceaux) {
    const dernier = pages.length - 1;
    if (dernier >= 0 && pages[dernier].length + 1 + m.length <= max) pages[dernier] += ` ${m}`;
    else pages.push(m);
  }
  return pages;
}

/** The morning brief as a scene: a greeting, the brief itself, then where to go next. */
export function sceneBriefing(texte: string): Page[] {
  const corps = decouper(texte).map((t): Page => ({ texte: t, humeur: "neutre" }));
  return [
    { texte: "Bonjour ! J'ai préparé le point du matin.", humeur: "joie" },
    ...corps,
    {
      texte: "Tout est rédigé. Vous relisez, vous validez : rien ne part sans vous.",
      humeur: "joie",
      choix: [{ libelle: "Ouvrir le bras droit", href: "/bras-droit" }, { libelle: "Plus tard" }],
    },
  ];
}

export function sceneErreur(message: string): Page[] {
  return [{ texte: `Je n'arrive pas à préparer le point du matin : ${message}`, humeur: "inquiet" }];
}

/** What Frimas says when it is tapped with nothing to tell. */
export const REPLIQUES: Page[] = [
  { texte: "Oui ? Rien de neuf pour l'instant, je surveille.", humeur: "joie" },
  { texte: "Hé, ça chatouille ! Je retourne à mes relances.", humeur: "surpris" },
  { texte: "Toujours là. Je vous préviens dès qu'une signature attend.", humeur: "neutre" },
];

/** Typewriter pace: a pause after punctuation so the sentence breathes like speech. */
export function delaiApres(caractere: string): number {
  if (".!?…".includes(caractere)) return 70;
  if (",;:".includes(caractere)) return 36;
  return 7;
}

/** How far back Frimas looks for reminders that fired and are still open: the week up to the reference day. */
export const FENETRE_OUBLIS_JOURS = 7;

const jourAvant = (iso: string, jours: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - jours * 86_400_000).toISOString().slice(0, 10);

/**
 * The "you forgot" reminders of the day: fired in the week up to `jour` (included) and whose action is still in
 * today's queue, so each has a page to open. Newest first, then the largest amount.
 */
export function oublisDuJour(rappels: Rappel[], actions: { id: string }[], jour: string): Rappel[] {
  const depuis = jourAvant(jour, FENETRE_OUBLIS_JOURS);
  const recents = rappels.filter((r) => r.date > depuis && r.date <= jour);
  const ouvertes = new Set(actionsOuvertes(recents, actions));
  return recents.filter((r) => ouvertes.has(r.action)).sort((x, y) => y.date.localeCompare(x.date) || y.montant - x.montant);
}

/** What the browser needs of a reminder to tell it. */
export type Oubli = Pick<Rappel, "id" | "date" | "action" | "texte" | "montant" | "montant_base"> & { client: string };

export const versOubli = (r: Rappel): Oubli => ({
  id: r.id,
  date: r.date,
  action: r.action,
  texte: r.texte,
  montant: r.montant,
  montant_base: r.montant_base,
  client: r.client.nom,
});

/** An amount with its base, never added to another base: "58 437,77 € TTC". */
export const montantBase = (montant: number, base: "HT" | "TTC") => `${euros(montant)} ${base}`;

const COMPTE = ["Zéro", "Un", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept", "Huit", "Neuf", "Dix"];
const enLettres = (n: number) => COMPTE[n] ?? String(n);

/**
 * The worried scene: one page per reminder (the reminder's own sentence from rappels.json), each with a way to its
 * action. Amounts stay per reminder, with their base: HT and TTC are never added up.
 */
export function sceneOublis(oublis: Oubli[]): Page[] {
  if (oublis.length === 0) return [];
  const n = oublis.length;
  const intro: Page = {
    texte: `Psst… ${enLettres(n).toLowerCase()} ${n > 1 ? "oublis remontent" : "oubli remonte"} de la semaine, encore dans la file.`,
    humeur: "inquiet",
  };
  return [
    intro,
    ...oublis.map(
      (o, i): Page => ({
        texte: o.texte,
        humeur: "inquiet",
        choix: [
          { libelle: `Ouvrir ${o.client} · ${montantBase(o.montant, o.montant_base)}`, href: `/action/${encodeURIComponent(o.action)}` },
          { libelle: i < n - 1 ? "Suivant" : "Plus tard", suite: i < n - 1 },
        ],
      }),
    ),
  ];
}

/** What the server says of a decided item, to cheer the decision. */
export type Decide = { client: string | null; montant: number | null; base: "HT" | "TTC" };

/** The short joyful scene after a Valider. Without a proven amount it says so rather than inventing one. */
export function sceneValide(d: Decide): Page[] {
  const pour = d.client ? ` pour ${d.client}` : "";
  const texte =
    d.montant === null
      ? `Et voilà, validé${pour}, inscrit au journal (aucun montant prouvé).`
      : `Et voilà, ${montantBase(d.montant, d.base)}${pour}, inscrit au journal.`;
  return [{ texte, humeur: "joie" }];
}

/** After a Valider whose item the data does not describe: the decision is in the journal, the amount is not told. */
export function sceneValideSansDetail(message: string): Page[] {
  return [{ texte: `Validé, inscrit au journal. Je ne retrouve pas le détail : ${message}`, humeur: "surpris" }];
}

/** An open item of the day's queue, as the page suggestions need it. */
export type Piste = { id: string; client: string; montant: number; base: "HT" | "TTC" };

/** The largest open items of the queue, largest first, leaving out those already decided in the journal. */
export function plusGros(actions: Piste[], decides: Set<string>, n = 3): Piste[] {
  return actions.filter((a) => !decides.has(a.id)).sort((x, y) => y.montant - x.montant || x.id.localeCompare(y.id)).slice(0, n);
}

const ouvrir = (p: Piste): Choix => ({ libelle: `${p.client} · ${montantBase(p.montant, p.base)}`, href: `/action/${encodeURIComponent(p.id)}` });

/**
 * What Frimas offers on each page: a short line whose choices are the page's own useful actions, built from the
 * day's open items. A page that is not in the table gets nothing.
 */
export const PROPOSITIONS: Record<string, (pistes: Piste[]) => Page | null> = {
  "/": (pistes) =>
    pistes.length === 0
      ? null
      : { texte: "Par où commencer ? Le plus gros dossier du jour, ou toute la file.", humeur: "neutre", choix: [ouvrir(pistes[0]), { libelle: "Ouvrir la file du jour", href: "/file" }] },
  "/file": (pistes) =>
    pistes.length === 0
      ? null
      : { texte: `Les ${enLettres(pistes.length).toLowerCase()} plus gros de la file, à relire puis valider :`, humeur: "neutre", choix: pistes.map(ouvrir) },
  "/bras-droit": (pistes) =>
    pistes.length === 0 ? null : { texte: "Je commencerais par celui-ci, c'est le plus gros :", humeur: "neutre", choix: [ouvrir(pistes[0])] },
  "/terrain": () => ({ texte: "Dictez le bon au micro : je remplis la fiche, vous relisez avant d'envoyer.", humeur: "joie", choix: [{ libelle: "Dicter un bon", href: "/terrain" }] }),
};

/** The suggestion scene for a path, or none. */
export function propositionPour(chemin: string, pistes: Piste[]): Page[] {
  const page = PROPOSITIONS[chemin]?.(pistes);
  return page ? [{ ...page, choix: [...(page.choix ?? []), { libelle: "Plus tard" }] }] : [];
}
