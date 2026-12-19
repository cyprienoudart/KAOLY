import { lireConsignes } from "@/lib/consignes-serveur";
import { JOURNAL_NON_CONNECTE } from "@/lib/journal";

export const dynamic = "force-dynamic";

export async function GET() {
  const r = await lireConsignes();
  if (!r.connecte) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  return Response.json({ consignes: r.consignes });
}
