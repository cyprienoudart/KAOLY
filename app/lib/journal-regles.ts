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

// Decisions a browser may post to /api/journal. "exporter" is written by /api/export (which builds
// the file), "dictee" by /api/dictee (which prices the bon): never by a browser.
export const DECISIONS_CLIENT = ["valider", "ecarter", "encaisser_simule", "injonction", "perte", "brouillon"] as const;
export type DecisionClient = (typeof DECISIONS_CLIENT)[number];
const DECISIONS_SERVEUR = [...DECISIONS_CLIENT, "exporter"] as const;
export type Origine = "client" | "serveur";

export const ACTEUR_MAX = 80;
export const TEXTE_MAX = 2000;
// The journal is append-only: a draft is never overwritten, so each action keeps at most this many.
export const BROUILLONS_MAX = 5;
// Only a bon produces an invoice line: a reminder, a renewal or a litigation is never exported.
export const TYPES_EXPORTABLES = new Set(["bon"]);

export const ACTEUR_DICTEE_SUFFIXE = " via /api/dictee";

export interface ActionConnue {
  id: string;
  type: string;
  montant: number | null;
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

export function controler(
  d: DemandeClient,
  trouver: (id: string) => ActionConnue | undefined,
  entrees: EntreeStockee[],
  origine: Origine = "client",
): Controle {
  const decision = d.decision as Decision;
  if (decision === "dictee") return { ok: false, statut: 400, erreur: "A dictation is written through /api/dictee, not the journal." };
  if (decision === "exporter" && origine === "client") return { ok: false, statut: 400, erreur: "An export is written through /api/export, not the journal." };
  const permises: readonly string[] = origine === "serveur" ? DECISIONS_SERVEUR : DECISIONS_CLIENT;
  if (!permises.includes(decision)) return { ok: false, statut: 400, erreur: `Unknown decision: ${d.decision}` };
  if (!d.acteur.trim()) return { ok: false, statut: 400, erreur: "Acteur manquant." };
  if (d.acteur.length > ACTEUR_MAX) return { ok: false, statut: 400, erreur: `Actor too long (${ACTEUR_MAX} characters at most).` };
  if ((d.motif?.length ?? 0) > TEXTE_MAX) return { ok: false, statut: 400, erreur: `Reason too long (${TEXTE_MAX} characters at most).` };

  const action = trouver(d.action_id) ?? dicteesServeur(entrees).find((a) => a.id === d.action_id);
  if (!action) return { ok: false, statut: 404, erreur: `Unknown action ${d.action_id} (neither in actions.json nor a server dictation).` };

  const contentieux = action.type === "contentieux";
  if (contentieux && !["injonction", "perte", "brouillon"].includes(decision)) {
    return { ok: false, statut: 400, erreur: "A recovery case is decided by an order for payment or a write-off." };
  }
  if (!contentieux && (decision === "injonction" || decision === "perte")) {
    return { ok: false, statut: 400, erreur: "Order for payment and write-off are for recovery cases only." };
  }
  if (decision === "exporter" && !TYPES_EXPORTABLES.has(action.type)) {
    return { ok: false, statut: 400, erreur: `Only a job is exported to accounting: ${action.id} is a ${action.type}.` };
  }
  const motif = d.motif?.trim();
  if (MOTIF_EXIGE.has(decision) && !motif) return { ok: false, statut: 400, erreur: "This decision requires a reason." };

  const etat = etatCourant(entrees, action.id);
  const attendu = DEPUIS[decision];
  if (attendu && etat !== attendu) {
    return { ok: false, statut: 409, erreur: `${decision} impossible: action ${action.id} is in state “${etat}”, not “${attendu}”.` };
  }

  let payload: unknown = null;
  if (decision === "brouillon") {
    const p = d.payload as { objet?: unknown; corps?: unknown } | undefined;
    if (!p || typeof p.objet !== "string" || typeof p.corps !== "string" || p.objet.length + p.corps.length > TEXTE_MAX) {
      return { ok: false, statut: 400, erreur: `Draft expected: { objet, corps } as text, ${TEXTE_MAX} characters at most.` };
    }
    const deja = entrees.filter((e) => e.action_id === action.id && e.decision === "brouillon").length;
    if (deja >= BROUILLONS_MAX) {
      return { ok: false, statut: 409, erreur: `${BROUILLONS_MAX} drafts already saved for ${action.id}: limit reached.` };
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
