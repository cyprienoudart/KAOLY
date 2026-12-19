import { randomUUID } from "node:crypto";
import { z } from "zod";
import { promptAvecConsignes } from "@/lib/consignes";
import { lireConsignes } from "@/lib/consignes-serveur";
import { DonneesAbsentes, lirePlaybook, lireRattrapage } from "@/lib/data";
import { ErreurLlm, genererJson } from "@/lib/llm";
import { message, postesDu, schemaSortie, typesDu, verifier } from "@/lib/moteur";
import type { EvenementMoteur, Playbook, Site } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Live run of the engine: replay one event of the stock, or a pasted mail. One LLM call with the
// playbook's prompt, then the code check. Nothing is sent to anyone; the card is only shown.
const requeteSchema = z.union([
  z.object({ id: z.string().min(1).max(200) }),
  z.object({
    texte: z.string().trim().min(20, "Mail trop court.").max(4000, "Mail trop long (4 000 caractères au plus)."),
    site: z.enum(["Paris", "Lyon"]),
  }),
]);

function mailColle(texte: string, site: Site): EvenementMoteur {
  return {
    id: `colle-${randomUUID()}`,
    source: "mail",
    date: new Date().toISOString().slice(0, 16),
    site,
    fil: null,
    client_id: null,
    client_nom: null,
    texte,
    ids_cites: [],
    type_regle: null,
    poste: "",
    equipe: "",
    dossier: { contrat: null, interventions: [], facture: null, devis: null, fil: [] },
    euros_en_jeu: null,
    euros_detail: null,
    preuve: null,
    llm: null,
    verification: null,
    pre_calcule: false,
  };
}

// A pasted mail has no rule: its job and team are the playbook's for the type the LLM read, on that site
// (the output schema only allows the playbook's types).
function router(e: EvenementMoteur, type: string, playbook: Playbook): EvenementMoteur {
  if (e.type_regle !== null) return e;
  const t = playbook.types.find((x) => x.id === type);
  if (!t) throw new Error(`Type ${type} absent du playbook alors que le schéma de sortie le contraint.`);
  return { ...e, poste: t.poste[e.site], equipe: t.equipe[e.site] };
}

export async function POST(req: Request) {
  try {
    return await executer(req);
  } catch (e) {
    if (e instanceof DonneesAbsentes) return Response.json({ erreur: `Moteur en direct indisponible : ${e.message}` }, { status: 503 });
    throw e;
  }
}

async function executer(req: Request): Promise<Response> {
  let corps: unknown;
  try {
    corps = await req.json();
  } catch {
    return Response.json({ erreur: "Corps de requête : JSON attendu." }, { status: 400 });
  }
  const parse = requeteSchema.safeParse(corps);
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });

  const [playbook, { consignes }] = await Promise.all([lirePlaybook(), lireConsignes()]);
  let evenement: EvenementMoteur;
  if ("id" in parse.data) {
    const id = parse.data.id;
    const trouve = (await lireRattrapage()).evenements.find((e) => e.id === id);
    if (!trouve) return Response.json({ erreur: `Événement ${id} absent de data/out/moteur/rattrapage.json.` }, { status: 404 });
    evenement = trouve;
  } else {
    evenement = mailColle(parse.data.texte, parse.data.site);
  }

  const debut = Date.now();
  let sortie, source, jetons;
  try {
    ({ sortie, source, jetons } = await genererJson(promptAvecConsignes(playbook.prompt_systeme, consignes), message(evenement), schemaSortie(typesDu(playbook))));
  } catch (e) {
    if (!(e instanceof ErreurLlm)) throw e;
    return Response.json({ erreur: `Moteur en direct indisponible, rien de nouveau n'est préparé : ${e.message}` }, { status: 502 });
  }
  const duree_ms = Date.now() - debut;
  const route = router(evenement, sortie.type, playbook);
  const verification = verifier(route, sortie, postesDu(playbook));
  return Response.json({ evenement: { ...route, llm: { ...sortie, ...source }, verification, pre_calcule: false }, duree_ms, jetons, consignes: consignes.length });
}
