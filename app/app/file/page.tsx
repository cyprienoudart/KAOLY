import { Absent } from "@/components/Absent";
import { FileDuJour } from "@/components/FileDuJour";
import { lireActions, lireMeta } from "@/lib/data";
import { alleger, type Action, type Meta } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PageFile() {
  let donnees: [Action[], Meta];
  try {
    donnees = await Promise.all([lireActions(), lireMeta()]);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const [actions, meta] = donnees;
  return (
    <div>
      <h1 className="font-titre mb-3 text-2xl font-extrabold uppercase">File du jour</h1>
      <FileDuJour actions={actions.map(alleger)} dateReference={meta.date_reference} />
    </div>
  );
}
