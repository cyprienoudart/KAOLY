// What a browser may write in the journal. Pure: the server passes the queue lookup
// and the current entries, so the rules are testable without Redis or files.
//
// - only decisions on an action that exists (actions.json, or a dictée the server wrote);
// - the amount is the server's, never the client's;
// - "dictee" is written by /api/dictee only;
// - state transitions: détecté → validé | écarté ; validé → facturé ; facturé → encaissé (simulé);
//   contentieux: détecté → injonction | perte ; brouillon only while détecté;
// - a reason for « écarter » and « perte ».
import type { Decision, Demande, EntreeStockee } from "./journal-chain";

export const DECISIONS_CLIENT = ["valider", "ecarter", "exporter", "encaisser_simule", "injonction", "perte", "brouillon"] as const;
export type DecisionClient = (typeof DECISIONS_CLIENT)[number];

export const ACTEUR_DICTEE_SUFFIXE = " via /api/dictee";

export interface ActionConnue {
  id: string;
  type: string;
  montant: number;
}

export interface DemandeClient {
  acteur: string;
  action_id: string;
  decision: string;
  motif?: string;
  payload?: unknown;
}

type EtatJournal = "detecte" | "valide" | "ecarte" | "facture" | "encaisse" | "injonction" | "perte";

const APRES: Partial<Record<Decision, EtatJournal>> = {
  valider: "valide",
  ecarter: "ecarte",
  exporter: "facture",
  encaisser_simule: "encaisse",
  injonction: "injonction",
  perte: "perte",
};

const DEPUIS: Partial<Record<Decision, EtatJournal>> = {
  valider: "detecte",
  ecarter: "detecte",
  exporter: "valide",
  encaisser_simule: "facture",
  injonction: "detecte",
  perte: "detecte",
  brouillon: "detecte",
};

const MOTIF_EXIGE = new Set<Decision>(["ecarter", "perte"]);
const LONGUEUR_MAX_BROUILLON = 10_000;

export function etatCourant(entrees: Pick<EntreeStockee, "action_id" | "decision">[], id: string): EtatJournal {
  let etat: EtatJournal = "detecte";
  for (const e of entrees) if (e.action_id === id && APRES[e.decision]) etat = APRES[e.decision]!;
  return etat;
}

/** Dictated bons the server wrote: the only payloads the browser replays as actions. */
export function dicteesServeur(entrees: EntreeStockee[]): ActionConnue[] {
  return entrees
    .filter((e) => e.decision === "dictee" && e.acteur.endsWith(ACTEUR_DICTEE_SUFFIXE))
    .map((e) => {
      const a = e.payload as { id: string; type: string; montant: number };
      return { id: a.id, type: a.type, montant: a.montant };
    });
}

export type Controle = { ok: true; demande: Demande } | { ok: false; statut: 400 | 404 | 409; erreur: string };

export function controler(d: DemandeClient, trouver: (id: string) => ActionConnue | undefined, entrees: EntreeStockee[]): Controle {
  const decision = d.decision as Decision;
  if (decision === "dictee") return { ok: false, statut: 400, erreur: "Une dictée s'écrit par /api/dictee, pas par le journal." };
  if (!(DECISIONS_CLIENT as readonly string[]).includes(decision)) return { ok: false, statut: 400, erreur: `Décision inconnue : ${d.decision}` };
  if (!d.acteur.trim()) return { ok: false, statut: 400, erreur: "Acteur manquant." };

  const action = trouver(d.action_id) ?? dicteesServeur(entrees).find((a) => a.id === d.action_id);
  if (!action) return { ok: false, statut: 404, erreur: `Action ${d.action_id} inconnue (ni dans actions.json, ni dictée serveur).` };

  const contentieux = action.type === "contentieux";
  if (contentieux && !["injonction", "perte", "brouillon"].includes(decision)) {
    return { ok: false, statut: 400, erreur: "Un contentieux se décide par injonction de payer ou passage en perte." };
  }
  if (!contentieux && (decision === "injonction" || decision === "perte")) {
    return { ok: false, statut: 400, erreur: "Injonction et perte sont réservées aux contentieux." };
  }
  const motif = d.motif?.trim();
  if (MOTIF_EXIGE.has(decision) && !motif) return { ok: false, statut: 400, erreur: "Cette décision exige un motif." };

  const etat = etatCourant(entrees, action.id);
  const attendu = DEPUIS[decision];
  if (attendu && etat !== attendu) {
    return { ok: false, statut: 409, erreur: `${decision} impossible : l'action ${action.id} est à l'état « ${etat} », pas « ${attendu} ».` };
  }

  let payload: unknown = null;
  if (decision === "brouillon") {
    const p = d.payload as { objet?: unknown; corps?: unknown } | undefined;
    if (!p || typeof p.objet !== "string" || typeof p.corps !== "string" || p.objet.length + p.corps.length > LONGUEUR_MAX_BROUILLON) {
      return { ok: false, statut: 400, erreur: "Brouillon attendu : { objet, corps } en texte, 10 000 caractères au plus." };
    }
    payload = { objet: p.objet, corps: p.corps };
  }

  return {
    ok: true,
    demande: {
      acteur: d.acteur.trim(),
      action_id: action.id,
      decision,
      motif: MOTIF_EXIGE.has(decision) ? motif : undefined,
      montant: decision === "brouillon" ? null : action.montant,
      payload,
    },
  };
}
