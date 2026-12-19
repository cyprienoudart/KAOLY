import type React from "react";
import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import Link from "next/link";
import { Frimas } from "@/components/Frimas";
import { BarreBas } from "@/components/BarreBas";
import { NavPrincipale } from "@/components/MenuPlus";
import { PastilleJournal, RegistreProvider } from "@/components/Registre";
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

/** Discreet footer: one link to where the figures come from (the full provenance lives on /preuves#sources). */
function Provenance() {
  return (
    <footer className="bg-papier text-sm text-gris">
      <div className="mx-auto max-w-[1360px] px-4 py-4">
        <Link href="/preuves#sources" className="underline decoration-filet underline-offset-4 hover:text-encre">
          Where do these figures come from?
        </Link>
      </div>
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
          <header className="border-b-2 border-encre bg-papier">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-9 gap-y-2 px-4 py-4">
              <Link href="/" className="font-titre text-[1.35rem] font-extrabold uppercase">
                Weaver
              </Link>
              <NavPrincipale />
              <span className="ml-auto flex items-center gap-3">
                <PastilleJournal />
                <span className="hidden text-sm font-semibold text-gris sm:inline">{arrete}</span>
              </span>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6">{children}</main>
          <div className="pb-20 md:pb-0">
            <Provenance />
          </div>
          <BarreBas />
          <Frimas />
        </RegistreProvider>
      </body>
    </html>
  );
}
