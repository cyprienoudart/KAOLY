import { z } from "zod";
import { choisirTexte, CONSIGNE_MISE_EN_PHRASES, gabarit, type EssaiLlm, type ReponseBriefing } from "./briefing";
import { lireBrief } from "./data";
import { ErreurLlm, genererJson } from "./llm";

const sortieSchema = z.object({ texte: z.string().describe("Le briefing réécrit, à dire à voix haute") });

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

/** The morning brief, reworded once per brief.json and server instance; a provider error is not kept, so the next call tries again. */
export async function briefingDuJour(): Promise<ReponseBriefing> {
  const brief = await lireBrief();
  const reference = gabarit(brief);
  const connu = deja.get(reference);
  if (connu) return connu;
  const essai = await essayer(reference);
  const reponse = choisirTexte(brief, essai);
  if (!("erreur" in essai)) deja.set(reference, reponse);
  return reponse;
}
