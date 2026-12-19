import { Absent } from "@/components/Absent";
import { FileDuJour } from "@/components/FileDuJour";
import { lireActions, lireEquipes, lireFuites } from "@/lib/data";
import { equipesDe, lireParametres, paginer, type Equipes, type PageFile } from "@/lib/file";
import type { Action, Equipe, Fuites } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PageFileDuJour({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  let donnees: PageFile;
  let fuites: Fuites;
  let equipes: Equipes;
  try {
    let actions: Action[];
    let table: Equipe[];
    [actions, fuites, table] = await Promise.all([lireActions(), lireFuites(), lireEquipes()]);
    equipes = equipesDe(table);
    const { page, ...filtre } = lireParametres(sp, equipes);
    donnees = paginer(actions, filtre, page);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const paiementApres180j = fuites.constats.find((c) => c.id === "paiement_apres_180j") ?? null;
  const titre = donnees.poste ? `File de ${donnees.poste}` : donnees.equipe ? `File de l’équipe ${donnees.equipe}` : "File du jour";
  return (
    <div>
      <h1 className="font-titre mb-3 text-2xl font-extrabold uppercase">{titre}</h1>
      <FileDuJour donnees={donnees} equipes={equipes} paiementApres180j={paiementApres180j} />
    </div>
  );
}
