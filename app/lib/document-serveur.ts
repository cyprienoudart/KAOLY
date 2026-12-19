import { readFile } from "node:fs/promises";
import path from "node:path";
import { lireCsv } from "./bornes";
import { lireCroissance, REPO_ROOT } from "./data";
import type { Equipement } from "./document";

const PARC = "data/raw/data/parc/parc_equipements.csv";

let cache: Promise<Map<string, Equipement[]>> | null = null;

export function lireParc(): Promise<Map<string, Equipement[]>> {
  cache ??= readFile(path.join(REPO_ROOT, PARC), "utf8").then((texte) => {
    const [entete, ...rangs] = lireCsv(texte.replace(/^\ufeff/, ""));
    const col = (nom: string) => {
      const i = entete.indexOf(nom);
      if (i < 0) throw new Error(`Colonne « ${nom} » absente de ${PARC}`);
      return i;
    };
    const [id, client, type, marque, modele, fluide, charge, contrat] = [
      "equipement_id", "client_ref", "type", "marque", "modele", "fluide", "charge_kg", "contrat_id",
    ].map(col);
    const parClient = new Map<string, Equipement[]>();
    for (const r of rangs) {
      if (r.length !== entete.length) continue;
      const liste = parClient.get(r[client]) ?? [];
      liste.push({
        id: r[id],
        type: r[type],
        marque: r[marque],
        modele: r[modele],
        fluide: r[fluide],
        charge_kg: r[charge] ? Number(r[charge]) : null,
        contrat_id: r[contrat] || null,
      });
      parClient.set(r[client], liste);
    }
    return parClient;
  });
  cache.catch(() => {
    cache = null;
  });
  return cache;
}

export async function formuleProposee(clientId: string): Promise<string | null> {
  const c = await lireCroissance();
  return c.evenements.find((e) => e.client_id === clientId)?.proposition.formule ?? null;
}
