import { z } from "zod";
import { ajouter, ConflitChaine, JOURNAL_NON_CONNECTE, lister, redisOuNull } from "@/lib/journal";
import { DECISIONS } from "@/lib/journal-chain";

export const dynamic = "force-dynamic";

const demandeSchema = z.object({
  acteur: z.string().trim().min(1),
  action_id: z.string().min(1),
  decision: z.enum(DECISIONS),
  motif: z.string().trim().optional(),
  montant: z.number().nullable(),
  payload: z.unknown().optional(),
});

const AVEC_MOTIF = new Set(["ecarter", "perte"]);

export async function GET() {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  return Response.json({ entrees: await lister(redis) });
}

export async function POST(req: Request) {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  const parse = demandeSchema.safeParse(await req.json());
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });
  if (AVEC_MOTIF.has(parse.data.decision) && !parse.data.motif) {
    return Response.json({ erreur: "Cette décision exige un motif." }, { status: 400 });
  }
  try {
    return Response.json({ entree: await ajouter(redis, parse.data) }, { status: 201 });
  } catch (e) {
    if (e instanceof ConflitChaine) return Response.json({ erreur: e.message }, { status: 409 });
    throw e;
  }
}
