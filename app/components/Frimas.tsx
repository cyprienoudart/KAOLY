"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReponseOublis } from "@/app/api/frimas/route";
import type { ReponseBriefing } from "@/lib/briefing";
import {
  delaiApres,
  plusGros,
  propositionPour,
  REPLIQUES,
  sceneBriefing,
  sceneErreur,
  sceneOublis,
  sceneValide,
  sceneValideSansDetail,
  type Decide,
  type Humeur,
  type Page,
  type Piste,
} from "@/lib/frimas";
import { useRegistre } from "./Registre";
import s from "./Frimas.module.css";

type Etat = "cache" | "guette" | "dehors";

/** Once seen in this tab, the brief and the forgotten items wait behind the badge instead of opening on every reload. */
const VU = "frimas-briefing-vu";
const VU_OUBLIS = "frimas-oublis-vu";
/** "Masquer" keeps Frimas hidden in this tab until its tab is clicked again. */
const MASQUE = "frimas-masque";
/** How long the short "and there you go" line stays once typed, before Frimas goes back by itself. */
const JOIE_MS = 3200;

/** A scene, and whether it goes back behind the badge when put off ("Plus tard", Escape, another scene). */
type Scene = { pages: Page[]; garder: boolean };

const mouvementReduit = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Frimas, the right hand as a blue arcade-style spider: it peeks its head out from the right edge and speaks in a
 * game-style dialogue box (typewriter, moods, choices). Tapping it makes it react.
 */
