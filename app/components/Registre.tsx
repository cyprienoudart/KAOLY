"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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
  noter: (e: Omit<Evenement, "horodatage" | "acteur" | "seq" | "prev_hash" | "hash"> & { acteur?: string }) => Promise<void>;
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
        dictees.push(e.payload as Action);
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

  const noter = useCallback(
    async (e: Omit<Evenement, "horodatage" | "acteur" | "seq" | "prev_hash" | "hash"> & { acteur?: string }) => {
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
        const ev: Evenement = { ...demande, horodatage: new Date().toISOString() };
        setEvenements((prec) => {
          const suite = [...prec, ev];
          window.localStorage.setItem(CLE_LOCALE, JSON.stringify(suite));
          return suite;
        });
      }
    },
    [statut],
  );

  const valeur = useMemo<Registre>(
    () => ({ statut, message, evenements, ...rejouer(evenements), noter }),
    [statut, message, evenements, noter],
  );

  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

export function useRegistre(): Registre {
  const r = useContext(Ctx);
  if (!r) throw new Error("useRegistre hors de RegistreProvider");
  return r;
}

export function BandeauJournal() {
  const { statut, message } = useRegistre();
  if (statut === "connecte" || statut === "chargement") return null;
  return (
    <div role="status" className="border-b border-vermillon bg-[#fbe9e5] px-4 py-2 text-sm text-encre">
      <strong className="font-titre uppercase tracking-wide text-vermillon">Journal non connecté</strong>
      {" · "}
      {message} Les décisions restent dans ce navigateur seulement.
    </div>
  );
}
