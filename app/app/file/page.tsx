import { Absent } from "@/components/Absent";
import { FileDuJour } from "@/components/FileDuJour";
import { lireActions, lireEquipes, lireFuites } from "@/lib/data";
import { equipesDe, lireParametres, vueFile, type Equipes, type VueFile } from "@/lib/file";
import type { Action, Equipe, Fuites } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PageFileDuJour({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  let donnees: VueFile;
  let fuites: Fuites;
  let equipes: Equipes;
  try {
    let actions: Action[];
    let table: Equipe[];
    [actions, fuites, table] = await Promise.all([lireActions(), lireFuites(), lireEquipes()]);
    equipes = equipesDe(table);
    // The list pages on screen (20, then « Voir plus »): an old ?page= link still opens the queue.
    const { onglet, site, equipe, poste } = lireParametres(sp, equipes);
    donnees = vueFile(actions, { onglet, site, equipe, poste });
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const paiementApres180j = fuites.constats.find((c) => c.id === "paiement_apres_180j") ?? null;
  const titre = donnees.poste ? `File de ${donnees.poste}` : donnees.equipe ? `File de l’équipe ${donnees.equipe}` : "File du jour";
  return (
    <div>
      <h1 className="font-titre mb-4 text-2xl font-extrabold uppercase sm:text-3xl">{titre}</h1>
      <FileDuJour donnees={donnees} equipes={equipes} paiementApres180j={paiementApres180j} />
    </div>
  );
}
