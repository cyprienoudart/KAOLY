import type { Decision } from "./journal-chain";

/**
 * Human labels for the engine's event-type codes (playbook `types[].id`, data/out/moteur/playbook.json).
 * One table, read by every page that shows a type: no per-code wording in the JSX.
 */
export const LIBELLE_EVENEMENT: Record<string, string> = {
  garantie_fournisseur: "Garantie fabricant",
  litige_facture: "Facture contestée",
  paiement: "Paiement",
  demande_devis: "Demande de devis",
  contrat: "Contrat de maintenance",
  relance_intervention: "Relance d’intervention",
  panne: "Panne",
  dispatch: "Envoi d’un technicien",
  piece_stock: "Pièce détachée",
  appel_manque: "Appel manqué",
  interne_info: "Information interne",
  proposition_contrat: "Proposition de contrat",
  autre: "Autre",
};

/** Label of an event-type code; an unknown code is shown readable (underscores to spaces, capitalised), never dropped. */
export function libelleEvenement(code: string): string {
  const connu = LIBELLE_EVENEMENT[code];
  if (connu) return connu;
  const lisible = code.replace(/_/g, " ").trim();
  return lisible.charAt(0).toUpperCase() + lisible.slice(1);
}

/** Label of each journal decision; typed on the closed list, so a new decision cannot ship without its label. */
export const LIBELLE_DECISION: Record<Decision, string> = {
  valider: "Validé",
  ecarter: "Écarté",
  exporter: "Exporté en comptabilité",
  encaisser_simule: "Encaissement simulé",
  dictee: "Bon dicté sur le terrain",
  document_envoye: "Document envoyé",
  brouillon: "Brouillon préparé",
  injonction: "Injonction de payer",
  perte: "Passé en perte",
};
