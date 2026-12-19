import Link from "next/link";
import { Absent } from "@/components/Absent";
import { EtapeSuivante } from "@/components/EtapeSuivante";
import { Repli } from "@/components/Repli";
import { lireConsignes } from "@/lib/consignes-serveur";
import { lirePlaybook } from "@/lib/data";
import { JOURNAL_NON_CONNECTE } from "@/lib/journal";
import { libelleEvenement } from "@/lib/libelles";
import type { Consigne, Playbook } from "@/lib/types";

export const dynamic = "force-dynamic";

function Consignes({ connecte, consignes }: { connecte: boolean; consignes: Consigne[] }) {
  if (!connecte) {
    return (
      <p>
        <span
          title={JOURNAL_NON_CONNECTE}
          tabIndex={0}
          className="inline-flex cursor-help items-center gap-2 rounded-full border border-filet bg-white px-3 py-1 text-sm text-gris"
        >
          <span aria-hidden className="h-2 w-2 rounded-full bg-jaune" />
          Démo locale : consignes indisponibles
        </span>
      </p>
    );
  }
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
          <p className="mt-1 text-xs text-gris" title={`Événement ${c.evenement_id} · entrée n° ${c.seq} du journal`}>
            {c.type ? libelleEvenement(c.type) : "Tout type"} · écarté par {c.acteur} · {new Date(c.horodatage).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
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
        <h1 className="font-titre text-2xl font-extrabold uppercase">Qui traite quoi</h1>
        <p className="mt-1 max-w-3xl text-gris">L’équipe et le moteur suivent les mêmes règles.</p>
      </header>

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">
          Consignes apprises <span className="chiffre text-sm font-normal text-gris">· {consignes.length}</span>
        </h2>
        <Consignes connecte={connecte} consignes={consignes} />
      </section>

      <section className="space-y-3">
        <h2 className="font-titre text-xl font-bold">
          Par type de demande <span className="chiffre text-sm font-normal text-gris">· {playbook.types.length}</span>
        </h2>
        <table className="hidden w-full border-collapse bg-white text-sm md:table">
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
                  <span className="font-semibold" title={t.description}>{libelleEvenement(t.id)}</span>
                </td>
                <td className="p-2">{t.poste.Paris}</td>
                <td className="p-2">{t.poste.Lyon}</td>
                <td className="p-2">{t.a_preparer}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="space-y-2 md:hidden">
          {playbook.types.map((t) => (
            <li key={t.id} className="border border-filet bg-white p-3 text-sm">
              <p className="font-semibold">{libelleEvenement(t.id)}</p>
              <p className="mt-1">
                <span className="text-gris">Paris :</span> {t.poste.Paris}
              </p>
              <p>
                <span className="text-gris">Lyon :</span> {t.poste.Lyon}
              </p>
              <p className="mt-1 text-gris">{t.a_preparer}</p>
            </li>
          ))}
        </ul>
        <Repli titre="Définition de chaque type">
          <dl className="space-y-1">
            {playbook.types.map((t) => (
              <div key={t.id}>
                <dt className="inline font-semibold text-encre">{libelleEvenement(t.id)}</dt> <dd className="inline">: {t.description}</dd>{" "}
                <span className="chiffre text-xs">({t.id})</span>
              </div>
            ))}
          </dl>
        </Repli>
      </section>

      <section className="space-y-3">
        <Repli titre={`L’organisation : ${playbook.postes.length} postes hors terrain`}>
          <Postes playbook={playbook} />
        </Repli>
      </section>

      <section className="space-y-3">
        <Repli titre="Détail technique : le texte exact envoyé au moteur">
          <p>
            Généré depuis le playbook (version <span className="chiffre">{playbook.version}</span>) et l’annuaire. Les consignes apprises s’y ajoutent à chaque
            appel.
          </p>
          <pre className="chiffre mt-2 whitespace-pre-wrap text-xs text-encre">{playbook.prompt_systeme}</pre>
        </Repli>
      </section>
      <EtapeSuivante depuis="/regles" />
    </div>
  );
}
