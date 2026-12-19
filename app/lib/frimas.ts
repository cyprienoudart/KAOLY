/** Frimas, the right-hand creature: what it says, cut into dialogue pages. No React, so it is testable. */

export type Humeur = "neutre" | "joie" | "inquiet" | "surpris";
export type Choix = { libelle: string; href?: string };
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
  if (".!?…".includes(caractere)) return 220;
  if (",;:".includes(caractere)) return 120;
  return 24;
}
