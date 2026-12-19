import Link from "next/link";
import { Absent } from "@/components/Absent";
import { Estime } from "@/components/Estime";
import { Gestes } from "@/components/Gestes";
import { Repli } from "@/components/Repli";
import { nombreVisible, PAS, VoirPlus } from "@/components/VoirPlus";
import { lireCroissance } from "@/lib/data";
import { dateFr, euros, eurosRonds, nombre } from "@/lib/format";
import type { Croissance, EvenementCroissance, LigneCompteur } from "@/lib/types";

export const dynamic = "force-dynamic";

const somme = (lignes: LigneCompteur[]) => lignes.reduce((s, l) => s + l.montant_ht, 0);
const unique = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, "fr"));
const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function Compteur({ c }: { c: Croissance }) {
  const resultat = c.compteur.lignes.filter((l) => l.base === "resultat");
  const chiffreAffaires = c.compteur.lignes.filter((l) => l.base === "chiffre_affaires");
  const prouve = somme(resultat.filter((l) => l.nature === "prouve"));
  const attendu = somme(resultat.filter((l) => l.nature === "attendu"));
  const reste = Math.max(0, c.compteur.objectif_ht - prouve - attendu);
  const part = (n: number) => `${Math.min(100, (n / c.compteur.objectif_ht) * 100)}%`;
  return (
    <section className="space-y-3 border border-encre bg-white p-4">
      <h2 className="font-titre text-xl font-bold">Vers {eurosRonds(c.compteur.objectif_ht)} de résultat par an</h2>
      <div className="flex h-6 w-full overflow-hidden border border-encre" role="img" aria-label={`Prouvé ${eurosRonds(prouve)}, attendu ${eurosRonds(attendu)}, reste ${eurosRonds(reste)}`}>
        <div className="bg-encre" style={{ width: part(prouve) }} />
        <div className="bg-froid" style={{ width: part(attendu) }} />
      </div>
      <dl className="grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs uppercase text-gris">Prouvé</dt>
          <dd className="chiffre text-base font-semibold sm:text-2xl">{eurosRonds(prouve)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gris">Attendu</dt>
          <dd className="chiffre text-base font-semibold text-froid sm:text-2xl">{eurosRonds(attendu)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase text-gris">Reste</dt>
          <dd className="chiffre text-base font-semibold text-vermillon sm:text-2xl">{eurosRonds(reste)}</dd>
        </div>
      </dl>
      <Repli>
        <p>Objectif du plan de sauvegarde. Le compteur ne retient que du résultat ; le chiffre d’affaires des contrats reste à part.</p>
        {resultat.length > 0 && (
          <ul className="mt-2 space-y-1">
            {resultat.map((l) => (
              <li key={l.libelle} className="flex flex-wrap justify-between gap-x-3">
                <span>
                  {l.libelle} <span className="text-xs">({l.nature === "prouve" ? "prouvé" : "attendu"} · {l.source})</span>
                </span>
                <span className="chiffre text-encre">{euros(l.montant_ht)}</span>
              </li>
            ))}
          </ul>
        )}
        {chiffreAffaires.length > 0 && (
          <>
            <p className="mt-2 text-xs uppercase">Chiffre d’affaires, hors compteur</p>
            <ul className="mt-1 space-y-1">
              {chiffreAffaires.map((l) => (
                <li key={l.libelle} className="flex flex-wrap justify-between gap-x-3">
                  <span>
                    {l.libelle} <span className="chiffre text-xs">({l.source})</span>
                  </span>
                  <span className="chiffre text-encre">{euros(l.montant_ht)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="chiffre mt-2 text-xs">
          Calculé le {dateFr(c.genere_le)} par {c.commande} · prix : {c.sources.prix} · contrôles : {c.sources.controles}
        </p>
      </Repli>
    </section>
  );
}

function Proposition({ e, sourcePrix }: { e: EvenementCroissance; sourcePrix: string }) {
  const p = e.proposition;
  return (
    <article className="bg-white px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="truncate font-bold">{e.client_nom}</h3>
          <p className="text-sm text-gris">
            {p.formule} · {e.site} · {p.equipements} équipements
          </p>
        </div>
        <p className="chiffre whitespace-nowrap text-lg font-semibold sm:min-w-44 sm:text-right">
          {euros(p.prix_annuel_ht)}
          <span className="text-xs font-normal text-gris"> /an</span>
        </p>
        <Gestes action={{ id: e.id, type: e.type_regle ?? "proposition_contrat", montant: e.euros_en_jeu }} compact />
      </div>
      <Repli titre="Pourquoi cette formule, et le calcul">
        <p className="text-encre">{p.raison}</p>
        {p.controles_obligatoires.par_an > 0 && <p className="mt-1">{p.controles_obligatoires.par_an} contrôles d’étanchéité obligatoires par an inclus.</p>}
        <table className="chiffre mt-2 w-full text-xs">
          <tbody>
            {p.calcul.map((l) => (
              <tr key={l.libelle} className="border-b border-filet">
                <td className="py-1 pr-2">{l.libelle}</td>
                <td className="py-1 pr-2 text-right">
                  {l.quantite} × {euros(l.prix_unitaire)}
                </td>
                <td className="py-1 text-right text-encre">{euros(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {e.euros_en_jeu !== null && <p className="chiffre mt-1 text-xs">attendu au taux de signature : {euros(e.euros_en_jeu)} HT/an</p>}
        <p className="chiffre mt-1 text-xs">
          prix : {sourcePrix} · {e.client_id} · {e.id}
          {e.preuve && ` · ${e.preuve.fichier}, ligne ${e.preuve.ligne}`}
        </p>
        {e.llm?.brouillon && <pre className="mt-2 whitespace-pre-wrap border-l-4 border-filet pl-3 font-sans text-sm text-encre">{e.llm.brouillon}</pre>}
        <Link
          href={{ pathname: "/documents", query: { client: e.client_id, nom: e.client_nom, formule: p.formule } }}
          className="mt-2 inline-block border border-encre px-3 py-1 text-sm text-encre hover:bg-filet"
        >
          Préparer le contrat
        </Link>
      </Repli>
    </article>
  );
}

function Filtre({ nom, valeurs, actif, lien }: { nom: string; valeurs: string[]; actif: string | undefined; lien: (v: string | undefined) => string }) {
  const pastille = (v: string | undefined, libelle: string) => (
    <Link
      key={libelle}
      href={lien(v)}
      scroll={false}
      aria-current={actif === v ? "true" : undefined}
      className={`inline-flex min-h-9 items-center border px-3 text-sm ${actif === v ? "border-encre bg-encre text-white" : "border-filet bg-white hover:border-encre"}`}
    >
      {libelle}
    </Link>
  );
  return (
    <div role="group" aria-label={nom} className="flex flex-wrap gap-1">
      {pastille(undefined, `${nom} : toutes`)}
      {valeurs.map((v) => pastille(v, v))}
    </div>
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
  const sites = unique(c.evenements.map((e) => e.site));
  const formules = unique(c.evenements.map((e) => e.proposition.formule));
  const site = sites.find((s) => s === premier(params.site));
  const formule = formules.find((f) => f === premier(params.formule));
  const n = nombreVisible(params.n);
  const lien = (q: { site?: string; formule?: string; n?: number }) => {
    const u = new URLSearchParams();
    if (q.site) u.set("site", q.site);
    if (q.formule) u.set("formule", q.formule);
    if (q.n) u.set("n", String(q.n));
    const s = u.toString();
    return s ? `/croissance?${s}` : "/croissance";
  };
  const tries = c.evenements
    .filter((e) => (!site || e.site === site) && (!formule || e.proposition.formule === formule))
    .sort((a, b) => (b.euros_en_jeu ?? 0) - (a.euros_en_jeu ?? 0) || a.id.localeCompare(b.id));
  const taux = Math.round(c.taux_conversion.valeur * 100);

  return (
    <div className="space-y-6">
      <header className="border-b border-encre pb-4">
        <h1 className="font-titre text-[clamp(1.5rem,4vw,2.1rem)] font-extrabold leading-tight">
          <span className="chiffre">{eurosRonds(c.totaux.attendu_ht)}</span> HT/an attendus de {nombre(c.totaux.clients)} contrats à proposer
          <Estime explication={`${taux} % de signature, mesuré sur les devis de contrat de maintenance passés (${c.taux_conversion.source}). Chiffre d’affaires, pas du résultat.`} />
        </h1>
        <p className="mt-2 text-sm text-gris">
          Clients actifs sans contrat au {dateFr(c.date_reference)} · <span className="chiffre">{eurosRonds(c.totaux.potentiel_ht)}</span> HT/an si tous signent
        </p>
      </header>

      <Compteur c={c} />

      <section className="space-y-3">
        <h2 className="font-titre text-lg font-bold">
          Propositions <span className="chiffre text-sm font-normal text-gris">· {nombre(tries.length)}</span>
        </h2>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Filtre nom="Site" valeurs={sites} actif={site} lien={(v) => lien({ site: v, formule })} />
          <Filtre nom="Formule" valeurs={formules} actif={formule} lien={(v) => lien({ site, formule: v })} />
        </div>
        {tries.length > 0 ? (
          <ul className="divide-y divide-filet border border-filet">
            {tries.slice(0, n).map((e) => (
              <li key={e.id}>
                <Proposition e={e} sourcePrix={c.sources.prix} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gris">Aucune proposition pour ce filtre.</p>
        )}
        <VoirPlus total={tries.length} n={n} href={lien({ site, formule, n: n + PAS })} />
      </section>
    </div>
  );
}
