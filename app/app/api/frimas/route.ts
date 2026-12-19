import { DonneesAbsentes, lireActions, lireMeta, lireRappels } from "@/lib/data";
import { oublisDuJour, versOubli, type Oubli } from "@/lib/frimas";

export const dynamic = "force-dynamic";

export type ReponseOublis = { jour: string; oublis: Oubli[] };

// The "you forgot" reminders Frimas tells on arrival: fired in the week up to the reference day, still in the queue.
export async function GET() {
  try {
    const [meta, rappels, actions] = await Promise.all([lireMeta(), lireRappels(), lireActions()]);
    const oublis = oublisDuJour(rappels.rappels, actions, meta.date_reference).map(versOubli);
    return Response.json({ jour: meta.date_reference, oublis } satisfies ReponseOublis);
  } catch (e) {
    if (e instanceof DonneesAbsentes) return Response.json({ erreur: e.message }, { status: 503 });
    throw e;
  }
}
