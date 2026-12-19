"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

export interface Entree {
  chemin: string;
  libelle: string;
  /** One glyph for the mobile tab bar. */
  signe: string;
}

/** The four questions the CEO opens the app for; everything else sits behind « Plus ». */
export const PRINCIPALES: readonly Entree[] = [
  { chemin: "/", libelle: "Ce matin", signe: "☀" },
  { chemin: "/bras-droit", libelle: "À signer", signe: "✎" },
  { chemin: "/file", libelle: "File du jour", signe: "☰" },
  { chemin: "/terrain", libelle: "Terrain", signe: "⚒" },
];

export const SECONDAIRES: readonly Entree[] = [
  { chemin: "/rattrapage", libelle: "Rattrapage", signe: "↺" },
  { chemin: "/croissance", libelle: "Croissance", signe: "↗" },
  { chemin: "/regles", libelle: "Règles", signe: "§" },
  { chemin: "/documents", libelle: "Documents", signe: "▤" },
  { chemin: "/journal", libelle: "Journal", signe: "≡" },
  { chemin: "/preuves", libelle: "Preuves", signe: "✓" },
];

export function estActive(chemin: string, courant: string): boolean {
  return chemin === "/" ? courant === "/" : courant === chemin || courant.startsWith(`${chemin}/`);
}

/** « Plus » menu: a native <details> (keyboard and no-JS friendly), closed on Escape, outside click and navigation. */
export function MenuPlus({ vers = "bas", className = "" }: { vers?: "bas" | "haut"; className?: string }) {
  const courant = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  const actif = SECONDAIRES.some((e) => estActive(e.chemin, courant));

  useEffect(() => {
    ref.current?.removeAttribute("open");
  }, [courant]);

  useEffect(() => {
    const fermer = (ev: Event) => {
      const d = ref.current;
      if (!d?.open) return;
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !d.contains(ev.target as Node)) d.removeAttribute("open");
    };
    document.addEventListener("keydown", fermer);
    document.addEventListener("pointerdown", fermer);
    return () => {
      document.removeEventListener("keydown", fermer);
      document.removeEventListener("pointerdown", fermer);
    };
  }, []);

  return (
    <details ref={ref} className={`relative ${className}`}>
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center gap-1 hover:text-encre ${actif ? "text-encre" : ""}`}
        aria-label="Plus de pages"
      >
        {vers === "haut" ? (
          <span className="flex flex-col items-center text-xs">
            <span aria-hidden className="text-lg leading-none">⋯</span>
            Plus
          </span>
        ) : (
          <>
            Plus <span aria-hidden>▾</span>
          </>
        )}
      </summary>
      <ul
        className={`absolute z-40 min-w-[12rem] rounded-xl border border-filet bg-white py-2 shadow-lg ${
          vers === "haut" ? "right-0 bottom-full mb-2" : "left-0 top-full mt-2"
        }`}
      >
        {SECONDAIRES.map((e) => (
          <li key={e.chemin}>
            <Link
              href={e.chemin}
              aria-current={estActive(e.chemin, courant) ? "page" : undefined}
              className="flex min-h-11 items-center gap-3 px-4 font-semibold text-gris hover:bg-papier hover:text-encre aria-[current=page]:text-encre"
            >
              <span aria-hidden className="w-4 text-center">{e.signe}</span>
              {e.libelle}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Desktop header navigation: four entries, then « Plus ». */
export function NavPrincipale() {
  const courant = usePathname();
  return (
    <nav aria-label="Navigation principale" className="hidden items-center gap-x-6 font-semibold text-gris md:flex">
      {PRINCIPALES.map((e) => (
        <Link
          key={e.chemin}
          href={e.chemin}
          aria-current={estActive(e.chemin, courant) ? "page" : undefined}
          className="flex min-h-11 items-center border-b-2 border-transparent hover:text-encre aria-[current=page]:border-encre aria-[current=page]:text-encre"
        >
          {e.libelle}
        </Link>
      ))}
      <MenuPlus />
    </nav>
  );
}
