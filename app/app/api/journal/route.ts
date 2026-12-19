import { z } from "zod";
import { DonneesAbsentes, indexActions, lireRattrapage } from "@/lib/data";
import { ajouter, ConflitChaine, JOURNAL_NON_CONNECTE, lister, redisOuNull } from "@/lib/journal";
import { ACTEUR_MAX, controler, TEXTE_MAX, type ActionConnue } from "@/lib/journal-regles";

export const dynamic = "force-dynamic";

// The browser sends a decision on an action; the server checks it against the queue and the
// current journal, and takes the amount from actions.json (never from the request).
const demandeSchema = z.object({
  acteur: z.string().max(ACTEUR_MAX),
  action_id: z.string().min(1).max(200),
  decision: z.string().max(40),
  motif: z.string().max(TEXTE_MAX).optional(),
  payload: z.unknown().optional(),
});

// Catch-up events (data/out/moteur/rattrapage.json) are decided in the same journal, worth their euros_en_jeu.
async function evenementsRattrapage(): Promise<Map<string, ActionConnue>> {
  try {
    const r = await lireRattrapage();
    return new Map(r.evenements.map((e) => [e.id, { id: e.id, type: "evenement", montant: e.euros_en_jeu }]));
  } catch (e) {
    if (e instanceof DonneesAbsentes) return new Map();
    throw e;
  }
}

export async function GET() {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  return Response.json({ entrees: await lister(redis) });
}

export async function POST(req: Request) {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  let corps: unknown;
  try {
    corps = await req.json();
  } catch {
    return Response.json({ erreur: "Corps de requête : JSON attendu." }, { status: 400 });
  }
  const parse = demandeSchema.safeParse(corps);
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });
  const [index, evenements] = await Promise.all([indexActions(), evenementsRattrapage()]);
  try {
    const r = await ajouter(redis, (entrees) => controler(parse.data, (id) => index.get(id) ?? evenements.get(id), entrees));
    if (!r.ok) return Response.json({ erreur: r.erreur }, { status: r.statut });
    return Response.json({ entree: r.entree }, { status: 201 });
  } catch (e) {
    if (e instanceof ConflitChaine) return Response.json({ erreur: e.message }, { status: 409 });
    throw e;
  }
}
