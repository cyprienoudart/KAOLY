"use client";

import { useState } from "react";
import { dateFr, euros } from "@/lib/format";
import type { EvenementMoteur, Site } from "@/lib/types";
import { Gestes } from "./Gestes";

const SOURCE: Record<EvenementMoteur["source"], string> = { mail: "Email", teams: "Teams", appel: "Missed call" };
const URGENCE: Record<number, string> = { 1: "normal", 2: "real disruption", 3: "urgent" };

export interface Execution {
  evenement: EvenementMoteur;
  duree_ms: number;
  jetons: number | null;
}

const enDirect = (x: Execution) =>
  `live · ${(x.duree_ms / 1000).toFixed(1)} s · ${x.jetons === null ? "tokens not counted by the provider" : `${x.jetons} tokens`}`;

async function lancer(corps: { id: string } | { texte: string; site: Site }): Promise<Execution> {
  const r = await fetch("/api/moteur", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  const reponse = await r.json();
  if (!r.ok) throw new Error(reponse.erreur ?? `Engine: error ${r.status}`);
  return reponse as Execution;
}

function Ligne({ nom, valeur }: { nom: string; valeur: unknown }) {
  if (valeur === null || (Array.isArray(valeur) && valeur.length === 0)) return null;
  return (
    <div className="contents">
      <dt className="chiffre text-xs text-gris">{nom}</dt>
      <dd className="chiffre break-words text-xs">{typeof valeur === "string" ? valeur : JSON.stringify(valeur)}</dd>
    </div>
  );
}

// One prepared piece of work: who it goes to, why, the proof lines, the draft, the check, the decision.
// Generic over the engine contract, so any card the engine writes in that format shows here.
export function CarteEvenement({ evenement, provenance }: { evenement: EvenementMoteur; provenance: string }) {
  const [direct, setDirect] = useState<Execution | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const e = direct?.evenement ?? evenement;
  const { llm, verification } = e;

  async function relancer() {
    setErreur(null);
    setEnvoi(true);
    try {
      setDirect(await lancer({ id: evenement.id }));
    } catch (x) {
      setErreur((x as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <article className="border border-filet bg-white p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="chiffre text-xs text-gris">
            {SOURCE[e.source]} · {dateFr(e.date)} · {e.site} · {e.id}
          </p>
          <h3 className="font-titre text-lg font-bold">{e.client_nom ?? "Sender not matched in the CRM"}</h3>
          <p className="text-sm">
            {e.type_regle ?? llm?.type ?? "type to read"} → <span className="font-bold">{e.poste || "role to find"}</span>
            {e.equipe && <span className="text-gris"> · {e.equipe}</span>}
          </p>
        </div>
        <div className="text-right">
          {e.euros_en_jeu !== null ? (
            <>
              <p className="chiffre text-xl font-semibold">{euros(e.euros_en_jeu)} <span className="text-xs font-normal text-gris">ex VAT at stake</span></p>
              {e.euros_detail && <p className="max-w-64 text-xs text-gris">{e.euros_detail.formule}</p>}
            </>
          ) : (
            <p className="text-xs text-gris">no proven amount</p>
          )}
          {llm && <p className="text-sm">urgency <span className="chiffre">{llm.urgence}</span> ({URGENCE[llm.urgence]})</p>}
        </div>
      </header>

      <details className="mt-3">
        <summary className="cursor-pointer text-sm">Proof: the message and its file</summary>
        <p className="mt-2 whitespace-pre-wrap border-l-2 border-filet pl-3 text-sm">{e.texte}</p>
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
          <Ligne nom="source" valeur={e.preuve && `${e.preuve.fichier} · row ${e.preuve.ligne}`} />
          <Ligne nom="amount" valeur={e.euros_detail && e.euros_detail.sources.map((s) => `${s.fichier} · row ${s.ligne}`).join(" ; ")} />
          <Ligne nom="customer" valeur={e.client_id} />
          <Ligne nom="ids cited" valeur={e.ids_cites} />
          <Ligne nom="contract" valeur={e.dossier.contrat} />
          <Ligne nom="invoice" valeur={e.dossier.facture} />
          <Ligne nom="quote" valeur={e.dossier.devis} />
          <Ligne nom="jobs" valeur={e.dossier.interventions} />
          <Ligne nom="thread" valeur={e.dossier.fil} />
        </dl>
      </details>

      {llm ? (
        <section className="mt-3 space-y-2">
          <p className="chiffre text-xs text-gris">Read and written by {llm.fournisseur} · {llm.modele}</p>
          <p className="text-sm"><span className="text-gris">Request:</span> {llm.demande}</p>
          {llm.equipement && <p className="text-sm"><span className="text-gris">Equipment:</span> {llm.equipement}</p>}
          <p className="text-sm"><span className="text-gris">To prepare:</span> {llm.action_preparee}</p>
          <div>
            <p className="text-xs uppercase text-gris">Draft (nothing is sent)</p>
            <p className="mt-1 whitespace-pre-wrap border border-filet bg-papier p-2 text-sm">{llm.brouillon}</p>
          </div>
          {verification === null ? (
            <p className="text-sm font-bold text-vermillon">Not checked: the checker has not run on this draft yet.</p>
          ) : (
            <p className={`text-sm ${verification.ok ? "text-billet" : "text-vermillon"}`}>
              {verification.ok
                ? "Checked by the code: 0 number outside the file (every number, id, date and time in the text exists in the file)."
                : `Refused by the checker, ${verification.rejets.length} rejection${verification.rejets.length > 1 ? "s" : ""}: ${verification.rejets.join(" · ")}`}
            </p>
          )}
        </section>
      ) : (
        <p className="mt-3 text-sm text-gris">Sorted by the rules alone: the LLM pass has not run on this event yet.</p>
      )}

      <footer className="mt-3 flex flex-wrap items-center gap-3 border-t border-filet pt-3">
        <span className={`chiffre text-xs ${direct ? "font-bold text-froid" : "text-gris"}`}>
          {direct ? enDirect(direct) : provenance}
        </span>
        {evenement.pre_calcule && (
          <button type="button" disabled={envoi} onClick={relancer} className="border border-encre px-3 py-1 text-sm hover:bg-filet disabled:opacity-50">
            {envoi ? "Engine running…" : "Rerun the engine"}
          </button>
        )}
        {evenement.pre_calcule && <Gestes action={{ id: e.id, type: "evenement", montant: e.euros_en_jeu }} compact />}
        {erreur && (
          <span className="text-sm text-vermillon">
            {erreur}
            {evenement.llm && " The precomputed result stays on screen."}
          </span>
        )}
      </footer>
    </article>
  );
}

export function CollerMail() {
  const [texte, setTexte] = useState("");
  const [site, setSite] = useState<Site>("Paris");
  const [resultat, setResultat] = useState<Execution | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function soumettre() {
    setErreur(null);
    setEnvoi(true);
    try {
      setResultat(await lancer({ texte, site }));
    } catch (x) {
      setErreur((x as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="border border-encre bg-white p-4">
      <h2 className="font-titre text-lg font-bold uppercase">Paste an email</h2>
      <p className="text-sm text-gris">A new email goes through the same chain, live: reading, role, draft, check.</p>
      <form
        className="mt-2 space-y-2"
        onSubmit={(x) => {
          x.preventDefault();
          soumettre();
        }}
      >
        <textarea
          value={texte}
          onChange={(x) => setTexte(x.target.value)}
          rows={5}
          maxLength={4000}
          aria-label="Email text"
          placeholder="Hello, our cold room has been at 9 °C since this morning…"
          className="w-full border border-encre bg-white p-2 text-sm"
        />
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">
            Site{" "}
            <select value={site} onChange={(x) => setSite(x.target.value as Site)} className="border border-encre bg-white px-2 py-1">
              <option value="Paris">Paris</option>
              <option value="Lyon">Lyon</option>
            </select>
          </label>
          <button type="submit" disabled={envoi || texte.trim().length < 20} className="border border-froid bg-froid px-3 py-1 text-sm font-bold text-white disabled:opacity-50">
            {envoi ? "Engine running…" : "Run the engine"}
          </button>
          {erreur && <span className="text-sm text-vermillon">{erreur}</span>}
        </div>
      </form>
      {resultat && (
        <div className="mt-3">
          <CarteEvenement key={resultat.evenement.id} evenement={resultat.evenement} provenance={enDirect(resultat)} />
        </div>
      )}
    </section>
  );
}
