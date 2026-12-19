import { aRecuperer } from "./file.ts";
import type { Action, Nature } from "./types";

type ActionTitre = Pick<Action, "nature" | "montant" | "montant_base" | "euros_attendus">;

export interface Ligne {
  actions: number;
  euros: number;
  base: "HT" | "TTC";
}

export interface Titre {
  du: Ligne;
  ventes: Ligne;
  garanties: Ligne;
  contentieux: Ligne;
}

export const NATURES_DU: readonly Nature[] = ["a_facturer", "a_encaisser"];
export const NATURES_VENTES: readonly Nature[] = ["a_vendre", "a_renouveler"];

function ligne(actions: ActionTitre[], natures: readonly Nature[], base: "HT" | "TTC", valeur: (a: ActionTitre) => number): Ligne {
  const retenues = actions.filter((a) => natures.includes(a.nature));
  return { actions: retenues.length, euros: retenues.reduce((s, a) => s + valeur(a), 0), base };
}

function montantDansSaBase(base: "HT" | "TTC") {
  return (a: ActionTitre) => {
    if (a.montant_base !== base) throw new Error(`Montant ${a.montant_base} dans une ligne ${base} (${a.nature})`);
    return a.montant;
  };
}

export function construireTitre(actions: ActionTitre[]): Titre {
  return {
    du: ligne(actions, NATURES_DU, "TTC", (a) => a.euros_attendus),
    ventes: ligne(actions, NATURES_VENTES, "TTC", (a) => a.euros_attendus),
    garanties: ligne(actions, ["a_reclamer"], "HT", montantDansSaBase("HT")),
    contentieux: ligne(actions, ["a_decider"], "TTC", montantDansSaBase("TTC")),
  };
}

/** What the states bar counts: everything recoverable (a decision, a sale or a data fix is not money owed). */
export function montantsRecuperables(actions: Pick<Action, "id" | "type" | "nature" | "montant" | "montant_base">[]) {
  return aRecuperer(actions).filter((a) => a.nature !== "a_decider" && a.nature !== "a_vendre").map(({ id, montant, montant_base }) => ({ id, montant, montant_base }));
}
