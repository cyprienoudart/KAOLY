import type React from "react";
import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { Courbe } from "@/components/Courbe";
import { BlocRejeu } from "@/components/BlocRejeu";
import { lireActions, lireEquipes, lireFuites, lireGrille, lireMeta, lireRejeu, lireTresorerie } from "@/lib/data";
import { aRecuperer } from "@/lib/file";
import { euros, eurosRonds, jourFr, nombre } from "@/lib/format";
import { construireTitre } from "@/lib/titre";
import { trierFile } from "@/lib/tri";
import { type Action, type Constat, type Equipe, type Fuites, type Grille, type Meta, type Rejeu, type Tresorerie } from "@/lib/types";

export const dynamic = "force-dynamic";

/** HT and TTC are never added together: one amount per base, joined. */
function totalParBase(actions: Action[]): React.ReactNode {
  const par = { HT: 0, TTC: 0 };
  for (const a of actions) par[a.montant_base] += a.montant;
  const parts = (["HT", "TTC"] as const).filter((b) => par[b] > 0);
  if (parts.length === 0) return eurosRonds(0);
  return parts.map((b, i) => (
    <span key={b} className="whitespace-nowrap">
      {i > 0 && " + "}
      {eurosRonds(par[b])} <Base>{b}</Base>
    </span>
  ));
}

const Base = ({ children }: { children: React.ReactNode }) => (
  <i className="font-texte text-base font-semibold not-italic text-gris" style={{ fontStretch: "100%" }}>{children}</i>
);