export function Frimas() {
  const [etat, setEtat] = useState<Etat>("cache");
  const [scene, setScene] = useState<Scene | null>(null);
  const [ouverte, setOuverte] = useState(false);
  const [page, setPage] = useState(0);
  const [tape, setTape] = useState(0);
  const [file, setFile] = useState<Scene[]>([]);
  const [touche, setTouche] = useState<Humeur | null>(null);
  const [secoue, setSecoue] = useState(0);
  const [cligne, setCligne] = useState(false);
  const [salue, setSalue] = useState(0);
  const replique = useRef(0);
  /** True while a bubble is open or about to open: new scenes then wait behind the badge. */
  const occupe = useRef(false);
  const { pret, evenements, etats } = useRegistre();
  const chemin = usePathname();
  const [pistes, setPistes] = useState<Piste[]>([]);
  const [masque, setMasque] = useState(false);
  /** The page whose suggestion was already opened: it does not come back on that page. */
  const [proposeVu, setProposeVu] = useState<string | null>(null);
  // Each page's useful actions wait quietly behind the badge, never as a bubble on navigation.
  const proposition = useMemo(
    () => (proposeVu === chemin ? [] : propositionPour(chemin, plusGros(pistes, new Set(etats.keys())))),
    [chemin, pistes, etats, proposeVu],
  );
  const enAttente = file.length + (proposition.length > 0 ? 1 : 0);
  const masqueRef = useRef(false);
  const vus = useRef<number | null>(null);
  const bete = useRef<HTMLButtonElement>(null);
  const boite = useRef<HTMLElement>(null);
  const yeux = useRef<SVGGElement[]>([]);

  const courante = scene?.pages[page];
  const sceneRef = useRef<Scene | null>(null);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);
  const texte = courante?.texte ?? "";
  const fini = tape >= texte.length;

  const sortir = useCallback((sc: Scene) => {
    occupe.current = true;
    setScene(sc);
    setPage(0);
    setTape(mouvementReduit() ? sc.pages[0].texte.length : 0);
    setOuverte(true);
    setEtat("dehors");
    setSalue((n) => n + 1);
  }, []);

  const rentrer = useCallback(() => {
    occupe.current = false;
    setOuverte(false);
    setEtat("guette");
  }, []);

  /** Tells a scene now, or queues it behind the badge when a bubble is already open. */
  const annoncer = useCallback(
    (sc: Scene) => {
      if (occupe.current || masqueRef.current) setFile((f) => [...f, sc]);
      else sortir(sc);
    },
    [sortir],
  );

  // The brief: fetched once, then Frimas peeks and comes out (or waits behind a badge if already seen).
  useEffect(() => {
    let actif = true;
    const minuteries: number[] = [window.setTimeout(() => setEtat((e) => (e === "cache" ? "guette" : e)), 700)];
    fetch("/api/briefing")
      .then(async (r) => {
        const corps = await r.json();
        if (!r.ok) throw new Error(corps.erreur ?? `HTTP ${r.status}`);
        return sceneBriefing((corps as ReponseBriefing).texte);
      })
      .catch((e: Error) => sceneErreur(e.message))
      .then((pages) => {
        if (!actif) return;
        const sc = { pages, garder: true };
        if (sessionStorage.getItem(VU) === "1") return setFile((f) => [sc, ...f]);
        sessionStorage.setItem(VU, "1");
        if (occupe.current || masqueRef.current) return setFile((f) => [sc, ...f]);
        occupe.current = true;
        minuteries.push(window.setTimeout(() => sortir(sc), 1200));
      });
    return () => {
      actif = false;
      minuteries.forEach(clearTimeout);
    };
  }, [sortir]);

  // The forgotten items of the day (rappels.json): told once per tab, after the brief, else behind the badge.
  useEffect(() => {
    let actif = true;
    fetch("/api/frimas")
      .then(async (r) => {
        const corps = await r.json();
        if (!r.ok) throw new Error(corps.erreur ?? `HTTP ${r.status}`);
        setPistes((corps as ReponseOublis).pistes);
        return sceneOublis((corps as ReponseOublis).oublis);
      })
      .catch((e: Error) => sceneErreur(e.message))
      .then((pages) => {
        if (!actif || pages.length === 0) return;
        const sc = { pages, garder: true };
        if (sessionStorage.getItem(VU_OUBLIS) === "1") return setFile((f) => [...f, sc]);
        sessionStorage.setItem(VU_OUBLIS, "1");
        annoncer(sc);
      });
    return () => {
      actif = false;
    };
  }, [annoncer]);

  // A Valider just written to the journal: a short joyful line, with the amount and customer read from the data.
  useEffect(() => {
    if (!pret) return;
    const depuis = vus.current;
    vus.current = evenements.length;
    if (depuis === null) return;
    const valide = evenements.slice(depuis).findLast((e) => e.decision === "valider");
    if (!valide) return;
    fetch(`/api/frimas/${encodeURIComponent(valide.action_id)}`)
      .then(async (r) => {
        const corps = await r.json();
        if (!r.ok) throw new Error(corps.erreur ?? `HTTP ${r.status}`);
        return sceneValide(corps as Decide);
      })
      .catch((e: Error) => sceneValideSansDetail(e.message))
      .then((pages) => {
        if (masqueRef.current) return;
        const avant = sceneRef.current;
        if (occupe.current && avant?.garder) setFile((f) => [avant, ...f]);
        sortir({ pages, garder: false });
      });
  }, [pret, evenements, sortir]);

  // Hidden in this tab by "Masquer": stays hidden on reload until its tab is clicked.
  useEffect(() => {
    if (sessionStorage.getItem(MASQUE) !== "1") return;
    masqueRef.current = true;
    const t = window.setTimeout(() => setMasque(true), 0);
    return () => clearTimeout(t);
  }, []);

  // Typewriter.
  useEffect(() => {
    if (!ouverte || fini) return;
    const t = window.setTimeout(() => setTape((n) => n + 1), delaiApres(texte[tape - 1] ?? ""));
    return () => clearTimeout(t);
  }, [ouverte, fini, tape, texte]);

  // Blinks at random intervals, sometimes twice.
  useEffect(() => {
    if (mouvementReduit()) return;
    let t: number;
    const fermer = (double: boolean) => {
      setCligne(true);
      t = window.setTimeout(() => {
        setCligne(false);
        t = double ? window.setTimeout(() => fermer(false), 160) : window.setTimeout(() => fermer(Math.random() < 0.2), 2400 + Math.random() * 3200);
      }, 110);
    };
    t = window.setTimeout(() => fermer(false), 2400);
    return () => clearTimeout(t);
  }, []);

  // Eyes follow the pointer (fine pointers only), smoothed; written to the DOM, not to state.
  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches || mouvementReduit()) return;
    const cible = { x: 0, y: 0 };
    const pos = { x: 0, y: 0 };
    let image = 0;
    const suivre = (e: PointerEvent) => {
      const b = bete.current?.getBoundingClientRect();
      if (!b) return;
      const dx = e.clientX - (b.left + b.width * 0.5);
      const dy = e.clientY - (b.top + b.height * 0.6);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 300);
      cible.x = (dx / d) * 4 * k;
      cible.y = (dy / d) * 5 * k;
    };
    const boucle = () => {
      pos.x += (cible.x - pos.x) * 0.12;
      pos.y += (cible.y - pos.y) * 0.12;
      yeux.current.forEach((o) => o.setAttribute("transform", `translate(${pos.x.toFixed(2)} ${pos.y.toFixed(2)})`));
      image = requestAnimationFrame(boucle);
    };
    window.addEventListener("pointermove", suivre);
    image = requestAnimationFrame(boucle);
    return () => {
      window.removeEventListener("pointermove", suivre);
      cancelAnimationFrame(image);
    };
  }, []);

  // On a phone the box spans the width: Frimas sits on top of it, whatever its height.
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const placer = () => bete.current?.style.setProperty("--frimas-dessus", `${ouverte ? el.offsetHeight + 6 : 24}px`);
    const obs = new ResizeObserver(placer);
    obs.observe(el);
    placer();
    return () => obs.disconnect();
  }, [ouverte]);

  const suivante = useCallback(() => {
    if (!scene) return;
    if (page < scene.pages.length - 1) {
      setPage(page + 1);
      setTape(mouvementReduit() ? scene.pages[page + 1].texte.length : 0);
    } else rentrer();
  }, [scene, page, rentrer]);

  const avancer = useCallback(() => {
    if (!scene || !courante) return;
    if (!fini) return setTape(texte.length);
    if (courante.choix) return;
    suivante();
  }, [scene, courante, fini, texte, suivante]);

  /** Put off: a message goes back behind the badge, a passing line is just closed. */
  const plusTard = useCallback(() => {
    if (scene?.garder) setFile((f) => [scene, ...f]);
    rentrer();
  }, [scene, rentrer]);

  // The short joyful line closes by itself once read.
  useEffect(() => {
    if (!ouverte || !fini || scene?.garder !== false || courante?.choix) return;
    const t = window.setTimeout(rentrer, JOIE_MS);
    return () => clearTimeout(t);
  }, [ouverte, fini, scene, courante, rentrer]);

  // Space or Enter moves the dialogue on, Escape sends Frimas back, unless the user is typing elsewhere.
  useEffect(() => {
    if (!ouverte) return;
    const clavier = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement;
      const ailleurs = cible !== document.body && !boite.current?.contains(cible);
      if (e.key === "Escape") return plusTard();
      if (ailleurs || cible.tagName === "BUTTON" || cible.tagName === "A") return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        avancer();
      }
    };
    window.addEventListener("keydown", clavier);
    return () => window.removeEventListener("keydown", clavier);
  }, [ouverte, avancer, plusTard]);

  function masquer() {
    if (scene?.garder) setFile((f) => [scene, ...f]);
    rentrer();
    masqueRef.current = true;
    setMasque(true);
    sessionStorage.setItem(MASQUE, "1");
  }

  function revenir() {
    masqueRef.current = false;
    setMasque(false);
    sessionStorage.removeItem(MASQUE);
    setEtat("guette");
  }

  function toucher() {
    if (!mouvementReduit()) setSecoue((n) => n + 1);
    setTouche("surpris");
    window.setTimeout(() => setTouche("joie"), 450);
    window.setTimeout(() => setTouche(null), 1300);
    if (ouverte) return;
    const [suivant, ...reste] = file;
    if (suivant) {
      setFile(reste);
      sortir(suivant);
    } else if (proposition.length) {
      setProposeVu(chemin);
      sortir({ pages: proposition, garder: false });
    } else {
      sortir({ pages: [REPLIQUES[replique.current % REPLIQUES.length]], garder: false });
      replique.current++;
    }
  }

  const parle = ouverte && !fini && tape % 4 < 2;
  const humeur = touche ?? courante?.humeur ?? "neutre";
  const choixVisibles = ouverte && fini && courante?.choix;

  return (
    <>
      <button
        ref={bete}
        type="button"
        className={`${s.bete} ${cligne ? s.cligne : ""} ${parle ? s.parle : ""}`}
        data-etat={masque ? "cache" : etat}
        data-humeur={humeur}
        onClick={toucher}
        tabIndex={etat === "cache" || masque ? -1 : 0}
        aria-hidden={etat === "cache" || masque}
        aria-label={enAttente ? `Frimas, votre bras droit : ${enAttente} message${enAttente > 1 ? "s" : ""} en attente` : "Frimas, votre bras droit"}
      >
        <span key={`s${secoue}`} className={`${s.corps} ${secoue ? s.secoue : ""}`}>
          {enAttente > 0 && <span className={s.badge}>{enAttente}</span>}
          <svg viewBox="0 0 220 240" aria-hidden="true">
            <g className={s.respire}>
              {/* legs gripping the edge of the screen */}
              <g className={s.pattes} stroke="#1E4F9A" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none">
                <path d="M72 112 Q 44 78 20 98" />
                <path d="M64 138 Q 34 122 10 144" />
                <path d="M64 164 Q 32 176 14 202" />
                <path d="M76 190 Q 52 220 34 234" />
              </g>
              <circle cx="146" cy="144" r="84" fill="#2F7BE0" />
              <circle cx="146" cy="144" r="84" fill="none" stroke="#1E4F9A" strokeWidth="6" />
              <path d="M88 108 A 70 70 0 0 1 132 70" fill="none" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" opacity=".35" />
              <ellipse className={s.joue} cx="94" cy="166" rx="11" ry="6.5" fill="#F4A3B4" />
              <ellipse className={s.joue} cx="178" cy="166" rx="11" ry="6.5" fill="#F4A3B4" />
              <g className={s.sourcils} stroke="#0F2B3A" strokeWidth="6" strokeLinecap="round">
                <path d="M100 98 L 124 106" />
                <path d="M172 98 L 148 106" />
              </g>
              <g className={s.yeuxOuverts}>
                {[114, 158].map((x, i) => (
                  <g key={x} transform={`translate(${x} 132)`}>
                    <g className={s.paupiere}>
                      <ellipse rx="17" ry="21" fill="#FFFFFF" />
                      <g ref={(el) => void (el && (yeux.current[i] = el))}>
                        <circle r="8.5" fill="#0F2B3A" />
                        <circle cx="-3" cy="-3.5" r="2.6" fill="#FFFFFF" />
                      </g>
                    </g>
                  </g>
                ))}
              </g>
              <g className={s.yeuxJoie} fill="none" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round">
                <path d="M100 138 Q 114 120 128 138" />
                <path d="M144 138 Q 158 120 172 138" />
              </g>
              <path className={`${s.bouche} ${s.bSourire}`} d="M124 172 Q 136 182 148 172" fill="none" stroke="#0F2B3A" strokeWidth="5.5" strokeLinecap="round" />
              <path className={`${s.bouche} ${s.bRire}`} d="M120 168 Q 136 194 152 168 Z" fill="#0F2B3A" stroke="#0F2B3A" strokeWidth="4" strokeLinejoin="round" />
              <path className={`${s.bouche} ${s.bVague}`} d="M120 178 q 8 -7 16 0 t 16 0" fill="none" stroke="#0F2B3A" strokeWidth="5.5" strokeLinecap="round" />
              <ellipse className={`${s.bouche} ${s.bO}`} cx="136" cy="176" rx="7" ry="9" fill="#0F2B3A" />
              <g className={s.bParle}>
                <ellipse cx="136" cy="175" rx="11" ry="8" fill="#0F2B3A" />
                <path d="M128 168 l 3 7 l 3 -7 Z M138 168 l 3 7 l 3 -7 Z" fill="#FFFFFF" />
              </g>
            </g>
            {/* the leg that waves */}
            <g key={`m${salue}`} className={`${s.main} ${salue ? s.salue : ""}`}>
              <path d="M84 86 Q 66 40 36 34" fill="none" stroke="#1E4F9A" strokeWidth="11" strokeLinecap="round" />
            </g>
          </svg>
        </span>
      </button>

      {masque && (
        <button type="button" className={s.onglet} onClick={revenir} aria-label={`Rappeler Frimas${enAttente ? ` : ${enAttente} message${enAttente > 1 ? "s" : ""} en attente` : ""}`}>
          F{enAttente > 0 && <span className={s.badge}>{enAttente}</span>}
        </button>
      )}

      <section ref={boite} className={`${s.boite} ${ouverte ? s.la : ""}`} aria-label="Frimas, votre bras droit" aria-hidden={!ouverte} onClick={avancer}>
        <p className={s.plaque}>
          FRIMAS <small>votre bras droit</small>
        </p>
        <p className={s.texte} aria-hidden="true">
          {texte.slice(0, tape)}
          <span className={s.reste}>{texte.slice(tape)}</span>
        </p>
        <p className="sr-only" aria-live="polite">
          {ouverte ? texte : ""}
        </p>
        {choixVisibles && (
          <ul className={s.choix}>
            {courante.choix?.map((c, i) => (
              <li key={c.libelle} style={{ transitionDelay: `${i * 60}ms` }}>
                {c.href ? (
                  <Link href={c.href} onClick={rentrer} className={s.choisir}>
                    {c.libelle}
                  </Link>
                ) : (
                  <button type="button" onClick={(e) => (e.stopPropagation(), c.suite ? suivante() : plusTard())} className={s.choisir}>
                    {c.libelle}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className={s.pied}>
          <button type="button" className={s.masquer} onClick={(e) => (e.stopPropagation(), masquer())} tabIndex={ouverte ? 0 : -1}>
            Masquer Frimas
          </button>
          <span className="chiffre">
            {page + 1} / {scene?.pages.length ?? 1}
          </span>
          {!courante?.choix && (
            <button type="button" className={`${s.suite} ${fini ? s.la : ""}`} onClick={(e) => (e.stopPropagation(), avancer())} tabIndex={ouverte ? 0 : -1}>
              Suite <i className={s.fleche} />
            </button>
          )}
        </div>
      </section>
    </>
  );
}
