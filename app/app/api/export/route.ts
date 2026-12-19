import { z } from "zod";
import { indexActions, lireMeta } from "@/lib/data";
import { lister, redisOuNull } from "@/lib/journal";
import { dicteesServeur } from "@/lib/journal-regles";
import type { Action } from "@/lib/types";

export const dynamic = "force-dynamic";

const demandeSchema = z.object({ format: z.enum(["Sage", "EBP"]), ids: z.array(z.string()).max(5000) });

function cellule(v: string): string {
  return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// Builds the accounting import CSV from the export lines of actions.json (and of the
// dictated bons the server wrote in the journal). The client only names the ids.
export async function POST(req: Request) {
  let corps: unknown;
  try {
    corps = await req.json();
  } catch {
    return Response.json({ erreur: "Corps de requête : JSON attendu." }, { status: 400 });
  }
  const parse = demandeSchema.safeParse(corps);
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });
  const [index, meta] = await Promise.all([indexActions(), lireMeta()]);
  const redis = redisOuNull();
  if (redis) {
    const entrees = await lister(redis);
    const ids = new Set(dicteesServeur(entrees).map((d) => d.id));
    for (const e of entrees) if (e.decision === "dictee" && ids.has(e.action_id)) index.set(e.action_id, e.payload as Action);
  }
  const lot = parse.data.ids.map((id) => index.get(id)).filter((a): a is Action => a !== undefined && a.export.format === parse.data.format);
  if (lot.length === 0) return Response.json({ erreur: `Aucune action ${parse.data.format} parmi celles demandées.` }, { status: 404 });
  const entetes = lot[0].export.colonnes;
  const autre = lot.find((a) => a.export.colonnes.join("|") !== entetes.join("|"));
  if (autre) return Response.json({ erreur: `Colonnes ${parse.data.format} différentes pour ${autre.id} : export refusé.` }, { status: 500 });
  const csv = [entetes, ...lot.map((a) => a.export.ligne)].map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n";
  return Response.json({ csv, ids: lot.map((a) => a.id), nom: `recette-${parse.data.format.toLowerCase()}-${meta.date_reference}.csv` });
}
