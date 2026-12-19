"use client";

import { TYPES_EXPORTABLES } from "@/lib/journal-regles";
import Link from "next/link";
import type { Action } from "@/lib/types";
import { libelleChamp } from "@/lib/file";
import { dateFr, euros, LIBELLE_NATURE, LIBELLE_TYPE, nombre } from "@/lib/format";
import { Brouillon } from "./FileDuJour";
import { Gestes } from "./Gestes";
import { useRegistre } from "./Registre";
import { Repli } from "./Repli";

// The decision first: who, how much, the draft that would leave, then Valider / Écarter.
// "Pourquoi ce montant ?" and the proofs stay one click away, folded.
export function DetailAction({ action: a }: { action: Action }) {
  const totalCalcul = a.calcul.reduce((s, l) => s + l.total, 0);
  const ecartCalcul = a.calcul.length > 0 && Math.abs(totalCalcul - a.montant) > 0.005;
  return (
    <article className="mx-auto max-w-3xl space-y-6 pb-28 md:pb-0">
      <Link href="/file" className="inline-flex min-h-11 items-center text-sm text-froid underline md:min-h-0">← File du jour</Link>
      <header className="border-b border-encre pb-4">
        <h1 className="font-titre text-2xl font-extrabold [overflow-wrap:anywhere] sm:text-3xl">
          {LIBELLE_TYPE[a.type]} — {a.client.nom}
        </h1>
        <p className="mt-1 text-sm text-gris">{a.titre}</p>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="chiffre text-3xl font-semibold sm:text-4xl">
            {euros(a.montant)} <span className="text-base font-normal">{a.montant_base}</span>
          </span>
          {a.jours_restants !== null && a.date_limite && (
            <span className={`chiffre text-sm ${a.jours_restants <= 7 ? "font-bold text-vermillon" : "text-gris"}`}>
              J-{a.jours_restants} · {dateFr(a.date_limite)}
            </span>
          )}
        </div>
        {ecartCalcul && (
          <p className="mt-2 text-sm font-bold text-vermillon">
            Écart entre le calcul ({euros(totalCalcul)}) et le montant ({euros(a.montant)}) : à vérifier avant de valider.
          </p>
        )}
      </header>

      <section id="brouillon">
        <h2 className="font-titre text-lg font-bold uppercase">Ce qui partira</h2>
        <div className="mt-2 border border-filet bg-white p-3"><Brouillon action={a} /></div>
      </section>

      <BarreDecision action={a} />

      <div>
        <Repli titre="Pourquoi ce montant ?">
          <p className="text-encre">{a.raison}</p>
          {a.calcul.length === 0 ? (
            <p className="mt-2">Montant repris tel quel de la pièce source (voir preuves).</p>
          ) : (
            <table className="mt-2 w-full border-collapse">
              <thead className="text-left text-xs uppercase">
                <tr className="border-b border-encre">
                  <th className="py-1 pr-2 font-normal">Ligne</th>
                  <th className="py-1 pr-2 text-right font-normal">Qté</th>
                  <th className="py-1 pr-2 text-right font-normal">Prix unitaire</th>
                  <th className="py-1 text-right font-normal">Total</th>
                </tr>
              </thead>
              <tbody className="text-encre">
                {a.calcul.map((l, i) => (
                  <tr key={i} className="border-b border-filet">
                    <td className="py-1 pr-2 [overflow-wrap:anywhere]">
                      {l.libelle}
                      <div className="chiffre text-xs text-gris">{l.source}</div>
                    </td>
                    <td className="chiffre py-1 pr-2 text-right">{nombre(l.quantite)}</td>
                    <td className="chiffre py-1 pr-2 text-right">{euros(l.prix_unitaire)}</td>
                    <td className="chiffre py-1 text-right">{euros(l.total)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="py-1 pr-2" colSpan={3}>Total calculé</td>
                  <td className="chiffre py-1 text-right">{euros(totalCalcul)}</td>
                </tr>
              </tbody>
            </table>
          )}
          <p className="mt-3 text-xs">
            {LIBELLE_TYPE[a.type]} · {LIBELLE_NATURE[a.nature]} · {a.site} · client <span className="chiffre">{a.client.id}</span> · priorité{" "}
            <span className="chiffre">{a.priorite}</span>/100
          </p>
          <p className="chiffre mt-1 text-xs">{a.id} · règle {a.regle}</p>
        </Repli>

        <Repli titre={`Preuves (${a.preuves.length})`}>
          <ul className="space-y-3">
            {a.preuves.map((p, i) => (
              <li key={i} className="border border-filet bg-white p-3">
                <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
                  {Object.entries(p.champs)
                    .filter(([, v]) => v !== "")
                    .map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-xs text-gris" title={k}>{libelleChamp(k)}</dt>
                        <dd className="break-words text-encre">{v}</dd>
                      </div>
                    ))}
                </dl>
                <p className="chiffre mt-2 text-xs [overflow-wrap:anywhere]">
                  {p.fichier} · ligne {p.ligne} · {p.id}
                </p>
              </li>
            ))}
          </ul>
        </Repli>

        {TYPES_EXPORTABLES.has(a.type) && a.export && (
          <Repli titre={`Ligne d’export ${a.export.format}`}>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Ligne d’export ${a.export.format}, défilable`}>
              <table className="chiffre border-collapse text-xs text-encre">
                <tbody>
                  <tr>{a.export.colonnes.map((c) => <th key={c} className="border border-filet px-2 py-1 text-left font-semibold">{c}</th>)}</tr>
                  <tr>{a.export.ligne.map((c, i) => <td key={i} className="border border-filet bg-white px-2 py-1">{c}</td>)}</tr>
                </tbody>
              </table>
            </div>
          </Repli>
        )}
      </div>
    </article>
  );
}

/** Valider / Écarter: inline on desktop, stuck to the bottom of the screen on a phone. */
function BarreDecision({ action }: { action: Action }) {
  return (
    <div className="z-20 border-t-2 border-encre bg-papier max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:p-3 max-md:shadow-[0_-4px_12px_rgba(0,0,0,0.08)] md:border-t-0 max-md:[&>div>button]:min-h-11 max-md:[&>div>button]:flex-1 max-md:[&>div>form]:w-full max-md:[&>div]:w-full">
      <Gestes action={action} />
    </div>
  );
}

export function DetailDictee({ id }: { id: string }) {
  const { dictees, statut } = useRegistre();
  const a = dictees.find((d) => d.id === id);
  if (a) return <DetailAction action={a} />;
  if (statut === "chargement") return <p className="text-gris">Lecture du journal…</p>;
  return (
    <div>
      <Link href="/file" className="text-sm text-froid underline">← File du jour</Link>
      <p className="mt-2">Action <span className="chiffre">{id}</span> introuvable dans les données ni dans le journal.</p>
    </div>
  );
}
