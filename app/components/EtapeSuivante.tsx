import Link from "next/link";
import { etapeSuivante } from "@/lib/parcours";

export function EtapeSuivante({ depuis }: { depuis: string }) {
  const suite = etapeSuivante(depuis);
  if (!suite) return null;
  return (
    <nav aria-label="Étape suivante" className="flex justify-end border-t border-encre pt-4">
      <Link
        href={suite.chemin}
        className="border border-froid bg-froid px-4 py-2 text-sm font-bold text-white hover:bg-white hover:text-froid"
      >
        Étape suivante : {suite.libelle} — {suite.geste} →
      </Link>
    </nav>
  );
}
