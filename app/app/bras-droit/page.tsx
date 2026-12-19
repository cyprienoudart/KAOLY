import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { BarreEtats } from "@/components/BarreEtats";
import { Rappels } from "@/components/Rappels";
import { lireActions, lireBrief, lireRappels } from "@/lib/data";
import { contenuCarte, postesActifs } from "@/lib/bras-droit";
import { lienFile } from "@/lib/file";
import { actionsOuvertes } from "@/lib/rappels";
import { BASE, euros, jourFr, nombre } from "@/lib/format";
import { montantsRecuperables } from "@/lib/titre";
import type { Action, Brief, DecisionBrief, EquipeBrief, Rappels as DonneesRappels } from "@/lib/types";

export const dynamic = "force-dynamic";

// Actions shown per decision before the rest folds away (display only, not a figure).
const VISIBLES = 3;

function lienAction(id: string): string {
  return `/action/${encodeURIComponent(id)}`;
}

function Decision({ d, rang }: { d: DecisionBrief; rang: number }) {
  const visibles = d.actions.slice(0, VISIBLES);
  const reste = d.actions.slice(VISIBLES);
  return (
    <li className="border border-encre bg-white p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide text-gris">
            Decision {rang} · {d.nb_actions} action{d.nb_actions > 1 ? "s" : ""} · rule {d.regle}
          </p>
          <h3 className="font-titre mt-1 text-xl font-bold leading-tight">{d.titre}</h3>
          <p className="mt-1 text-sm text-gris">{d.question}</p>
        </div>
        <div className="shrink-0 md:text-right">
          <div className="chiffre text-2xl font-semibold">
            {euros(d.montant)} <span className="text-sm">{BASE[d.montant_base]}</span>
          </div>
          {d.actions[0] && (
            <Link
              href={lienAction(d.actions[0].id)}
              className="mt-2 inline-block border border-froid bg-froid px-3 py-1.5 text-sm font-bold text-white hover:bg-white hover:text-froid"
            >
              See the proof and decide →
            </Link>
          )}
        </div>
      </div>
      <ul className="mt-3 divide-y divide-filet border-t border-filet text-sm">
        {visibles.map((a) => (
          <li key={a.id} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[1fr_auto] sm:gap-4">
            <Link href={lienAction(a.id)} className="font-bold text-froid hover:underline">
              {a.titre}
            </Link>
            <span className="text-xs text-gris sm:text-right">{a.poste}</span>
          </li>
        ))}
      </ul>
      {reste.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-froid">
            See the other {reste.length}
          </summary>
          <ul className="divide-y divide-filet">
            {reste.map((a) => (
              <li key={a.id} className="py-1.5">
                <Link href={lienAction(a.id)} className="hover:underline">
                  {a.titre}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function CarteEquipe({ e }: { e: EquipeBrief }) {
  const postes = postesActifs(e.postes);
  const contenu = contenuCarte(e);
  return (
    <li className="flex flex-col border border-encre bg-white">
      <Link href={lienFile({ equipe: e.equipe })} className="group block p-4 hover:bg-papier">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-titre text-lg font-bold uppercase group-hover:underline">{e.equipe}</h3>
          <span className="chiffre text-sm">
            {nombre(e.nb_actions)} action{e.nb_actions > 1 ? "s" : ""}
          </span>
        </div>
        {contenu.etat === "vide" && <p className="mt-2 text-sm text-gris">Nothing queued today.</p>}
        {contenu.etat === "sans_montant" && <p className="mt-2 text-sm text-gris">No amount: data fixes.</p>}
        {contenu.etat === "montants" && (
          <div className="mt-2 space-y-0.5">
            {contenu.montants.map((m) => (
              <div key={m.base} className="chiffre text-lg font-semibold">
                {euros(m.valeur)} <span className="text-xs font-normal">{BASE[m.base]}</span>
              </div>
            ))}
          </div>
        )}
      </Link>
      {postes.length > 0 && (
        <ul className="mt-auto divide-y divide-filet border-t border-filet text-sm">
          {postes.map((p) => (
            <li key={`${p.poste}-${p.site}`}>
              <Link href={lienFile({ equipe: e.equipe, poste: p.poste })} className="grid grid-cols-[1fr_auto] gap-3 px-4 py-2 hover:bg-papier">
                <span>
                  <span className="font-bold">{p.poste}</span> <span className="text-xs text-gris">· {p.site}</span>
                </span>
                <span className="chiffre whitespace-nowrap text-right text-xs">
                  {nombre(p.nb_actions)} · {euros(p.montant)} {p.montant_base && BASE[p.montant_base]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default async function BrasDroit() {
  let brief: Brief;
  let actions: Action[];
  let rappels: DonneesRappels;
  try {
    [brief, actions, rappels] = await Promise.all([lireBrief(), lireActions(), lireRappels()]);
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const n = brief.decisions.length;
  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm uppercase tracking-wide text-gris">{jourFr(brief.date_reference)} · Marion, CEO · right hand</p>
        <h1 className="font-titre mt-1 max-w-4xl text-3xl font-extrabold leading-tight sm:text-4xl">
          {n === 0
            ? "Nothing awaits your decision today: everything has gone to the teams."
            : `${n} decision${n > 1 ? "s await" : " awaits"} your signature. The rest has already gone to the teams.`}
        </h1>
        <p className="mt-2 max-w-4xl text-sm text-gris">
          At most {brief.max_decisions} decisions, sorted by stake in euros ex VAT. Each row opens the action and its proof (source file and
          row).
        </p>
      </section>

      {n > 0 && (
        <section aria-label="Today’s decisions">
          <ol className="space-y-4">
            {brief.decisions.map((d, i) => (
              <Decision key={d.id} d={d} rang={i + 1} />
            ))}
          </ol>
        </section>
      )}

      <section aria-label="What the teams hold">
        <div className="flex items-baseline justify-between border-b border-encre pb-1">
          <h2 className="font-titre text-lg font-bold uppercase">What the teams are handling</h2>
          <Link href="/file" className="text-sm font-bold text-froid underline">
            Whole queue →
          </Link>
        </div>
        <p className="mt-1 text-xs text-gris">Without you: each action is already routed to the role that handles it. Ex VAT and inc VAT are two separate totals.</p>
        <ul className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {brief.equipes.map((e) => (
            <CarteEquipe key={e.equipe} e={e} />
          ))}
        </ul>
      </section>

      <section aria-label="Recoverable and collected">
        <h2 className="font-titre mb-2 border-b border-encre pb-1 text-lg font-bold uppercase">Recoverable, then collected</h2>
        <BarreEtats
          actions={montantsRecuperables(actions)}
        />
      </section>

      <Rappels donnees={rappels} dateReference={brief.date_reference} actionsOuvertes={actionsOuvertes(rappels.rappels, actions)} />
      <EtapeSuivante depuis="/bras-droit" />
    </div>
  );
}
