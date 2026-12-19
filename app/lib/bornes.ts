import { readFile } from "node:fs/promises";
import path from "node:path";
import { REPO_ROOT } from "./data";
import { bornesHistoriques, type Bornes } from "./dictee-regles";

const PIECES = "data/raw/data/interventions/pieces_utilisees.csv";
const VISITES = "data/raw/data/interventions/interventions_idf.csv";

/** Minimal RFC 4180 reader (quoted fields may hold commas and doubled quotes). */
export function lireCsv(texte: string, sep = ","): string[][] {
  const lignes: string[][] = [];
  let champ = "";
  let ligne: string[] = [];
  let guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') {
        champ += '"';
        i++;
      } else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === sep) {
      ligne.push(champ);
      champ = "";
    } else if (c === "\n") {
      ligne.push(champ.replace(/\r$/, ""));
      lignes.push(ligne);
      ligne = [];
      champ = "";
    } else champ += c;
  }
  if (champ || ligne.length) lignes.push([...ligne, champ]);
  return lignes;
}

async function colonne(fichier: string, nom: string): Promise<number[]> {
  const [entete, ...rangs] = lireCsv((await readFile(path.join(REPO_ROOT, fichier), "utf8")).replace(/^\ufeff/, ""));
  const i = entete.indexOf(nom);
  if (i < 0) throw new Error(`Colonne « ${nom} » absente de ${fichier}`);
  return rangs.filter((r) => r.length === entete.length).map((r) => Number(r[i]));
}

let cache: Promise<Bornes> | null = null;

/** Largest part quantity and on-site duration ever recorded (Paris app/paper exports). */
export function bornesDictee(): Promise<Bornes> {
  cache ??= Promise.all([colonne(PIECES, "quantite"), colonne(VISITES, "duree_sur_site_min")]).then(([q, d]) =>
    bornesHistoriques(q, d, [`${PIECES} (quantite)`, `${VISITES} (duree_sur_site_min)`]),
  );
  cache.catch(() => {
    cache = null; // a failed read is retried on the next call, not cached
  });
  return cache;
}
