import { readFile } from "node:fs/promises";
import path from "node:path";
import { lireCsv } from "./bornes";
import { REPO_ROOT } from "./data";
import type { ContratDate } from "./dictee-regles";

const CONTRATS = "data/raw/data/contrats/contrats_maintenance.csv";

export interface ContratBrut extends ContratDate {
  client: string;
}

let cache: Promise<ContratBrut[]> | null = null;

/** Maintenance contracts with their start and end dates (clients.json only keeps the one in force). */
export function lireContrats(): Promise<ContratBrut[]> {
  cache ??= readFile(path.join(REPO_ROOT, CONTRATS), "utf8").then((texte) => {
    const [entete, ...rangs] = lireCsv(texte.replace(/^\ufeff/, ""));
    const col = (nom: string) => {
      const i = entete.indexOf(nom);
      if (i < 0) throw new Error(`Colonne « ${nom} » absente de ${CONTRATS}`);
      return i;
    };
    const [id, client, formule, debut, fin] = ["contrat_id", "client_ref", "formule", "date_debut", "date_fin"].map(col);
    return rangs
      .filter((r) => r.length === entete.length)
      .map((r) => ({ id: r[id], client: r[client], formule: r[formule], debut: r[debut], fin: r[fin] || null }));
  });
  cache.catch(() => {
    cache = null; // a failed read is retried on the next call, not cached
  });
  return cache;
}

export const SOURCE_CONTRATS = CONTRATS;
