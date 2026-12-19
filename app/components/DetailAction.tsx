"use client";

import { TYPES_EXPORTABLES } from "@/lib/journal-regles";
import Link from "next/link";
import type { Action } from "@/lib/types";
import { dateFr, euros, LIBELLE_NATURE, LIBELLE_TYPE, nombre } from "@/lib/format";
import { Brouillon } from "./FileDuJour";
import { Gestes } from "./Gestes";
import { useRegistre } from "./Registre";

// "Pourquoi ce montant ?" — every euro traced to its computation and its source lines.
export function DetailAction({ action: a }: { action: Action }) {
  const totalCalcul = a.calcul.reduce((s, l) => s + l.total, 0);
  const ecartCalcul = a.calcul.length > 0 && Math.abs(totalCalcul - a.montant) > 0.005;
  return (
    <article className="space-y-6">
      <Link href="/file" className="text-sm text-froid underline">← File du jour</Link>
      <header className="grid gap-4 border-b border-encre pb-4 md:grid-cols-[1fr_auto]">
        <div>
          <p className="chiffre text-xs text-gris">{a.id} · règle {a.regle}</p>
          <h1 className="font-titre text-2xl font-extrabold sm:text-3xl">{a.titre}</h1>
          <p className="mt-1">{a.raison}</p>
          <p className="mt-1 text-sm text-gris">
            {LIBELLE_TYPE[a.type]} · {a.site} · {a.client.nom} <span className="chiffre">({a.client.id})</span>
            {a.date_limite && (
              <>
                {" "}· limite <span className="chiffre">{dateFr(a.date_limite)}</span>
                {a.jours_restants !== null && <span className={`chiffre ${a.jours_restants <= 7 ? "font-bold text-vermillon" : ""}`}> (J-{a.jours_restants})</span>}
              </>
            )}
          </p>
        </div>
        <div className="md:text-right">
          <div className="chiffre text-3xl font-semibold">{euros(a.montant)} <span className="text-sm">{a.montant_base}</span></div>
          <div className="text-sm text-gris">{LIBELLE_NATURE[a.nature]} · priorité <span className="chiffre">{a.priorite}</span>/100</div>
          <div className="mt-2 md:flex md:justify-end"><Gestes action={a} /></div>
        </div>
      </header>

      <section>
        <h2 className="font-titre text-lg font-bold uppercase">Pourquoi ce montant ?</h2>
        {a.calcul.length === 0 ? (
          <p className="text-sm text-gris">Montant repris tel quel de la pièce source (voir preuves).</p>
        ) : (
          <table className="mt-2 w-full border-collapse text-sm">
            <thead className="text-left text-xs uppercase text-gris">
              <tr className="border-b border-encre">
                <th className="py-1 pr-2 font-normal">Ligne</th>
                <th className="py-1 pr-2 text-right font-normal">Qté</th>
                <th className="py-1 pr-2 text-right font-normal">Prix unitaire</th>
                <th className="py-1 pr-2 text-right font-normal">Total</th>
                <th className="hidden py-1 font-normal md:table-cell">Source</th>
              </tr>
            </thead>
            <tbody>
              {a.calcul.map((l, i) => (
                <tr key={i} className="border-b border-filet">
                  <td className="py-1 pr-2 [overflow-wrap:anywhere]">{l.libelle}<div className="chiffre text-xs text-gris md:hidden">{l.source}</div></td>
                  <td className="chiffre py-1 pr-2 text-right">{nombre(l.quantite)}</td>
                  <td className="chiffre py-1 pr-2 text-right">{euros(l.prix_unitaire)}</td>
                  <td className="chiffre py-1 pr-2 text-right">{euros(l.total)}</td>
                  <td className="chiffre hidden py-1 text-xs text-gris md:table-cell">{l.source}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="py-1 pr-2" colSpan={3}>Total calculé</td>
                <td className="chiffre py-1 pr-2 text-right">{euros(totalCalcul)}</td>
                <td className="hidden md:table-cell" />
              </tr>
            </tbody>
          </table>
        )}
        {ecartCalcul && (
          <p className="mt-1 text-sm font-bold text-vermillon">
            Écart entre le calcul ({euros(totalCalcul)}) et le montant ({euros(a.montant)}) : à vérifier avant de valider.
          </p>
        )}
      </section>

      <section>
        <h2 className="font-titre text-lg font-bold uppercase">Preuves ({a.preuves.length})</h2>
        <ul className="mt-2 space-y-3">
          {a.preuves.map((p, i) => (
            <li key={i} className="border border-filet bg-white p-3">
              <p className="chiffre text-xs [overflow-wrap:anywhere]">
                <span className="font-semibold">{p.fichier}</span> · ligne {p.ligne} · {p.id}
              </p>
              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                {Object.entries(p.champs).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="chiffre text-xs text-gris">{k}</dt>
                    <dd className="chiffre break-words">{v}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </section>

      <section id="brouillon">
        <h2 className="font-titre text-lg font-bold uppercase">Brouillon</h2>
        <div className="mt-2 border border-filet bg-white p-3"><Brouillon action={a} /></div>
      </section>

      {TYPES_EXPORTABLES.has(a.type) && a.export && (
      <section>
        <h2 className="font-titre text-lg font-bold uppercase">Ligne d’export {a.export.format}</h2>
        <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label={`Ligne d’export ${a.export.format}, défilable`}>
          <table className="chiffre border-collapse text-xs">
            <tbody>
              <tr>{a.export.colonnes.map((c) => <th key={c} className="border border-filet px-2 py-1 text-left font-semibold">{c}</th>)}</tr>
              <tr>{a.export.ligne.map((c, i) => <td key={i} className="border border-filet bg-white px-2 py-1">{c}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </section>
      )}
    </article>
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
