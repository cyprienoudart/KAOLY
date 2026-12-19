import { z } from "zod";
import { choisirTexte, CONSIGNE_MISE_EN_PHRASES, gabarit, type EssaiLlm, type ReponseBriefing } from "@/lib/briefing";
import { DonneesAbsentes, lireBrief } from "@/lib/data";
import { ErreurLlm, genererJson } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const sortieSchema = z.object({ texte: z.string().describe("Le briefing réécrit, à dire à voix haute") });

// One rewording per template text and server instance: the same brief.json never costs a second call.
// Provider errors (missing key, quota) are not kept, so the next request tries again.
const deja = new Map<string, ReponseBriefing>();

async function essayer(reference: string): Promise<EssaiLlm> {
  try {
    const { sortie, source } = await genererJson(CONSIGNE_MISE_EN_PHRASES, reference, sortieSchema);
    return { texte: sortie.texte, fournisseur: source.fournisseur, modele: source.modele };
  } catch (e) {
    if (e instanceof ErreurLlm) return { erreur: e.message };
    throw e;
  }
}

export async function GET() {
  let brief;
  try {
    brief = await lireBrief();
  } catch (e) {
    if (e instanceof DonneesAbsentes) return Response.json({ erreur: e.message }, { status: 503 });
    throw e;
  }
  const reference = gabarit(brief);
  const connu = deja.get(reference);
  if (connu) return Response.json(connu);
  const essai = await essayer(reference);
  const reponse = choisirTexte(brief, essai);
  if (!("erreur" in essai)) deja.set(reference, reponse);
  return Response.json(reponse);
}
