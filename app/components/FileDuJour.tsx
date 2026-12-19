"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { clePoste, dansFiltre, lienFile, ONGLETS, SITES, type Equipes, type LigneFile, type Onglet, type VueFile } from "@/lib/file";
import { euros, LIBELLE_TYPE, nombre } from "@/lib/format";
import type { Action, Constat, Evenement } from "@/lib/types";
import { Estime } from "./Estime";
import { Gestes } from "./Gestes";
import { ListePaginee } from "./ListePaginee";
import { ACTEUR_BUREAU, useRegistre } from "./Registre";
import { Repli } from "./Repli";

const LIBELLE_ONGLET: Record<Onglet, string> = {
  courantes: "À traiter",
  bon: LIBELLE_TYPE.bon,
  relance: LIBELLE_TYPE.relance,
  renouvellement: LIBELLE_TYPE.renouvellement,
  devis: LIBELLE_TYPE.devis,
  garantie: LIBELLE_TYPE.garantie,
  contentieux: "Contentieux",
  donnees: LIBELLE_TYPE.donnees,
};

/** Deadline shown on a row only when it is close: the order of the queue already says the rest. */
const JOURS_URGENT = 7;

const EXPLICATION_ATTENDU =
  "Encaissement attendu si l’action est faite aujourd’hui : montant × taux mesuré sur l’historique (paiement des bons, acceptation des devis, gain de la relance…). Détail dans chaque action.";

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

