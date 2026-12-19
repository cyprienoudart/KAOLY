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
  title: "Weaver · Brévane Froid & Cuisine",
  description: "The queue of revenue to recover, with the proof attached.",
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
          Figures computed on {dateFr(jour)} at {heure.slice(0, 5)} by <code className="chiffre">{meta.commande}</code>, from{" "}
          {meta.sources.length} raw Brévane files, with no manual input. See the sources.
        </summary>
        <ul className="chiffre mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {meta.sources.map((s) => (
            <li key={s.fichier}>
              {s.fichier} · {s.lignes.toLocaleString("en-GB")} rows
            </li>
          ))}
        </ul>
      </details>
    </footer>
  );
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const donnees = await metaOuAbsence();
  const arrete = "meta" in donnees ? `Data as of ${dateFr(donnees.meta.date_reference)}` : donnees.absence;
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col antialiased">
        <RegistreProvider>
          <header className="border-b border-encre bg-papier">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
              <Link href="/" className="font-titre text-xl font-extrabold uppercase tracking-tight">
                Weaver
              </Link>
              <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <Link href="/" className="hover:underline">This morning</Link>
                <Link href="/bras-droit" className="hover:underline">Right hand</Link>
                <Link href="/file" className="hover:underline">Daily queue</Link>
                <Link href="/rattrapage" className="hover:underline">Catch-up</Link>
                <Link href="/regles" className="hover:underline">Rules</Link>
                <Link href="/croissance" className="hover:underline">Growth</Link>
                <Link href="/documents" className="hover:underline">Documents</Link>
                <Link href="/terrain" className="hover:underline">Field</Link>
                <Link href="/rejeu" className="hover:underline">Replay</Link>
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
