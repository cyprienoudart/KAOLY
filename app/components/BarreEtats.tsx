"use client";

import type { Action, Etat } from "@/lib/types";

// Only what the totals need: the bar is on the home page, the queue is not.
export type Montant = Pick<Action, "id" | "montant" | "montant_base">;
import { euros } from "@/lib/format";
import { useRegistre } from "./Registre";

const ETAPES: { etat: Etat; libelle: string; note: string; style: string }[] = [
  { etat: "detecte", libelle: "Detected", note: "potential, not guaranteed", style: "hachure text-encre" },
  { etat: "valide", libelle: "Approved", note: "signed by a human", style: "bg-white text-froid" },
  { etat: "facture", libelle: "Invoiced", note: "exported to Sage / EBP", style: "bg-white text-encre" },
  { etat: "encaisse", libelle: "Collected (simulated in the demo)", note: "no feedback from accounting", style: "bg-white text-billet" },
];

function sommes(actions: Montant[]) {
  let ht = 0;
  let ttc = 0;
  for (const a of actions) {
    if (a.montant_base === "HT") ht += a.montant;
    else ttc += a.montant;
  }
  return { ht, ttc, n: actions.length };
}

// Euros per state. States are never added together: each cell is its own total.
export function BarreEtats({ actions }: { actions: Montant[] }) {
  const { etats, dictees, noter, pret } = useRegistre();
  const toutes: Montant[] = [...actions, ...dictees];
  const parEtat = (e: Etat) => toutes.filter((a) => (etats.get(a.id) ?? "detecte") === e);
  const factures = parEtat("facture");

  return (
    <section aria-label="Euros by state">
      <div className="grid grid-cols-1 border border-encre sm:grid-cols-4">
        {ETAPES.map(({ etat, libelle, note, style }, i) => {
          const s = sommes(parEtat(etat));
          return (
            <div key={etat} className={`relative p-3 ${style} ${i > 0 ? "border-t border-encre sm:border-t-0 sm:border-l" : ""}`}>
              <div className="flex items-baseline justify-between">
                <span className="font-titre text-sm font-bold uppercase tracking-wide">{libelle}</span>
                <span className="chiffre text-xs">{s.n} action{s.n > 1 ? "s" : ""}</span>
              </div>
              <div className="chiffre mt-1 text-lg font-semibold">{euros(s.ht)} <span className="text-xs font-normal">ex VAT</span></div>
              <div className="chiffre text-sm">{euros(s.ttc)} <span className="text-xs">inc VAT owed</span></div>
              <div className="mt-1 text-xs italic opacity-80">{note}</div>
              {etat === "facture" && factures.length > 0 && (
                <button
                  type="button"
                  disabled={!pret}
                  onClick={async () => {
                    for (const a of factures) {
                      await noter({ action_id: a.id, decision: "encaisser_simule", montant: a.montant });
                    }
                  }}
                  className="mt-2 border border-billet px-2 py-0.5 text-xs text-billet hover:bg-billet hover:text-white"
                >
                  Simulate collection (demo)
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-gris">
        Each box is a separate total: two states are never added up, nor ex VAT (jobs, renewals, warranties) and inc VAT (balance owed on reminders).
      </p>
    </section>
  );
}
