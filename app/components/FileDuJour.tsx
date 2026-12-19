"use client";

import Link from "next/link";
import { useState } from "react";
import { clePoste, dansFiltre, lienFile, ONGLETS, SITES, type Equipes, type Onglet, type PageFile } from "@/lib/file";
import { dateFr, euros, LIBELLE_TYPE, nombre } from "@/lib/format";
import type { Action, ActionLegere, Constat, Evenement } from "@/lib/types";
import { Gestes } from "./Gestes";
import { ACTEUR_BUREAU, useRegistre } from "./Registre";

const LIBELLE_ONGLET: Record<Onglet, string> = {
  courantes: "À traiter",
  bon: LIBELLE_TYPE.bon,
  relance: LIBELLE_TYPE.relance,
  renouvellement: LIBELLE_TYPE.renouvellement,
  devis: LIBELLE_TYPE.devis,
  garantie: LIBELLE_TYPE.garantie,
  contentieux: "Contentieux (à décider)",
  donnees: LIBELLE_TYPE.donnees,
};

function telecharger(nom: string, contenu: string) {
  // BOM so that Excel / Sage / EBP read the accents as UTF-8.
  const blob = new Blob(["\ufeff" + contenu], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  a.click();
  URL.revokeObjectURL(url);
}

export function FileDuJour({ donnees, equipes, paiementApres180j }: { donnees: PageFile; equipes: Equipes; paiementApres180j: Constat | null }) {
  const { etats, dictees, integrer, pret } = useRegistre();
  const [erreurExport, setErreurExport] = useState<string | null>(null);
  const { onglet, site, equipe, poste, page, pages, total, comptes, totaux, parPoste, lignes, exportables } = donnees;
  const filtre = { onglet, site, equipe, poste };

  // Dictated bons live in the journal: shown on top of the first page of matching tabs.
  const dicteesVisibles: Action[] = page === 1 ? dictees.filter((d) => dansFiltre(d, filtre)) : [];
  // Only bons produce an invoice line (the server refuses the rest); dictated bons are bons.
  // Both lists are limited to the team, post and site shown: the export follows the filters.
  const exportable = new Set([...exportables, ...dictees.filter((d) => dansFiltre(d, { ...filtre, onglet: "bon" })).map((d) => d.id)]);
  const validees = [...etats].filter(([id, e]) => e === "valide" && exportable.has(id)).map(([id]) => id);
  const ongletExportable = (onglet === "courantes" || onglet === "bon") && exportable.size > 0;

  async function exporter(format: "Sage" | "EBP") {
    setErreurExport(null);
    try {
      const r = await fetch("/api/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ format, ids: validees, acteur: ACTEUR_BUREAU }),
      });
      const corps = await r.json();
      if (!r.ok) throw new Error(corps.erreur ?? `Export : erreur ${r.status}`);
      // The server already wrote one "exporter" entry per line in the file.
      integrer(...(corps.entrees as Evenement[]));
      telecharger(corps.nom, corps.csv);
      const refusees = corps.refusees as { id: string; erreur: string }[];
      if (refusees.length > 0) setErreurExport(`${refusees.length} ligne(s) non exportée(s) : ${refusees.map((x) => `${x.id} (${x.erreur})`).join(" · ")}`);
    } catch (e) {
      setErreurExport((e as Error).message);
    }
  }

  const bouton = (actif: boolean) => `border px-2 py-1 text-sm ${actif ? "border-encre bg-encre text-white" : "border-filet bg-white"}`;

  return (
    <div>
      <nav aria-label="Équipe et poste" className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <Link href={lienFile({ onglet, site })} aria-current={equipe === null ? "page" : undefined} className={bouton(equipe === null)}>
          Toutes les équipes
        </Link>
        {equipes.map((g) => (
          <div key={g.equipe} className="flex flex-wrap items-center gap-1">
            <Link
              href={lienFile({ onglet, site, equipe: g.equipe })}
              aria-current={equipe === g.equipe && poste === null ? "page" : undefined}
              className={bouton(equipe === g.equipe && poste === null)}
            >
              {g.equipe}
            </Link>
            {g.postes.map((p) => (
              <Link
                key={p.poste}
                href={lienFile({ onglet, site, equipe: g.equipe, poste: p.poste })}
                aria-current={poste === p.poste ? "page" : undefined}
                className={`${bouton(poste === p.poste)} text-xs`}
              >
                {p.poste} <span className="chiffre">{parPoste[clePoste(g.equipe, p.poste)] ?? 0}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      {equipe !== null && (
        <p className="mb-3 text-sm">
          <span className="chiffre font-bold">{nombre(totaux.nb)}</span> actions
          {site !== "tous" && <> à {site}</>} · <span className="chiffre font-bold">{euros(totaux.euros_attendus)}</span> TTC attendus
          {totaux.montants.map((m) => (
            <span key={m.base}>
              {" "}· <span className="chiffre">{euros(m.montant)}</span> {m.base} en jeu
            </span>
          ))}
          <span className="text-gris"> · source : actions.json, routage equipes.json</span>
        </p>
      )}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-encre pb-3">
        <nav aria-label="Type" className="flex flex-wrap gap-1">
          {ONGLETS.map((o) => (
            <Link key={o} href={lienFile({ ...filtre, onglet: o })} aria-current={onglet === o ? "page" : undefined} className={bouton(onglet === o)}>
              {LIBELLE_ONGLET[o]} <span className="chiffre text-xs">{comptes[o]}</span>
            </Link>
          ))}
        </nav>
        <nav aria-label="Site" className="flex gap-1">
          {SITES.map((s) => (
            <Link key={s} href={lienFile({ ...filtre, site: s })} aria-current={site === s ? "page" : undefined} className={bouton(site === s)}>
              {s === "tous" ? "Les deux sites" : s}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!ongletExportable ? null : validees.length === 0 ? (
            <span className="text-sm text-gris">Validez des bons pour les exporter.</span>
          ) : (
            (["Sage", "EBP"] as const).map((f) => (
              <button
                key={f}
                type="button"
                disabled={!pret}
                onClick={() => exporter(f)}
                className="border border-froid px-3 py-1 text-sm font-bold text-froid hover:bg-froid hover:text-white disabled:opacity-50"
              >
                Exporter {f === "Sage" ? "Sage (Paris)" : "EBP (Lyon)"}
              </button>
            ))
          )}
        </div>
      </div>
      {erreurExport && <p className="mt-2 text-sm text-vermillon">{erreurExport}</p>}
      {onglet === "contentieux" && (
        <p className="mt-2 text-sm text-gris">
          Créances de plus de 180 jours : décision attendue, pas d’encaissement compté.
          {paiementApres180j && (
            <>
              {" "}Historique mesuré : {nombre(paiementApres180j.chiffre)} {paiementApres180j.unite} payées ensuite. {paiementApres180j.definition}
              {" "}Source : fuites.json, constat {paiementApres180j.id}.
            </>
          )}
        </p>
      )}

      <table className="mt-2 w-full border-collapse text-sm">
        <thead className="hidden text-left text-xs uppercase text-gris md:table-header-group">
          <tr className="border-b border-encre">
            <th className="py-1 pr-2 font-normal">Prio</th>
            <th className="py-1 pr-2 font-normal">Action</th>
            <th className="py-1 pr-2 font-normal">Site</th>
            <th className="py-1 pr-2 font-normal">Échéance</th>
            <th className="py-1 pr-2 text-right font-normal">Montant</th>
            <th className="py-1 font-normal">Décision</th>
          </tr>
        </thead>
        <tbody>
          {[...dicteesVisibles, ...lignes].map((a) => (
            <Ligne key={a.id} action={a} />
          ))}
        </tbody>
      </table>
      {total === 0 && dicteesVisibles.length === 0 && <p className="py-6 text-center text-gris">Aucune action pour ces filtres.</p>}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={lienFile(filtre, page - 1)} className="text-froid underline">← Page précédente</Link> : <span />}
          <span className="chiffre text-gris">
            Page {page} / {pages} · {total} actions
          </span>
          {page < pages ? <Link href={lienFile(filtre, page + 1)} className="text-froid underline">Page suivante →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}

function Ligne({ action: a }: { action: ActionLegere }) {
  const { etats, motifs } = useRegistre();
  const etat = etats.get(a.id) ?? "detecte";
  return (
    <tr className={`flex flex-col border-b border-filet md:table-row ${etat === "ecarte" || etat === "perte" ? "opacity-50" : ""}`}>
      <td className="chiffre py-2 pr-2 align-top">{a.priorite}</td>
      <td className="py-2 pr-2 align-top">
        <span className="text-xs uppercase text-gris">{LIBELLE_TYPE[a.type]}</span>{" "}
        <Link href={`/action/${encodeURIComponent(a.id)}`} className="font-bold hover:underline">
          {a.titre}
        </Link>
        <div className="text-gris">{a.client.nom} · {a.raison}</div>
        <Link href={`/action/${encodeURIComponent(a.id)}#brouillon`} className="inline-block py-2 text-xs text-froid underline md:py-0">
          Preuves et brouillon
        </Link>
        {motifs.get(a.id) && <div className="text-xs">Motif : {motifs.get(a.id)}</div>}
      </td>
      <td className="py-2 pr-2 align-top">{a.site}</td>
      <td className="chiffre py-2 pr-2 align-top">
        {a.jours_restants !== null ? <span className={a.jours_restants <= 7 ? "font-bold text-vermillon" : ""}>J-{a.jours_restants}</span> : "—"}
        {a.date_limite && <div className="text-xs text-gris">{dateFr(a.date_limite)}</div>}
      </td>
      <td className="chiffre whitespace-nowrap py-2 pr-2 align-top md:text-right">
        {euros(a.montant)} <span className="text-xs">{a.montant_base}</span>
      </td>
      <td className="py-2 align-top">
        <Gestes action={a} compact />
      </td>
    </tr>
  );
}

export function Brouillon({ action }: { action: Pick<Action, "id" | "brouillon"> }) {
  const { brouillons, pret } = useRegistre();
  if (!pret) return <p className="text-sm text-gris">Chargement du journal…</p>;
  // Mounted once the journal is read, and re-mounted when the saved draft changes: the fields
  // always start from the latest journal draft, never from the default seen before loading.
  const courant = brouillons.get(action.id) ?? action.brouillon;
  return <FormBrouillon key={`${courant.objet}\u0000${courant.corps}`} id={action.id} courant={courant} />;
}

function FormBrouillon({ id, courant }: { id: string; courant: { objet: string; corps: string } }) {
  const { etats, noter } = useRegistre();
  const [objet, setObjet] = useState(courant.objet);
  const [corps, setCorps] = useState(courant.corps);
  const [etat, setEtat] = useState<string | null>(null);
  const modifiable = (etats.get(id) ?? "detecte") === "detecte";
  const change = objet !== courant.objet || corps !== courant.corps;

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await noter({ action_id: id, decision: "brouillon", montant: null, payload: { objet, corps } });
          setEtat("Brouillon enregistré.");
        } catch (err) {
          setEtat((err as Error).message);
        }
      }}
    >
      <label className="block text-xs uppercase text-gris">
        Objet
        <input
          value={objet}
          onChange={(e) => setObjet(e.target.value)}
          disabled={!modifiable}
          className="mt-1 block w-full border border-filet bg-papier px-2 py-1 text-sm normal-case text-encre"
        />
      </label>
      <label className="block text-xs uppercase text-gris">
        Texte
        <textarea
          value={corps}
          onChange={(e) => setCorps(e.target.value)}
          disabled={!modifiable}
          rows={8}
          className="mt-1 block w-full border border-filet bg-papier px-2 py-1 text-sm normal-case text-encre"
        />
      </label>
      <div className="flex items-center gap-3">
        {modifiable ? (
          <button type="submit" disabled={!change} className="border border-encre px-3 py-1 text-sm disabled:opacity-40">
            Enregistrer le brouillon
          </button>
        ) : (
          <span className="text-xs text-gris">Décision prise : le brouillon est figé.</span>
        )}
        {etat && <span className="text-sm">{etat}</span>}
      </div>
    </form>
  );
}
