import Link from "next/link";
import { Absent } from "@/components/Absent";
import { BarreEtats } from "@/components/BarreEtats";
import { Courbe } from "@/components/Courbe";
import { Gestes } from "@/components/Gestes";
import { BlocRejeu } from "@/components/BlocRejeu";
import { lireActions, lireFuites, lireGrille, lireMeta, lireRejeu, lireTresorerie } from "@/lib/data";
import { euros, jourFr, LIBELLE_TYPE, nombre } from "@/lib/format";
import { trierFile } from "@/lib/tri";
import { alleger, type Action, type Constat, type Fuites, type Grille, type Meta, type Rejeu, type Tresorerie } from "@/lib/types";

export const dynamic = "force-dynamic";

function phrase(toutes: Action[]): string {
  // Litigation (a_decider) is a decision, not expected cash: counted apart, never in the euros to collect.
  const actions = toutes.filter((a) => a.nature !== "a_decider");
  const ctx = toutes.filter((a) => a.nature === "a_decider");
  // Headline = what the actions themselves bring (euros_attendus, EUR TTC, measured rates), not gross amounts:
  // a reminder on an invoice that gets paid anyway brings almost nothing.
  const attendus = actions.reduce((s, a) => s + a.euros_attendus, 0);
  const somme = (natures: string[]) => actions.filter((a) => natures.includes(a.nature)).reduce((s, a) => s + a.montant, 0);
  const ht = somme(["a_facturer", "a_renouveler"]);
  const ttc = somme(["a_encaisser"]);
  const devis = actions.filter((a) => a.nature === "a_vendre");
  const garanties = somme(["a_reclamer"]);
  const urgents = actions.filter((a) => a.jours_restants !== null && a.jours_restants <= 7).length;
  let p = `Ce matin, ${actions.length} actions à signer, qui rapportent ${euros(attendus)} TTC de plus que si on ne fait rien.`;
  const bruts: string[] = [];
  if (ht > 0) bruts.push(`${euros(ht)} HT à facturer ou renouveler`);
  if (ttc > 0) bruts.push(`${euros(ttc)} TTC de factures échues, qui rentreraient pour l’essentiel sans relance`);
  if (garanties > 0) bruts.push(`${euros(garanties)} HT de garanties fabricant à réclamer`);
  if (devis.length > 0) bruts.push(`${devis.length} devis à envoyer ou relancer (${euros(devis.reduce((s, a) => s + a.montant, 0))} HT proposés, pas encore vendus)`);
  if (bruts.length) p += ` En jeu : ${bruts.join(" ; ")}.`;
  if (urgents > 0) p += ` ${urgents} expire${urgents > 1 ? "nt" : ""} dans les 7 jours.`;
  if (ctx.length > 0) {
    const ttcCtx = ctx.reduce((s, a) => s + a.montant, 0);
    p += ` Et ${ctx.length} créances de plus de 180 jours (${euros(ttcCtx)} TTC) à trancher : injonction ou perte, pas d’encaissement attendu.`;
  }
  return p;
}

function valeurConstat(c: Constat): string {
  if (c.unite === "€ HT" || c.unite === "€ TTC") return `${euros(c.chiffre)} ${c.unite.slice(2)}`;
  if (c.unite === "%") return `${nombre(c.chiffre)} %`;
  return `${nombre(c.chiffre)} ${c.unite}`;
}

const VERDICT: Record<string, string> = { vrai: "text-billet", faux: "text-vermillon", "à moitié": "text-froid" };

