import { DonneesAbsentes, lireActions, lireMeta, lireRappels } from "@/lib/data";
import { oublisDuJour, plusGros, versOubli, type Oubli, type Piste } from "@/lib/frimas";

export const dynamic = "force-dynamic";

export type ReponseOublis = { jour: string; oublis: Oubli[]; pistes: Piste[] };

/** Enough of the largest items for the browser to still find three once some are decided. */
const PISTES_MAX = 40;

// What Frimas tells on arrival (forgotten items: fired in the week up to the reference day, still in the queue)
// and the largest open items it suggests page by page.
export async function GET() {
  try {
    const [meta, rappels, actions] = await Promise.all([lireMeta(), lireRappels(), lireActions()]);
    const oublis = oublisDuJour(rappels.rappels, actions, meta.date_reference).map(versOubli);
    const toutes = actions.map((a): Piste => ({ id: a.id, client: a.client.nom, montant: a.montant, base: a.montant_base }));
    const pistes = plusGros(toutes, new Set(), PISTES_MAX);
    return Response.json({ jour: meta.date_reference, oublis, pistes } satisfies ReponseOublis);
  } catch (e) {
    if (e instanceof DonneesAbsentes) return Response.json({ erreur: e.message }, { status: 503 });
    throw e;
  }
}
