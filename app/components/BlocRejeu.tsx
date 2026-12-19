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
          <Link href="/rejeu" className="text-sm font-bold text-froid underline">Détail du rejeu →</Link>
        )}
      </div>
      <p className="text-sm text-gris">{rejeu.methode}</p>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <div className="flex items-baseline justify-between">
            <h3 className="font-titre text-sm font-bold uppercase">Signalé chaque mois</h3>
            <span className="tampon text-encre">Mesure</span>
          </div>
          <BarresMensuelles
            libelle="Volumes détectés par mois"
            mois={mois}
            formater={entier}
            series={[
              { libelle: `Bons signalés avant ${clotureJours} j`, couleur: "#1c2733", valeurs: rejeu.mois.map((m) => m.bons_signales) },
              { libelle: "Contrats à J-90 sans proposition", couleur: "#2f6f8f", valeurs: rejeu.mois.map((m) => m.contrats_signales_j90) },
              { libelle: "Créances passées en contentieux", couleur: "#c8402a", valeurs: rejeu.mois.map((m) => m.contentieux_nouveaux) },
            ]}
          />
          <p className="chiffre mt-2 text-sm">
            {t.bons_signales} bons ({euros(t.bons_signales_ht)} HT), dont {t.bons_jamais_factures} jamais facturés ({euros(t.bons_jamais_factures_ht)} HT) ·{" "}
            {t.contrats_signales_j90} contrats ({euros(t.contrats_signales_ca_ht)} HT de CA annuel) · {t.contentieux} contentieux ({euros(t.contentieux_ttc)} TTC)
          </p>
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <h3 className="font-titre text-sm font-bold uppercase">Bons jamais facturés, € HT par mois</h3>
            <span className="tampon text-encre">Mesure</span>
          </div>
          <BarresMensuelles
            libelle="Euros HT des bons signalés et jamais facturés, par mois"
            mois={mois}
            formater={eurosRonds}
            series={[{ libelle: "€ HT des bons que Recette aurait signalés et qui ne sont jamais partis", couleur: "#1c2733", valeurs: rejeu.mois.map((m) => m.bons_jamais_factures_ht) }]}
          />
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between border-b border-filet pb-1">
          <h3 className="font-titre text-sm font-bold uppercase">Impact estimé sur la période</h3>
          <span className="tampon text-vermillon">Estimation</span>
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
                      {x.nom} : <span className="chiffre">{nombre(x.valeur * 100)} %</span> <span className="chiffre text-gris">({x.source})</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="chiffre text-lg font-semibold md:text-right">{euros(i.valeur_ht)} <span className="text-xs">HT</span></p>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-gris">Estimations à ne pas additionner aux mesures. Reproduire : <code className="chiffre">{rejeu.commande}</code></p>
      </div>
    </section>
  );
}
