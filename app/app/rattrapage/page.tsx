import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { CarteEvenement, CollerMail } from "@/components/CarteEvenement";
import { lireRattrapage } from "@/lib/data";
import { dateFr, eurosRonds } from "@/lib/format";
import type { EvenementMoteur, Rattrapage, TotalPoste } from "@/lib/types";

export const dynamic = "force-dynamic";

const PAR_PAGE = 20;

const cle = (t: Pick<TotalPoste, "poste" | "site">) => `${t.poste} · ${t.site}`;

// Most money first, then the most urgent, then the oldest.
function ordre(a: EvenementMoteur, b: EvenementMoteur): number {
  return (b.euros_en_jeu ?? 0) - (a.euros_en_jeu ?? 0) || (b.llm?.urgence ?? 0) - (a.llm?.urgence ?? 0) || a.date.localeCompare(b.date);
}

function lien(poste: TotalPoste, page = 1): string {
  const p = new URLSearchParams({ poste: cle(poste) });
  if (page > 1) p.set("page", String(page));
  return `/rattrapage?${p}`;
}

function provenance(r: Rattrapage): string {
  return r.modele
    ? `pré-calculé le ${dateFr(r.genere_le)} par ${r.fournisseur} · ${r.modele}`
    : `classé par règles le ${dateFr(r.genere_le)}, passe LLM pas encore lancée`;
}

export default async function PageRattrapage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  let r: Rattrapage;
  try {
    r = await lireRattrapage();
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const postes = [...r.totaux.par_poste].sort((a, b) => b.euros_en_jeu - a.euros_en_jeu || b.nb - a.nb);
  const total = postes.reduce((s, p) => s + p.euros_en_jeu, 0);
  const sansMontant = postes.reduce((s, p) => s + p.nb - p.nb_chiffres, 0);
  const choisi = postes.find((p) => cle(p) === params.poste) ?? postes[0];
  const evenements = choisi ? r.evenements.filter((e) => e.poste === choisi.poste && e.site === choisi.site).sort(ordre) : [];
  const pages = Math.max(1, Math.ceil(evenements.length / PAR_PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.page) || 1));
  const cartes = evenements.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);
  const badge = provenance(r);

  return (
    <div className="space-y-6">
      <header className="border-b border-encre pb-4">
        <h1 className="font-titre text-2xl font-extrabold uppercase">Rattrapage</h1>
        <p className="mt-1 max-w-3xl">
          Tout ce qui est entré sans suite au {dateFr(r.date_reference)} (mails, Teams, appels manqués), préparé pour le bon poste : la preuve, le brouillon,
          la vérification. Rien ne part sans un clic.
        </p>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <p>
            <span className="chiffre text-3xl font-semibold">{eurosRonds(total)}</span>{" "}
            <span className="text-sm">HT en jeu dans ce qui n’a pas été traité</span>
          </p>
          <p className="chiffre text-sm text-gris">
            {r.evenements.length.toLocaleString("fr-FR")} événements · {sansMontant.toLocaleString("fr-FR")} sans montant prouvé
          </p>
          <span className="chiffre border border-encre px-2 py-0.5 text-xs">{badge}</span>
        </div>
      </header>

      <CollerMail />

      {choisi ? (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <nav aria-label="Postes" className="space-y-1">
            <p className="text-xs uppercase text-gris">File par poste</p>
            {postes.map((p) => (
              <Link
                key={cle(p)}
                href={lien(p)}
                aria-current={p === choisi ? "page" : undefined}
                className={`flex justify-between gap-3 border px-3 py-2 text-sm ${p === choisi ? "border-encre bg-encre text-white" : "border-filet bg-white"}`}
              >
                <span>
                  {p.poste}
                  <span className="block text-xs opacity-70">{p.site}</span>
                </span>
                <span className="chiffre text-right">
                  {p.nb}
                  <span className="block text-xs">{eurosRonds(p.euros_en_jeu)}</span>
                </span>
              </Link>
            ))}
          </nav>
          <section className="space-y-3">
            <h2 className="font-titre text-xl font-bold">
              {choisi.poste} ({choisi.site}){" "}
              <span className="chiffre text-sm font-normal text-gris">· {choisi.nb} à traiter · {eurosRonds(choisi.euros_en_jeu)} HT en jeu</span>
            </h2>
            {cartes.map((e) => (
              <CarteEvenement key={e.id} evenement={e} provenance={badge} />
            ))}
            {pages > 1 && (
              <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
                {page > 1 && <Link href={lien(choisi, page - 1)} className="underline">← Précédente</Link>}
                <span className="chiffre">page {page} / {pages}</span>
                {page < pages && <Link href={lien(choisi, page + 1)} className="underline">Suivante →</Link>}
              </nav>
            )}
          </section>
        </div>
      ) : (
        <p className="text-gris">Aucun événement sans suite dans rattrapage.json.</p>
      )}
      <EtapeSuivante depuis="/rattrapage" />
    </div>
  );
}
