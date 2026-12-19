import { z } from "zod";
import { versCsv } from "@/lib/csv";
import { indexActions, lireMeta } from "@/lib/data";
import { ajouter, ConflitChaine, JOURNAL_NON_CONNECTE, lister, redisOuNull } from "@/lib/journal";
import type { EntreeStockee } from "@/lib/journal-chain";
import { ACTEUR_MAX, controler, dicteesServeur } from "@/lib/journal-regles";
import { aUnExport, type Action, type ActionExportable } from "@/lib/types";

export const dynamic = "force-dynamic";

const demandeSchema = z.object({
  format: z.enum(["Sage", "EBP"]),
  acteur: z.string().trim().min(1).max(ACTEUR_MAX),
  ids: z.array(z.string().max(200)).min(1).max(500),
});

// Builds the accounting import file and records each exported line in the journal (validé → facturé),
// server-side, one checked entry per line. Only the lines the journal accepted go into the file.
export async function POST(req: Request) {
  const redis = redisOuNull();
  if (!redis) return Response.json({ erreur: `${JOURNAL_NON_CONNECTE} Export impossible : il doit être inscrit au journal.` }, { status: 503 });
  let corps: unknown;
  try {
    corps = await req.json();
  } catch {
    return Response.json({ erreur: "Corps de requête : JSON attendu." }, { status: 400 });
  }
  const parse = demandeSchema.safeParse(corps);
  if (!parse.success) return Response.json({ erreur: z.prettifyError(parse.error) }, { status: 400 });
  const { format, acteur, ids } = parse.data;

  const [index, meta, entreesAvant] = await Promise.all([indexActions(), lireMeta(), lister(redis)]);
  // Dictated bons exist only in the journal, written by /api/dictee.
  const dictees = new Set(dicteesServeur(entreesAvant).map((d) => d.id));
  const trouver = (id: string): Action | undefined =>
    index.get(id) ?? (dictees.has(id) ? (entreesAvant.find((e) => e.decision === "dictee" && e.action_id === id)?.payload as Action) : undefined);

  // Column check before any write: the journal must never say "facturé" for a line not in the file.
  const formatees = ids.map(trouver).filter((a): a is ActionExportable => aUnExport(a) && a.export.format === format);
  const entetes = formatees[0]?.export.colonnes ?? [];
  const autre = formatees.find((a) => a.export.colonnes.join("|") !== entetes.join("|"));
  if (autre) throw new Error(`Colonnes ${format} différentes pour ${autre.id} : actions.json incohérent.`);

  const passees: { action: ActionExportable; entree: EntreeStockee }[] = [];
  const refusees: { id: string; erreur: string }[] = [];
  for (const id of [...new Set(ids)]) {
    const action = trouver(id);
    if (action && !aUnExport(action)) {
      refusees.push({ id, erreur: "Action sans ligne d'export (correction de données)." });
      continue;
    }
    if (action && action.export.format !== format) {
      refusees.push({ id, erreur: `Format ${action.export.format}, pas ${format}.` });
      continue;
    }
    try {
      const r = await ajouter(redis, (entrees) => controler({ acteur, action_id: id, decision: "exporter" }, trouver, entrees, "serveur"));
      if (r.ok && action) passees.push({ action, entree: r.entree });
      else if (!r.ok) refusees.push({ id, erreur: r.erreur });
    } catch (e) {
      if (!(e instanceof ConflitChaine)) throw e;
      refusees.push({ id, erreur: e.message });
    }
  }
  if (passees.length === 0) return Response.json({ erreur: `Aucune ligne ${format} exportable.`, refusees }, { status: 409 });

  return Response.json({
    csv: versCsv([entetes, ...passees.map((p) => p.action.export.ligne)]),
    nom: `recette-${format.toLowerCase()}-${meta.date_reference}.csv`,
    entrees: passees.map((p) => p.entree),
    refusees,
  });
}