export function FileDuJour({ donnees, equipes, paiementApres180j }: { donnees: VueFile; equipes: Equipes; paiementApres180j: Constat | null }) {
  const { etats, dictees, integrer, pret } = useRegistre();
  const router = useRouter();
  const [erreurExport, setErreurExport] = useState<string | null>(null);
  const { onglet, site, equipe, poste, total, comptes, totaux, parPoste, lignes, exportables } = donnees;
  const filtre = { onglet, site, equipe, poste };

  // Dictated bons live in the journal: shown on top of the matching tabs.
  const dicteesVisibles: Action[] = dictees.filter((d) => dansFiltre(d, filtre));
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

  const pastille = (actif: boolean) =>
    `inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border px-3 text-sm md:min-h-9 ${actif ? "border-encre bg-encre text-white" : "border-filet bg-white hover:border-encre"}`;
  const menu = "min-h-11 w-full border border-filet bg-white px-2 text-sm md:min-h-9 md:w-auto";
  // The team menu carries the post too: the links from « À signer » point to ?equipe=…&poste=….
  const valeurDestinataire = lienFile({ onglet, site, equipe, poste });

  return (
    <div>
      <nav aria-label="Type" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 md:mx-0 md:flex-wrap md:px-0">
        {ONGLETS.map((o) => (
          <Link key={o} href={lienFile({ ...filtre, onglet: o })} aria-current={onglet === o ? "page" : undefined} className={pastille(onglet === o)}>
            {LIBELLE_ONGLET[o]} <span className="chiffre text-xs opacity-70">{nombre(comptes[o])}</span>
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-2 border-b border-encre pb-3 md:flex-row md:flex-wrap md:items-center md:gap-3">
        <label className="flex flex-col gap-1 text-xs text-gris md:flex-row md:items-center md:gap-2">
          Équipe
          <select aria-label="Équipe ou poste" value={valeurDestinataire} onChange={(e) => router.push(e.target.value)} className={menu}>
            <option value={lienFile({ onglet, site })}>Toutes les équipes</option>
            {equipes.map((g) => (
              <optgroup key={g.equipe} label={g.equipe}>
                <option value={lienFile({ onglet, site, equipe: g.equipe })}>Toute l’équipe {g.equipe}</option>
                {g.postes.map((p) => (
                  <option key={p.poste} value={lienFile({ onglet, site, equipe: g.equipe, poste: p.poste })}>
                    {p.poste} ({nombre(parPoste[clePoste(g.equipe, p.poste)] ?? 0)})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-gris md:flex-row md:items-center md:gap-2">
          Site
          <select value={lienFile({ ...filtre })} onChange={(e) => router.push(e.target.value)} className={menu}>
            {SITES.map((s) => (
              <option key={s} value={lienFile({ ...filtre, site: s })}>
                {s === "tous" ? "Les deux sites" : s}
              </option>
            ))}
          </select>
        </label>
        {ongletExportable && (
          <div className="flex gap-2 md:ml-auto">
            {validees.length === 0 ? (
              <button type="button" disabled title="Validez des bons pour les exporter." className="min-h-11 flex-1 cursor-not-allowed border border-filet px-3 text-sm text-gris md:min-h-9 md:flex-none">
                Exporter
              </button>
            ) : (
              (["Sage", "EBP"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={!pret}
                  onClick={() => exporter(f)}
                  className="min-h-11 flex-1 border border-froid px-3 text-sm font-bold text-froid hover:bg-froid hover:text-white disabled:opacity-50 md:min-h-9 md:flex-none"
                >
                  Exporter {f === "Sage" ? "Sage (Paris)" : "EBP (Lyon)"} · <span className="chiffre">{validees.length}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
      {equipe !== null && (
        <p className="mt-2 text-sm">
          <span className="chiffre font-bold">{nombre(totaux.nb)}</span> actions
          {site !== "tous" && <> à {site}</>} · <span className="chiffre font-bold">{euros(totaux.euros_attendus)}</span> TTC attendus
          <Estime explication={EXPLICATION_ATTENDU} />
        </p>
      )}
      {erreurExport && <p className="mt-2 text-sm text-vermillon">{erreurExport}</p>}
      {onglet === "contentieux" && (
        <div className="mt-2">
          <p className="text-sm">Créances de plus de 180 jours : décision attendue, pas d’encaissement compté.</p>
          {paiementApres180j && (
            <Repli titre="Pourquoi pas de relance ?">
              Historique mesuré : {nombre(paiementApres180j.chiffre)} {paiementApres180j.unite} payées ensuite. {paiementApres180j.definition}
            </Repli>
          )}
        </div>
      )}

      {total === 0 && dicteesVisibles.length === 0 ? (
        <p className="py-10 text-center text-gris">Rien à traiter ici. Changez de type, d’équipe ou de site.</p>
      ) : (
        <div className="mt-1 max-md:[&>ul]:divide-y-0">
          <ListePaginee key={valeurDestinataire} items={[...dicteesVisibles, ...lignes]} cle={(a) => a.id} rendre={(a) => <Ligne action={a} />} />
        </div>
      )}
    </div>
  );
}

function Ligne({ action: a }: { action: LigneFile }) {
  const { etats, motifs } = useRegistre();
  const etat = etats.get(a.id) ?? "detecte";
  const urgent = a.jours_restants !== null && a.jours_restants <= JOURS_URGENT;
  const motif = motifs.get(a.id);
  return (
    <div
      className={`relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 transition-colors hover:bg-white max-md:my-2 max-md:border max-md:border-filet max-md:bg-white max-md:p-3 md:grid-cols-[minmax(0,1fr)_11rem_3.5rem_9.5rem_15rem] md:items-center md:px-2 md:py-2.5 ${etat === "ecarte" || etat === "perte" ? "opacity-50" : ""}`}
    >
      <div className="col-start-1 row-start-1 min-w-0">
        <Link
          href={`/action/${encodeURIComponent(a.id)}`}
          title={a.titre}
          className="font-bold [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline"
        >
          {a.client.nom}
        </Link>
        {motif && <div className="truncate text-xs text-gris">Motif : {motif}</div>}
      </div>
      <div className="col-start-1 row-start-2 text-sm text-gris md:col-start-2 md:row-start-1">
        {LIBELLE_TYPE[a.type]} <span className="md:hidden">· {a.site}</span>
      </div>
      <div className="chiffre col-start-2 row-start-2 text-right text-sm md:col-start-3 md:row-start-1 md:text-left">
        {urgent && <span className="font-bold text-vermillon">J-{a.jours_restants}</span>}
      </div>
      <div className="chiffre col-start-2 row-start-1 whitespace-nowrap text-right font-semibold md:col-start-4">
        {euros(a.montant)} <span className="text-xs font-normal text-gris">{a.montant_base}</span>
      </div>
      <div className="relative z-10 col-span-2 row-start-3 mt-2 md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:justify-self-end max-md:[&>div>button]:min-h-11 max-md:[&>div>button]:flex-1 max-md:[&>div]:w-full">
        <Gestes action={a} compact />
      </div>
    </div>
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
