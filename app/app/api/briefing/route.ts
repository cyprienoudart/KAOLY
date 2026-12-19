import { briefingDuJour } from "@/lib/briefing-serveur";
import { DonneesAbsentes } from "@/lib/data";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  try {
    return Response.json(await briefingDuJour());
  } catch (e) {
    if (e instanceof DonneesAbsentes) return Response.json({ erreur: e.message }, { status: 503 });
    throw e;
  }
}
