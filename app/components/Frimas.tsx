"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReponseBriefing } from "@/lib/briefing";
import { delaiApres, REPLIQUES, sceneBriefing, sceneErreur, type Humeur, type Page } from "@/lib/frimas";
import s from "./Frimas.module.css";

type Etat = "cache" | "guette" | "dehors";

/** Once seen in this tab, the brief waits behind a badge instead of opening on every reload. */
const VU = "frimas-briefing-vu";

const mouvementReduit = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Frimas, the right hand as a blue arcade-style spider: it peeks its head out from the right edge and speaks in a
 * game-style dialogue box (typewriter, moods, choices). Tapping it makes it react.
 */
export function Frimas() {
  const [etat, setEtat] = useState<Etat>("cache");
  const [scene, setScene] = useState<Page[] | null>(null);
  const [ouverte, setOuverte] = useState(false);
  const [page, setPage] = useState(0);
  const [tape, setTape] = useState(0);
  const [enAttente, setEnAttente] = useState<Page[] | null>(null);
  const [touche, setTouche] = useState<Humeur | null>(null);
  const [secoue, setSecoue] = useState(0);
  const [cligne, setCligne] = useState(false);
  const [salue, setSalue] = useState(0);
  const briefing = useRef<Page[] | null>(null);
  const replique = useRef(0);
  const bete = useRef<HTMLButtonElement>(null);
  const boite = useRef<HTMLElement>(null);
  const yeux = useRef<SVGGElement[]>([]);

  const courante = scene?.[page];
  const texte = courante?.texte ?? "";
  const fini = tape >= texte.length;

  const sortir = useCallback((pages: Page[]) => {
    setScene(pages);
    setPage(0);
    setTape(mouvementReduit() ? pages[0].texte.length : 0);
    setOuverte(true);
    setEtat("dehors");
    setSalue((n) => n + 1);
  }, []);

  const rentrer = useCallback(() => {
    setOuverte(false);
    setEtat("guette");
  }, []);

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
        briefing.current = pages;
        const dejaVu = sessionStorage.getItem(VU) === "1";
        if (dejaVu) setEnAttente(pages);
        else {
          sessionStorage.setItem(VU, "1");
          minuteries.push(window.setTimeout(() => sortir(pages), 1200));
        }
      });
    return () => {
      actif = false;
      minuteries.forEach(clearTimeout);
    };
  }, [sortir]);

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

  const avancer = useCallback(() => {
    if (!scene || !courante) return;
    if (!fini) return setTape(texte.length);
    if (courante.choix) return;
    if (page < scene.length - 1) {
      setPage(page + 1);
      setTape(mouvementReduit() ? scene[page + 1].texte.length : 0);
    } else rentrer();
  }, [scene, courante, fini, texte, page, rentrer]);

  const plusTard = useCallback(() => {
    if (briefing.current && scene === briefing.current) setEnAttente(briefing.current);
    rentrer();
  }, [scene, rentrer]);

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

  function toucher() {
    if (!mouvementReduit()) setSecoue((n) => n + 1);
    setTouche("surpris");
    window.setTimeout(() => setTouche("joie"), 450);
    window.setTimeout(() => setTouche(null), 1300);
    if (ouverte) return;
    if (enAttente) {
      setEnAttente(null);
      sortir(enAttente);
    } else {
      sortir([REPLIQUES[replique.current % REPLIQUES.length]]);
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
        data-etat={etat}
        data-humeur={humeur}
        onClick={toucher}
        tabIndex={etat === "cache" ? -1 : 0}
        aria-hidden={etat === "cache"}
        aria-label={enAttente ? "Frimas, votre bras droit : un message vous attend" : "Frimas, votre bras droit"}
      >
        <span key={`s${secoue}`} className={`${s.corps} ${secoue ? s.secoue : ""}`}>
          {enAttente && <span className={s.badge}>1</span>}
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
                  <button type="button" onClick={(e) => (e.stopPropagation(), plusTard())} className={s.choisir}>
                    {c.libelle}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className={s.pied}>
          <span className="chiffre">
            {page + 1} / {scene?.length ?? 1}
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
