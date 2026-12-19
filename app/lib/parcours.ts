export interface Etape {
  chemin: string;
  libelle: string;
  geste: string;
}

export const PARCOURS: readonly Etape[] = [
  { chemin: "/", libelle: "This morning", geste: "see the money at stake and the 3 to sign" },
  { chemin: "/bras-droit", libelle: "Right hand", geste: "sign today’s decisions" },
  { chemin: "/rattrapage", libelle: "Catch-up", geste: "read the draft and the checker, then approve or dismiss" },
  { chemin: "/regles", libelle: "Rules", geste: "see a dismissal reason become an engine instruction" },
  { chemin: "/croissance", libelle: "Growth", geste: "track the counter towards the target" },
];

export function etapeSuivante(chemin: string): Etape | null {
  const i = PARCOURS.findIndex((e) => e.chemin === chemin);
  if (i < 0) throw new Error(`${chemin} is not a step of the demo path`);
  return PARCOURS[i + 1] ?? null;
}
