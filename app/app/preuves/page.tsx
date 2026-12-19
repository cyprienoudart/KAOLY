import Link from "next/link";
import { Absent } from "@/components/Absent";
import { BarreEtats } from "@/components/BarreEtats";
import { BlocRejeu } from "@/components/BlocRejeu";
import { Courbe } from "@/components/Courbe";
import { Estime } from "@/components/Estime";
import { Rappels } from "@/components/Rappels";
import { Repli } from "@/components/Repli";
import { lireActions, lireBrief, lireFuites, lireGrille, lireMeta, lireRappels, lireRejeu, lireTresorerie } from "@/lib/data";
import { contenuCarte, postesActifs } from "@/lib/bras-droit";
import { lienFile } from "@/lib/file";
import { dateFr, euros, nombre } from "@/lib/format";
import { actionsOuvertes } from "@/lib/rappels";
import { montantsRecuperables } from "@/lib/titre";
import type { Action, Brief, Constat, EquipeBrief, Fuites, Grille, Meta, Rappels as DonneesRappels, Rejeu, Tresorerie } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Every figure of the other pages has its proof here, one click away: what moved out of the home page and the right-hand page. */
const SECTIONS = [
  { id: "rejeu", titre: "Si Recette avait tourné" },
  { id: "donnees", titre: "Ce que vos données prouvent" },
  { id: "encaissements", titre: "Encaissements attendus" },
  { id: "suivi", titre: "Suivi" },
  { id: "rappels", titre: "Rappels rejoués" },
  { id: "sources", titre: "Sources" },
] as const;

type Id = (typeof SECTIONS)[number]["id"];

function Section({ id, children }: { id: Id; children: React.ReactNode }) {
  const titre = SECTIONS.find((s) => s.id === id)?.titre;
  return (
    <section id={id} aria-labelledby={`${id}-titre`} className="scroll-mt-24 space-y-4">
      <h2 id={`${id}-titre`} className="font-titre border-b-2 border-encre pb-1 text-[1.65rem] font-extrabold">
        {titre}
      </h2>
      {children}
    </section>
  );
}

/** Tries one reader; a missing file shows the absence notice in its own section instead of breaking the page. */
async function lire<T>(f: () => Promise<T>): Promise<{ ok: T } | { erreur: unknown }> {
  try {
    return { ok: await f() };
  } catch (e) {
    return { erreur: e };
  }
}

function valeurConstat(c: Constat): string {
  if (c.unite === "€ HT" || c.unite === "€ TTC") return `${euros(c.chiffre)} ${c.unite.slice(2)}`;
  if (c.unite === "%") return `${nombre(c.chiffre)} %`;
  return `${nombre(c.chiffre)} ${c.unite}`;
}

const VERDICT: Record<string, string> = { vrai: "text-billet", faux: "text-vermillon", "à moitié": "text-froid" };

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
    <ul className="space-y-2">
      {lecons.map((l) => (
        <li key={l.cle} className="border-l-4 border-vermillon bg-white px-3 py-2 font-bold">{l.texte}</li>
      ))}
    </ul>
  );
}

function Donnees({ fuites }: { fuites: Fuites }) {
  return (
    <>
      <Lecons constats={fuites.constats} />
      <ul className="divide-y divide-filet border-t border-filet">
        {fuites.constats.map((c) => (
          <li key={c.id} className="py-3">
            <div className="flex items-baseline justify-between gap-4">
              <b>{c.titre}</b>
              <span className="font-titre whitespace-nowrap text-lg font-extrabold">{valeurConstat(c)}</span>
            </div>
            <Repli titre="Reproduire ce chiffre">
              <p>{c.definition}</p>
              <code className="chiffre mt-2 block break-all bg-white p-2 text-xs">{c.commande}</code>
              {c.exemples.length > 0 && <p className="chiffre mt-1 text-xs">Exemples : {c.exemples.join(", ")}</p>}
            </Repli>
          </li>
        ))}
      </ul>
      <Repli titre="Ce qu’on nous a dit, vérifié">
        {fuites.avertissement && <p className="mb-2">{fuites.avertissement}</p>}
        <ul className="divide-y divide-filet">
          {fuites.entretiens.map((e, i) => (
            <li key={i} className="grid grid-cols-[auto_1fr] gap-3 py-2">
              <span className={`tampon ${VERDICT[e.verdict] ?? ""}`}>{e.verdict}</span>
              <div>
                <p className="text-encre">
                  <b>{e.qui}</b> : « {e.affirmation} »
                </p>
                <p className="text-xs">{e.preuve}</p>
              </div>
            </li>
          ))}
        </ul>
      </Repli>
    </>
  );
}

