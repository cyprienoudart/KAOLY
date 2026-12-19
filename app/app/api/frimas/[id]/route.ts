import { evenementsOuRien } from "@/lib/consignes-serveur";
import { indexActions, lireCroissance, lireRattrapage } from "@/lib/data";
import type { Decide } from "@/lib/frimas";

export const dynamic = "force-dynamic";

// Who and how much a decided item is worth, read from the data (queue actions, then engine events, excl. VAT).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const action = (await indexActions()).get(id);
  if (action) return Response.json({ client: action.client.nom, montant: action.montant, base: action.montant_base } satisfies Decide);
  const [rattrapage, croissance] = await Promise.all([evenementsOuRien(lireRattrapage), evenementsOuRien(lireCroissance)]);
  const ev = [...rattrapage, ...croissance].find((e) => e.id === id);
  if (!ev) return Response.json({ erreur: `Élément inconnu : ${id}` }, { status: 404 });
  return Response.json({ client: ev.client_nom, montant: ev.euros_en_jeu, base: "HT" } satisfies Decide);
}
