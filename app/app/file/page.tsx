import { Absent } from "@/components/Absent";
import { FileDuJour } from "@/components/FileDuJour";
import { lireActions } from "@/lib/data";
import { lireParametres, paginer, type PageFile } from "@/lib/file";

export const dynamic = "force-dynamic";

export default async function PageFileDuJour({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { onglet, site, page } = lireParametres(await searchParams);
  let donnees: PageFile;
  try {
    donnees = paginer(await lireActions(), onglet, site, page);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  return (
    <div>
      <h1 className="font-titre mb-3 text-2xl font-extrabold uppercase">File du jour</h1>
      <FileDuJour donnees={donnees} />
    </div>
  );
}