function Encaissements({ tresorerie }: { tresorerie: Tresorerie }) {
  return (
    <>
      <p className="text-gris">
        Ce que la file peut encaisser semaine après semaine si elle est traitée.
        <Estime explication="Montants attendus, pas encaissés : taux mesurés sur l’historique (voir les hypothèses)." />
      </p>
      <Courbe tresorerie={tresorerie} />
      <Repli titre="Hypothèses">
        <ul>
          {tresorerie.hypotheses.map((h, i) => (
            <li key={i} className="border-b border-filet py-1">
              <b className="text-encre">{h.levier}</b> : <span className="chiffre">{nombre(h.taux * 100)} %</span> — {h.justification}
            </li>
          ))}
        </ul>
      </Repli>
    </>
  );
}

function CarteEquipe({ e }: { e: EquipeBrief }) {
  const postes = postesActifs(e.postes);
  const contenu = contenuCarte(e);
  return (
    <li className="flex flex-col rounded-2xl border border-filet bg-white">
      <Link href={lienFile({ equipe: e.equipe })} className="group block p-4 hover:bg-papier">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-titre text-lg font-extrabold group-hover:underline">{e.equipe}</h3>
          <span className="chiffre text-sm">
            {nombre(e.nb_actions)} action{e.nb_actions > 1 ? "s" : ""}
          </span>
        </div>
        {contenu.etat === "vide" && <p className="mt-2 text-sm text-gris">Rien en file aujourd’hui.</p>}
        {contenu.etat === "sans_montant" && <p className="mt-2 text-sm text-gris">Aucun montant : corrections de données.</p>}
        {contenu.etat === "montants" && (
          <div className="mt-2 space-y-0.5">
            {contenu.montants.map((m) => (
              <div key={m.base} className="chiffre text-lg font-semibold">
                {euros(m.valeur)} <span className="text-xs font-normal">{m.base}</span>
              </div>
            ))}
          </div>
        )}
      </Link>
      {postes.length > 0 && (
        <Repli titre={`${nombre(postes.length)} poste${postes.length > 1 ? "s" : ""}`}>
          <ul className="divide-y divide-filet">
            {postes.map((p) => (
              <li key={`${p.poste}-${p.site}`}>
                <Link href={lienFile({ equipe: e.equipe, poste: p.poste })} className="grid grid-cols-[1fr_auto] gap-3 px-4 py-2 hover:bg-papier">
                  <span>
                    <b className="text-encre">{p.poste}</b> <span className="text-xs">· {p.site}</span>
                  </span>
                  <span className="chiffre whitespace-nowrap text-right text-xs">
                    {nombre(p.nb_actions)} · {euros(p.montant)} {p.montant_base}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Repli>
      )}
    </li>
  );
}

function Suivi({ actions, brief }: { actions: Action[]; brief: Brief }) {
  return (
    <>
      <BarreEtats actions={montantsRecuperables(actions)} />
      <h3 className="font-titre pt-2 text-xl font-extrabold">Ce que les équipes ont en charge</h3>
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {brief.equipes.map((e) => (
          <CarteEquipe key={e.equipe} e={e} />
        ))}
      </ul>
    </>
  );
}

function MoisParMois({ rejeu }: { rejeu: Rejeu }) {
  return (
    <Repli titre="Mois par mois">
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Mois par mois, tableau défilable">
        <table className="chiffre w-full border-collapse text-xs">
          <thead className="text-left uppercase">
            <tr className="border-b border-encre">
              <th className="py-1 pr-2 font-normal">Mois</th>
              <th className="py-1 pr-2 text-right font-normal">Bons</th>
              <th className="py-1 pr-2 text-right font-normal">dont jamais facturés</th>
              <th className="py-1 pr-2 text-right font-normal">€ HT jamais facturés</th>
              <th className="py-1 pr-2 text-right font-normal">Contrats J-90</th>
              <th className="py-1 pr-2 text-right font-normal">Contentieux</th>
              <th className="py-1 font-normal">Exemples</th>
            </tr>
          </thead>
          <tbody className="text-encre">
            {rejeu.mois.map((m) => (
              <tr key={m.mois} className="border-b border-filet">
                <td className="py-1 pr-2">{m.mois}</td>
                <td className="py-1 pr-2 text-right">{m.bons_signales}</td>
                <td className="py-1 pr-2 text-right">{m.bons_jamais_factures}</td>
                <td className="py-1 pr-2 text-right">{m.bons_jamais_factures_ht.toLocaleString("fr-FR", { minimumFractionDigits: 2 })}</td>
                <td className="py-1 pr-2 text-right">{m.contrats_signales_j90}</td>
                <td className="py-1 pr-2 text-right">{m.contentieux_nouveaux}</td>
                <td className="py-1 text-gris">{[...m.exemples.bons, ...m.exemples.contrats, ...m.exemples.contentieux].join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Repli>
  );
}

function Sources({ meta }: { meta: Meta }) {
  const [jour, heure] = meta.genere_le.split("T");
  return (
    <>
      <p className="text-lg">
        Calculés le {dateFr(jour)} à {heure.slice(0, 5)}, à partir de {nombre(meta.sources.length)} fichiers bruts, sans saisie manuelle.
      </p>
      <ul className="chiffre grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {meta.sources.map((s) => (
          <li key={s.fichier} className="border-b border-filet py-1">
            {s.fichier} · {nombre(s.lignes)} lignes
          </li>
        ))}
      </ul>
      <Repli titre="Commande qui les recalcule">
        <code className="chiffre block break-all bg-white p-2 text-xs">{meta.commande}</code>
      </Repli>
    </>
  );
}

export default async function Preuves() {
  const [rejeu, grille, fuites, tresorerie, actions, brief, rappels, meta] = await Promise.all([
    lire<Rejeu>(lireRejeu),
    lire<Grille>(lireGrille),
    lire<Fuites>(lireFuites),
    lire<Tresorerie>(lireTresorerie),
    lire<Action[]>(lireActions),
    lire<Brief>(lireBrief),
    lire<DonneesRappels>(lireRappels),
    lire<Meta>(lireMeta),
  ]);
  return (
    <div className="space-y-14 pb-10">
      <section>
        <h1 className="font-titre text-[2.1rem] font-extrabold leading-tight sm:text-[3rem]">Chaque chiffre, avec sa preuve.</h1>
        <p className="mt-2 text-lg text-gris">Tout vient des fichiers de Brévane, ligne par ligne.</p>
        <nav aria-label="Rubriques des preuves" className="sticky top-0 z-20 -mx-4 mt-6 overflow-x-auto bg-papier px-4 py-2">
          <ul className="flex gap-2 whitespace-nowrap">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="inline-flex min-h-11 items-center rounded-full border border-filet bg-white px-4 font-semibold hover:border-encre">
                  {s.titre}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      <Section id="rejeu">
        {"ok" in rejeu && "ok" in grille ? (
          <>
            <BlocRejeu rejeu={rejeu.ok} complet clotureJours={grille.ok.regles_contrat.cloture_jours} />
            <MoisParMois rejeu={rejeu.ok} />
          </>
        ) : (
          <Absent erreur={"erreur" in rejeu ? rejeu.erreur : "erreur" in grille ? grille.erreur : null} />
        )}
      </Section>

      <Section id="donnees">{"ok" in fuites ? <Donnees fuites={fuites.ok} /> : <Absent erreur={fuites.erreur} />}</Section>

      <Section id="encaissements">
        {"ok" in tresorerie ? <Encaissements tresorerie={tresorerie.ok} /> : <Absent erreur={tresorerie.erreur} />}
      </Section>

      <Section id="suivi">
        {"ok" in actions && "ok" in brief ? (
          <Suivi actions={actions.ok} brief={brief.ok} />
        ) : (
          <Absent erreur={"erreur" in actions ? actions.erreur : "erreur" in brief ? brief.erreur : null} />
        )}
      </Section>

      <Section id="rappels">
        {"ok" in rappels && "ok" in actions && "ok" in meta ? (
          <Rappels donnees={rappels.ok} dateReference={meta.ok.date_reference} actionsOuvertes={actionsOuvertes(rappels.ok.rappels, actions.ok)} />
        ) : (
          <Absent erreur={"erreur" in rappels ? rappels.erreur : "erreur" in actions ? actions.erreur : "erreur" in meta ? meta.erreur : null} />
        )}
      </Section>

      <Section id="sources">{"ok" in meta ? <Sources meta={meta.ok} /> : <Absent erreur={meta.erreur} />}</Section>
    </div>
  );
}
