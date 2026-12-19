"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MenuPlus, PRINCIPALES, estActive } from "./MenuPlus";

/** Mobile tab bar: the four main entries and « Plus », targets of 44 px at least. Hidden from md up. */
export function BarreBas() {
  const courant = usePathname();
  return (
    <nav
      aria-label="Navigation"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t-2 border-encre bg-papier pb-[env(safe-area-inset-bottom)] text-gris md:hidden"
    >
      {PRINCIPALES.map((e) => (
        <Link
          key={e.chemin}
          href={e.chemin}
          aria-current={estActive(e.chemin, courant) ? "page" : undefined}
          className="flex min-h-14 flex-col items-center justify-center text-xs font-semibold aria-[current=page]:text-encre"
        >
          <span aria-hidden className="text-lg leading-none">{e.signe}</span>
          {e.libelle}
        </Link>
      ))}
      <MenuPlus vers="haut" className="flex items-center justify-center font-semibold" />
    </nav>
  );
}
