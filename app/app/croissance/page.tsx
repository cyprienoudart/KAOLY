import Link from "next/link";
import { Absent } from "@/components/Absent";
import { Gestes } from "@/components/Gestes";
import { lireCroissance } from "@/lib/data";
import { dateFr, euros, eurosRonds } from "@/lib/format";
import type { Croissance, EvenementCroissance, LigneCompteur } from "@/lib/types";

export const dynamic = "force-dynamic";

const PAR_PAGE = 20;

const somme = (lignes: LigneCompteur[]) => lignes.reduce((s, l) => s + l.montant_ht, 0);

function Compteur({ c }: { c: Croissance }) {
  const resultat = c.compteur.lignes.filter((l) => l.base === "resultat");
  const chiffreAffaires = c.compteur.lignes.filter((l) => l.base === "chiffre_affaires");
  const prouve = somme(resultat.filter((l) => l.nature === "prouve"));
  const attendu = somme(resultat.filter((l) => l.nature === "attendu"));
  const reste = Math.max(0, c.compteur.objectif_ht - prouve - attendu);
  const part = (n: number) => `${Math.min(100, (n / c.compteur.objectif_ht) * 100)}%`;
  return (
    <section className="space-y-3 border border-encre bg-white p-4">
      <h2 className="font-titre text-xl font-bold">
        Vers {eurosRonds(c.compteur.objectif_ht)} de résultat par an <span className="text-sm font-normal text-gris">· objectif du plan de sauvegarde</span>
      </h2>
      <div className="flex h-6 w-full overflow-hidden border border-encre" role="img" aria-label={`Prouvé ${eurosRonds(prouve)}, attendu ${eurosRonds(attendu)}, reste ${eurosRonds(reste)}`}>
        <div className="bg-encre" style={{ width: part(prouve) }} />
        <div className="bg-froid" style={{ width: part(attendu) }} />
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs uppercase text-gris">Prouvé</dt>
          <dd className="chiffre text-2xl font-semibold">{eurosRonds(prouve)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gris">Attendu</dt>
          <dd className="chiffre text-2xl font-semibold text-froid">{eurosRonds(attendu)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gris">Reste à trouver</dt>
          <dd className="chiffre text-2xl font-semibold text-vermillon">{eurosRonds(reste)}</dd>
        </div>
      </dl>
      <ul className="space-y-1 text-sm">
        {resultat.map((l) => (
          <li key={l.libelle} className="flex flex-wrap justify-between gap-x-3">
            <span>
              {l.libelle} <span className="text-xs text-gris">({l.nature === "prouve" ? "prouvé" : "attendu"} · {l.source})</span>
            </span>
            <span className="chiffre">{euros(l.montant_ht)}</span>
          </li>
        ))}
      </ul>
      {chiffreAffaires.length > 0 && (
        <div className="border-t border-filet pt-2">
          <p className="text-xs uppercase text-gris">Chiffre d’affaires, hors compteur (ce n’est pas du résultat)</p>
          <ul className="mt-1 space-y-1 text-sm">
            {chiffreAffaires.map((l) => (
              <li key={l.libelle} className="flex flex-wrap justify-between gap-x-3">
                <span>
                  {l.libelle} <span className="text-xs text-gris">({l.source})</span>
                </span>
                <span className="chiffre">{euros(l.montant_ht)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Proposition({ e, sourcePrix }: { e: EvenementCroissance; sourcePrix: string }) {
  const p = e.proposition;
  return (
    <article className="border border-filet bg-white p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="chiffre text-xs text-gris">
            {e.site} · {e.client_id} · {e.id}
          </p>
          <h3 className="font-titre text-lg font-bold">{e.client_nom}</h3>
          <p className="text-sm">{p.raison}</p>
        </div>
        <div className="text-right">
          <p className="chiffre text-xl font-semibold">{euros(p.prix_annuel_ht)} HT/an</p>
          <p className="text-sm">
            Formule {p.formule} · {p.equipements} équipements
            {p.controles_obligatoires.par_an > 0 && ` · ${p.controles_obligatoires.par_an} contrôles d’étanchéité obligatoires/an`}
          </p>
          {e.euros_en_jeu !== null && <p className="chiffre text-xs text-gris">attendu {euros(e.euros_en_jeu)} HT/an</p>}
        </div>
      </header>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm">Preuve et calcul</summary>
        <table className="chiffre mt-2 w-full text-xs">
          <tbody>
            {p.calcul.map((l) => (
              <tr key={l.libelle} className="border-b border-filet">
                <td className="py-1 pr-2">{l.libelle}</td>
                <td className="py-1 pr-2 text-right">
                  {l.quantite} × {euros(l.prix_unitaire)}
                </td>
                <td className="py-1 pr-2 text-right">{euros(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="chiffre mt-1 text-xs text-gris">prix : {sourcePrix}</p>
        {e.preuve && (
          <p className="chiffre mt-1 text-xs text-gris">
            {e.preuve.fichier}, ligne {e.preuve.ligne}
          </p>
        )}
        {e.llm?.brouillon && <pre className="mt-2 whitespace-pre-wrap border-l-4 border-filet pl-3 text-sm">{e.llm.brouillon}</pre>}
      </details>
      <div className="mt-3">
        <Gestes action={{ id: e.id, type: e.type_regle ?? "proposition_contrat", montant: e.euros_en_jeu }} />
        <Link
          href={{ pathname: "/documents", query: { client: e.client_id, nom: e.client_nom, formule: p.formule } }}
          className="mt-2 inline-block border border-encre px-3 py-1 text-sm hover:underline"
        >
          Préparer le contrat
        </Link>
      </div>
    </article>
  );
}

export default async function PageCroissance({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  let c: Croissance;
  try {
    c = await lireCroissance();
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const tries = [...c.evenements].sort((a, b) => (b.euros_en_jeu ?? 0) - (a.euros_en_jeu ?? 0) || a.id.localeCompare(b.id));
  const pages = Math.max(1, Math.ceil(tries.length / PAR_PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.page) || 1));
  const cartes = tries.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);

  return (
    <div className="space-y-6">
      <header className="border-b border-encre pb-4">
        <p className="text-xs uppercase text-gris">Phase 3 · grandir</p>
        <h1 className="font-titre text-2xl font-extrabold uppercase">Croissance</h1>
        <p className="mt-1 max-w-3xl">
          Les clients actifs sans contrat de maintenance au {dateFr(c.date_reference)} : une proposition chacun, au prix du catalogue 2026, qu’un commercial
          valide ou écarte.
        </p>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <p>
            <span className="chiffre text-3xl font-semibold">{eurosRonds(c.totaux.potentiel_ht)}</span>{" "}
            <span className="text-sm">HT/an de chiffre d’affaires potentiel</span>
          </p>
          <p>
            <span className="chiffre text-xl font-semibold">{eurosRonds(c.totaux.attendu_ht)}</span>{" "}
            <span className="text-sm">attendus à {Math.round(c.taux_conversion.valeur * 100)} % de conversion ({c.taux_conversion.source})</span>
          </p>
          <p className="chiffre text-sm text-gris">
            {c.totaux.clients.toLocaleString("fr-FR")} clients · {c.totaux.equipements.toLocaleString("fr-FR")} équipements · calculé le {dateFr(c.genere_le)} par{" "}
            <code>{c.commande}</code>
          </p>
        </div>
      </header>

      <Compteur c={c} />

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">
          Propositions par client <span className="chiffre text-sm font-normal text-gris">· {c.evenements.length.toLocaleString("fr-FR")}</span>
        </h2>
        {cartes.map((e) => (
          <Proposition key={e.id} e={e} sourcePrix={c.sources.prix} />
        ))}
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
            {page > 1 && <Link href={`/croissance?page=${page - 1}`} className="underline">← Précédente</Link>}
            <span className="chiffre">page {page} / {pages}</span>
            {page < pages && <Link href={`/croissance?page=${page + 1}`} className="underline">Suivante →</Link>}
          </nav>
        )}
      </section>
    </div>
  );
}
