"use client";

import { useState } from "react";
import type { Etat } from "@/lib/types";
import { useRegistre } from "./Registre";

export const LIBELLE_ETAT: Record<Etat, string> = {
  detecte: "Detected",
  valide: "Approved",
  ecarte: "Dismissed",
  facture: "Invoiced",
  encaisse: "Collected (simulated in the demo)",
  injonction: "Court order",
  perte: "Write-off",
};

const COULEUR_ETAT: Record<Etat, string> = {
  detecte: "text-gris",
  valide: "text-froid",
  ecarte: "text-gris line-through",
  facture: "text-encre",
  encaisse: "text-billet",
  injonction: "text-vermillon",
  perte: "text-gris",
};

export function Tampon({ etat }: { etat: Etat }) {
  if (etat === "detecte") return <span className="text-xs uppercase text-gris">detected</span>;
  return <span className={`tampon ${COULEUR_ETAT[etat]}`}>{LIBELLE_ETAT[etat]}</span>;
}

// A positive decision and a negative one that needs a reason. Litigation (contentieux)
// never offers a reminder: the history shows no claim over 180 days was ever paid.
const GESTES = {
  courant: { oui: "valider", ouiLibelle: "Approve", non: "ecarter", nonLibelle: "Dismiss" },
  contentieux: { oui: "injonction", ouiLibelle: "Order for payment", non: "perte", nonLibelle: "Write off" },
} as const;

export interface Decidable {
  id: string;
  type: string;
  montant: number | null;
}

export function Gestes({ action, compact = false }: { action: Decidable; compact?: boolean }) {
  const { etats, noter, pret } = useRegistre();
  const etat = etats.get(action.id) ?? "detecte";
  const [ecart, setEcart] = useState(false);
  const [motif, setMotif] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const g = GESTES[action.type === "contentieux" ? "contentieux" : "courant"];

  async function faire(negatif: boolean) {
    setErreur(null);
    setEnvoi(true);
    try {
      await noter({
        action_id: action.id,
        decision: negatif ? g.non : g.oui,
        motif: negatif ? motif.trim() : undefined,
        montant: action.montant, // local display only; the server reads its own amount
      });
      setEcart(false);
      setMotif("");
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  if (etat !== "detecte") return <Tampon etat={etat} />;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${compact ? "" : "text-sm"}`}>
      {!ecart ? (
        <>
          <button
            type="button"
            disabled={envoi || !pret}
            onClick={() => faire(false)}
            className="border border-froid bg-froid px-3 py-1 text-sm font-bold text-white hover:bg-[#255a75] disabled:opacity-50"
          >
            {g.ouiLibelle}
          </button>
          <button
            type="button"
            disabled={envoi || !pret}
            onClick={() => setEcart(true)}
            className="border border-encre px-3 py-1 text-sm hover:bg-filet disabled:opacity-50"
          >
            {g.nonLibelle}
          </button>
        </>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (motif.trim()) faire(true);
          }}
        >
          <input
            autoFocus
            required
            value={motif}
            onChange={(e) => setMotif(e.target.value)}
            placeholder="Reason (required)"
            aria-label={`Reason: ${g.nonLibelle}`}
            className="w-56 border border-encre bg-white px-2 py-1 text-sm"
          />
          <button type="submit" disabled={!motif.trim() || envoi || !pret} className="border border-encre bg-encre px-3 py-1 text-sm text-white disabled:opacity-40">
            {g.nonLibelle}
          </button>
          <button type="button" onClick={() => setEcart(false)} className="px-2 py-1 text-sm underline">
            Cancel
          </button>
        </form>
      )}
      {erreur && <span className="text-sm text-vermillon">{erreur}</span>}
    </div>
  );
}
