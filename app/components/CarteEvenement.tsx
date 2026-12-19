"use client";

import { useState } from "react";
import { dateFr, euros } from "@/lib/format";
import type { EvenementMoteur, Site } from "@/lib/types";
import { Gestes } from "./Gestes";

const SOURCE: Record<EvenementMoteur["source"], string> = { mail: "Mail", teams: "Teams", appel: "Appel manqué" };
const URGENCE: Record<number, string> = { 1: "normale", 2: "gêne réelle", 3: "urgente" };

export interface Execution {
  evenement: EvenementMoteur;
  duree_ms: number;
  jetons: number | null;
}

const enDirect = (x: Execution) =>
  `en direct · ${(x.duree_ms / 1000).toFixed(1)} s · ${x.jetons === null ? "jetons non comptés par le fournisseur" : `${x.jetons} jetons`}`;

async function lancer(corps: { id: string } | { texte: string; site: Site }): Promise<Execution> {
  const r = await fetch("/api/moteur", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  const reponse = await r.json();
  if (!r.ok) throw new Error(reponse.erreur ?? `Moteur : erreur ${r.status}`);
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
          <h3 className="font-titre text-lg font-bold">{e.client_nom ?? "Expéditeur non rapproché du CRM"}</h3>
          <p className="text-sm">
            {e.type_regle ?? llm?.type ?? "type à lire"} → <span className="font-bold">{e.poste || "poste à trouver"}</span>
            {e.equipe && <span className="text-gris"> · {e.equipe}</span>}
          </p>
        </div>
        <div className="text-right">
          {e.euros_en_jeu !== null ? (
            <>
              <p className="chiffre text-xl font-semibold">{euros(e.euros_en_jeu)} <span className="text-xs font-normal text-gris">HT en jeu</span></p>
              {e.euros_detail && <p className="max-w-64 text-xs text-gris">{e.euros_detail.formule}</p>}
            </>
          ) : (
            <p className="text-xs text-gris">aucun montant prouvé</p>
          )}
          {llm && <p className="text-sm">urgence <span className="chiffre">{llm.urgence}</span> ({URGENCE[llm.urgence]})</p>}
        </div>
      </header>

      <details className="mt-3">
        <summary className="cursor-pointer text-sm">Preuve : le message et son dossier</summary>
        <p className="mt-2 whitespace-pre-wrap border-l-2 border-filet pl-3 text-sm">{e.texte}</p>
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
          <Ligne nom="source" valeur={e.preuve && `${e.preuve.fichier} · ligne ${e.preuve.ligne}`} />
          <Ligne nom="montant" valeur={e.euros_detail && e.euros_detail.sources.map((s) => `${s.fichier} · ligne ${s.ligne}`).join(" ; ")} />
          <Ligne nom="client" valeur={e.client_id} />
          <Ligne nom="ids cités" valeur={e.ids_cites} />
          <Ligne nom="contrat" valeur={e.dossier.contrat} />
          <Ligne nom="facture" valeur={e.dossier.facture} />
          <Ligne nom="devis" valeur={e.dossier.devis} />
          <Ligne nom="interventions" valeur={e.dossier.interventions} />
          <Ligne nom="fil" valeur={e.dossier.fil} />
        </dl>
      </details>

      {llm ? (
        <section className="mt-3 space-y-2">
          <p className="chiffre text-xs text-gris">Lu et rédigé par {llm.fournisseur} · {llm.modele}</p>
          <p className="text-sm"><span className="text-gris">Demande :</span> {llm.demande}</p>
          {llm.equipement && <p className="text-sm"><span className="text-gris">Équipement :</span> {llm.equipement}</p>}
          <p className="text-sm"><span className="text-gris">À préparer :</span> {llm.action_preparee}</p>
          <div>
            <p className="text-xs uppercase text-gris">Brouillon (rien n’est envoyé)</p>
            <p className="mt-1 whitespace-pre-wrap border border-filet bg-papier p-2 text-sm">{llm.brouillon}</p>
          </div>
          {verification === null ? (
            <p className="text-sm font-bold text-vermillon">Non vérifié : le vérificateur n’a pas encore tourné sur ce brouillon.</p>
          ) : (
            <p className={`text-sm ${verification.ok ? "text-billet" : "text-vermillon"}`}>
              {verification.ok
                ? "Vérifié par le code : 0 nombre hors dossier (chaque nombre, id, date et heure du texte existe dans le dossier)."
                : `Refusé par le vérificateur, ${verification.rejets.length} rejet${verification.rejets.length > 1 ? "s" : ""} : ${verification.rejets.join(" · ")}`}
            </p>
          )}
        </section>
      ) : (
        <p className="mt-3 text-sm text-gris">Classé par les règles seules : la passe LLM n’a pas encore tourné sur cet événement.</p>
      )}

      <footer className="mt-3 flex flex-wrap items-center gap-3 border-t border-filet pt-3">
        <span className={`chiffre text-xs ${direct ? "font-bold text-froid" : "text-gris"}`}>
          {direct ? enDirect(direct) : provenance}
        </span>
        {evenement.pre_calcule && (
          <button type="button" disabled={envoi} onClick={relancer} className="border border-encre px-3 py-1 text-sm hover:bg-filet disabled:opacity-50">
            {envoi ? "Moteur en cours…" : "Relancer le moteur"}
          </button>
        )}
        {evenement.pre_calcule && <Gestes action={{ id: e.id, type: "evenement", montant: e.euros_en_jeu }} compact />}
        {erreur && (
          <span className="text-sm text-vermillon">
            {erreur}
            {evenement.llm && " Le résultat pré-calculé reste affiché."}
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
      <h2 className="font-titre text-lg font-bold uppercase">Coller un mail</h2>
      <p className="text-sm text-gris">Un mail nouveau passe par la même chaîne, en direct : lecture, poste, brouillon, vérification.</p>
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
          aria-label="Texte du mail"
          placeholder="Bonjour, notre chambre froide est à 9 °C depuis ce matin…"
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
            {envoi ? "Moteur en cours…" : "Lancer le moteur"}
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
