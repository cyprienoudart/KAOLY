import Link from "next/link";
import type { Rejeu } from "@/lib/types";
import { euros, eurosRonds, nombre } from "@/lib/format";
import { BarresMensuelles } from "./BarresMensuelles";

const entier = (n: number) => nombre(Math.round(n));

// Measured volumes (what the detectors would have flagged each month) and estimated impact.
export function BlocRejeu({ rejeu, complet, clotureJours }: { rejeu: Rejeu; complet: boolean; clotureJours: number }) {
  const mois = rejeu.mois.map((m) => m.mois);
  const t = rejeu.totaux;
  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between border-b border-encre pb-1">
        <h2 className="font-titre text-lg font-bold uppercase">{rejeu.titre}</h2>
        {!complet && (
          <Link href="/rejeu" className="text-sm font-bold text-froid underline">Replay details →</Link>
        )}
      </div>
      <p className="text-sm text-gris">{rejeu.methode}</p>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <div className="flex items-baseline justify-between">
            <h3 className="font-titre text-sm font-bold uppercase">Flagged each month</h3>
            <span className="tampon text-encre">Measured</span>
          </div>
          <BarresMensuelles
            libelle="Volumes detected per month"
            mois={mois}
            formater={entier}
            series={[
              { libelle: `Jobs flagged before ${clotureJours} days`, couleur: "#1c2733", valeurs: rejeu.mois.map((m) => m.bons_signales) },
              { libelle: "Contracts at D-90 with no offer", couleur: "#2f6f8f", valeurs: rejeu.mois.map((m) => m.contrats_signales_j90) },
              { libelle: "Debts gone to recovery", couleur: "#c8402a", valeurs: rejeu.mois.map((m) => m.contentieux_nouveaux) },
            ]}
          />
          <p className="chiffre mt-2 text-sm">
            {t.bons_signales} jobs ({euros(t.bons_signales_ht)} ex VAT), of which {t.bons_jamais_factures} never invoiced ({euros(t.bons_jamais_factures_ht)} ex VAT) ·{" "}
            {t.contrats_signales_j90} contracts ({euros(t.contrats_signales_ca_ht)} ex VAT of yearly revenue) · {t.contentieux} recovery cases ({euros(t.contentieux_ttc)} inc VAT)
          </p>
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <h3 className="font-titre text-sm font-bold uppercase">Jobs never invoiced, € ex VAT per month</h3>
            <span className="tampon text-encre">Measured</span>
          </div>
          <BarresMensuelles
            libelle="Euros ex VAT of jobs flagged and never invoiced, per month"
            mois={mois}
            formater={eurosRonds}
            series={[{ libelle: "€ ex VAT of jobs Weaver would have flagged that never went out", couleur: "#1c2733", valeurs: rejeu.mois.map((m) => m.bons_jamais_factures_ht) }]}
          />
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between border-b border-filet pb-1">
          <h3 className="font-titre text-sm font-bold uppercase">Estimated impact over the period</h3>
          <span className="tampon text-vermillon">Estimate</span>
        </div>
        <ul className="divide-y divide-filet">
          {rejeu.impact.map((i) => (
            <li key={i.levier} className="grid gap-1 py-2 md:grid-cols-[1fr_auto] md:gap-6">
              <div>
                <p className="font-bold">{i.levier}</p>
                <p className="text-sm text-gris">{i.formule}</p>
                <ul className="mt-1 text-xs">
                  {i.taux.map((x) => (
                    <li key={x.nom}>
                      {x.nom}: <span className="chiffre">{nombre(x.valeur * 100)}%</span> <span className="chiffre text-gris">({x.source})</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="chiffre text-lg font-semibold md:text-right">{euros(i.valeur_ht)} <span className="text-xs">ex VAT</span></p>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-gris">Estimates, never to be added to measurements. Reproduce: <code className="chiffre">{rejeu.commande}</code></p>
      </div>
    </section>
  );
}
