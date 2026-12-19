import type { EntreeStockee } from "./journal-chain";
import type { Consigne, EvenementMoteur, SortieLlm } from "./types";

export const CONSIGNES_MAX = 20;

export type EvenementType = Pick<EvenementMoteur, "id" | "type_regle"> & { llm: Pick<SortieLlm, "type"> | null };

export const typeEvenement = (e: EvenementType): string | null => e.llm?.type ?? e.type_regle;

export function consignesApprises(entrees: EntreeStockee[], evenements: EvenementType[]): Consigne[] {
  const types = new Map(evenements.map((e) => [e.id, typeEvenement(e)]));
  return entrees
    .filter((e) => e.decision === "ecarter" && e.motif?.trim() && types.has(e.action_id))
    .map((e) => ({
      seq: e.seq,
      horodatage: e.horodatage,
      acteur: e.acteur,
      evenement_id: e.action_id,
      type: types.get(e.action_id) ?? null,
      texte: e.motif!.trim(),
    }))
    .slice(-CONSIGNES_MAX);
}

export function promptAvecConsignes(prompt: string, consignes: Consigne[]): string {
  if (consignes.length === 0) return prompt;
  const lignes = consignes.map((c) => `- ${c.type ? `[${c.type}] ` : ""}${c.texte} (écarté sur ${c.evenement_id} le ${c.horodatage.slice(0, 10)})`);
  return [
    prompt,
    "",
    "Consignes apprises de la direction (refus motivés sur des cartes précédentes) : elles priment sur tes habitudes. Applique chacune aux messages du même type ou de même nature, et dis dans action_preparee laquelle tu as suivie.",
    ...lignes,
  ].join("\n");
}
