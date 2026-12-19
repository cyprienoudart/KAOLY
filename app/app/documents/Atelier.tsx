"use client";

import { useState } from "react";
import type { Demande, Document, Mail } from "@/lib/document";
import { euros } from "@/lib/format";

interface Preparation {
  id: string;
  demande: Demande;
  document: Document;
  mail: Mail;
  verification: { ok: boolean; rejets: string[] };
  source: { fournisseur: string; modele: string };
}

type Etat = "brouillon" | "valide" | "envoye";

const IMPRESSION = `@media print {
  body * { visibility: hidden; }
  #document, #document * { visibility: visible; }
  #document { position: absolute; left: 0; top: 0; width: 100%; border: none; }
}`;

async function appeler(corps: object) {
  const r = await fetch("/api/document", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
  const json = await r.json();
  if (!r.ok) throw new Error(json.erreur ?? `HTTP ${r.status}`);
  return json;
}

export function Atelier({ depart }: { depart: string }) {
  const [message, setMessage] = useState(depart);
  const [prep, setPrep] = useState<Preparation | null>(null);
  const [etat, setEtat] = useState<Etat>("brouillon");
  const [acteur, setActeur] = useState("");
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [journal, setJournal] = useState<number | null>(null);

  async function lancer(action: () => Promise<void>) {
    setAttente(true);
    setErreur(null);
    try {
      await action();
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setAttente(false);
    }
  }

  const preparer = () =>
    lancer(async () => {
      setPrep(await appeler({ etape: "preparer", message }));
      setEtat("brouillon");
      setJournal(null);
    });

  const rechiffrer = (demande: Demande, mail: Mail) =>
    lancer(async () => {
      if (!prep) return;
      const r = await appeler({ etape: "chiffrer", message, demande, mail });
      setPrep({ ...prep, demande, mail, document: r.document, verification: r.verification });
    });

  const envoyer = () =>
    lancer(async () => {
      if (!prep) return;
      const r = await appeler({ etape: "envoyer", id: prep.id, acteur, message, demande: prep.demande, mail: prep.mail });
      setJournal(r.entree.seq);
      setEtat("envoye");
    });

  const modifiable = etat === "brouillon" && !attente;

  return (
    <div className="space-y-4">
      <style>{IMPRESSION}</style>
      <section className="border border-encre bg-white p-4">
        <h2 className="font-titre text-lg font-bold uppercase">Message du client</h2>
        <textarea
          value={message}
          onChange={(x) => setMessage(x.target.value)}
          rows={6}
          maxLength={4000}
          aria-label="Message du client"
          placeholder="Bonjour, nous souhaitons un contrat d'entretien pour nos chambres froides…"
          className="mt-2 w-full border border-encre bg-white p-2 text-sm"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={preparer}
            disabled={attente || message.trim().length < 20}
            className="border border-froid bg-froid px-3 py-1 text-sm font-bold text-white disabled:opacity-50"
          >
            {attente && !prep ? "Le cerveau prépare…" : "Préparer le document"}
          </button>
          {erreur && <span className="text-sm text-vermillon">{erreur}</span>}
        </div>
      </section>

      {prep && (
        <>
          <Fiche prep={prep} setPrep={setPrep} modifiable={modifiable} rechiffrer={rechiffrer} />
          <section className="border border-encre bg-white p-4">
            <h2 className="font-titre text-lg font-bold uppercase">Mail d’accompagnement</h2>
            <p className="chiffre text-xs text-gris">
              Rédigé par {prep.source.fournisseur}/{prep.source.modele} · vérificateur :{" "}
              {prep.verification.ok ? "ok, aucun chiffre hors document" : `${prep.verification.rejets.length} rejet(s)`}
            </p>
            {!prep.verification.ok && (
              <ul className="mt-1 list-disc pl-5 text-sm text-vermillon">
                {prep.verification.rejets.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            <label className="mt-2 block text-sm">
              Objet
              <input
                value={prep.mail.objet}
                disabled={!modifiable}
                onChange={(x) => setPrep({ ...prep, mail: { ...prep.mail, objet: x.target.value } })}
                onBlur={() => rechiffrer(prep.demande, prep.mail)}
                className="mt-1 w-full border border-encre bg-white p-2"
              />
            </label>
            <label className="mt-2 block text-sm">
              Corps
              <textarea
                value={prep.mail.corps}
                disabled={!modifiable}
                rows={10}
                onChange={(x) => setPrep({ ...prep, mail: { ...prep.mail, corps: x.target.value } })}
                onBlur={() => rechiffrer(prep.demande, prep.mail)}
                className="mt-1 w-full border border-encre bg-white p-2"
              />
            </label>
          </section>
          <section className="flex flex-wrap items-center gap-3 border border-encre bg-white p-4">
            {etat === "brouillon" && (
              <button
                type="button"
                onClick={() => setEtat("valide")}
                disabled={attente || !prep.verification.ok || prep.document.non_chiffre.length > 0}
                className="border border-encre px-3 py-1 text-sm font-bold disabled:opacity-50"
              >
                Valider le document et le mail
              </button>
            )}
            {etat === "valide" && (
              <>
                <button type="button" onClick={() => setEtat("brouillon")} className="border border-encre px-3 py-1 text-sm">
                  Rouvrir
                </button>
                <label className="text-sm">
                  Validé par{" "}
                  <input value={acteur} onChange={(x) => setActeur(x.target.value)} maxLength={80} className="border border-encre px-2 py-1" />
                </label>
                <button
                  type="button"
                  onClick={envoyer}
                  disabled={attente || !acteur.trim()}
                  className="border border-froid bg-froid px-3 py-1 text-sm font-bold text-white disabled:opacity-50"
                >
                  Envoyer (simulé)
                </button>
              </>
            )}
            {etat === "envoye" && (
              <p className="text-sm font-bold">
                Envoyé (simulé) · entrée n° {journal} du journal · {prep.id} · aucun mail réel n’est parti.
              </p>
            )}
            <button type="button" onClick={() => window.print()} className="ml-auto border border-encre px-3 py-1 text-sm">
              Imprimer / PDF
            </button>
          </section>
        </>
      )}
    </div>
  );
}

function Fiche({ prep, setPrep, modifiable, rechiffrer }: { prep: Preparation; setPrep: (p: Preparation) => void; modifiable: boolean; rechiffrer: (d: Demande, m: Mail) => void }) {
  const { document: d, demande } = prep;
  const changer = (partiel: Partial<Demande>) => rechiffrer({ ...demande, ...partiel }, prep.mail);
  return (
    <section id="document" className="border border-encre bg-white p-6">
      <p className="chiffre text-xs text-gris">{prep.id}</p>
      <h2 className="font-titre text-2xl font-extrabold uppercase">{d.titre}</h2>
      <p className="mt-1">
        <strong>{d.client.nom}</strong> ({d.client.id}) · {d.client.ville} · agence {d.client.site}
        {d.client.contrat && ` · contrat en cours ${d.client.contrat.id} (${d.client.contrat.formule})`}
      </p>
      <label className="mt-3 block text-sm">
        Objet
        <input
          value={demande.objet}
          disabled={!modifiable}
          onChange={(x) => setPrep({ ...prep, demande: { ...demande, objet: x.target.value } })}
          onBlur={() => rechiffrer(demande, prep.mail)}
          className="mt-1 w-full border border-encre bg-white p-2"
        />
      </label>
      {d.type === "contrat" && (
        <label className="mt-2 block text-sm">
          Formule{" "}
          <select
            value={demande.formule ?? ""}
            disabled={!modifiable}
            onChange={(x) => changer({ formule: x.target.value })}
            className="border border-encre bg-white px-2 py-1"
          >
            {d.formules.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
      )}
      {d.type === "devis" && (
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          <label>
            Durée de travaux (min){" "}
            <input
              type="number"
              min={0}
              value={demande.duree_minutes ?? ""}
              disabled={!modifiable}
              onChange={(x) => changer({ duree_minutes: x.target.value === "" ? null : Number(x.target.value) })}
              className="w-24 border border-encre px-2 py-1"
            />
          </label>
          {demande.pieces.map((p, i) => (
            <label key={p.ref}>
              {p.ref}{" "}
              <input
                type="number"
                min={1}
                value={p.quantite}
                disabled={!modifiable}
                onChange={(x) => changer({ pieces: demande.pieces.map((q, j) => (j === i ? { ...q, quantite: Number(x.target.value) } : q)) })}
                className="w-16 border border-encre px-2 py-1"
              />
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={demande.controle_etancheite}
              disabled={!modifiable}
              onChange={(x) => changer({ controle_etancheite: x.target.checked })}
            />{" "}
            Contrôle d’étanchéité
          </label>
        </div>
      )}

      <table className="chiffre mt-4 w-full text-sm">
        <thead>
          <tr className="border-b border-encre text-left">
            <th className="py-1">Désignation</th>
            <th className="text-right">Qté</th>
            <th className="text-right">PU HT</th>
            <th className="text-right">Total HT</th>
          </tr>
        </thead>
        <tbody>
          {d.lignes.map((l) => (
            <tr key={l.libelle} className="border-b border-gris/30">
              <td className="py-1">{l.libelle}</td>
              <td className="text-right">{l.quantite}</td>
              <td className="text-right">{euros(l.prix_unitaire)}</td>
              <td className="text-right">{euros(l.total)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className="py-1" colSpan={3}>
              Total HT{d.type === "contrat" ? " annuel" : ""}
            </td>
            <td className="text-right">{euros(d.total_ht)}</td>
          </tr>
        </tbody>
      </table>
      {d.non_chiffre.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-vermillon">
          {d.non_chiffre.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {d.inclus.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm">
          {d.inclus.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <h3 className="mt-4 font-bold">Parc ({d.parc.length} équipements)</h3>
      <table className="chiffre w-full text-xs">
        <tbody>
          {d.parc.map((e) => (
            <tr key={e.id} className="border-b border-gris/30">
              <td className="py-0.5">{e.id}</td>
              <td>{e.type}</td>
              <td>
                {e.marque} {e.modele}
              </td>
              <td>{e.fluide}</td>
              <td className="text-right">{e.charge_kg ?? "—"} kg</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="mt-4 font-bold">Conditions</h3>
      <ul className="list-disc pl-5 text-sm">
        {d.conditions.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <p className="chiffre mt-3 text-xs text-gris">Prix calculés par le code · sources : {d.sources.join(" · ")}</p>
    </section>
  );
}
