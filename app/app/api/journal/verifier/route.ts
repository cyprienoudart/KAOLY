import { JOURNAL_NON_CONNECTE, lister, redisOuNull } from "@/lib/journal";
import { verifier } from "@/lib/journal-chain";

export const dynamic = "force-dynamic";

// Recomputes the whole chain server-side from what Redis holds.
export async function POST() {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: JOURNAL_NON_CONNECTE }, { status: 503 });
  return Response.json(verifier(await lister(redis)));
}
