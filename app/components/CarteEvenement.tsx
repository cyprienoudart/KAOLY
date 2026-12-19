"use client";

import type React from "react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { dateFr, euros } from "@/lib/format";
import type { EvenementMoteur, Site } from "@/lib/types";
import { Estime } from "./Estime";
import { Gestes } from "./Gestes";
import { Repli } from "./Repli";

const SOURCE: Record<EvenementMoteur["source"], string> = { mail: "Mail", teams: "Teams", appel: "Appel manqué" };
const URGENCE: Record<number, string> = { 1: "normale", 2: "gêne réelle", 3: "urgente" };

/** Engine rule codes (data/moteur) as a reader says them. An unknown code falls back to the code itself, never hidden. */
export const LIBELLE_EVENEMENT: Record<string, string> = {
  appel_manque: "Appel manqué",
  panne: "Panne",
  relance_intervention: "Relance d’intervention",
  demande_devis: "Demande de devis",
  interne_info: "Information interne",
  contrat: "Contrat",
  garantie_fournisseur: "Garantie fabricant",
  litige_facture: "Litige sur facture",
  paiement: "Paiement",
};

export interface Execution {
  evenement: EvenementMoteur;
  duree_ms: number;
  jetons: number | null;
}

const enDirect = (x: Execution) =>
  `en direct · ${(x.duree_ms / 1000).toFixed(1)} s · ${x.jetons === null ? "jetons non comptés par le fournisseur" : `${x.jetons} jetons`}`;

