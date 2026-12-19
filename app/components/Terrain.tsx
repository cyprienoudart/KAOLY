"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { Action, Evenement } from "@/lib/types";
import { euros, nombre } from "@/lib/format";
import { ACTEUR_DICTEE_SUFFIXE } from "@/lib/journal-regles";
import { ACTEUR_TERRAIN, useRegistre } from "./Registre";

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

export function Terrain() {
  const { integrer, pret } = useRegistre();
  const [texte, setTexte] = useState("");
  const [ecoute, setEcoute] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [candidats, setCandidats] = useState<{ id: string; nom: string; site: string }[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const reco = useRef<Reconnaissance | null>(null);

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

      <button
        type="button"
        onClick={dicter}
        className={`${GROS} border-2 ${ecoute ? "border-vermillon bg-vermillon text-white" : "border-froid bg-froid text-white"}`}
      >
        {ecoute ? "■ Arrêter la dictée" : "● Dites ce que vous avez fait"}
      </button>

      <label className="block text-sm uppercase text-gris">
        Compte rendu (ou tapez-le)
        <textarea
          value={texte}
          onChange={(e) => {
            setTexte(e.target.value);
            setSource(null);
          }}
          rows={6}
          className="mt-1 block w-full border-2 border-encre bg-white p-3 text-[18px] normal-case text-encre"
          placeholder="Chez …, armoire froide : condensateur de démarrage remplacé, 1 h 20 sur place."
        />
      </label>
      {source && <p className="chiffre text-xs text-gris">Texte libre réel : {source}</p>}

      <button type="button" onClick={exemple} className={`${GROS} border-2 border-encre bg-white text-encre`}>
        Exemple : un vrai bon de Lyon
      </button>

      <button
        type="button"
        onClick={envoyer}
        disabled={envoi || !pret || texte.trim().length < 10}
        className={`${GROS} border-2 border-encre bg-encre text-white disabled:opacity-40`}
      >
        {envoi ? "Lecture du compte rendu…" : "Clôturer et chiffrer ce bon"}
      </button>

      {erreur && (
        <div role="alert" className="border-2 border-vermillon bg-white p-3 text-base text-vermillon">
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
        <section className="border-2 border-encre bg-white p-3 text-base">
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
