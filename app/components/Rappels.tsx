"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cleRappel, debut, declenches, lendemain, LIBRE, nouveaux, prendre, rappelsDuMois, retenu, type GestePrise, type Horloge, type Prise } from "@/lib/rappels";
import { dateFr, euros, jourFr, LIBELLE_TYPE, moisFr, nombre } from "@/lib/format";
import type { Rappel, Rappels as DonneesRappels } from "@/lib/types";

// Pace of the replay clock and how long a reminder stays on screen (display only, not data).
const PAS_MS = 450;
const DUREE_MS = 6000;

interface Props {
  donnees: DonneesRappels;
  /** Date the exports were frozen (meta.json): the replay is never shown as live. */
  dateReference: string;
  /** Reminded actions still open in today's queue (actions.json), linked to their page. */
  actionsOuvertes: string[];
}

// "You forgot" reminders replayed day by day: a discreet toast, one at a time, bottom right,
// closed automatically, by its button or by Escape; the clock waits while a toast is shown.
export function Rappels({ donnees, dateReference, actionsOuvertes }: Props) {
  const mois = useMemo(() => donnees.mois.map((m) => m.mois), [donnees.mois]);
  const ouvertes = useMemo(() => new Set(actionsOuvertes), [actionsOuvertes]);
  const [horloge, setHorloge] = useState<Horloge>(() => debut(mois));
  const [file, setFile] = useState<Rappel[]>(() => {
    const h = debut(mois);
    return nouveaux(rappelsDuMois(donnees.rappels, h.mois), null, h.jour);
  });
  const [lecture, setLecture] = useState(true);
  const [prise, setPrise] = useState<Prise>(LIBRE);
  const geste = (g: GestePrise) => setPrise((p) => prendre(p, g));
  const tenu = retenu(prise);
  const boutonLecture = useRef<HTMLButtonElement>(null);
  const toast = useRef<HTMLDivElement>(null);

  const duMois = useMemo(() => rappelsDuMois(donnees.rappels, horloge.mois), [donnees.rappels, horloge.mois]);
  const passes = declenches(duMois, horloge.jour).reverse();
  const totaux = donnees.mois.find((m) => m.mois === horloge.mois)?.types ?? {};
  const etiquette = `Rejeu des données au ${dateFr(dateReference)}`;

  // The clock moves one day at a time, and only once every toast of the day has been seen.
  useEffect(() => {
    if (!lecture || file.length > 0) return;
    const t = setTimeout(() => {
      const suite = lendemain(horloge, mois);
      if (!suite) {
        setLecture(false);
        return;
      }
      setHorloge(suite);
      setFile(nouveaux(rappelsDuMois(donnees.rappels, suite.mois), suite.mois === horloge.mois ? horloge.jour : null, suite.jour));
    }, PAS_MS);
    return () => clearTimeout(t);
  }, [lecture, file.length, horloge, mois, donnees.rappels]);

  // A toast closes by itself, unless the pointer or the keyboard focus is on it.
  useEffect(() => {
    if (file.length === 0 || tenu) return;
    const t = setTimeout(() => setFile((f) => f.slice(1)), DUREE_MS);
    return () => clearTimeout(t);
  }, [file, tenu]);

  const fermer = useCallback(() => {
    // Focus inside the toast would fall on <body> when it leaves: hand it back to the clock.
    if (toast.current?.contains(document.activeElement)) boutonLecture.current?.focus();
    if (file.length === 1) setPrise(LIBRE);
    setFile((f) => f.slice(1));
  }, [file.length]);

  // Escape closes the visible toast wherever the focus is; the listener lives only while a toast is shown.
  const visible = file.length > 0;
  useEffect(() => {
    if (!visible) return;
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) fermer();
    };
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [visible, fermer]);

  function ouvrir(r: Rappel) {
    setLecture(false);
    fermer();
    const cible = document.getElementById(cleRappel(r));
    if (!cible) return;
    const doux = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    cible.scrollIntoView({ block: "center", behavior: doux ? "smooth" : "auto" });
    cible.focus({ preventScroll: true });
  }

  function allerAuMois(m: string) {
    const h = { mois: m, jour: debut([m]).jour };
    setHorloge(h);
    setFile(nouveaux(rappelsDuMois(donnees.rappels, m), null, h.jour));
  }

  const courant = file[0];

  return (
    <section className="space-y-3" aria-labelledby="titre-rappels">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-encre pb-1">
        <h2 id="titre-rappels" className="font-titre text-lg font-bold uppercase">{donnees.titre}</h2>
        <span className="tampon text-vermillon">{etiquette}</span>
      </div>
      <p className="text-sm text-gris">{donnees.methode}</p>

      <div className="flex flex-wrap items-center gap-3 border border-filet bg-white p-3">
        <p className="chiffre text-sm" aria-live="off">
          Horloge du rejeu : <span className="font-semibold">{jourFr(horloge.jour)}</span>
        </p>
        <button
          ref={boutonLecture}
          type="button"
          aria-pressed={lecture}
          onClick={() => setLecture((l) => !l)}
          className="border border-encre px-2 py-0.5 text-sm font-bold hover:bg-encre hover:text-papier"
        >
          {lecture ? "Pause" : "Lecture"}
        </button>
        <label className="text-sm">
          Mois{" "}
          <select value={horloge.mois} onChange={(e) => allerAuMois(e.target.value)} className="chiffre border border-filet bg-papier px-1">
            {mois.map((m) => (
              <option key={m} value={m}>
                {moisFr(m)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Placed right after the controls so Tab reaches it; shown fixed, bottom right. The live region stays mounted. */}
      <div
        ref={toast}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        onMouseEnter={() => geste("survol")}
        onMouseLeave={() => geste("sortie")}
        onFocus={() => geste("focus")}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) geste("blur");
        }}
        className="fixed bottom-4 right-4 z-40 w-[min(24rem,calc(100vw-2rem))]"
      >
        {courant && (
          <div className="border border-encre bg-papier p-3 shadow-lg motion-safe:transition motion-safe:duration-200 motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0">
            <p className="chiffre text-[11px] uppercase text-gris">
              {etiquette} · {dateFr(courant.date)} · {LIBELLE_TYPE[courant.type]}
            </p>
            <p className="mt-1 text-sm">{courant.texte}</p>
            <p className="mt-1 text-xs text-gris">
              Pour : {courant.poste} ({courant.equipe}, {courant.site})
            </p>
            <div className="mt-2 flex items-center gap-2">
              <a
                href={`#${cleRappel(courant)}`}
                onClick={(e) => {
                  e.preventDefault();
                  ouvrir(courant);
                }}
                className="border border-encre bg-encre px-2 py-0.5 text-sm font-bold text-papier"
              >
                Ouvrir
              </a>
              <button type="button" onClick={fermer} className="px-2 py-0.5 text-sm underline">
                Fermer
              </button>
              {file.length > 1 && <span className="chiffre ml-auto text-xs text-gris">+{file.length - 1} ce jour-là</span>}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(totaux) as (keyof typeof totaux)[]).map((type) => {
          const t = totaux[type];
          if (!t) return null;
          return (
            <div key={type} className="border border-filet bg-white p-2 text-sm">
              <p className="font-bold">{LIBELLE_TYPE[type]}</p>
              <p className="chiffre">
                {nombre(t.rappels)} rappels dans le mois, {nombre(t.affiches)} listés · {euros(t.montant)} {t.montant_base}{" "}
                <span className="text-xs text-gris">(mesure)</span>
              </p>
              <p className="chiffre text-gris">
                {euros(t.euros_attendus)} attendus <span className="text-xs text-vermillon">(estimation)</span>
              </p>
            </div>
          );
        })}
      </div>

      <div>
        <h3 className="font-titre text-sm font-bold uppercase">
          Rappels partis en {moisFr(horloge.mois)}, au {dateFr(horloge.jour)} ({passes.length} sur {duMois.length} listés)
        </h3>
        {passes.length === 0 ? (
          <p className="mt-1 text-sm text-gris">Aucun rappel n&apos;est encore parti ce mois-ci.</p>
        ) : (
          <ul className="mt-1 divide-y divide-filet">
            {passes.map((r) => (
              <li key={cleRappel(r)} id={cleRappel(r)} tabIndex={-1} className="scroll-mt-24 py-2 focus:outline focus:outline-2 focus:outline-froid">
                <p className="chiffre text-xs text-gris">
                  {dateFr(r.date)} · {LIBELLE_TYPE[r.type]} · {r.regle} · {r.site}
                </p>
                <p className="text-sm">{r.texte}</p>
                <p className="text-xs">
                  Pour : {r.poste} ({r.equipe}) · seuil : {r.seuil}
                </p>
                <p className="chiffre text-xs">
                  {euros(r.montant)} {r.montant_base} <span className="text-gris">(mesure)</span> · {euros(r.euros_attendus)} attendus{" "}
                  <span className="text-vermillon">(estimation)</span>
                </p>
                <p className="text-xs">Ce qui s&apos;est passé ensuite : {r.issue}</p>
                <p className="chiffre text-xs text-gris">
                  {r.preuves.map((p) => `${p.fichier} · ligne ${p.ligne}`).join(" ; ")}
                  {ouvertes.has(r.action) && (
                    <>
                      {" · "}
                      <Link href={`/action/${encodeURIComponent(r.action)}`} className="font-bold text-froid underline">
                        encore ouverte : voir l&apos;action →
                      </Link>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-gris">
        Reproduire : <code className="chiffre">{donnees.commande}</code>
      </p>
    </section>
  );
}
