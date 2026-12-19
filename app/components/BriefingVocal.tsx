"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReponseBriefing } from "@/lib/briefing";

type Etat = { phase: "chargement" } | { phase: "erreur"; message: string } | { phase: "pret"; briefing: ReponseBriefing };

const rien = () => () => {};
const voixDisponible = () => "speechSynthesis" in window;

// Chrome cuts a long utterance after about 15 s: the brief is queued sentence by sentence.
function phrases(parole: string): string[] {
  return parole.split(/(?<=[.:])\s+/).filter((p) => p.trim().length > 0);
}

function voixAnglaise(): SpeechSynthesisVoice | undefined {
  const voix = window.speechSynthesis.getVoices();
  return voix.find((v) => v.lang === "en-GB") ?? voix.find((v) => v.lang.toLowerCase().startsWith("en"));
}

/** "Listen to the brief": the CEO's morning brief, read aloud (Web Speech API) and shown as text. */
export function BriefingVocal() {
  const [etat, setEtat] = useState<Etat>({ phase: "chargement" });
  const [lecture, setLecture] = useState(false);
  const supporte = useSyncExternalStore(rien, voixDisponible, () => true);
  const enCours = useRef(0);

  useEffect(() => {
    let actif = true;
    fetch("/api/briefing")
      .then(async (r) => {
        const corps = await r.json();
        if (!actif) return;
        if (!r.ok) setEtat({ phase: "erreur", message: corps.erreur ?? `HTTP ${r.status}` });
        else setEtat({ phase: "pret", briefing: corps as ReponseBriefing });
      })
      .catch((e: Error) => actif && setEtat({ phase: "erreur", message: `Brief unreachable: ${e.message}` }));
    return () => {
      actif = false;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function ecouter(parole: string) {
    const synth = window.speechSynthesis;
    synth.cancel();
    const jeton = ++enCours.current;
    const voix = voixAnglaise();
    const liste = phrases(parole);
    liste.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.lang = "en-GB";
      if (voix) u.voice = voix;
      if (i === liste.length - 1) u.onend = () => jeton === enCours.current && setLecture(false);
      u.onerror = () => jeton === enCours.current && setLecture(false);
      synth.speak(u);
    });
    setLecture(true);
  }

  function arreter() {
    enCours.current++;
    window.speechSynthesis.cancel();
    setLecture(false);
  }

  return (
    <section className="border border-encre bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-titre text-lg font-bold uppercase">Morning brief</h2>
        {etat.phase === "pret" && supporte && (
          <button
            type="button"
            onClick={() => (lecture ? arreter() : ecouter(etat.briefing.parole))}
            aria-pressed={lecture}
            className={`font-titre px-4 py-2 font-bold uppercase text-papier ${lecture ? "bg-vermillon" : "bg-encre"}`}
          >
            {lecture ? "■ Stop" : "▶ Listen to the brief"}
          </button>
        )}
      </div>
      {etat.phase === "chargement" && <p className="mt-2 text-sm text-gris">Preparing the brief…</p>}
      {etat.phase === "erreur" && <p className="chiffre mt-2 text-sm text-vermillon">{etat.message}</p>}
      {etat.phase === "pret" && (
        <>
          {!supporte && <p className="mt-2 text-sm text-vermillon">Speech is not available in this browser: the text is below.</p>}
          <p className="mt-2 max-w-4xl">{etat.briefing.texte}</p>
          <p className="mt-2 text-xs text-gris">
            {etat.briefing.source.origine === "llm"
              ? `Phrased by ${etat.briefing.source.fournisseur} · ${etat.briefing.source.modele}; every figure checked against brief.json.`
              : `Template text, figures from brief.json untouched; ${etat.briefing.source.motif}.`}
          </p>
        </>
      )}
    </section>
  );
}
