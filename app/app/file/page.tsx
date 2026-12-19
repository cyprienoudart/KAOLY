import { Absent } from "@/components/Absent";
import { FileDuJour } from "@/components/FileDuJour";
import { lireActions, lireFuites } from "@/lib/data";
import { lireParametres, paginer, type PageFile } from "@/lib/file";
import type { Action, Fuites } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PageFileDuJour({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { onglet, site, page } = lireParametres(await searchParams);
  let donnees: PageFile;
  let fuites: Fuites;
  try {
    let actions: Action[];
    [actions, fuites] = await Promise.all([lireActions(), lireFuites()]);
    donnees = paginer(actions, onglet, site, page);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const paiementApres180j = fuites.constats.find((c) => c.id === "paiement_apres_180j") ?? null;
  return (
    <div>
      <h1 className="font-titre mb-3 text-2xl font-extrabold uppercase">File du jour</h1>
      <FileDuJour donnees={donnees} paiementApres180j={paiementApres180j} />
    </div>
  );
}
