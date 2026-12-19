"use client";

import Link from "next/link";
import { useState } from "react";
import { euros } from "@/lib/format";
import { useRegistre } from "./Registre";

type Resultat =
  | { ok: true; n: number; tete: string }
  | { ok: false; n: number; seq: number; index: number; raison: string }
  | { erreur: string };

const court = (h?: string) => (h ? `${h.slice(0, 10)}…` : "—");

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
          <h1 className="font-titre text-2xl font-extrabold uppercase">Decision journal</h1>
          <p className="text-sm text-gris">
            Append-only, chained: each link carries the SHA-256 of the previous one. Declared actor, not authenticated (demo).
          </p>
        </div>
        <button
          type="button"
          onClick={verifier}
          disabled={envoi}
          className="border border-froid bg-froid px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {envoi ? "Checking…" : "Check integrity"}
        </button>
      </div>

      {resultat && "erreur" in resultat && <p className="border border-vermillon bg-white p-3 text-vermillon">{resultat.erreur}</p>}
      {resultat && "ok" in resultat && resultat.ok && (
        <p className="border border-billet bg-white p-3">
          <span className="tampon text-billet">Intact</span> {resultat.n} link{resultat.n > 1 ? "s" : ""} recomputed on the server ·
          head <span className="chiffre">{court(resultat.tete)}</span>
        </p>
      )}
      {resultat && "ok" in resultat && !resultat.ok && (
        <p className="border border-vermillon bg-white p-3">
          <span className="tampon text-vermillon">Broken chain</span> first broken link: #<span className="chiffre">{resultat.seq}</span> (position{" "}
          {resultat.index + 1} of {resultat.n}) — {resultat.raison}
        </p>
      )}

      {statut !== "connecte" && statut !== "chargement" && (
        <p className="text-sm text-vermillon">{message} The entries below are not chained: they live in this browser.</p>
      )}

      <table className="w-full border-collapse text-sm">
        <thead className="text-left text-xs uppercase text-gris">
          <tr className="border-b border-encre">
            <th className="py-1 pr-2 font-normal">#</th>
            <th className="py-1 pr-2 font-normal">Timestamp</th>
            <th className="py-1 pr-2 font-normal">Actor</th>
            <th className="py-1 pr-2 font-normal">Decision</th>
            <th className="py-1 pr-2 font-normal">Action</th>
            <th className="py-1 pr-2 text-right font-normal">Amount</th>
            <th className="hidden py-1 font-normal md:table-cell">prev_hash → hash</th>
          </tr>
        </thead>
        <tbody>
          {[...evenements].reverse().map((e, i) => (
            <tr key={e.hash ?? `${e.horodatage}-${i}`} className="border-b border-filet align-top">
              <td className="chiffre py-1 pr-2">{e.seq ?? "—"}</td>
              <td className="chiffre py-1 pr-2 text-xs">{new Date(e.horodatage).toLocaleString("en-GB")}</td>
              <td className="py-1 pr-2">{e.acteur}</td>
              <td className="py-1 pr-2">
                {e.decision}
                {e.motif && <div className="text-xs text-gris">Reason: {e.motif}</div>}
              </td>
              <td className="chiffre py-1 pr-2 text-xs">
                <Link href={`/action/${encodeURIComponent(e.action_id)}`} className="underline">{e.action_id}</Link>
              </td>
              <td className="chiffre py-1 pr-2 text-right">{e.montant === null ? "—" : euros(e.montant)}</td>
              <td className="chiffre hidden py-1 text-xs text-gris md:table-cell">
                {e.hash ? `${court(e.prev_hash)} → ${court(e.hash)}` : "not chained"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {evenements.length === 0 && statut !== "chargement" && <p className="py-4 text-center text-gris">No decision recorded.</p>}
    </div>
  );
}
