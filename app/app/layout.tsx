import type React from "react";
import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo";
import "@fontsource/atkinson-hyperlegible/latin-400.css";
import "@fontsource/atkinson-hyperlegible/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import Link from "next/link";
import { BandeauJournal, RegistreProvider } from "@/components/Registre";
import { DonneesAbsentes, lireMeta } from "@/lib/data";
import { dateFr } from "@/lib/format";
import type { Meta } from "@/lib/types";
import "./globals.css";

export const metadata: Metadata = {
  title: "Recette · Brévane Froid & Cuisine",
  description: "La file des revenus à récupérer, preuve à l'appui.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

async function metaOuAbsence(): Promise<{ meta: Meta } | { absence: string }> {
  try {
    return { meta: await lireMeta() };
  } catch (e) {
    // Only a missing file is expected; a corrupt file or a permission error must surface.
    if (e instanceof DonneesAbsentes) return { absence: e.message };
    throw e;
  }
}

function Provenance({ meta }: { meta: Meta }) {
  const [jour, heure] = meta.genere_le.split("T");
  return (
    <footer className="border-t border-encre/20 bg-papier text-xs text-gris">
      <details className="mx-auto max-w-[1360px] px-4 py-3">
        <summary className="cursor-pointer">
          Chiffres calculés le {dateFr(jour)} à {heure.slice(0, 5)} par <code className="chiffre">{meta.commande}</code>, à partir de{" "}
          {meta.sources.length} fichiers bruts de Brévane, sans saisie manuelle. Voir les sources.
        </summary>
        <ul className="chiffre mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {meta.sources.map((s) => (
            <li key={s.fichier}>
              {s.fichier} · {s.lignes.toLocaleString("fr-FR")} lignes
            </li>
          ))}
        </ul>
      </details>
    </footer>
  );
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const donnees = await metaOuAbsence();
  const arrete = "meta" in donnees ? `Données arrêtées au ${dateFr(donnees.meta.date_reference)}` : donnees.absence;
  return (
    <html lang="fr" className="h-full">
      <body className="flex min-h-full flex-col antialiased">
        <RegistreProvider>
          <header className="border-b border-encre bg-papier">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
              <Link href="/" className="font-titre text-xl font-extrabold uppercase tracking-tight">
                Recette
              </Link>
              <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <Link href="/" className="hover:underline">Ce matin</Link>
                <Link href="/bras-droit" className="hover:underline">Bras droit</Link>
                <Link href="/file" className="hover:underline">File du jour</Link>
                <Link href="/rattrapage" className="hover:underline">Rattrapage</Link>
                <Link href="/regles" className="hover:underline">Règles</Link>
                <Link href="/croissance" className="hover:underline">Croissance</Link>
                <Link href="/documents" className="hover:underline">Documents</Link>
                <Link href="/terrain" className="hover:underline">Terrain</Link>
                <Link href="/rejeu" className="hover:underline">Rejeu</Link>
                <Link href="/journal" className="hover:underline">Journal</Link>
              </nav>
              <span className="chiffre ml-auto text-xs text-gris">{arrete}</span>
            </div>
          </header>
          <BandeauJournal />
          <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6">{children}</main>
          {"meta" in donnees && <Provenance meta={donnees.meta} />}
        </RegistreProvider>
      </body>
    </html>
  );
}
