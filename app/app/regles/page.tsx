import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { lireConsignes } from "@/lib/consignes-serveur";
import { lirePlaybook } from "@/lib/data";
import { JOURNAL_NON_CONNECTE } from "@/lib/journal";
import type { Consigne, Playbook } from "@/lib/types";

export const dynamic = "force-dynamic";

function Consignes({ connecte, consignes }: { connecte: boolean; consignes: Consigne[] }) {
  if (!connecte) return <p className="chiffre text-sm text-vermillon">{JOURNAL_NON_CONNECTE}</p>;
  if (consignes.length === 0) {
    return (
      <p className="text-sm text-gris">
        Aucune pour l’instant. Écartez une carte avec un motif sur <Link href="/rattrapage" className="underline">Rattrapage</Link> ou{" "}
        <Link href="/croissance" className="underline">Croissance</Link> : le motif devient une consigne, et le moteur la suit dès l’appel suivant.
      </p>
    );
  }
  return (
    <ol className="space-y-2">
      {[...consignes].reverse().map((c) => (
        <li key={c.seq} className="border-l-4 border-froid bg-white px-3 py-2">
          <p>{c.texte}</p>
          <p className="chiffre mt-1 text-xs text-gris">
            {c.type ?? "tout type"} · écarté par {c.acteur} sur {c.evenement_id} · {c.horodatage.slice(0, 16).replace("T", " ")} · entrée n° {c.seq} du journal
          </p>
        </li>
      ))}
    </ol>
  );
}

function Postes({ playbook }: { playbook: Playbook }) {
  const services = new Map<string, Playbook["postes"]>();
  for (const p of playbook.postes) services.set(p.service, [...(services.get(p.service) ?? []), p]);
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[...services].map(([service, postes]) => (
        <div key={service} className="border border-filet bg-white p-3">
          <p className="font-titre font-bold uppercase">{service}</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {postes.map((p) => (
              <li key={`${p.poste}-${p.site}`} className="flex justify-between gap-2">
                <span>{p.poste}</span>
                <span className="chiffre shrink-0 text-xs text-gris">
                  {p.site} · {p.effectif}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export default async function PageRegles() {
  let playbook: Playbook;
  try {
    playbook = await lirePlaybook();
  } catch (e) {
    return <Absent erreur={e} />;
  }
  const { connecte, consignes } = await lireConsignes();

  return (
    <div className="space-y-8">
      <header className="border-b border-encre pb-4">
        <p className="text-xs uppercase text-gris">Phase 2 · poser la base</p>
        <h1 className="font-titre text-2xl font-extrabold uppercase">Les règles de l’entreprise</h1>
        <p className="mt-1 max-w-3xl">
          Qui traite quoi, ce qu’il faut préparer, et ce que la direction a corrigé. Une seule source, le playbook (version{" "}
          <span className="chiffre">{playbook.version}</span>) : l’équipe et le moteur suivent la même ligne.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">
          Consignes apprises <span className="chiffre text-sm font-normal text-gris">· {consignes.length} · ajoutées au prompt à chaque appel du moteur</span>
        </h2>
        <Consignes connecte={connecte} consignes={consignes} />
      </section>

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">
          Qui traite quoi <span className="chiffre text-sm font-normal text-gris">· {playbook.types.length} types d’événements</span>
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse bg-white text-sm">
            <thead>
              <tr className="border-b border-encre text-left text-xs uppercase text-gris">
                <th className="p-2">Type</th>
                <th className="p-2">Paris</th>
                <th className="p-2">Lyon</th>
                <th className="p-2">À préparer</th>
              </tr>
            </thead>
            <tbody>
              {playbook.types.map((t) => (
                <tr key={t.id} className="border-b border-filet align-top">
                  <td className="p-2">
                    <span className="chiffre font-semibold">{t.id}</span>
                    <span className="block text-xs text-gris">{t.description}</span>
                  </td>
                  <td className="p-2">{t.poste.Paris}</td>
                  <td className="p-2">{t.poste.Lyon}</td>
                  <td className="p-2">{t.a_preparer}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">
          L’organisation <span className="chiffre text-sm font-normal text-gris">· {playbook.postes.length} postes hors terrain</span>
        </h2>
        <Postes playbook={playbook} />
      </section>

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">Le prompt de base du moteur</h2>
        <details className="border border-filet bg-white p-3">
          <summary className="cursor-pointer text-sm">Le texte exact envoyé au modèle, généré depuis le playbook et l’annuaire</summary>
          <pre className="chiffre mt-2 whitespace-pre-wrap text-xs">{playbook.prompt_systeme}</pre>
        </details>
      </section>
      <EtapeSuivante depuis="/regles" />
    </div>
  );
}
