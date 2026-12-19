import { z } from "zod";
import {
  ajouterJours,
  chiffrer,
  joursEntre,
  ligneExport,
  rapprocherClient,
  rapprocherPiece,
  type Extraction,
} from "@/lib/chiffrage";
import { bornesDictee } from "@/lib/bornes";
import { randomUUID } from "node:crypto";
import { lireContrats, SOURCE_CONTRATS } from "@/lib/contrats";
import { lireActions, lireClients, lireGrille, lireMeta } from "@/lib/data";
import { contratActifLe, controlerDateFenetre, controlerExtraction, eurosAttendusBon } from "@/lib/dictee-regles";
import { ajouter, ConflitChaine, redisOuNull } from "@/lib/journal";
import { ACTEUR_DICTEE_SUFFIXE } from "@/lib/journal-regles";
import { euros } from "@/lib/format";
import { ErreurLlm, genererJson, type SourceLlm } from "@/lib/llm";
import type { Action } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const extractionSchema = z.object({
  client: z.string().describe("Customer name as dictated (brand + number if any), uncorrected"),
  ville: z.string().nullable().describe("City or district if dictated, otherwise null"),
  equipement: z.string().describe("Equipment concerned, in a few English words"),
  travaux: z.string().describe("Work done, one factual English sentence"),
  pieces: z
    .array(
      z.object({
        designation: z.string().describe("Designation of the fitted part, in the French wording of a refrigeration parts catalogue"),
        ref: z.string().nullable().describe("Catalogue reference if dictated (e.g. CONDO-UNI-100), otherwise null"),
        quantite: z.number().describe("Quantity fitted, 1 by default"),
      }),
    )
    .describe("Parts actually fitted or replaced (not those to order)"),
  duree_minutes: z.number().nullable().describe("Time on site in minutes (2h43 = 163), null if not said"),
  date_intervention: z.string().nullable().describe("Visit date as YYYY-MM-DD if said, otherwise null"),
  retour: z.boolean().describe("true if it is a return visit for a fault already seen"),
  bon_papier: z.string().nullable().describe("Paper job number if dictated (e.g. LY26-5637), otherwise null"),
});

const requeteSchema = z.object({
  texte: z.string().trim().min(10, "Text too short for a report.").max(4000, "Report too long (4,000 characters at most)."),
  acteur: z.string().trim().min(1),
});

