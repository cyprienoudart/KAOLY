import type { Decision } from "./journal-chain";

// Types of the data contract data/out/recette/*.json (written by data/recette/build.py).

export type Site = "Paris" | "Lyon";
export type ActionType = "bon" | "relance" | "renouvellement" | "contentieux" | "devis" | "garantie" | "donnees";
export type Nature = "a_facturer" | "a_encaisser" | "a_renouveler" | "a_decider" | "a_vendre" | "a_reclamer" | "a_corriger";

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
  /** Accounting export line; null for a data fix (R-DON), which moves no money. */
  export: { format: "EBP" | "Sage"; colonnes: string[]; ligne: string[] } | null;
}

/** An action that carries an accounting export line (every type but « donnees »). */
export type ActionExportable = Action & { export: NonNullable<Action["export"]> };

export const aUnExport = (a: Action | undefined): a is ActionExportable => a?.export != null;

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
  unite: "€ HT" | "€ TTC" | "visites" | "%" | "jours" | "comptes";
  definition: string;
  commande: string;
  exemples: string[];
  nature: "mesure";
}

export interface Entretien {
  qui: string;
  affirmation: string;
  verdict: Verdict;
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

// Types of the engine contract data/out/moteur/*.json (written by data/moteur/build.py and lot.py).

export interface TypePlaybook {
  id: string;
  description: string;
  mots_cles: string[];
  poste: Record<Site, string>;
  equipe: Record<Site, string>;
  a_preparer: string;
}

export interface PostePlaybook {
  poste: string;
  service: string;
  site: string;
  effectif: number;
}

export interface Playbook {
  version: string;
  prompt_systeme: string;
  types: TypePlaybook[];
  postes: PostePlaybook[];
}

export interface SortieLlm {
  type: string;
  urgence: number;
  equipement: string;
  demande: string;
  brouillon: string;
  action_preparee: string;
}

export interface Verification {
  ok: boolean;
  rejets: string[];
}

export interface Dossier {
  contrat: Record<string, unknown> | null;
  interventions: Record<string, unknown>[];
  facture: Record<string, unknown> | null;
  devis: Record<string, unknown> | null;
  fil: Record<string, unknown>[];
}

export interface EvenementMoteur {
  id: string;
  source: "mail" | "teams" | "appel";
  date: string;
  site: Site;
  fil: string | null;
  client_id: string | null;
  client_nom: string | null;
  texte: string;
  ids_cites: string[];
  /** null for a pasted mail: no rule ran on it. */
  type_regle: string | null;
  poste: string;
  equipe: string;
  dossier: Dossier;
  /** EUR excl. VAT, computed by code from the dossier, never by the LLM; null when nothing proves an amount. */
  euros_en_jeu: number | null;
  euros_detail: { formule: string; sources: { fichier: string; ligne: number }[] } | null;
  /** Source line of the message itself; null for a pasted mail. */
  preuve: { fichier: string; ligne: number } | null;
  /** The LLM output with who produced it (data/moteur/lot.py writes the same two fields). */
  llm: (SortieLlm & { fournisseur: string; modele: string }) | null;
  /** null until the batch or a live run has checked the draft: shown as "non vérifié". */
  verification: Verification | null;
  pre_calcule: boolean;
}

export interface TotalPoste {
  poste: string;
  site: Site;
  nb: number;
  nb_chiffres: number;
  euros_en_jeu: number;
}

export interface Rattrapage {
  genere_le: string;
  date_reference: string;
  commande: string;
  fournisseur: string | null;
  modele: string | null;
  prompt_hash: string | null;
  totaux: { par_poste: TotalPoste[]; par_type: { type_regle: string; nb: number; nb_chiffres: number; euros_en_jeu: number }[] };
  evenements: EvenementMoteur[];
}

// Dated "you forgot" reminders of the replay, data/out/recette/rappels.json (data/recette/rappels.py).

export type TypeRappel = "bon" | "relance" | "renouvellement";

export interface Rappel {
  /** Unique per reminder (action@date); `action` can come back from one term to the next. */
  id: string;
  date: string;
  mois: string;
  type: TypeRappel;
  regle: string;
  site: Site;
  client: { id: string; nom: string };
  montant: number;
  montant_base: "HT" | "TTC";
  euros_attendus: number;
  euros_attendus_nature: "estimation";
  action: string;
  texte: string;
  seuil: string;
  issue_code: string;
  issue: string;
  preuves: Preuve[];
  equipe: string;
  poste: string;
  nature: "mesure";
}

export interface TotalRappelsMois {
  rappels: number;
  affiches: number;
  montant: number;
  montant_base: "HT" | "TTC";
  euros_attendus: number;
}

export interface MoisRappels {
  mois: string;
  date_rejeu: string;
  types: Partial<Record<TypeRappel, TotalRappelsMois>>;
}

export interface Rappels {
  titre: string;
  methode: string;
  commande: string;
  periode: { debut: string; fin: string };
  seuils: Record<string, number>;
  mois: MoisRappels[];
  totaux: Partial<Record<TypeRappel, { rappels: number; montant: number; montant_base: "HT" | "TTC"; euros_attendus: number; issues: Record<string, number> }>>;
  rappels: Rappel[];
}

// The CEO's daily brief, data/out/recette/brief.json (data/recette/brief.py): at most
// max_decisions decisions sorted by stake, team totals (HT and TTC kept apart), measured leaks.

export interface ActionBrief {
  id: string;
  titre: string;
  montant: number;
  montant_base: "HT" | "TTC";
  raison: string;
  poste: string;
  source: { fichier: string; ligne: number };
}

export interface DecisionBrief {
  id: string;
  regle: string;
  titre: string;
  question: string;
  nb_actions: number;
  montant: number;
  montant_base: "HT" | "TTC";
  enjeu_ht: number;
  actions: ActionBrief[];
}

export interface PosteBrief {
  poste: string;
  site: string;
  nb_actions: number;
  montant: number;
  montant_base: "HT" | "TTC" | null;
  euros_attendus: number;
}

export interface EquipeBrief {
  equipe: string;
  nb_actions: number;
  montant_ht: number;
  montant_ttc: number;
  euros_attendus: number;
  postes: PosteBrief[];
}

export interface Brief {
  date_reference: string;
  commande: string;
  seuil_devis: { valeur: number; base: "HT" | "TTC"; fichier: string; ligne: number; justification: string };
  max_decisions: number;
  decisions: DecisionBrief[];
  equipes: EquipeBrief[];
  fuites: { avertissement: string; constats: { id: string; titre: string; chiffre: number; unite: string }[] };
}

// A rule the engine learned: a motivated « écarter » on an engine event, read from the journal.
export interface Consigne {
  seq: number;
  horodatage: string;
  acteur: string;
  evenement_id: string;
  type: string | null;
  texte: string;
}

// croissance.json (data/moteur/croissance.py): one contract proposal per active client without a contract.

export interface ControlesObligatoires {
  equipements_soumis: number;
  par_an: number;
  valeur_hors_contrat_ht: number;
  fluide_ou_charge_inconnus: number;
}

export interface PropositionContrat {
  formule: string;
  prix_annuel_ht: number;
  equipements: number;
  controles_obligatoires: ControlesObligatoires;
  calcul: Omit<LigneCalcul, "source">[];
  raison: string;
}

export type EvenementCroissance = Omit<EvenementMoteur, "source"> & { source: "parc"; proposition: PropositionContrat };

export interface LigneCompteur {
  libelle: string;
  montant_ht: number;
  nature: "prouve" | "attendu";
  base: "resultat" | "chiffre_affaires";
  source: string;
}

export interface Croissance {
  genere_le: string;
  date_reference: string;
  commande: string;
  taux_conversion: { valeur: number; source: string };
  sources: { prix: string; controles: string };
  totaux: { clients: number; equipements: number; potentiel_ht: number; attendu_ht: number; base: "chiffre_affaires" };
  compteur: { objectif_ht: number; base: "resultat"; lignes: LigneCompteur[] };
  evenements: EvenementCroissance[];
}

export type Verdict = "vrai" | "faux" | "à moitié";
