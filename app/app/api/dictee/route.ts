import { generateText, Output } from "ai";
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
import { lireActions, lireClients, lireGrille, lireMeta } from "@/lib/data";
import { euros } from "@/lib/format";
import type { Action } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Fast Claude model through the Vercel AI Gateway. It only extracts; it never prices.
const MODELE = "anthropic/claude-haiku-5.5";

const extractionSchema = z.object({
  client: z.string().describe("Nom du client tel que dicté (enseigne + numéro éventuel), sans le corriger"),
  ville: z.string().nullable().describe("Ville ou arrondissement si dicté, sinon null"),
  equipement: z.string().describe("Équipement concerné, en quelques mots"),
  travaux: z.string().describe("Travaux réalisés, une phrase factuelle"),
  pieces: z
    .array(
      z.object({
        designation: z.string().describe("Désignation de la pièce posée"),
        ref: z.string().nullable().describe("Référence catalogue si dictée (ex. CONDO-UNI-100), sinon null"),
        quantite: z.number().describe("Quantité posée, 1 par défaut"),
      }),
    )
    .describe("Pièces effectivement posées ou remplacées (pas celles à commander)"),
  duree_minutes: z.number().nullable().describe("Durée sur site en minutes (2h43 = 163), null si non dite"),
  date_intervention: z.string().nullable().describe("Date de l'intervention au format AAAA-MM-JJ si dite, sinon null"),
  retour: z.boolean().describe("true si c'est un retour (revisite) pour une panne déjà vue"),
  bon_papier: z.string().nullable().describe("Numéro de bon papier si dicté (ex. LY26-5637), sinon null"),
});

const requeteSchema = z.object({ texte: z.string().trim().min(10, "Texte trop court pour un compte rendu.") });

function cleGateway(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN);
}

export async function POST(req: Request) {
  const parse = requeteSchema.safeParse(await req.json());
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });

  if (!cleGateway()) {
    return Response.json(
      { erreur: "Extraction indisponible : ni AI_GATEWAY_API_KEY ni jeton OIDC Vercel. Aucun bon n'a été créé." },
      { status: 503 },
    );
  }

  let extraction: Extraction;
  try {
    const { output } = await generateText({
      model: MODELE,
      output: Output.object({ schema: extractionSchema }),
      instructions:
        "Tu lis le compte rendu dicté d'un technicien frigoriste (Brévane Froid & Cuisine, Paris et Lyon). " +
        "Extrais uniquement ce qui est dit, sans rien inventer. Tu ne calcules aucun prix ni montant.",
      prompt: parse.data.texte,
    });
    extraction = output;
  } catch (e) {
    return Response.json({ erreur: `Extraction en échec (${MODELE}) : ${(e as Error).message}` }, { status: 502 });
  }

  const [grille, clients, actions, meta] = await Promise.all([lireGrille(), lireClients(), lireActions(), lireMeta()]);

  const rc = rapprocherClient(clients, extraction.client, extraction.ville);
  if (!rc.trouve) {
    return Response.json(
      {
        erreur: `Client « ${extraction.client} » non reconnu dans clients.json : à choisir, rien n'est chiffré.`,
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
    else piecesInconnues.push(`${p.designation}${p.ref ? ` (${p.ref})` : ""} : absente du catalogue, non chiffrée`);
  }

  const dateInterv = extraction.date_intervention ?? new Date().toISOString().slice(0, 10);
  const contratActif = client.contrat && client.contrat.fin >= dateInterv ? client.contrat : null;
  const c = chiffrer(grille, client.site, contratActif?.formule ?? null, extraction, pieces);

  const reference = actions.find((a) => a.type === "bon" && a.site === client.site);
  if (!reference) return Response.json({ erreur: `Aucun bon ${client.site} dans actions.json pour le format d'export.` }, { status: 500 });

  const id = `BON-DIC-${Date.now().toString(36).toUpperCase()}`;
  const dateLimite = ajouterJours(dateInterv, grille.regles_contrat.cloture_jours);
  const depart = dateInterv > meta.date_reference ? dateInterv : meta.date_reference;
  const libelle = `Intervention ${extraction.bon_papier ?? id} ${dateInterv.split("-").reverse().join("/")}`;
  const exp = ligneExport(reference, client, extraction.bon_papier ?? id, libelle, dateInterv, c.total);
  const couverture = contratActif ? `sous contrat ${contratActif.formule} (${contratActif.id})` : "sans contrat actif";

  const action: Action = {
    id,
    type: "bon",
    site: client.site,
    client: { id: client.id, nom: client.nom },
    montant: c.total,
    montant_base: "HT",
    nature: "a_facturer",
    date_limite: dateLimite,
    jours_restants: joursEntre(depart, dateLimite),
    // Dictated bons go to the top of the queue: a human checks them while the visit is fresh.
    priorite: 100,
    titre: `Facturer le bon dicté ${extraction.bon_papier ?? id} (${euros(c.total)} HT)`,
    raison: `Dicté sur le terrain chez un client ${couverture} : ${extraction.travaux}`,
    regle: "R-DIC-1",
    calcul: c.lignes,
    preuves: [
      {
        fichier: "dictée terrain (/api/dictee)",
        ligne: 1,
        id,
        champs: {
          texte_dicte: parse.data.texte,
          modele_extraction: MODELE,
          client_dicte: extraction.client,
          client_rapproche: `${client.nom} (${client.id}), score ${rc.score.toFixed(2)}`,
          equipement: extraction.equipement,
          travaux: extraction.travaux,
          duree_minutes: extraction.duree_minutes === null ? "non dite" : String(extraction.duree_minutes),
          contrat: contratActif ? `${contratActif.id} ${contratActif.formule}, fin ${contratActif.fin}` : "aucun contrat actif",
          inclus: c.inclus.join(" · ") || "rien",
          non_chiffre: [...c.non_chiffre, ...piecesInconnues].join(" · ") || "rien",
        },
      },
      {
        fichier: "data/out/recette/clients.json",
        ligne: clients.indexOf(client) + 1,
        id: client.id,
        champs: { nom: client.nom, site: client.site, ville: client.ville, contrat: client.contrat ? JSON.stringify(client.contrat) : "aucun" },
      },
    ],
    brouillon: {
      objet: `Facture intervention ${extraction.bon_papier ?? id} du ${dateInterv.split("-").reverse().join("/")}`,
      corps: [
        `Pré-facture — ${client.nom} (${client.id})`,
        `Intervention du ${dateInterv.split("-").reverse().join("/")} : ${extraction.equipement}. ${extraction.travaux}`,
        ...c.lignes.map((l) => `- ${l.libelle} : ${l.quantite} × ${euros(l.prix_unitaire)} = ${euros(l.total)}`),
        ...c.inclus.map((s) => `- ${s}`),
        `Total HT : ${euros(c.total)}`,
        `À émettre avant le ${dateLimite.split("-").reverse().join("/")} (règle de clôture des ${grille.regles_contrat.cloture_jours} jours).`,
      ].join("\n"),
    },
    export: { format: exp.format, colonnes: exp.colonnes, ligne: exp.ligne },
  };

  return Response.json({ action, extraction, inclus: c.inclus, non_chiffre: [...c.non_chiffre, ...piecesInconnues] });
}
