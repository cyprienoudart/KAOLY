import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { BarreEtats } from "@/components/BarreEtats";
import { Courbe } from "@/components/Courbe";
import { Gestes } from "@/components/Gestes";
import { BlocRejeu } from "@/components/BlocRejeu";
import { BriefingVocal } from "@/components/BriefingVocal";
import { lireActions, lireFuites, lireGrille, lireMeta, lireRejeu, lireTresorerie } from "@/lib/data";
import { aRecuperer } from "@/lib/file";
import { BASE, euros, jourFr, LIBELLE_TYPE, nombre } from "@/lib/format";
import { construireTitre, montantsRecuperables } from "@/lib/titre";
import { trierFile } from "@/lib/tri";
import { alleger, type Action, type Constat, type Verdict, type Fuites, type Grille, type Meta, type Rejeu, type Tresorerie } from "@/lib/types";

export const dynamic = "force-dynamic";

function Titre({ actions }: { actions: Action[] }) {
  const { du, ventes, garanties, contentieux } = construireTitre(actions);
  const urgents = actions.filter((a) => a.nature !== "a_decider" && a.jours_restants !== null && a.jours_restants <= 7).length;
  const suite: string[] = [];
  if (garanties.actions > 0) suite.push(`${garanties.actions} manufacturer warranties to claim (${euros(garanties.euros)} ${BASE[garanties.base]}, credit notes carry no VAT).`);
  if (urgents > 0) suite.push(`${urgents} action${urgents > 1 ? "s expire" : " expires"} within 7 days.`);
  if (contentieux.actions > 0) {
    suite.push(`${contentieux.actions} debts over 180 days old (${euros(contentieux.euros)} ${BASE[contentieux.base]}) to settle: court order or write-off, no payment expected.`);
  }
  return (
    <>
      <h1 className="font-titre mt-1 max-w-4xl text-3xl font-extrabold leading-tight sm:text-4xl">
        <span className="block">
          Money owed: {du.actions} jobs and reminders that bring in {euros(du.euros)} {BASE[du.base]} more than doing nothing.
        </span>
        <span className="mt-1 block text-2xl sm:text-3xl">
          Likely sales: {ventes.actions} quotes and renewals, {euros(ventes.euros)} {BASE[ventes.base]} expected.
        </span>
      </h1>
      <p className="mt-2 text-xs text-gris">
        <span className="tampon text-vermillon">Estimate</span> both amounts are expected, not collected: rates measured on the history (see Assumptions).
      </p>
      {suite.length > 0 && <p className="mt-2 max-w-4xl text-gris">{suite.join(" ")}</p>}
    </>
  );
}

function valeurConstat(c: Constat): string {
  if (c.unite === "€ HT" || c.unite === "€ TTC") return `${euros(c.chiffre)} ${c.unite.slice(2)}`;
  if (c.unite === "%") return `${nombre(c.chiffre)} %`;
  return `${nombre(c.chiffre)} ${c.unite}`;
}

const VERDICT: Record<Verdict, { couleur: string; libelle: string }> = {
  vrai: { couleur: "text-billet", libelle: "true" },
  faux: { couleur: "text-vermillon", libelle: "false" },
  "à moitié": { couleur: "text-froid", libelle: "half true" },
};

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
  const recuperation = aRecuperer(actions);
  const top = trierFile(recuperation).slice(0, 3);

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm uppercase tracking-wide text-gris">{jourFr(meta.date_reference)}, 8 am · Marion, CEO · data as of that date</p>
        <Titre actions={actions} />
      </section>

      <BriefingVocal />

      <BarreEtats
        actions={montantsRecuperables(actions)}
      />

      <section>
        <div className="flex items-baseline justify-between border-b border-encre pb-1">
          <h2 className="font-titre text-lg font-bold uppercase">The 3 to sign first</h2>
          <Link href="/file" className="text-sm font-bold text-froid underline">
            Open the daily queue ({recuperation.length}) →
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
                      D-{a.jours_restants}
                    </span>
                  )}
                </div>
                <Link href={`/action/${encodeURIComponent(a.id)}`} className="font-bold hover:underline">
                  {a.titre}
                </Link>
                <p className="text-sm text-gris">{a.raison}</p>
              </div>
              <div className="chiffre text-lg font-semibold md:text-right">
                {euros(a.montant)} <span className="text-xs">{BASE[a.montant_base]}</span>
              </div>
              <Gestes action={alleger(a)} />
            </li>
          ))}
        </ol>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <h2 className="font-titre border-b border-encre pb-1 text-lg font-bold uppercase">What your data proves</h2>
          {fuites ? (
            <>
              <p className="mt-1 text-xs text-gris">{fuites.avertissement ?? "Measured history, not actionable."}</p>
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
                      <summary className="cursor-pointer text-froid">Reproduce this figure</summary>
                      <code className="chiffre block break-all bg-white p-2">{c.commande}</code>
                      {c.exemples.length > 0 && <p className="chiffre mt-1">Examples: {c.exemples.join(", ")}</p>}
                    </details>
                  </li>
                ))}
              </ul>
              <h3 className="font-titre mt-4 text-sm font-bold uppercase">What we were told, checked</h3>
              <ul className="divide-y divide-filet">
                {fuites.entretiens.map((e, i) => (
                  <li key={i} className="grid grid-cols-[auto_1fr] gap-3 py-2 text-sm">
                    <span className={`tampon ${VERDICT[e.verdict].couleur}`}>{VERDICT[e.verdict].libelle}</span>
                    <div>
                      <p>
                        <span className="font-bold">{e.qui}</span>: “{e.affirmation}”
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
            <h2 className="font-titre text-lg font-bold uppercase">Expected collections from the queue</h2>
            <span className="tampon text-vermillon">Estimate</span>
          </div>
          {tresorerie ? (
            <>
              <Courbe tresorerie={tresorerie} />
              <h3 className="font-titre mt-3 text-sm font-bold uppercase">Assumptions</h3>
              <ul className="text-sm">
                {tresorerie.hypotheses.map((h, i) => (
                  <li key={i} className="border-b border-filet py-1">
                    <span className="font-bold">{h.levier}</span>:{" "}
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
      <EtapeSuivante depuis="/" />
    </div>
  );
}

// The two lessons the history teaches, read from the measured constats (no figure typed here).
const PAIRES: { a: string; b: string; texte: (a: string, b: string) => string }[] = [
  {
    a: "paiement_30j_relancees",
    b: "paiement_30j_non_relancees",
    texte: (a, b) => `Chasing alone changes nothing: ${a} of chased invoices paid within 6 months, against ${b} without a reminder.`,
  },
  {
    a: "contrats_perdus_sans_proposition",
    b: "contrats_perdus_avec_proposition",
    texte: (a, b) => `A contract with no renewal offer is lost ${a} of the time, against ${b} with an offer.`,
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
