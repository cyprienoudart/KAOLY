import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { Repli } from "@/components/Repli";
import { lireBrief } from "@/lib/data";
import { BASE, eurosRonds, jourFr, nombre } from "@/lib/format";
import type { Brief, DecisionBrief } from "@/lib/types";

export const dynamic = "force-dynamic";

function lienAction(id: string): string {
  return `/action/${encodeURIComponent(id)}`;
}

/** One decision, on the same template as « Pour vous »: short title, amount, one button; the why and the list fold away. */
function Decision({ d }: { d: DecisionBrief }) {
  const premiere = d.actions[0];
  return (
    <li className="border-b border-filet py-5">
      <div className="grid grid-cols-[12px_1fr_auto] items-center gap-4 sm:grid-cols-[12px_1fr_auto_auto] sm:gap-6">
        <span className="size-3 rounded-full bg-[#f2a900] shadow-[0_0_0_5px_rgba(242,169,0,.18)]" />
        <div className="min-w-0">
          <b className="block text-[1.2rem] leading-snug">{d.titre}</b>
          <span className="font-titre block text-[1.35rem] font-extrabold sm:hidden">
            {eurosRonds(d.montant)} <i className="text-sm font-semibold not-italic text-gris">{BASE[d.montant_base]}</i>
          </span>
        </div>
        <span className="font-titre hidden whitespace-nowrap text-[1.75rem] font-extrabold sm:block">
          {eurosRonds(d.montant)} <i className="text-base font-semibold not-italic text-gris">{BASE[d.montant_base]}</i>
        </span>
        {premiere && (
          <Link
            href={lienAction(premiere.id)}
            className="inline-flex h-12 min-w-[7rem] items-center justify-center rounded-xl bg-encre px-5 font-bold text-white hover:bg-[#1e4357]"
          >
            Decide
          </Link>
        )}
      </div>
      <div className="mt-2 pl-7">
        <Repli titre={d.nb_actions > 1 ? `See the ${nombre(d.nb_actions)} actions` : "See the action"}>
          <p className="mb-2">{d.question}</p>
          <p className="mb-2 text-xs">Rule {d.regle}</p>
          <ul className="divide-y divide-filet">
            {d.actions.map((a) => (
              <li key={a.id} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[1fr_auto] sm:gap-4">
                <Link href={lienAction(a.id)} className="font-semibold text-encre hover:underline">
                  {a.titre}
                </Link>
                <span className="text-xs sm:text-right">{a.poste}</span>
              </li>
            ))}
          </ul>
        </Repli>
      </div>
    </li>
  );
}

export default async function BrasDroit() {
  let brief: Brief;
  try {
    brief = await lireBrief();
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const n = brief.decisions.length;
  return (
    <div className="space-y-10 pb-10">
      <section>
        <p className="font-semibold text-gris">{jourFr(brief.date_reference)}</p>
        <h1 className="font-titre mt-3 max-w-[22ch] text-[2.1rem] font-extrabold leading-[1.04] sm:text-[3.2rem]">
          {n === 0 ? "Nothing to sign today." : `${nombre(n)} decision${n > 1 ? "s" : ""} to sign.`}
        </h1>
        <p className="mt-4 max-w-[46ch] text-lg text-gris">The rest has already gone to the teams.</p>
      </section>

      {n > 0 && (
        <section aria-label="Today’s decisions">
          <ol className="border-t-2 border-encre">
            {brief.decisions.map((d) => (
              <Decision key={d.id} d={d} />
            ))}
          </ol>
          <p className="mt-4">
            <Link href="/preuves#suivi" className="font-semibold text-froid underline decoration-filet underline-offset-4 hover:text-encre">
              What the teams are handling →
            </Link>
          </p>
        </section>
      )}

      <EtapeSuivante depuis="/bras-droit" />
    </div>
  );
}
