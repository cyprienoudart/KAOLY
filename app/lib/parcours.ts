export interface Etape {
  chemin: string;
  libelle: string;
  geste: string;
}

export const PARCOURS: readonly Etape[] = [
  { chemin: "/", libelle: "Ce matin", geste: "voir l’argent en jeu et les 3 à signer" },
  { chemin: "/bras-droit", libelle: "Bras droit", geste: "signer les décisions du jour" },
  { chemin: "/rattrapage", libelle: "Rattrapage", geste: "relire brouillon et vérificateur, puis valider ou écarter" },
  { chemin: "/regles", libelle: "Règles", geste: "voir le motif d’écart devenu consigne du moteur" },
  { chemin: "/croissance", libelle: "Croissance", geste: "suivre le compteur vers l’objectif" },
];

export function etapeSuivante(chemin: string): Etape | null {
  const i = PARCOURS.findIndex((e) => e.chemin === chemin);
  if (i < 0) throw new Error(`${chemin} n’est pas une étape du parcours`);
  return PARCOURS[i + 1] ?? null;
}
