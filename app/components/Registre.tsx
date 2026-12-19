"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ACTEUR_DICTEE_SUFFIXE } from "@/lib/journal-regles";
import type { Action, Etat, Evenement } from "@/lib/types";

// The register replays the journal (Upstash via /api/journal) into a state per action.
// Without Redis the journal answers 503: decisions then live in this browser only, and
// the banner says so on every screen.

type StatutJournal = "chargement" | "connecte" | "non_connecte" | "erreur";

interface Registre {
  statut: StatutJournal;
  message: string | null;
  evenements: Evenement[];
  etats: Map<string, Etat>;
  brouillons: Map<string, { objet: string; corps: string }>;
  motifs: Map<string, string>;
  dictees: Action[];
  /** False while the journal status is unknown: decision buttons stay disabled. */
  pret: boolean;
  noter: (e: DemandeDecision) => Promise<void>;
  /** Adds entries the server already wrote (dictée, export), or keeps them locally without Redis. */
  integrer: (...e: Evenement[]) => void;
}

// What the browser asks for. `montant` is only kept for local display when the journal is
// not connected; the server never receives it (it reads the amount from actions.json).
export interface DemandeDecision {
  action_id: string;
  decision: Exclude<Evenement["decision"], "dictee" | "exporter">;
  motif?: string;
  payload?: unknown;
  acteur?: string;
  montant?: number | null;
}

const Ctx = createContext<Registre | null>(null);
const CLE_LOCALE = "recette:journal-local:v2";
// Declared, not authenticated: the demo has no login. Shown as such on /journal.
export const ACTEUR_BUREAU = "Marion (bureau)";
export const ACTEUR_TERRAIN = "Technicien (terrain)";

function rejouer(evenements: Evenement[]) {
  const etats = new Map<string, Etat>();
  const brouillons = new Map<string, { objet: string; corps: string }>();
  const motifs = new Map<string, string>();
  const dictees: Action[] = [];
  for (const e of evenements) {
    switch (e.decision) {
      case "valider":
        etats.set(e.action_id, "valide");
        break;
      case "ecarter":
      case "perte":
        etats.set(e.action_id, e.decision === "perte" ? "perte" : "ecarte");
        if (e.motif) motifs.set(e.action_id, e.motif);
        break;
      case "injonction":
        etats.set(e.action_id, "injonction");
        break;
      case "exporter":
        etats.set(e.action_id, "facture");
        break;
      case "encaisser_simule":
        etats.set(e.action_id, "encaisse");
        break;
      case "brouillon":
        brouillons.set(e.action_id, e.payload as { objet: string; corps: string });
        break;
      case "dictee":
        // Only bons written by /api/dictee (the journal refuses "dictee" from a browser).
        if (e.acteur.endsWith(ACTEUR_DICTEE_SUFFIXE)) dictees.push(e.payload as Action);
        break;
    }
  }
  return { etats, brouillons, motifs, dictees };
}

function lireLocal(): Evenement[] {
  const brut = window.localStorage.getItem(CLE_LOCALE);
  return brut ? (JSON.parse(brut) as Evenement[]) : [];
}

export function RegistreProvider({ children }: { children: React.ReactNode }) {
  const [statut, setStatut] = useState<StatutJournal>("chargement");
  const [message, setMessage] = useState<string | null>(null);
  const [evenements, setEvenements] = useState<Evenement[]>([]);

  useEffect(() => {
    let annule = false;
    fetch("/api/journal", { cache: "no-store" })
      .then(async (r) => {
        const corps = await r.json();
        if (annule) return;
        if (r.status === 503) {
          setStatut("non_connecte");
          setMessage(corps.erreur);
          setEvenements(lireLocal());
        } else if (!r.ok) {
          setStatut("erreur");
          setMessage(corps.erreur ?? `Journal : erreur ${r.status}`);
          setEvenements(lireLocal());
        } else {
          setStatut("connecte");
          setEvenements(corps.entrees as Evenement[]);
        }
      })
      .catch((e: Error) => {
        if (annule) return;
        setStatut("erreur");
        setMessage(`Journal injoignable : ${e.message}`);
        setEvenements(lireLocal());
      });
    return () => {
      annule = true;
    };
  }, []);

  const garderLocal = useCallback((...ev: Evenement[]) => {
    setEvenements((prec) => {
      const suite = [...prec, ...ev];
      window.localStorage.setItem(CLE_LOCALE, JSON.stringify(suite));
      return suite;
    });
  }, []);

  const noter = useCallback(
    async ({ montant, ...e }: DemandeDecision) => {
      if (statut === "chargement") throw new Error("Journal en cours de chargement : réessayez dans un instant.");
      const demande = { ...e, acteur: e.acteur ?? ACTEUR_BUREAU };
      if (statut === "connecte") {
        const r = await fetch("/api/journal", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(demande),
        });
        const corps = await r.json();
        if (!r.ok) throw new Error(corps.erreur ?? `Journal : erreur ${r.status}`);
        setEvenements((prec) => [...prec, corps.entree as Evenement]);
      } else {
        garderLocal({ ...demande, montant: montant ?? null, horodatage: new Date().toISOString() });
      }
    },
    [statut, garderLocal],
  );

  const integrer = useCallback(
    (...ev: Evenement[]) => {
      if (statut === "connecte") setEvenements((prec) => [...prec, ...ev]);
      else garderLocal(...ev);
    },
    [statut, garderLocal],
  );

  const valeur = useMemo<Registre>(
    () => ({ statut, message, evenements, ...rejouer(evenements), pret: statut !== "chargement", noter, integrer }),
    [statut, message, evenements, noter, integrer],
  );

  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

export function useRegistre(): Registre {
  const r = useContext(Ctx);
  if (!r) throw new Error("useRegistre hors de RegistreProvider");
  return r;
}

/** Header pill when the shared journal is not connected: two words on screen, the technical message in the tooltip (and on /journal). */
export function PastilleJournal() {
  const { statut, message } = useRegistre();
  if (statut === "connecte" || statut === "chargement") return null;
  const detail = `${message} Les décisions restent dans ce navigateur seulement.`;
  return (
    <Link
      href="/journal"
      role="status"
      title={detail}
      aria-label={`Démo locale : ${detail}`}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-vermillon/40 bg-[#fbe9e5] px-3 text-xs font-semibold text-vermillon"
    >
      <span aria-hidden className="size-2 rounded-full bg-vermillon" />
      Démo locale
    </Link>
  );
}
