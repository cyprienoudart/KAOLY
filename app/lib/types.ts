import type { Decision } from "./journal-chain";

// Types of the data contract data/out/recette/*.json (written by data/recette/build.py).

export type Site = "Paris" | "Lyon";
export type ActionType = "bon" | "relance" | "renouvellement" | "contentieux" | "devis" | "garantie";
export type Nature = "a_facturer" | "a_encaisser" | "a_renouveler" | "a_decider" | "a_vendre" | "a_reclamer";

export interface Source {
  fichier: string;
  lignes: number;
}

export interface Meta {
  genere_le: string;
  date_reference: string;
  commande: string;
  sources: Source[];
  /** Measured rates shared with data/recette/detecteurs.euros_attendus (full precision). */
  taux: { tva: number; paiement_bons: Record<"Paris" | "Lyon", number> };
}

export interface LigneCalcul {
  libelle: string;
  quantite: number;
  prix_unitaire: number;
  total: number;
  source: string;
}

export interface Preuve {
  fichier: string;
  ligne: number;
  id: string;
  champs: Record<string, string>;
}

export interface Action {
  id: string;
  type: ActionType;
  site: Site;
  client: { id: string; nom: string };
  montant: number;
  montant_base: "HT" | "TTC";
  nature: Nature;
  date_limite: string | null;
  jours_restants: number | null;
  /** Cash (EUR TTC) the action itself brings vs doing nothing, from measured rates (data/recette/detecteurs.euros_attendus). */
  euros_attendus: number;
  priorite: number;
  titre: string;
  raison: string;
  regle: string;
  equipe: string;
  poste: string;
  calcul: LigneCalcul[];
  preuves: Preuve[];
  brouillon: { objet: string; corps: string };
  export: { format: "EBP" | "Sage"; colonnes: string[]; ligne: string[] };
}

export interface Equipe {
  equipe: string;
  poste: string;
  site: string;
  regles: string[];
  nb_actions: number;
  montant: number;
  montant_base: "HT" | "TTC" | null;
  euros_attendus: number;
  actions: string[];
}

export interface Constat {
  id: string;
  titre: string;
  chiffre: number;
  unite: "€ HT" | "€ TTC" | "visites" | "%" | "jours";
  definition: string;
  commande: string;
  exemples: string[];
  nature: "mesure";
}

export interface Entretien {
  qui: string;
  affirmation: string;
  verdict: "vrai" | "faux" | "à moitié";
  preuve: string;
}

export interface Fuites {
  constats: Constat[];
  entretiens: Entretien[];
  avertissement?: string;
}

export interface Hypothese {
  levier: string;
  taux: number;
  justification: string;
}

export interface MoisTresorerie {
  mois: string;
  relances: number;
  bons: number;
  renouvellements: number;
}

export interface Tresorerie {
  hypotheses: Hypothese[];
  mois: MoisTresorerie[];
  nature: "estimation";
}

export interface ClientIndex {
  id: string;
  nom: string;
  site: Site;
  ville: string;
  contrat: null | { id: string; formule: string; fin: string };
}

export interface PieceGrille {
  ref: string;
  libelle: string;
  prix_vente_ht: number;
}

export interface Formule {
  prix_base: number;
  prix_par_equipement: number;
  deplacement_inclus: boolean;
  main_oeuvre_incluse: boolean;
  pieces_incluses: boolean;
  controle_inclus: boolean;
}

// grille.json (data/recette/grille.py): rate card, contract rules, catalogue sale prices.
export interface Grille {
  main_oeuvre: Record<string, { taux_horaire_ht: number; pas_min: number; minimum_min: number }>;
  deplacement: Record<string, number>;
  forfaits: { libelle: string; site: string; prix_ht: number }[];
  pieces: PieceGrille[];
  regles_contrat: {
    formules: Record<string, Formule>;
    cloture_jours: number;
    retour: string;
    client_absent: string;
    source: string;
  };
  sources: string[];
}

// Decision states held by the journal (never added together).
export type Etat = "detecte" | "valide" | "ecarte" | "facture" | "encaisse" | "injonction" | "perte";

// A journal entry as the browser replays it (chained entry from Redis, or local entry
// when the journal is not connected).
export interface Evenement {
  horodatage: string;
  acteur: string;
  action_id: string;
  decision: Decision;
  motif?: string;
  montant: number | null;
  payload?: unknown;
  seq?: number;
  prev_hash?: string;
  hash?: string;
}

// What list screens send to the browser: no proofs, breakdown, draft or export line
// (those stay on /action/[id] and /api/export), to keep pages light.
export type ActionLegere = Omit<Action, "preuves" | "calcul" | "brouillon" | "export">;

export function alleger(a: Action): ActionLegere {
  const reste: Partial<Action> = { ...a };
  delete reste.preuves;
  delete reste.calcul;
  delete reste.brouillon;
  delete reste.export;
  return reste as ActionLegere;
}

// rejeu.json (data/recette/rejeu.py): "if Recette had run since December 2024".
export interface MoisRejeu {
  mois: string;
  date_rejeu: string;
  bons_signales: number;
  bons_signales_ht: number;
  bons_jamais_factures: number;
  bons_jamais_factures_ht: number;
  contrats_signales_j90: number;
  contrats_signales_ca_ht: number;
  contentieux_nouveaux: number;
  contentieux_ttc: number;
  exemples: { bons: string[]; contrats: string[]; contentieux: string[] };
  nature: "mesure";
}

export interface ImpactRejeu {
  levier: string;
  valeur_ht: number;
  formule: string;
  taux: { nom: string; valeur: number; source: string }[];
  nature: "estimation";
}

export interface Rejeu {
  titre: string;
  methode: string;
  commande: string;
  mois: MoisRejeu[];
  totaux: {
    bons_signales: number;
    bons_signales_ht: number;
    bons_jamais_factures: number;
    bons_jamais_factures_ht: number;
    contrats_signales_j90: number;
    contrats_signales_ca_ht: number;
    contentieux: number;
    contentieux_ttc: number;
    nature: "mesure";
  };
  impact: ImpactRejeu[];
}
