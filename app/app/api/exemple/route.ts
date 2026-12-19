import { readFile } from "node:fs/promises";
import path from "node:path";
import { REPO_ROOT } from "@/lib/data";

export const dynamic = "force-dynamic";

const FICHIER = "data/raw/data/interventions/interventions_lyon.csv";
const REF_PIECE = /\(([A-Z]+-[A-Z]+-\d+)\)/;

// A real Lyon paper bon, as the technician would dictate it: the latest finished
// breakdown call with a named client and a part replaced on site. Read from the raw
// export (semicolon-separated, UTF-8 with BOM, no quoted fields).
export async function GET() {
  let brut: string;
  try {
    brut = await readFile(path.join(REPO_ROOT, FICHIER), "utf8");
  } catch (e) {
    return Response.json({ erreur: `Export introuvable : ${FICHIER} (${(e as Error).message})` }, { status: 500 });
  }
  const lignes = brut.replace(/^\ufeff/, "").split(/\r?\n/);
  const entetes = lignes[0].split(";");
  const col = (nom: string) => {
    const i = entetes.indexOf(nom);
    if (i < 0) throw new Error(`Colonne « ${nom} » absente de ${FICHIER}`);
    return i;
  };
  const c = {
    bon: col("N° bon"), client: col("Client"), materiel: col("Matériel"), type: col("Type"), panne: col("Panne signalée"),
    duree: col("Durée"), etat: col("Etat"), resultat: col("Résultat"), obs: col("Observations"), date: col("Date interv"),
  };
  for (let i = lignes.length - 1; i >= 1; i--) {
    const v = lignes[i].split(";");
    if (v.length !== entetes.length) continue;
    if (v[c.type] !== "DEP" || v[c.etat] !== "TERMINEE" || !v[c.client] || !v[c.resultat].startsWith("resolu")) continue;
    if (!REF_PIECE.test(v[c.obs]) || !/remplac/i.test(v[c.obs])) continue;
    const texte = `Bon ${v[c.bon]}, intervention du ${v[c.date]} chez ${v[c.client]}. ${v[c.materiel]} : ${v[c.panne]}. ${v[c.obs]} Durée sur place ${v[c.duree]}.`;
    return Response.json({
      texte,
      source: { fichier: FICHIER, ligne: i + 1, id: v[c.bon], champs: Object.fromEntries(entetes.map((h, j) => [h, v[j]])) },
    });
  }
  return Response.json({ erreur: `Aucun bon DEP terminé avec pièce remplacée dans ${FICHIER}` }, { status: 404 });
}
