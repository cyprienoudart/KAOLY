import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { CarteEvenement, ChoixPoste, TesterMail } from "@/components/CarteEvenement";
import { nombreVisible, PAS, VoirPlus } from "@/components/VoirPlus";
import { lireRattrapage } from "@/lib/data";
import { dateFr, eurosRonds, nombre } from "@/lib/format";
import type { EvenementMoteur, Rattrapage, TotalPoste } from "@/lib/types";

export const dynamic = "force-dynamic";

const cle = (t: Pick<TotalPoste, "poste" | "site">) => `${t.poste} · ${t.site}`;

// Most money first, then the most urgent, then the oldest.
function ordre(a: EvenementMoteur, b: EvenementMoteur): number {
  return (b.euros_en_jeu ?? 0) - (a.euros_en_jeu ?? 0) || (b.llm?.urgence ?? 0) - (a.llm?.urgence ?? 0) || a.date.localeCompare(b.date);
}

function lien(poste: TotalPoste, n?: number): string {
  const p = new URLSearchParams({ poste: cle(poste) });
  if (n) p.set("n", String(n));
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
  const n = nombreVisible(params.n);
  const badge = provenance(r);
  const lu = r.modele !== null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-encre pb-4">
        <div className="min-w-0">
          <h1 className="font-titre text-[clamp(1.5rem,4vw,2.1rem)] font-extrabold leading-tight">
            <span className="chiffre">{eurosRonds(total)}</span> HT en jeu dans ce qui n’a pas été traité
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gris">
            <span
              tabIndex={0}
              title={`${badge}. ${nombre(r.evenements.length)} messages sans suite au ${dateFr(r.date_reference)} (mails, Teams, appels manqués), dont ${nombre(sansMontant)} sans montant prouvé. Rien ne part sans un clic.`}
              className={`inline-flex cursor-help items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${lu ? "border-billet text-billet" : "border-gris text-gris"}`}
            >
              <span aria-hidden className={`h-2 w-2 rounded-full ${lu ? "bg-billet" : "bg-gris"}`} />
              {lu ? "Lu et rédigé par l’IA" : "Classé par règles"}
            </span>
            {nombre(r.evenements.length)} messages sans suite au {dateFr(r.date_reference)}
          </p>
        </div>
        <TesterMail />
      </header>

      {choisi ? (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <ChoixPoste
            valeur={cle(choisi)}
            options={postes.map((p) => ({ cle: cle(p), libelle: `${p.poste} (${p.site}) · ${p.nb} · ${eurosRonds(p.euros_en_jeu)}`, href: lien(p) }))}
          />
          <nav aria-label="Postes" className="hidden space-y-1 lg:block">
            <p className="text-xs uppercase text-gris">File par poste</p>
            {postes.map((p) => (
              <Link
                key={cle(p)}
                href={lien(p)}
                aria-current={p === choisi ? "page" : undefined}
                className={`flex justify-between gap-3 border px-3 py-2 text-sm ${p === choisi ? "border-encre bg-encre text-white" : "border-filet bg-white hover:border-encre"}`}
              >
                <span>
                  {p.poste}
                  <span className="block text-xs opacity-70">{p.site}</span>
                </span>
                <span className="chiffre text-right">
                  {eurosRonds(p.euros_en_jeu)}
                  <span className="block text-xs opacity-70">{p.nb}</span>
                </span>
              </Link>
            ))}
          </nav>
          <section className="min-w-0 space-y-3">
            <h2 className="font-titre text-lg font-bold">
              {choisi.poste} <span className="chiffre text-sm font-normal text-gris">· {choisi.site} · {choisi.nb} à traiter · {eurosRonds(choisi.euros_en_jeu)}</span>
            </h2>
            <ul className="divide-y divide-filet border border-filet">
              {evenements.slice(0, n).map((e) => (
                <li key={e.id}>
                  <CarteEvenement evenement={e} provenance={badge} />
                </li>
              ))}
            </ul>
            <VoirPlus total={evenements.length} n={n} href={lien(choisi, n + PAS)} />
          </section>
        </div>
      ) : (
        <p className="text-gris">Aucun message sans suite.</p>
      )}
      <EtapeSuivante depuis="/rattrapage" />
    </div>
  );
}
