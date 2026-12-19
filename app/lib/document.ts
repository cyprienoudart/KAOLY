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
  if (!choix) throw new Error(`Formule à choisir parmi ${connues.join(", ")} : ni demandée, ni proposée par le moteur, ni en cours.`);
  return choix;
}

export function demandeDepuis(lecture: Lecture, client: ClientIndex, grille: Grille, formuleProposee: string | null): { demande: Demande; inconnues: string[] } {
  const inconnues: string[] = [];
  const pieces: Demande["pieces"] = [];
  for (const p of lecture.pieces) {
    const r = rapprocherPiece(grille.pieces, p.designation, p.ref);
    if (r.trouve) pieces.push({ ref: r.trouve.ref, quantite: p.quantite });
    else inconnues.push(`${p.designation} : absente du catalogue, à chiffrer à la main`);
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
      libelle: "Par équipement au parc",
      quantite: parc.length,
      prix_unitaire: f.prix_par_equipement,
      total: arrondi(parc.length * f.prix_par_equipement),
      source,
    },
  ];
  const oui = (b: boolean) => (b ? "inclus" : "facturé");
  const inclus = [
    `Dépannage, déplacement : ${oui(f.deplacement_inclus)}`,
    `Dépannage, main-d'œuvre : ${oui(f.main_oeuvre_incluse)}`,
    `Dépannage, pièces : ${oui(f.pieces_incluses)}`,
    `Contrôle d'étanchéité réglementaire : ${oui(f.controle_inclus)}`,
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
    if (formule && grille.regles_contrat.formules[formule]?.controle_inclus) inclus.push(`${forfait.libelle} : inclus dans la formule ${formule}`);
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
          "Le contrat couvre les équipements rattachés au contrat dans le fichier parc.",
          "Facturation en une fois, à la signature puis à chaque date anniversaire.",
          "Reconduction expresse : le contrat prend fin à l'échéance sans signature de la proposition de renouvellement.",
          regles.retour,
          regles.client_absent,
        ]
      : ["Prix HT, selon la grille tarifaire 2026 et le catalogue des pièces.", "Main-d'œuvre facturée par demi-heure entamée, une heure minimum.", regles.retour];
  return {
    type: demande.type,
    titre: demande.type === "contrat" ? `Contrat de maintenance ${demande.formule ?? ""}`.trim() : "Devis",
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
      rejets.push(`${champ} : ${el.libelle} absent du document`);
    }
  }
  return { ok: rejets.length === 0, rejets };
}

export const CONSIGNE_LECTURE = [
  "Tu lis le message d'un client d'une entreprise de froid commercial (chambres froides, vitrines, climatisation).",
  "type : « contrat » s'il demande un contrat d'entretien ou de maintenance, « devis » s'il demande un chiffrage, une réparation, un remplacement ou une installation.",
  "client : le nom de l'établissement tel qu'écrit ; ville si elle est écrite, sinon null.",
  "formule : Essentiel, Confort ou Premium si le client en nomme une, sinon null.",
  "objet : la demande en une phrase, sans chiffre inventé.",
  "pieces : seulement les pièces nommées par le client, avec leur référence si elle est écrite ; sinon liste vide.",
  "duree_minutes : seulement si le message donne une durée de travaux, sinon null.",
  "controle_etancheite : vrai si le client demande un contrôle d'étanchéité.",
  "Tu n'inventes aucun prix ni aucun chiffre.",
].join("\n");

export const CONSIGNE_MAIL = [
  "Tu rédiges le mail d'accompagnement du document joint, au nom du service commercial, en français, vouvoiement, sobre.",
  "Le DOCUMENT est la seule source : chaque chiffre, montant, date ou identifiant que tu écris doit y figurer à l'identique.",
  "Tu ne changes ni la formule, ni les prix, ni les quantités. Tu n'ajoutes aucune remise ni aucun délai.",
  "Désigne le client par son nom. Ne liste pas les équipements un par un : leur nombre suffit.",
  "Écris les montants comme dans le document, en chiffres simples (2210 €), sans espace insécable ; français correctement accentué.",
  "Pas de signature nominative : termine par « Le service commercial ».",
].join("\n");

export function texteMail(d: Document, message: string): string {
  return JSON.stringify({ message_client: message, document: { titre: d.titre, objet: d.objet, ...(faitsDocument(d) as object), non_chiffre: d.non_chiffre } });
}