/** The CEO's opening, as decided in the v7 mock-up: a greeting, one sentence, four figures. */
function Ouverture({ date, top, lot, actions }: { date: string; top: Action[]; lot: Action[]; actions: Action[] }) {
  const { du, ventes } = construireTitre(actions);
  const signatures = top.length + (lot.length > 0 ? 1 : 0);
  const releve: { libelle: string; valeur: React.ReactNode; signal?: boolean; vert?: boolean }[] = [
    { libelle: "À signer", valeur: nombre(signatures), signal: true },
    { libelle: "En jeu ce matin", valeur: totalParBase([...top, ...lot]) },
    { libelle: "Argent dû récupérable", valeur: <>{eurosRonds(du.euros)} <Base>{du.base}</Base></>, vert: true },
    { libelle: "Ventes probables", valeur: <>{eurosRonds(ventes.euros)} <Base>{ventes.base}</Base></> },
  ];
  return (
    <section>
      <p className="font-semibold text-gris">{date}</p>
      <h1 className="font-titre mt-3 max-w-[15ch] text-[2.1rem] font-extrabold leading-[1.04] sm:text-[3.9rem]">
        Bonjour Marion. {signatures > 1 ? `${nombre(signatures)} signatures` : "Une signature"} ce matin.
      </h1>
      <p className="mt-4 max-w-[46ch] text-lg leading-relaxed text-gris sm:text-xl">
        Tout est rédigé. Le reste est réparti entre vos équipes, un peu chaque jour.
      </p>
      <dl className="mt-10 grid grid-cols-2 gap-y-5 border-t-2 border-encre lg:grid-cols-4">
        {releve.map((c, i) => (
          <div key={c.libelle} className={`pt-4 pr-4 ${i % 2 === 0 ? "border-r border-filet" : ""} lg:border-r lg:last:border-r-0 lg:mr-5`}>
            <dt className="flex items-center gap-2 text-[0.9rem] font-semibold text-gris">
              {c.signal && <span className="inline-block size-2.5 rounded-full bg-[#f2a900]" />}
              {c.libelle}
            </dt>
            <dd className={`font-titre mt-1 text-[1.7rem] font-extrabold sm:text-[2.3rem] ${c.vert ? "text-billet" : ""}`}>{c.valeur}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-gris">
        <span className="tampon text-vermillon">Estimation</span> montants attendus, pas encaissés : taux mesurés sur l’historique (voir Hypothèses).
      </p>
    </section>
  );
}

/** « Pour vous » : the few decisions, one line each, each opening its draft to review before anything leaves. */
function PourVous({ top, lot }: { top: Action[]; lot: Action[] }) {
  const ligne = "grid grid-cols-[12px_1fr_auto] items-center gap-4 border-b border-filet py-5 sm:grid-cols-[12px_1fr_auto_auto] sm:gap-6";
  const bouton = "inline-flex h-12 min-w-[9rem] items-center justify-center rounded-xl bg-encre px-5 font-bold text-white hover:bg-[#1e4357]";
  const temoin = <span className="size-3 rounded-full bg-[#f2a900] shadow-[0_0_0_5px_rgba(242,169,0,.18)]" />;
  return (
    <section>
      <h2 className="font-titre text-[1.65rem] font-extrabold">Pour vous</h2>
      <p className="mt-1 text-gris">Rien ne part sans votre accord. Chaque envoi se relit d’abord.</p>
      <ol className="mt-4 border-t-2 border-encre">
        {top.map((a) => (
          <li key={a.id} className={ligne}>
            {temoin}
            <div className="min-w-0">
              <b className="block text-[1.2rem]">{a.client.nom}</b>
              <span className="block text-gris">{a.titre}</span>
            </div>
            <span className="font-titre hidden text-[1.75rem] font-extrabold sm:block">
              {eurosRonds(a.montant)} <i className="text-base font-semibold not-italic text-gris">{a.montant_base}</i>
            </span>
            <Link href={`/action/${encodeURIComponent(a.id)}`} className={bouton}>Relire</Link>
          </li>
        ))}
        {lot.length > 0 && (
          <li className={ligne}>
            {temoin}
            <div className="min-w-0">
              <b className="block text-[1.2rem]">{nombre(lot.length)} actions qui expirent sous 7 jours</b>
              <span className="block text-gris">Lot déjà rédigé : retirez ce qui ne va pas, validez le reste</span>
            </div>
            <span className="font-titre hidden text-[1.75rem] font-extrabold sm:block">{totalParBase(lot)}</span>
            <Link href="/file" className={bouton}>Parcourir</Link>
          </li>
        )}
      </ol>
    </section>
  );
}

/** The stock split by team: nobody gets everything at once. */
function Equipes({ equipes }: { equipes: Equipe[] }) {
  const parEquipe = new Map<string, { postes: Set<string>; actions: number; euros: number }>();
  for (const e of equipes) {
    const g = parEquipe.get(e.equipe) ?? { postes: new Set<string>(), actions: 0, euros: 0 };
    g.postes.add(e.poste);
    g.actions += e.nb_actions;
    g.euros += e.euros_attendus;
    parEquipe.set(e.equipe, g);
  }
  const total = [...parEquipe.values()].reduce((t, g) => t + g.actions, 0) || 1;
  return (
    <section>
      <h2 className="font-titre text-[1.65rem] font-extrabold">Vos équipes</h2>
      <p className="mt-1 text-gris">Le reste du stock est réparti par équipe. Personne ne reçoit tout d’un coup.</p>
      <div className="mt-5 grid gap-5 md:grid-cols-3">
        {[...parEquipe.entries()].map(([nom, g]) => (
          <div key={nom} className="rounded-2xl border border-filet bg-white p-5">
            <h3 className="font-titre text-xl font-extrabold">{nom}</h3>
            <p className="mt-1 mb-4 text-[0.9rem] leading-snug text-gris">{[...g.postes].join(", ")}</p>
            <div className="h-2.5 overflow-hidden rounded bg-[#dde9ef]">
              <i className="block h-full rounded bg-encre" style={{ width: `${Math.max(3, (g.actions / total) * 100)}%` }} />
            </div>
            <div className="mt-3 flex items-baseline justify-between text-[0.9rem] text-gris">
              <span><b className="font-titre text-2xl font-extrabold text-encre">{nombre(g.actions)}</b> actions</span>
              <span>{eurosRonds(g.euros)} attendus</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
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
  let equipes: Equipe[] | null = null;
  let erreurEquipes: unknown = null;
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
    equipes = await lireEquipes();
  } catch (e) {
    erreurEquipes = e;
  }
  try {
    rejeu = await lireRejeu();
  } catch (e) {
    erreurRejeu = e;
  }
  const recuperation = aRecuperer(actions);
  const triees = trierFile(recuperation);
  const top = triees.slice(0, 3);
  const lot = triees.slice(3).filter((a) => a.jours_restants !== null && a.jours_restants <= 7);

  return (
    <div className="space-y-16 pb-10">
      <Ouverture date={jourFr(meta.date_reference)} top={top} lot={lot} actions={actions} />
      <PourVous top={top} lot={lot} />
      {equipes ? <Equipes equipes={equipes} /> : <Absent erreur={erreurEquipes} />}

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
      <EtapeSuivante depuis="/" />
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