async function lancer(corps: { id: string } | { texte: string; site: Site }): Promise<Execution> {
  const r = await fetch("/api/moteur", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  const reponse = await r.json();
  if (!r.ok) throw new Error(reponse.erreur ?? `Moteur : erreur ${r.status}`);
  return reponse as Execution;
}

function Ligne({ nom, valeur }: { nom: string; valeur: unknown }) {
  if (valeur === null || (Array.isArray(valeur) && valeur.length === 0)) return null;
  return (
    <div className="contents">
      <dt className="chiffre text-xs text-gris">{nom}</dt>
      <dd className="chiffre break-words text-xs">{typeof valeur === "string" ? valeur : JSON.stringify(valeur)}</dd>
    </div>
  );
}

/** "⋯" menu: secondary actions stay off the surface. Escape and a click elsewhere close it. */
function MenuPlus({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dehors = (x: MouseEvent) => {
      if (ref.current && !ref.current.contains(x.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", dehors);
    return () => document.removeEventListener("click", dehors);
  }, []);
  return (
    <details ref={ref} className="relative" onKeyDown={(x) => x.key === "Escape" && (x.currentTarget.open = false)}>
      <summary aria-label="Plus d’actions" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center border border-filet text-lg leading-none hover:border-encre">
        ⋯
      </summary>
      <div className="absolute right-0 z-20 mt-1 min-w-48 border border-encre bg-white py-1 shadow-lg" onClick={(x) => ((x.currentTarget.parentElement as HTMLDetailsElement).open = false)}>
        {children}
      </div>
    </details>
  );
}

// One prepared piece of work: client, type, amount and the decision on the surface; the message, dossier,
// draft and check one click away. Generic over the engine contract, so any card the engine writes shows here.
export function CarteEvenement({ evenement, provenance }: { evenement: EvenementMoteur; provenance: string }) {
  const [direct, setDirect] = useState<Execution | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const e = direct?.evenement ?? evenement;
  const { llm, verification } = e;
  const type = e.type_regle ? (LIBELLE_EVENEMENT[e.type_regle] ?? e.type_regle) : (llm?.type ?? "Type à lire");

  async function relancer() {
    setErreur(null);
    setEnvoi(true);
    try {
      setDirect(await lancer({ id: evenement.id }));
    } catch (x) {
      setErreur((x as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <article className="bg-white px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="truncate font-bold">{e.client_nom ?? "Expéditeur inconnu du CRM"}</h3>
          <p className="text-sm text-gris">
            {type} · {SOURCE[e.source]} · {dateFr(e.date)}
            {llm && llm.urgence >= 3 && <span className="ml-2 font-bold text-vermillon">urgent</span>}
          </p>
        </div>
        <p className="chiffre whitespace-nowrap text-lg font-semibold sm:min-w-44 sm:text-right">
          {e.euros_en_jeu !== null ? (
            <>
              {euros(e.euros_en_jeu)}
              {e.euros_detail && <Estime explication={e.euros_detail.formule} />}
            </>
          ) : (
            <span className="text-sm font-normal text-gris">—</span>
          )}
        </p>
        <div className="flex items-center gap-2">
          {evenement.pre_calcule && <Gestes action={{ id: e.id, type: "evenement", montant: e.euros_en_jeu }} compact />}
          {evenement.pre_calcule && (
            <MenuPlus>
              <button type="button" disabled={envoi} onClick={relancer} className="block w-full px-3 py-2 text-left text-sm hover:bg-filet disabled:opacity-50">
                Relancer le moteur
              </button>
            </MenuPlus>
          )}
        </div>
      </div>
      {(envoi || erreur || direct) && (
        <p className={`mt-1 text-xs ${erreur ? "text-vermillon" : "text-froid"}`}>
          {envoi ? "Moteur en cours…" : erreur ? `${erreur}${evenement.llm ? " Le résultat pré-calculé reste affiché." : ""}` : direct && enDirect(direct)}
        </p>
      )}

      <Repli titre="Détail : le message, le dossier, le brouillon">
        <p className="whitespace-pre-wrap border-l-2 border-filet pl-3 text-encre">{e.texte}</p>
        <p className="mt-2">
          Pour <span className="font-bold text-encre">{e.poste || "poste à trouver"}</span>
          {e.equipe && ` · ${e.equipe}`} · {e.site}
          {llm && ` · urgence ${llm.urgence} (${URGENCE[llm.urgence]})`}
        </p>
        {llm ? (
          <div className="mt-2 space-y-1 text-encre">
            <p><span className="text-gris">Demande :</span> {llm.demande}</p>
            {llm.equipement && <p><span className="text-gris">Équipement :</span> {llm.equipement}</p>}
            <p><span className="text-gris">À préparer :</span> {llm.action_preparee}</p>
            <p className="text-xs uppercase text-gris">Brouillon (rien n’est envoyé)</p>
            <p className="whitespace-pre-wrap border border-filet bg-papier p-2">{llm.brouillon}</p>
            {verification === null ? (
              <p className="font-bold text-vermillon">Non vérifié : le vérificateur n’a pas encore tourné sur ce brouillon.</p>
            ) : (
              <p className={verification.ok ? "text-billet" : "text-vermillon"}>
                {verification.ok
                  ? "Vérifié par le code : 0 nombre hors dossier."
                  : `Refusé par le vérificateur, ${verification.rejets.length} rejet${verification.rejets.length > 1 ? "s" : ""} : ${verification.rejets.join(" · ")}`}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2">Classé par les règles seules : pas encore de brouillon pour ce message.</p>
        )}
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
          <Ligne nom="montant" valeur={e.euros_detail && `${e.euros_detail.formule} (${e.euros_detail.sources.map((s) => `${s.fichier} · ligne ${s.ligne}`).join(" ; ")})`} />
          <Ligne nom="message" valeur={e.preuve && `${e.preuve.fichier} · ligne ${e.preuve.ligne}`} />
          <Ligne nom="référence" valeur={e.id} />
          <Ligne nom="client" valeur={e.client_id} />
          <Ligne nom="ids cités" valeur={e.ids_cites} />
          <Ligne nom="contrat" valeur={e.dossier.contrat} />
          <Ligne nom="facture" valeur={e.dossier.facture} />
          <Ligne nom="devis" valeur={e.dossier.devis} />
          <Ligne nom="interventions" valeur={e.dossier.interventions} />
          <Ligne nom="fil" valeur={e.dossier.fil} />
          <Ligne nom="calcul" valeur={direct ? enDirect(direct) : provenance} />
        </dl>
      </Repli>
    </article>
  );
}

/** "Tester avec un mail": a new mail runs through the same chain live, in a side drawer. Escape or the backdrop closes it. */
export function TesterMail() {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [site, setSite] = useState<Site>("Paris");
  const [resultat, setResultat] = useState<Execution | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const bouton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const retour = bouton.current;
    const echap = (x: KeyboardEvent) => {
      if (x.key === "Escape") setOuvert(false);
    };
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("keydown", echap);
      retour?.focus();
    };
  }, [ouvert]);

  async function soumettre() {
    setErreur(null);
    setEnvoi(true);
    try {
      setResultat(await lancer({ texte, site }));
    } catch (x) {
      setErreur((x as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <button ref={bouton} type="button" onClick={() => setOuvert(true)} className="min-h-11 border border-encre bg-white px-4 text-sm font-bold hover:bg-filet">
        Tester avec un mail
      </button>
      {ouvert && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button type="button" aria-label="Fermer" onClick={() => setOuvert(false)} className="absolute inset-0 bg-encre/40" />
          <section role="dialog" aria-modal="true" aria-labelledby="titre-tester" className="relative h-full w-full max-w-xl overflow-y-auto bg-papier p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="titre-tester" className="font-titre text-xl font-bold">Tester avec un mail</h2>
              <button type="button" onClick={() => setOuvert(false)} className="min-h-11 px-3 text-sm underline">
                Fermer
              </button>
            </div>
            <p className="text-sm text-gris">Même chaîne, en direct : lecture, poste, brouillon, vérification.</p>
            <form
              className="mt-3 space-y-2"
              onSubmit={(x) => {
                x.preventDefault();
                soumettre();
              }}
            >
              <textarea
                autoFocus
                value={texte}
                onChange={(x) => setTexte(x.target.value)}
                rows={7}
                maxLength={4000}
                aria-label="Texte du mail"
                placeholder="Bonjour, notre chambre froide est à 9 °C depuis ce matin…"
                className="w-full border border-encre bg-white p-2 text-sm"
              />
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-sm">
                  Site{" "}
                  <select value={site} onChange={(x) => setSite(x.target.value as Site)} className="min-h-11 border border-encre bg-white px-2">
                    <option value="Paris">Paris</option>
                    <option value="Lyon">Lyon</option>
                  </select>
                </label>
                <button type="submit" disabled={envoi || texte.trim().length < 20} className="min-h-11 border border-froid bg-froid px-4 text-sm font-bold text-white disabled:opacity-50">
                  {envoi ? "Moteur en cours…" : "Lancer le moteur"}
                </button>
              </div>
              {erreur && <p className="text-sm text-vermillon">{erreur}</p>}
            </form>
            {resultat && (
              <div className="mt-4 border border-filet">
                <CarteEvenement key={resultat.evenement.id} evenement={resultat.evenement} provenance={enDirect(resultat)} />
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}

/** Mobile picker for the per-team queues: the side list becomes a select that navigates. */
export function ChoixPoste({ options, valeur }: { options: { cle: string; libelle: string; href: string }[]; valeur: string }) {
  const router = useRouter();
  return (
    <label className="block text-sm lg:hidden">
      <span className="text-xs uppercase text-gris">Poste</span>
      <select
        value={valeur}
        onChange={(x) => {
          const o = options.find((p) => p.cle === x.target.value);
          if (o) router.push(o.href);
        }}
        className="mt-1 block min-h-11 w-full border border-encre bg-white px-2"
      >
        {options.map((o) => (
          <option key={o.cle} value={o.cle}>
            {o.libelle}
          </option>
        ))}
      </select>
    </label>
  );
}