export async function POST(req: Request) {
  let corps: unknown;
  try {
    corps = await req.json();
  } catch {
    return Response.json({ erreur: "Request body: JSON expected." }, { status: 400 });
  }
  const parse = requeteSchema.safeParse(corps);
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });

  let extraction: Extraction;
  let source: SourceLlm;
  let envoye: string;
  try {
    ({ sortie: extraction, source, envoye } = await genererJson(
      "You read the dictated report of a refrigeration technician (Brévane Froid & Cuisine, Paris and Lyon), in English or French. " +
        "Extract only what is said, inventing nothing. You compute no price and no amount.",
      parse.data.texte,
      extractionSchema,
    ));
  } catch (e) {
    if (!(e instanceof ErreurLlm)) throw e;
    return Response.json({ erreur: `Extraction unavailable, no job created: ${e.message}` }, { status: 502 });
  }

  const [grille, clients, actions, meta, bornes, contrats] = await Promise.all([
    lireGrille(),
    lireClients(),
    lireActions(),
    lireMeta(),
    bornesDictee(),
    lireContrats(),
  ]);

  const problemes = controlerExtraction(extraction, bornes);
  if (extraction.date_intervention !== null && problemes.length === 0) {
    const horsFenetre = controlerDateFenetre(
      extraction.date_intervention,
      meta.date_reference,
      grille.regles_contrat.cloture_jours,
      new Date().toISOString().slice(0, 10),
    );
    if (horsFenetre) problemes.push(horsFenetre);
  }
  if (problemes.length > 0) {
    return Response.json({ erreur: `To check, nothing is priced: ${problemes.join(" ")}`, extraction, bornes }, { status: 422 });
  }

  const rc = rapprocherClient(clients, extraction.client, extraction.ville);
  if (!rc.trouve) {
    return Response.json(
      {
        erreur: `Customer “${extraction.client}” not recognised in clients.json: pick one, nothing is priced.`,
        extraction,
        candidats: rc.candidats.map((c) => ({ id: c.valeur.id, nom: c.valeur.nom, site: c.valeur.site, score: c.score })),
      },
      { status: 422 },
    );
  }
  const client = rc.trouve;

  const pieces: { piece: (typeof grille.pieces)[number]; quantite: number }[] = [];
  const piecesInconnues: string[] = [];
  for (const p of extraction.pieces) {
    const rp = rapprocherPiece(grille.pieces, p.designation, p.ref);
    if (rp.trouve) pieces.push({ piece: rp.trouve, quantite: p.quantite });
    else piecesInconnues.push(`${p.designation}${p.ref ? ` (${p.ref})` : ""}: not in the catalogue, not priced`);
  }

  const dateInterv = extraction.date_intervention;
  if (dateInterv === null) throw new Error("Unreachable: controlerExtraction refuses a dictation without a date (422).");
  // Candidates: the contract clients.json attaches to the customer (the pipeline also follows same-SIRET
  // twins), then the customer's own contracts; the one in force on the visit date applies.
  const candidats = contrats.filter((k) => (client.contrat !== null && k.id === client.contrat.id) || k.client === client.id);
  const contratActif = contratActifLe(candidats, dateInterv);
  const c = chiffrer(grille, client.site, contratActif?.formule ?? null, extraction, pieces);

  const reference = actions.find((a) => a.type === "bon" && a.site === client.site);
  if (!reference) return Response.json({ erreur: `No ${client.site} job in actions.json for the export format.` }, { status: 500 });

  const id = `BON-DIC-${randomUUID()}`;
  if (actions.some((a) => a.id === id)) return Response.json({ erreur: `Identifier ${id} already in actions.json.` }, { status: 409 });
  const dateLimite = ajouterJours(dateInterv, grille.regles_contrat.cloture_jours);
  const depart = dateInterv > meta.date_reference ? dateInterv : meta.date_reference;
  const libelle = `Intervention ${extraction.bon_papier ?? id} ${dateInterv.split("-").reverse().join("/")}`;
  const exp = ligneExport(reference, client, extraction.bon_papier ?? id, libelle, dateInterv, c.total);
  const couverture = contratActif ? `under contract ${contratActif.formule} (${contratActif.id})` : "with no active contract";

  const action: Action = {
    id,
    type: "bon",
    site: client.site,
    client: { id: client.id, nom: client.nom },
    montant: c.total,
    montant_base: "HT",
    euros_attendus: eurosAttendusBon(c.total, client.site, meta.taux),
    nature: "a_facturer",
    date_limite: dateLimite,
    jours_restants: joursEntre(depart, dateLimite),
    // Dictated bons go to the top of the queue: a human checks them while the visit is fresh.
    priorite: 100,
    titre: `Invoice dictated job ${extraction.bon_papier ?? id} (${euros(c.total)} ex VAT)`,
    raison: `Dictated in the field at a customer ${couverture}: ${extraction.travaux}`,
    regle: "R-DIC-1",
    equipe: reference.equipe,
    poste: reference.poste,
    calcul: c.lignes,
    preuves: [
      {
        fichier: "field dictation (/api/dictee)",
        ligne: 1,
        id,
        champs: {
          texte_envoye_llm: envoye,
          modele_extraction: `${source.fournisseur} · ${source.modele}`,
          client_dicte: extraction.client,
          client_rapproche: `${client.nom} (${client.id}), score ${rc.score.toFixed(2)}`,
          equipement: extraction.equipement,
          travaux: extraction.travaux,
          duree_minutes: extraction.duree_minutes === null ? "not said" : String(extraction.duree_minutes),
          contrat: contratActif
            ? `${contratActif.id} ${contratActif.formule}, from ${contratActif.debut} to ${contratActif.fin ?? "open-ended"} (${SOURCE_CONTRATS})`
            : `no active contract on ${dateInterv} (${SOURCE_CONTRATS})`,
          inclus: c.inclus.join(" · ") || "none",
          non_chiffre: [...c.non_chiffre, ...piecesInconnues].join(" · ") || "none",
        },
      },
      {
        fichier: "data/out/recette/clients.json",
        ligne: clients.indexOf(client) + 1,
        id: client.id,
        champs: { nom: client.nom, site: client.site, ville: client.ville, contrat: client.contrat ? JSON.stringify(client.contrat) : "none" },
      },
    ],
    brouillon: {
      objet: `Invoice for job ${extraction.bon_papier ?? id} of ${dateInterv.split("-").reverse().join("/")}`,
      corps: [
        `Pro forma — ${client.nom} (${client.id})`,
        `Visit on ${dateInterv.split("-").reverse().join("/")}: ${extraction.equipement}. ${extraction.travaux}`,
        ...c.lignes.map((l) => `- ${l.libelle}: ${l.quantite} × ${euros(l.prix_unitaire)} = ${euros(l.total)}`),
        ...c.inclus.map((s) => `- ${s}`),
        `Total ex VAT: ${euros(c.total)}`,
        `To issue before ${dateLimite.split("-").reverse().join("/")} (${grille.regles_contrat.cloture_jours}-day closing rule).`,
      ].join("\n"),
    },
    export: { format: exp.format, colonnes: exp.colonnes, ligne: exp.ligne },
  };

  const reponse = { action, extraction, inclus: c.inclus, non_chiffre: [...c.non_chiffre, ...piecesInconnues] };

  // The dictated bon enters the shared journal from here only, with the server's amount.
  const redis = redisOuNull();
  if (!redis) return Response.json({ ...reponse, journal: "non_connecte" });
  try {
    const r = await ajouter(redis, (entrees) =>
      entrees.some((e) => e.action_id === id)
        ? { ok: false, statut: 409, erreur: `Identifier ${id} already in the journal.` }
        : {
      ok: true,
      demande: { acteur: parse.data.acteur + ACTEUR_DICTEE_SUFFIXE, action_id: id, decision: "dictee", montant: c.total, payload: action },
          },
    );
    if (!r.ok) return Response.json({ erreur: r.erreur }, { status: r.statut });
    return Response.json({ ...reponse, journal: "ecrit", entree: r.entree });
  } catch (e) {
    if (e instanceof ConflitChaine) return Response.json({ erreur: e.message }, { status: 409 });
    throw e;
  }
}
