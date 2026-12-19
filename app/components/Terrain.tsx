"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Action, Evenement } from "@/lib/types";
import { euros, nombre } from "@/lib/format";
import { ACTEUR_DICTEE_SUFFIXE } from "@/lib/journal-regles";
import { ACTEUR_TERRAIN, useRegistre } from "./Registre";
import { Repli } from "./Repli";

// Minimal typing of the Web Speech API (not in TypeScript's DOM lib).
interface Reconnaissance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type ConstructeurReconnaissance = new () => Reconnaissance;

function constructeur(): ConstructeurReconnaissance | null {
  const w = window as unknown as { SpeechRecognition?: ConstructeurReconnaissance; webkitSpeechRecognition?: ConstructeurReconnaissance };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface Resultat {
  action: Action;
  inclus: string[];
  non_chiffre: string[];
  journal: "ecrit" | "non_connecte";
  entree?: Evenement;
}

const GROS = "min-h-16 w-full px-4 text-lg font-bold";

/** The bon being closed, when the page knows it (link from a bon, or the real example loaded). */
export type BonConcerne = { bon: string; client: string; lieu: string | null; contrat: string | null } | { introuvable: string };

function EnTete({ concerne }: { concerne: BonConcerne }) {
  if ("introuvable" in concerne) return <p className="text-sm text-gris">Bon {concerne.introuvable} introuvable : dictez le compte rendu, le client sera reconnu.</p>;
  return (
    <section aria-label="Bon concerné" className="border-l-4 border-froid bg-white px-4 py-3">
      <p className="text-xs uppercase text-gris">Bon {concerne.bon}</p>
      <p className="text-xl font-bold [overflow-wrap:anywhere]">{concerne.client}</p>
      {(concerne.lieu || concerne.contrat) && (
        <p className="text-base text-gris">{[concerne.lieu, concerne.contrat && `contrat ${concerne.contrat}`].filter(Boolean).join(" · ")}</p>
      )}
    </section>
  );
}

export function Terrain({ concerne = null }: { concerne?: BonConcerne | null }) {
  const { integrer, pret } = useRegistre();
  const [texte, setTexte] = useState("");
  const [ecoute, setEcoute] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [exempleBon, setExempleBon] = useState<BonConcerne | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [candidats, setCandidats] = useState<{ id: string; nom: string; site: string }[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const reco = useRef<Reconnaissance | null>(null);
  const zoneResultat = useRef<HTMLElement | null>(null);
  const zoneErreur = useRef<HTMLDivElement | null>(null);
  const tropCourt = texte.trim().length < 10;
  const enTete = exempleBon ?? concerne;

  // On a phone the outcome (bon or error) lands below the fold: bring it into view and give it focus.
  useEffect(() => {
    const zone = resultat ? zoneResultat.current : erreur ? zoneErreur.current : null;
    if (!zone) return;
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    zone.scrollIntoView({ behavior: reduit ? "auto" : "smooth", block: "start" });
    zone.focus({ preventScroll: true });
  }, [resultat, erreur]);

  function dicter() {
    setErreur(null);
    if (ecoute) {
      reco.current?.stop();
      return;
    }
    const C = constructeur();
    if (!C) {
      setErreur("Dictée vocale non disponible dans ce navigateur : tapez le compte rendu ci-dessous.");
      return;
    }
    const r = new C();
    r.lang = "fr-FR";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      let ajout = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) ajout += e.results[i][0].transcript;
      if (ajout) setTexte((t) => (t ? `${t} ${ajout.trim()}` : ajout.trim()));
    };
    r.onerror = (e) => setErreur(`Dictée interrompue : ${e.error}`);
    r.onend = () => setEcoute(false);
    reco.current = r;
    setSource(null);
    r.start();
    setEcoute(true);
  }

  async function exemple() {
    setErreur(null);
    const r = await fetch("/api/exemple");
    const corps = await r.json();
    if (!r.ok) {
      setErreur(corps.erreur);
      return;
    }
    setTexte(corps.texte);
    setSource(`${corps.source.fichier}, ligne ${corps.source.ligne} (${corps.source.id})`);
    const champs = corps.source.champs as Record<string, string | undefined>;
    setExempleBon(champs.Client ? { bon: corps.source.id, client: champs.Client, lieu: null, contrat: null } : null);
    setResultat(null);
  }

  async function envoyer() {
    setErreur(null);
    setCandidats([]);
    setResultat(null);
    setEnvoi(true);
    try {
      const r = await fetch("/api/dictee", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texte, acteur: ACTEUR_TERRAIN }) });
      const corps = await r.json();
      if (!r.ok) {
        setErreur(corps.erreur ?? `Erreur ${r.status}`);
        if (corps.candidats) setCandidats(corps.candidats);
        return;
      }
      const res = corps as Resultat;
      // The server already wrote the bon in the shared journal; without Redis it stays in this browser.
      integrer(
        res.entree ?? {
          horodatage: new Date().toISOString(),
          acteur: ACTEUR_TERRAIN + ACTEUR_DICTEE_SUFFIXE,
          action_id: res.action.id,
          decision: "dictee",
          montant: res.action.montant,
          payload: res.action,
        },
      );
      setResultat(res);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnvoi(false);
    }
  }


  return (
    <div className="mx-auto max-w-md space-y-4 text-[18px]">
      <h1 className="font-titre text-2xl font-extrabold uppercase">Clôturer le bon</h1>

      {enTete && <EnTete concerne={enTete} />}

      <div className="flex flex-col items-center gap-3 py-2">
        <button
          type="button"
          onClick={dicter}
          aria-pressed={ecoute}
          aria-label={ecoute ? "Arrêter la dictée" : "Dicter le compte rendu"}
          className={`flex h-36 w-36 items-center justify-center rounded-full border-4 text-white shadow-lg ${ecoute ? "animate-pulse border-vermillon bg-vermillon motion-reduce:animate-none" : "border-froid bg-froid"}`}
        >
          {ecoute ? (
            <span aria-hidden="true" className="block h-12 w-12 rounded-sm bg-white" />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-16 w-16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8" />
            </svg>
          )}
        </button>
        <p className="text-lg font-bold">{ecoute ? "Touchez pour arrêter" : "Dites ce que vous avez fait"}</p>
      </div>
      <p role="status" className="text-base font-bold text-vermillon">
        {ecoute ? "J’écoute… parlez, puis touchez « Arrêter la dictée »." : ""}
      </p>

      <label className="block text-sm uppercase text-gris">
        Compte rendu (ou tapez-le)
        <textarea
          value={texte}
          onChange={(e) => {
            setTexte(e.target.value);
            setSource(null);
            setExempleBon(null);
          }}
          rows={6}
          className="mt-1 block w-full border-2 border-encre bg-white p-3 text-[18px] normal-case text-encre"
          placeholder="Chez …, armoire froide : condensateur de démarrage remplacé, 1 h 20 sur place."
        />
      </label>
      {source && (
        <Repli titre="D’où vient ce texte ?">
          <p className="chiffre text-xs [overflow-wrap:anywhere]">Texte libre réel : {source}</p>
        </Repli>
      )}

      <button
        type="button"
        onClick={envoyer}
        disabled={envoi || !pret || tropCourt}
        aria-describedby={tropCourt ? "terrain-aide" : undefined}
        className={`${GROS} border-2 border-encre bg-encre text-white disabled:opacity-40`}
      >
        {envoi ? "Lecture du compte rendu…" : "Clôturer et chiffrer ce bon"}
      </button>
      {tropCourt && (
        <p id="terrain-aide" className="text-sm text-gris">
          Dictez ou tapez le compte rendu (au moins une phrase) pour pouvoir clôturer.
        </p>
      )}
      <p role="status" className="sr-only">{envoi ? "Lecture du compte rendu en cours." : ""}</p>

      <button type="button" onClick={exemple} className={`${GROS} border-2 border-encre bg-white text-encre`}>
        Exemple : un vrai bon de Lyon
      </button>

      {erreur && (
        <div ref={zoneErreur} tabIndex={-1} role="alert" className="scroll-mt-4 border-2 border-vermillon bg-white p-3 text-base text-vermillon">
          {erreur}
          {candidats.length > 0 && (
            <ul className="mt-2 text-sm text-encre">
              {candidats.map((c) => (
                <li key={c.id}>
                  Candidat : {c.nom} <span className="chiffre">({c.id}, {c.site})</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {resultat && (
        <section ref={zoneResultat} tabIndex={-1} aria-label="Bon clôturé" className="scroll-mt-4 border-2 border-billet bg-white p-3 text-base">
          <p className="mb-2 font-bold text-billet"><span aria-hidden="true">✓ </span>Bon clôturé et chiffré</p>
          <p className="text-xs uppercase text-gris">{resultat.action.site} · {resultat.action.client.id}</p>
          <p className="font-bold">{resultat.action.client.nom}</p>
          <p className="text-sm">{resultat.action.raison}</p>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {resultat.action.calcul.map((l, i) => (
                <tr key={i} className="border-b border-filet">
                  <td className="py-1 pr-2">{l.libelle}</td>
                  <td className="chiffre py-1 text-right whitespace-nowrap">{nombre(l.quantite)} × {euros(l.prix_unitaire)}</td>
                  <td className="chiffre py-1 pl-2 text-right whitespace-nowrap">{euros(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {resultat.inclus.length > 0 && (
            <ul className="mt-2 bg-jaune p-2 text-sm">
              {resultat.inclus.map((s) => <li key={s}>Inclus : {s}</li>)}
            </ul>
          )}
          {resultat.non_chiffre.length > 0 && (
            <ul className="mt-2 text-sm text-vermillon">
              {resultat.non_chiffre.map((s) => <li key={s}>À compléter : {s}</li>)}
            </ul>
          )}
          <p className="chiffre mt-2 text-right text-xl font-semibold">{euros(resultat.action.montant)} HT</p>
          <p className="text-xs text-gris">Montant calculé par la grille 2026 et le catalogue, pas par l’IA.</p>
          <p className="mt-2 text-sm">
            {resultat.journal === "ecrit" ? "Inscrit au journal partagé, dans la file à facturer." : "Journal non connecté : gardé dans ce navigateur seulement."}
          </p>
          <Link href="/file?type=bon" className={`${GROS} mt-3 flex items-center justify-center border-2 border-billet text-billet`}>
            Voir dans la file à facturer →
          </Link>
        </section>
      )}
    </div>
  );
}
