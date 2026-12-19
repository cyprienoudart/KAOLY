import type React from "react";
import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { IphonesAccueil } from "@/components/IphonesAccueil";
import { Estime } from "@/components/Estime";
import { lireActions, lireEquipes, lireMeta } from "@/lib/data";
import { aRecuperer } from "@/lib/file";
import { eurosRonds, jourFr, nombre } from "@/lib/format";
import { construireTitre } from "@/lib/titre";
import { trierFile } from "@/lib/tri";
import { type Action, type Equipe, type Meta } from "@/lib/types";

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

const ESTIME = "Montant attendu, pas encaissé : taux mesurés sur l’historique (détail dans Preuves).";

// Up to ten, a count reads better in words and never leaves a lone digit at the end of a title line.
const LETTRES = ["Zéro", "Une", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept", "Huit", "Neuf", "Dix"];
function enLettres(n: number): string {
  return LETTRES[n] ?? nombre(n);
}

/** The CEO's opening, as decided in the v7 mock-up: a greeting, one sentence, four figures. */
function Ouverture({ date, top, lot, actions }: { date: string; top: Action[]; lot: Action[]; actions: Action[] }) {
  const { du, ventes } = construireTitre(actions);
  const signatures = top.length + (lot.length > 0 ? 1 : 0);
  const releve: { libelle: string; valeur: React.ReactNode; signal?: boolean; vert?: boolean; estime?: string }[] = [
    { libelle: "À signer", valeur: nombre(signatures), signal: true },
    { libelle: "En jeu ce matin", valeur: totalParBase([...top, ...lot]) },
    { libelle: "Argent dû récupérable", valeur: <>{eurosRonds(du.euros)} <Base>{du.base}</Base></>, vert: true, estime: ESTIME },
    { libelle: "Ventes probables", valeur: <>{eurosRonds(ventes.euros)} <Base>{ventes.base}</Base></>, estime: ESTIME },
  ];
  return (
    <section className="relative">
      <div className="hidden lg:block">
        <IphonesAccueil />
      </div>
      <p className="font-semibold text-gris">{date}</p>
      <h1 className="font-titre mt-3 max-w-[15ch] text-[2.1rem] font-extrabold leading-[1.04] sm:text-[3.9rem]">
        Bonjour Marion. {signatures > 1 ? `${enLettres(signatures)} signatures` : "Une signature"} ce matin.
      </h1>
      <p className="mt-4 max-w-[46ch] text-lg leading-relaxed text-gris sm:text-xl">
        Tout est rédigé. Le reste est réparti entre vos équipes, un peu chaque jour.
      </p>
      <dl className="mt-10 grid grid-cols-2 gap-y-5 border-t-2 border-encre lg:mt-16 lg:grid-cols-4">
        {releve.map((c, i) => (
          <div key={c.libelle} className={`pt-4 pr-4 ${i % 2 === 0 ? "border-r border-filet" : ""} lg:border-r lg:last:border-r-0 lg:mr-5`}>
            <dt className="flex items-center gap-2 text-[0.9rem] font-semibold text-gris">
              {c.signal && <span className="inline-block size-2.5 rounded-full bg-[#f2a900]" />}
              {c.libelle}
              {c.estime && <Estime explication={c.estime} />}
            </dt>
            <dd className={`font-titre mt-1 text-[1.7rem] font-extrabold sm:text-[2.3rem] ${c.vert ? "text-billet" : ""}`}>{c.valeur}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4">
        <Link href="/preuves" className="font-semibold text-froid underline decoration-filet underline-offset-4 hover:text-encre">
          Comment on sait ? →
        </Link>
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

export default async function Accueil() {
  let actions: Action[];
  let meta: Meta;
  let equipes: Equipe[] | null = null;
  let erreurEquipes: unknown = null;
  try {
    [actions, meta] = await Promise.all([lireActions(), lireMeta()]);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  try {
    equipes = await lireEquipes();
  } catch (e) {
    erreurEquipes = e;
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
      <EtapeSuivante depuis="/" />
    </div>
  );
}
