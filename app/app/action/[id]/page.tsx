import { Absent } from "@/components/Absent";
import { DetailAction, DetailDictee } from "@/components/DetailAction";
import { lireAction } from "@/lib/data";
import type { Action } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PageAction({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cle = decodeURIComponent(id);
  let action: Action | undefined;
  try {
    action = await lireAction(cle);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  // Dictated bons live in the journal, not in actions.json.
  return action ? <DetailAction action={action} /> : <DetailDictee id={cle} />;
}
