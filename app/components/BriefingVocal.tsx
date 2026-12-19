"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReponseBriefing } from "@/lib/briefing";

type Etat = { phase: "chargement" } | { phase: "erreur"; message: string } | { phase: "pret"; briefing: ReponseBriefing };
type Premium = { premium: boolean; restant_jour: number };

const rien = () => () => {};
const voixDisponible = () => "speechSynthesis" in window;

// Chrome cuts a long utterance after about 15 s: the brief is queued sentence by sentence.
function phrases(parole: string): string[] {
  return parole.split(/(?<=[.:])\s+/).filter((p) => p.trim().length > 0);
}

function voixFrancaise(): SpeechSynthesisVoice | undefined {
  const voix = window.speechSynthesis.getVoices();
  return voix.find((v) => v.lang === "fr-FR") ?? voix.find((v) => v.lang.toLowerCase().startsWith("fr"));
}

/** « Écouter le briefing » : the CEO's morning brief, read aloud by the browser (Web Speech API) or, behind the « Voix premium » switch, by ElevenLabs, and shown as text. */
export function BriefingVocal() {
  const [etat, setEtat] = useState<Etat>({ phase: "chargement" });
  const [lecture, setLecture] = useState(false);
  const supporte = useSyncExternalStore(rien, voixDisponible, () => true);
  const enCours = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [premiumDispo, setPremiumDispo] = useState(false);
  const [premium, setPremium] = useState(false);
  const [avis, setAvis] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    fetch("/api/briefing")
      .then(async (r) => {
        const corps = await r.json();
        if (!actif) return;
        if (!r.ok) setEtat({ phase: "erreur", message: corps.erreur ?? `HTTP ${r.status}` });
        else setEtat({ phase: "pret", briefing: corps as ReponseBriefing });
      })
      .catch((e: Error) => actif && setEtat({ phase: "erreur", message: `Briefing injoignable : ${e.message}` }));
    fetch("/api/voix")
      .then(async (r) => {
        const corps = (await r.json()) as Premium;
        if (actif) setPremiumDispo(r.ok && corps.premium);
      })
      .catch((e: Error) => actif && setAvis(`Voix premium injoignable : ${e.message}`));
    return () => {
      actif = false;
      audio.current?.pause();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function ecouter(parole: string) {
    const synth = window.speechSynthesis;
    synth.cancel();
    const jeton = ++enCours.current;
    const voix = voixFrancaise();
    const liste = phrases(parole);
    liste.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.lang = "fr-FR";
      if (voix) u.voice = voix;
      if (i === liste.length - 1) u.onend = () => jeton === enCours.current && setLecture(false);
      u.onerror = () => jeton === enCours.current && setLecture(false);
      synth.speak(u);
    });
    setLecture(true);
  }

  async function ecouterPremium(parole: string) {
    const jeton = ++enCours.current;
    setAvis(null);
    setLecture(true);
    try {
      const r = await fetch("/api/voix", { method: "POST" });
      if (jeton !== enCours.current) return;
      if (!r.ok) {
        const corps = await r.json();
        setAvis(`Voix premium indisponible, voix du navigateur à la place : ${corps.erreur ?? `HTTP ${r.status}`}`);
        if (supporte) ecouter(parole);
        else setLecture(false);
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      if (jeton !== enCours.current) return URL.revokeObjectURL(url);
      const a = new Audio(url);
      audio.current = a;
      const fin = () => {
        URL.revokeObjectURL(url);
        if (jeton === enCours.current) setLecture(false);
      };
      a.onended = fin;
      a.onerror = () => {
        fin();
        setAvis("Lecture du son premium impossible dans ce navigateur.");
      };
      await a.play();
    } catch (e) {
      if (jeton !== enCours.current) return;
      setAvis(`Voix premium interrompue, voix du navigateur à la place : ${(e as Error).message}`);
      if (supporte) ecouter(parole);
      else setLecture(false);
    }
  }

  function arreter() {
    enCours.current++;
    audio.current?.pause();
    audio.current = null;
    if (supporte) window.speechSynthesis.cancel();
    setLecture(false);
  }

  return (
    <section className="border border-encre bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-titre text-lg font-bold uppercase">Briefing du matin</h2>
        {etat.phase === "pret" && (supporte || premiumDispo) && (
          <div className="flex flex-wrap items-center gap-3">
          {premiumDispo && (
            <label className="flex items-center gap-2 text-sm uppercase">
              <input type="checkbox" role="switch" checked={premium} onChange={(e) => setPremium(e.target.checked)} disabled={lecture} />
              Voix premium
            </label>
          )}
          <button
            type="button"
            onClick={() => (lecture ? arreter() : premium ? ecouterPremium(etat.briefing.parole) : ecouter(etat.briefing.parole))}
            aria-pressed={lecture}
            className={`font-titre px-4 py-2 font-bold uppercase text-papier ${lecture ? "bg-vermillon" : "bg-encre"}`}
          >
            {lecture ? "■ Arrêter" : "▶ Écouter le briefing"}
          </button>
          </div>
        )}
      </div>
      {avis && <p role="status" className="mt-2 text-sm text-vermillon">{avis}</p>}
      {etat.phase === "chargement" && <p className="mt-2 text-sm text-gris">Préparation du briefing…</p>}
      {etat.phase === "erreur" && <p className="chiffre mt-2 text-sm text-vermillon">{etat.message}</p>}
      {etat.phase === "pret" && (
        <>
          {!supporte && !premium && <p className="mt-2 text-sm text-vermillon">Lecture vocale indisponible dans ce navigateur : le texte est ci-dessous.</p>}
          <p className="mt-2 max-w-4xl">{etat.briefing.texte}</p>
          <p className="mt-2 text-xs text-gris">
            {etat.briefing.source.origine === "llm"
              ? `Mis en phrases par ${etat.briefing.source.fournisseur} · ${etat.briefing.source.modele} ; chaque chiffre vérifié contre brief.json.`
              : `Texte du gabarit, chiffres de brief.json sans retouche ; ${etat.briefing.source.motif}.`}
          </p>
        </>
      )}
    </section>
  );
}