export default async function Accueil() {
  let actions: Action[];
  let meta: Meta;
  let grille: Grille;
  let fuites: Fuites | null = null;
  let tresorerie: Tresorerie | null = null;
  let erreurFuites: unknown = null;
  let erreurTreso: unknown = null;
  let rejeu: Rejeu | null = null;
  let erreurRejeu: unknown = null;
  try {
    [actions, meta, grille] = await Promise.all([lireActions(), lireMeta(), lireGrille()]);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  try {
    fuites = await lireFuites();
  } catch (e) {
    erreurFuites = e;
  }
  try {
    tresorerie = await lireTresorerie();
  } catch (e) {
    erreurTreso = e;
  }
  try {
    rejeu = await lireRejeu();
  } catch (e) {
    erreurRejeu = e;
  }
  const top = trierFile(actions).slice(0, 3);

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm uppercase tracking-wide text-gris">{jourFr(meta.date_reference)}, 8 h · Marion, présidente · état des données à cette date</p>
        <h1 className="font-titre mt-1 max-w-4xl text-3xl font-extrabold leading-tight sm:text-4xl">{phrase(actions)}</h1>
      </section>

      <BarreEtats
        actions={actions.filter((a) => a.nature !== "a_decider" && a.nature !== "a_vendre").map(({ id, montant, montant_base }) => ({ id, montant, montant_base }))}
      />

      <section>
        <div className="flex items-baseline justify-between border-b border-encre pb-1">
          <h2 className="font-titre text-lg font-bold uppercase">Les 3 à signer d’abord</h2>
          <Link href="/file" className="text-sm font-bold text-froid underline">
            Ouvrir la file du jour ({actions.length}) →
          </Link>
        </div>
        <ol className="divide-y divide-filet">
          {top.map((a) => (
            <li key={a.id} className="grid grid-cols-1 gap-2 py-3 md:grid-cols-[1fr_auto_auto] md:items-center md:gap-6">
              <div>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-xs uppercase text-gris">{LIBELLE_TYPE[a.type]} · {a.site}</span>
                  {a.jours_restants !== null && (
                    <span className={`chiffre text-xs ${a.jours_restants <= 7 ? "font-bold text-vermillon" : "text-gris"}`}>
                      J-{a.jours_restants}
                    </span>
                  )}
                </div>
                <Link href={`/action/${encodeURIComponent(a.id)}`} className="font-bold hover:underline">
                  {a.titre}
                </Link>
                <p className="text-sm text-gris">{a.raison}</p>
              </div>
              <div className="chiffre text-lg font-semibold md:text-right">
                {euros(a.montant)} <span className="text-xs">{a.montant_base}</span>
              </div>
              <Gestes action={alleger(a)} />
            </li>
          ))}
        </ol>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <h2 className="font-titre border-b border-encre pb-1 text-lg font-bold uppercase">Ce que vos données prouvent</h2>
          {fuites ? (
            <>
              <p className="mt-1 text-xs text-gris">{fuites.avertissement ?? "Historique mesuré, non actionnable."}</p>
              <Lecons constats={fuites.constats} />
              <ul className="divide-y divide-filet">
                {fuites.constats.map((c) => (
                  <li key={c.id} className="py-2">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-bold">{c.titre}</span>
                      <span className="chiffre whitespace-nowrap font-semibold">{valeurConstat(c)}</span>
                    </div>
                    <p className="text-sm text-gris">{c.definition}</p>
                    <details className="text-xs">
                      <summary className="cursor-pointer text-froid">Reproduire ce chiffre</summary>
                      <code className="chiffre block break-all bg-white p-2">{c.commande}</code>
                      {c.exemples.length > 0 && <p className="chiffre mt-1">Exemples : {c.exemples.join(", ")}</p>}
                    </details>
                  </li>
                ))}
              </ul>
              <h3 className="font-titre mt-4 text-sm font-bold uppercase">Ce qu’on nous a dit, vérifié</h3>
              <ul className="divide-y divide-filet">
                {fuites.entretiens.map((e, i) => (
                  <li key={i} className="grid grid-cols-[auto_1fr] gap-3 py-2 text-sm">
                    <span className={`tampon ${VERDICT[e.verdict] ?? ""}`}>{e.verdict}</span>
                    <div>
                      <p>
                        <span className="font-bold">{e.qui}</span> : « {e.affirmation} »
                      </p>
                      <p className="text-xs text-gris">{e.preuve}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Absent erreur={erreurFuites} />
          )}
        </section>

        <section>
          <div className="flex items-baseline justify-between border-b border-encre pb-1">
            <h2 className="font-titre text-lg font-bold uppercase">Encaissements attendus de la file</h2>
            <span className="tampon text-vermillon">Estimation</span>
          </div>
          {tresorerie ? (
            <>
              <Courbe tresorerie={tresorerie} />
              <h3 className="font-titre mt-3 text-sm font-bold uppercase">Hypothèses</h3>
              <ul className="text-sm">
                {tresorerie.hypotheses.map((h, i) => (
                  <li key={i} className="border-b border-filet py-1">
                    <span className="font-bold">{h.levier}</span> :{" "}
                    <span className="chiffre">{nombre(h.taux * 100)} %</span> — {h.justification}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Absent erreur={erreurTreso} />
          )}
        </section>
      </div>
      {rejeu ? <BlocRejeu rejeu={rejeu} complet={false} clotureJours={grille.regles_contrat.cloture_jours} /> : <Absent erreur={erreurRejeu} />}
    </div>
  );
}

// The two lessons the history teaches, read from the measured constats (no figure typed here).
const PAIRES: { a: string; b: string; texte: (a: string, b: string) => string }[] = [
  {
    a: "paiement_30j_relancees",
    b: "paiement_30j_non_relancees",
    texte: (a, b) => `Relancer seul ne change rien : ${a} des factures relancées payées sous 6 mois, contre ${b} sans relance.`,
  },
  {
    a: "contrats_perdus_sans_proposition",
    b: "contrats_perdus_avec_proposition",
    texte: (a, b) => `Un contrat sans proposition de renouvellement est perdu à ${a}, contre ${b} avec proposition.`,
  },
];

function Lecons({ constats }: { constats: Constat[] }) {
  const par = new Map(constats.map((c) => [c.id, c]));
  const lecons = PAIRES.flatMap((p) => {
    const a = par.get(p.a);
    const b = par.get(p.b);
    return a && b ? [{ cle: p.a, texte: p.texte(valeurConstat(a), valeurConstat(b)) }] : [];
  });
  if (lecons.length === 0) return null;
  return (
    <ul className="mt-2 space-y-2">
      {lecons.map((l) => (
        <li key={l.cle} className="border-l-4 border-vermillon bg-white px-3 py-2 font-bold">{l.texte}</li>
      ))}
    </ul>
  );
}
