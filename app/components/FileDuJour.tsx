"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ActionLegere, ActionType, Site } from "@/lib/types";
import { dateFr, euros, LIBELLE_TYPE } from "@/lib/format";
import { trierFile } from "@/lib/tri";
import { Gestes } from "./Gestes";
import { useRegistre } from "./Registre";

type FiltreType = ActionType | "tous";
type FiltreSite = Site | "tous";

function csvCellule(v: string): string {
  return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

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

export function FileDuJour({ actions, dateReference }: { actions: ActionLegere[]; dateReference: string }) {
  const { etats, dictees, noter } = useRegistre();
  const [type, setType] = useState<FiltreType>("tous");
  const [site, setSite] = useState<FiltreSite>("tous");
  const [masquerTraitees, setMasquerTraitees] = useState(false);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [erreurExport, setErreurExport] = useState<string | null>(null);

  const toutes = useMemo(() => trierFile([...dictees, ...actions]), [actions, dictees]);
  const visibles = toutes.filter(
    (a) =>
      (type === "tous" || a.type === type) &&
      (site === "tous" || a.site === site) &&
      (!masquerTraitees || (etats.get(a.id) ?? "detecte") === "detecte"),
  );
  const validees = toutes.filter((a) => etats.get(a.id) === "valide");
  const formats = [...new Set(validees.map((a) => a.export.format))];

  async function exporter(format: "EBP" | "Sage") {
    setErreurExport(null);
    const lot = validees.filter((a) => a.export.format === format);
    const entetes = lot[0].export.colonnes;
    const autre = lot.find((a) => a.export.colonnes.join("|") !== entetes.join("|"));
    if (autre) {
      setErreurExport(`Colonnes ${format} différentes pour ${autre.id} : export refusé, à corriger dans data/recette.`);
      return;
    }
    const lignes = [entetes, ...lot.map((a) => a.export.ligne)].map((l) => l.map(csvCellule).join(";"));
    telecharger(`recette-${format.toLowerCase()}-${dateReference}.csv`, lignes.join("\r\n") + "\r\n");
    try {
      for (const a of lot) await noter({ action_id: a.id, decision: "exporter", montant: a.montant, payload: { format, ligne: a.export.ligne } });
    } catch (e) {
      setErreurExport((e as Error).message);
    }
  }

  const compte = (t: FiltreType) => toutes.filter((a) => (t === "tous" || a.type === t) && (site === "tous" || a.site === site)).length;

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-encre pb-3">
        <fieldset className="flex flex-wrap gap-1">
          <legend className="mb-1 text-xs uppercase text-gris">Type</legend>
          {(["tous", "bon", "relance", "renouvellement", "contentieux"] as FiltreType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              aria-pressed={type === t}
              className={`border px-2 py-1 text-sm ${type === t ? "border-encre bg-encre text-white" : "border-filet bg-white"}`}
            >
              {t === "tous" ? "Tous" : LIBELLE_TYPE[t]} <span className="chiffre text-xs">{compte(t)}</span>
            </button>
          ))}
        </fieldset>
        <fieldset className="flex gap-1">
          <legend className="mb-1 text-xs uppercase text-gris">Site</legend>
          {(["tous", "Paris", "Lyon"] as FiltreSite[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSite(s)}
              aria-pressed={site === s}
              className={`border px-2 py-1 text-sm ${site === s ? "border-encre bg-encre text-white" : "border-filet bg-white"}`}
            >
              {s === "tous" ? "Les deux" : s}
            </button>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={masquerTraitees} onChange={(e) => setMasquerTraitees(e.target.checked)} />
          Masquer les actions traitées
        </label>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {validees.length === 0 && <span className="text-sm text-gris">Validez des actions pour les exporter.</span>}
          {formats.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => exporter(f)}
              className="border border-froid px-3 py-1 text-sm font-bold text-froid hover:bg-froid hover:text-white"
            >
              Exporter {f} ({validees.filter((a) => a.export.format === f).length})
            </button>
          ))}
        </div>
      </div>
      {erreurExport && <p className="mt-2 text-sm text-vermillon">{erreurExport}</p>}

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
          {visibles.map((a) => (
            <Ligne key={a.id} action={a} ouverte={ouverte === a.id} basculer={() => setOuverte(ouverte === a.id ? null : a.id)} />
          ))}
        </tbody>
      </table>
      {visibles.length === 0 && <p className="py-6 text-center text-gris">Aucune action pour ces filtres.</p>}
    </div>
  );
}

function Ligne({ action: a, ouverte, basculer }: { action: ActionLegere; ouverte: boolean; basculer: () => void }) {
  const { etats, motifs } = useRegistre();
  const etat = etats.get(a.id) ?? "detecte";
  return (
    <>
      <tr className={`flex flex-col border-b border-filet md:table-row ${etat === "ecarte" ? "opacity-50" : ""}`}>
        <td className="chiffre py-2 pr-2 align-top">{a.priorite}</td>
        <td className="py-2 pr-2 align-top">
          <span className="text-xs uppercase text-gris">{LIBELLE_TYPE[a.type]}</span>{" "}
          <Link href={`/action/${encodeURIComponent(a.id)}`} className="font-bold hover:underline">
            {a.titre}
          </Link>
          <div className="text-gris">{a.client.nom} · {a.raison}</div>
          <button type="button" onClick={basculer} className="text-xs text-froid underline">
            {ouverte ? "Fermer le brouillon" : "Voir le brouillon"}
          </button>
          {etat === "ecarte" && motifs.get(a.id) && <div className="text-xs">Motif : {motifs.get(a.id)}</div>}
        </td>
        <td className="py-2 pr-2 align-top">{a.site}</td>
        <td className="chiffre py-2 pr-2 align-top">
          {a.jours_restants !== null ? (
            <span className={a.jours_restants <= 7 ? "font-bold text-vermillon" : ""}>J-{a.jours_restants}</span>
          ) : (
            "—"
          )}
          <div className="text-xs text-gris">{dateFr(a.date_limite)}</div>
        </td>
        <td className="chiffre whitespace-nowrap py-2 pr-2 align-top md:text-right">
          {euros(a.montant)} <span className="text-xs">{a.montant_base}</span>
        </td>
        <td className="py-2 align-top">
          <Gestes action={a} compact />
        </td>
      </tr>
      {ouverte && (
        <tr>
          <td colSpan={6} className="border-b border-filet bg-white p-3">
            <Brouillon action={a} />
          </td>
        </tr>
      )}
    </>
  );
}

export function Brouillon({ action }: { action: ActionLegere }) {
  const { brouillons, etats, noter } = useRegistre();
  const courant = brouillons.get(action.id) ?? action.brouillon;
  const [objet, setObjet] = useState(courant.objet);
  const [corps, setCorps] = useState(courant.corps);
  const [etat, setEtat] = useState<string | null>(null);
  const modifiable = (etats.get(action.id) ?? "detecte") === "detecte";
  const change = objet !== courant.objet || corps !== courant.corps;

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await noter({ action_id: action.id, decision: "brouillon", montant: null, payload: { objet, corps } });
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
          className="mt-1 block w-full border border-filet bg-papier px-2 py-1 font-[family-name:var(--font-texte)] text-sm normal-case text-encre"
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
