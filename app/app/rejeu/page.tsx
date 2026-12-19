import { Absent } from "@/components/Absent";
import { BlocRejeu } from "@/components/BlocRejeu";
import { Rappels } from "@/components/Rappels";
import { lireActions, lireGrille, lireMeta, lireRappels, lireRejeu } from "@/lib/data";
import type { Action, Grille, Meta, Rappels as DonneesRappels, Rejeu } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PageRejeu() {
  let rejeu: Rejeu;
  let grille: Grille;
  let rappels: DonneesRappels;
  let meta: Meta;
  let actions: Action[];
  try {
    [rejeu, grille, rappels, meta, actions] = await Promise.all([lireRejeu(), lireGrille(), lireRappels(), lireMeta(), lireActions()]);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const ouvertes = new Set(actions.map((a) => a.id));
  const actionsOuvertes = [...new Set(rappels.rappels.map((r) => r.action))].filter((id) => ouvertes.has(id));
  return (
    <div className="space-y-6">
      <BlocRejeu rejeu={rejeu} complet clotureJours={grille.regles_contrat.cloture_jours} />
      <Rappels donnees={rappels} dateReference={meta.date_reference} actionsOuvertes={actionsOuvertes} />
      <section>
        <h2 className="font-titre border-b border-encre pb-1 text-lg font-bold uppercase">Mois par mois</h2>
        <div className="overflow-x-auto">
          <table className="chiffre mt-2 w-full border-collapse text-xs">
            <thead className="text-left uppercase text-gris">
              <tr className="border-b border-encre">
                <th className="py-1 pr-2 font-normal">Mois</th>
                <th className="py-1 pr-2 text-right font-normal">Bons</th>
                <th className="py-1 pr-2 text-right font-normal">dont jamais facturés</th>
                <th className="py-1 pr-2 text-right font-normal">€ HT jamais facturés</th>
                <th className="py-1 pr-2 text-right font-normal">Contrats J-90</th>
                <th className="py-1 pr-2 text-right font-normal">Contentieux</th>
                <th className="py-1 font-normal">Exemples</th>
              </tr>
            </thead>
            <tbody>
              {rejeu.mois.map((m) => (
                <tr key={m.mois} className="border-b border-filet">
                  <td className="py-1 pr-2">{m.mois}</td>
                  <td className="py-1 pr-2 text-right">{m.bons_signales}</td>
                  <td className="py-1 pr-2 text-right">{m.bons_jamais_factures}</td>
                  <td className="py-1 pr-2 text-right">{m.bons_jamais_factures_ht.toLocaleString("fr-FR", { minimumFractionDigits: 2 })}</td>
                  <td className="py-1 pr-2 text-right">{m.contrats_signales_j90}</td>
                  <td className="py-1 pr-2 text-right">{m.contentieux_nouveaux}</td>
                  <td className="py-1 text-gris">{[...m.exemples.bons, ...m.exemples.contrats, ...m.exemples.contentieux].join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
