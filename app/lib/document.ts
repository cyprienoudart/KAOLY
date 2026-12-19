import { z } from "zod";
import { chiffrer, normaliser, rapprocherClient, rapprocherPiece } from "./chiffrage.ts";
import { elements, faits } from "./moteur.ts";
import type { ClientIndex, Grille, LigneCalcul } from "./types.ts";

export const TYPES_DOCUMENT = ["contrat", "devis"] as const;
export type TypeDocument = (typeof TYPES_DOCUMENT)[number];

export const lectureSchema = z.object({
  type: z.enum(TYPES_DOCUMENT),
  client: z.string(),
  ville: z.string().nullable(),
  formule: z.string().nullable(),
  objet: z.string(),
  pieces: z.array(z.object({ designation: z.string(), ref: z.string().nullable(), quantite: z.number().int().positive() })),
  duree_minutes: z.number().int().nonnegative().nullable(),
  controle_etancheite: z.boolean(),
});
export type Lecture = z.infer<typeof lectureSchema>;

export const demandeSchema = z.object({
  type: z.enum(TYPES_DOCUMENT),
  client_id: z.string().min(1).max(40),
  formule: z.string().max(40).nullable(),
  objet: z.string().max(500),
  pieces: z.array(z.object({ ref: z.string().max(40), quantite: z.number().int().positive().max(99) })).max(30),
  duree_minutes: z.number().int().nonnegative().max(6000).nullable(),
  controle_etancheite: z.boolean(),
});
export type Demande = z.infer<typeof demandeSchema>;

export const mailSchema = z.object({ objet: z.string().max(300), corps: z.string().max(4000) });
export type Mail = z.infer<typeof mailSchema>;

export interface Equipement {
  id: string;
  type: string;
  marque: string;
  modele: string;
  fluide: string;
  charge_kg: number | null;
  contrat_id: string | null;
}

export interface Document {
  type: TypeDocument;
  titre: string;
  objet: string;
  client: ClientIndex;
  parc: Equipement[];
  formule: string | null;
  formules: string[];
  lignes: LigneCalcul[];
  inclus: string[];
  non_chiffre: string[];
  total_ht: number;
  conditions: string[];
  sources: string[];
}

const ID_CLIENT = /CLI-\d+/;

export function reconnaitreClient(clients: ClientIndex[], message: string, lecture: Pick<Lecture, "client" | "ville">) {
  const cite = message.match(ID_CLIENT)?.[0];
  const parId = cite ? clients.find((c) => c.id === cite) : undefined;
  if (parId) return { trouve: parId, candidats: [parId] };
  const r = rapprocherClient(clients, lecture.client, lecture.ville);
  return { trouve: r.trouve, candidats: r.candidats.map((c) => c.valeur) };
}

function formuleDe(grille: Grille, demandee: string | null, client: ClientIndex, proposee: string | null): string {
  const connues = Object.keys(grille.regles_contrat.formules);
  const trouver = (f: string | null) => (f ? connues.find((k) => normaliser(k) === normaliser(f)) : undefined);
  const choix = trouver(demandee) ?? trouver(proposee) ?? trouver(client.contrat?.formule ?? null);
  if (!choix) throw new Error(`Plan to choose among ${connues.join(", ")}: neither requested, nor proposed by the engine, nor current.`);
  return choix;
}

export function demandeDepuis(lecture: Lecture, client: ClientIndex, grille: Grille, formuleProposee: string | null): { demande: Demande; inconnues: string[] } {
  const inconnues: string[] = [];
  const pieces: Demande["pieces"] = [];
  for (const p of lecture.pieces) {
    const r = rapprocherPiece(grille.pieces, p.designation, p.ref);
    if (r.trouve) pieces.push({ ref: r.trouve.ref, quantite: p.quantite });
    else inconnues.push(`${p.designation}: not in the catalogue, to price by hand`);
  }
  return {
    demande: {
      type: lecture.type,
      client_id: client.id,
      formule: lecture.type === "contrat" ? formuleDe(grille, lecture.formule, client, formuleProposee) : null,
      objet: lecture.objet,
      pieces,
      duree_minutes: lecture.duree_minutes,
      controle_etancheite: lecture.controle_etancheite,
    },
    inconnues,
  };
}

function arrondi(n: number): number {
  return Math.round(n * 100) / 100;
}

function contrat(grille: Grille, formule: string, parc: Equipement[]) {
  const f = grille.regles_contrat.formules[formule];
  if (!f) throw new Error(`Formule « ${formule} » absente de grille.json`);
  const source = grille.regles_contrat.source;
  const lignes: LigneCalcul[] = [
    { libelle: `Formule ${formule} : prix de base annuel`, quantite: 1, prix_unitaire: f.prix_base, total: f.prix_base, source },
    {
      libelle: "Per unit in the equipment register",
      quantite: parc.length,
      prix_unitaire: f.prix_par_equipement,
      total: arrondi(parc.length * f.prix_par_equipement),
      source,
    },
  ];
  const oui = (b: boolean) => (b ? "included" : "billed");
  const inclus = [
    `Breakdown call-out, travel: ${oui(f.deplacement_inclus)}`,
    `Breakdown call-out, labour: ${oui(f.main_oeuvre_incluse)}`,
    `Breakdown call-out, parts: ${oui(f.pieces_incluses)}`,
    `Mandatory leak check: ${oui(f.controle_inclus)}`,
  ];
  return { lignes, inclus, non_chiffre: [] as string[] };
}

