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
import "./globals.css";

export const metadata: Metadata = {
  title: "Recette · Brévane Froid & Cuisine",
  description: "La file des revenus à récupérer, preuve à l'appui.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

async function dateDonnees(): Promise<string> {
  try {
    const meta = await lireMeta();
    return `Données arrêtées au ${dateFr(meta.date_reference)}`;
  } catch (e) {
    // Only a missing file is expected; a corrupt file or a permission error must surface.
    if (e instanceof DonneesAbsentes) return e.message;
    throw e;
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const arrete = await dateDonnees();
  return (
    <html lang="fr" className="h-full">
      <body className="flex min-h-full flex-col antialiased">
        <RegistreProvider>
          <header className="border-b border-encre bg-papier">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
              <Link href="/" className="font-titre text-xl font-extrabold uppercase tracking-tight">
                Recette
              </Link>
              <nav className="flex gap-4 text-sm">
                <Link href="/" className="hover:underline">Ce matin</Link>
                <Link href="/file" className="hover:underline">File du jour</Link>
                <Link href="/terrain" className="hover:underline">Terrain</Link>
                <Link href="/rejeu" className="hover:underline">Rejeu</Link>
                <Link href="/journal" className="hover:underline">Journal</Link>
              </nav>
              <span className="chiffre ml-auto text-xs text-gris">{arrete}</span>
            </div>
          </header>
          <BandeauJournal />
          <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6">{children}</main>
        </RegistreProvider>
      </body>
    </html>
  );
}
