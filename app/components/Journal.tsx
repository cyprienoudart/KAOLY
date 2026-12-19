"use client";

import Link from "next/link";
import { useState } from "react";
import { euros } from "@/lib/format";
import { LIBELLE_DECISION } from "@/lib/libelles";
import type { Evenement } from "@/lib/types";
import { Repli } from "./Repli";
import { useRegistre } from "./Registre";

type Resultat =
  | { ok: true; n: number; tete: string }
  | { ok: false; n: number; seq: number; index: number; raison: string }
  | { erreur: string };

const court = (h?: string) => (h ? `${h.slice(0, 10)}…` : "—");
const quand = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

/** Chain fields of one entry: kept one click away, never on the surface. */
function DetailTechnique({ e }: { e: Evenement }) {
  return (
    <Repli titre="Détail technique">
      <dl className="chiffre space-y-0.5 text-xs [overflow-wrap:anywhere]">
        <div>
          <dt className="inline">N° </dt>
          <dd className="inline">{e.seq ?? "—"}</dd>
        </div>
        <div>
          <dt className="inline">Action </dt>
          <dd className="inline">
            <Link href={`/action/${encodeURIComponent(e.action_id)}`} className="underline">{e.action_id}</Link>
          </dd>
        </div>
        <div>
          <dt className="inline">Horodatage </dt>
          <dd className="inline">{e.horodatage}</dd>
        </div>
        <div>
          <dt className="inline">prev_hash → hash </dt>
          <dd className="inline">{e.hash ? `${court(e.prev_hash)} → ${court(e.hash)}` : "non chaîné (gardé dans ce navigateur)"}</dd>
        </div>
      </dl>
    </Repli>
  );
}

export function Journal() {
  const { statut, message, evenements } = useRegistre();
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function verifier() {
    setEnvoi(true);
    setResultat(null);
    try {
      const r = await fetch("/api/journal/verifier", { method: "POST" });
      setResultat((await r.json()) as Resultat);
    } catch (e) {
      setResultat({ erreur: (e as Error).message });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-encre pb-2">
        <div>
          <h1 className="font-titre text-2xl font-extrabold uppercase">Journal des décisions</h1>
          <p className="text-sm text-gris">Chaque décision validée s’inscrit ici, sans retour possible.</p>
        </div>
        <button
          type="button"
          onClick={verifier}
          disabled={envoi}
          className="min-h-11 border border-froid bg-froid px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {envoi ? "Vérification…" : "Vérifier l’intégrité"}
        </button>
      </div>

      {resultat && "erreur" in resultat && (
        <p className="text-sm">
          <span title={resultat.erreur} tabIndex={0} className="inline-flex cursor-help items-center gap-2 rounded-full border border-filet bg-white px-3 py-1 text-gris">
            <span aria-hidden className="h-2 w-2 rounded-full bg-jaune" />
            Vérification impossible en démo locale
          </span>
        </p>
      )}
      {resultat && "ok" in resultat && resultat.ok && (
        <p className="border border-billet bg-white p-3">
          <span className="tampon text-billet">Intègre</span> {resultat.n} décision{resultat.n > 1 ? "s" : ""} recalculée{resultat.n > 1 ? "s" : ""}, aucune modifiée.
          <span className="chiffre block text-xs text-gris">tête {court(resultat.tete)}</span>
        </p>
      )}
      {resultat && "ok" in resultat && !resultat.ok && (
        <p className="border border-vermillon bg-white p-3">
          <span className="tampon text-vermillon">Chaîne cassée</span> à la décision n° <span className="chiffre">{resultat.seq}</span> ({resultat.index + 1} sur{" "}
          {resultat.n}) — {resultat.raison}
        </p>
      )}

      {statut !== "connecte" && statut !== "chargement" && (
        <p className="chiffre text-xs font-normal text-gris">{message} Les entrées ci-dessous ne sont pas chaînées : elles vivent dans ce navigateur.</p>
      )}

      {evenements.length === 0 && statut !== "chargement" ? (
        <p className="border border-dashed border-filet bg-white px-4 py-8 text-center text-gris">
          Aucune décision encore. Elles s’inscrivent ici dès que vous validez.
        </p>
      ) : (
        <ol className="divide-y divide-filet border-y border-encre">
          {[...evenements].reverse().map((e, i) => (
            <li key={e.hash ?? `${e.horodatage}-${i}`} className="grid gap-x-4 py-2 md:grid-cols-[9rem_10rem_1fr_9rem] md:items-baseline">
              <span className="chiffre text-xs text-gris">{quand(e.horodatage)}</span>
              <span className="text-sm">{e.acteur}</span>
              <span>
                <span className="font-semibold">{LIBELLE_DECISION[e.decision]}</span>
                {e.motif && <span className="block text-sm text-gris">Motif : {e.motif}</span>}
              </span>
              <span className="chiffre text-lg md:text-right">{e.montant === null ? "—" : euros(e.montant)}</span>
              <div className="md:col-span-4">
                <DetailTechnique e={e} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