function devis(grille: Grille, client: ClientIndex, demande: Demande) {
  const catalogue = new Map(grille.pieces.map((p) => [p.ref, p]));
  const pieces = demande.pieces.map((p) => {
    const piece = catalogue.get(p.ref);
    if (!piece) throw new Error(`Pièce ${p.ref} absente du catalogue (grille.json)`);
    return { piece, quantite: p.quantite };
  });
  const formule = client.contrat?.formule ?? null;
  const c = chiffrer(
    grille,
    client.site,
    formule,
    {
      client: client.nom,
      ville: client.ville,
      equipement: "",
      travaux: demande.objet,
      pieces: pieces.map(({ piece, quantite }) => ({ designation: piece.libelle, ref: piece.ref, quantite })),
      duree_minutes: demande.duree_minutes,
      date_intervention: null,
      retour: false,
      bon_papier: null,
    },
    pieces,
  );
  const lignes = [...c.lignes];
  const inclus = [...c.inclus];
  if (demande.controle_etancheite) {
    const forfait = grille.forfaits.find((f) => f.site === client.site && normaliser(f.libelle).includes("etancheite"));
    if (!forfait) throw new Error(`Forfait de contrôle d'étanchéité absent de grille.json pour ${client.site}`);
    if (formule && grille.regles_contrat.formules[formule]?.controle_inclus) inclus.push(`${forfait.libelle}: included in the ${formule} plan`);
    else lignes.push({ libelle: forfait.libelle, quantite: 1, prix_unitaire: forfait.prix_ht, total: forfait.prix_ht, source: grille.sources[0] });
  }
  return { lignes, inclus, non_chiffre: c.non_chiffre };
}

export function construire(grille: Grille, client: ClientIndex, parc: Equipement[], demande: Demande, inconnues: string[] = []): Document {
  const r = demande.type === "contrat" ? contrat(grille, demande.formule ?? formuleDe(grille, null, client, null), parc) : devis(grille, client, demande);
  const total = arrondi(r.lignes.reduce((s, l) => s + l.total, 0));
  const regles = grille.regles_contrat;
  const conditions =
    demande.type === "contrat"
      ? [
          "The contract covers the equipment attached to it in the equipment register.",
          "Invoiced in one go, on signature and then on each anniversary date.",
          "Express renewal: the contract ends on its due date unless the renewal offer is signed.",
          regles.retour,
          regles.client_absent,
        ]
      : ["Prices ex VAT, per the 2026 price list and the parts catalogue.", "Labour billed per half hour started, one hour minimum.", regles.retour];
  return {
    type: demande.type,
    titre: demande.type === "contrat" ? `Maintenance contract ${demande.formule ?? ""}`.trim() : "Quote",
    objet: demande.objet,
    client,
    parc,
    formule: demande.type === "contrat" ? demande.formule : client.contrat?.formule ?? null,
    formules: Object.keys(regles.formules),
    lignes: r.lignes,
    inclus: r.inclus,
    non_chiffre: [...r.non_chiffre, ...inconnues],
    total_ht: total,
    conditions,
    sources: [...new Set([...grille.sources, regles.source])],
  };
}

export function faitsDocument(d: Document): unknown {
  return {
    client: d.client,
    parc: d.parc,
    formule: d.formule,
    lignes: d.lignes,
    total_ht: d.total_ht,
    nb_equipements: d.parc.length,
    conditions: d.conditions,
    inclus: d.inclus,
  };
}

export function verifierMail(d: Document, mail: Mail, message: string): { ok: boolean; rejets: string[] } {
  const sources = new Set([...faits(faitsDocument(d)), ...faits(message)]);
  const rejets: string[] = [];
  for (const [champ, texte] of [["objet", mail.objet], ["corps", mail.corps]] as const) {
    const vus = new Set<string>();
    for (const el of elements(texte, false)) {
      if (sources.has(el.cle) || vus.has(el.cle)) continue;
      vus.add(el.cle);
      rejets.push(`${champ === "objet" ? "subject" : "body"}: ${el.libelle} not in the document`);
    }
  }
  return { ok: rejets.length === 0, rejets };
}

export const CONSIGNE_LECTURE = [
  "You read a message from a customer of a commercial refrigeration company (cold rooms, display cabinets, air conditioning).",
  "type: \"contrat\" if they ask for a servicing or maintenance contract, \"devis\" if they ask for a quote, a repair, a replacement or an installation.",
  "client: the business name as written; city if written, otherwise null.",
  "formule: Essentiel, Confort or Premium if the customer names one, otherwise null.",
  "objet: the request in one English sentence, with no invented figure.",
  "pieces: only the parts the customer names, with their reference if written, the designation in the French wording of a refrigeration parts catalogue; otherwise an empty list.",
  "duree_minutes: only if the message gives a labour time, otherwise null.",
  "controle_etancheite: true if the customer asks for a leak check.",
  "You invent no price and no figure.",
].join("\n");

export const CONSIGNE_MAIL = [
  "You write the cover email for the attached document, on behalf of the sales team, in British English, formal and plain.",
  "The DOCUMENT is the only source: every figure, amount, date or identifier you write must appear in it identically.",
  "You change neither the plan, nor the prices, nor the quantities. You add no discount and no deadline.",
  "Name the customer by their name. Do not list the equipment one by one: their number is enough.",
  "Write amounts as in the document, as plain digits (2210 €), with no thousands separator and no non-breaking space.",
  "No personal signature: end with \"The sales team\".",
].join("\n");

export function texteMail(d: Document, message: string): string {
  return JSON.stringify({ message_client: message, document: { titre: d.titre, objet: d.objet, ...(faitsDocument(d) as object), non_chiffre: d.non_chiffre } });
}
