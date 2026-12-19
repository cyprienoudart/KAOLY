import { consignesApprises, type EvenementType } from "./consignes";
import { DonneesAbsentes, lireCroissance, lireRattrapage } from "./data";
import { lister, redisOuNull } from "./journal";
import type { Consigne, EvenementMoteur } from "./types";

export type EvenementDecidable = EvenementType & Pick<EvenementMoteur, "euros_en_jeu">;

async function evenementsOuRien(lire: () => Promise<{ evenements: EvenementDecidable[] }>): Promise<EvenementDecidable[]> {
  try {
    return (await lire()).evenements;
  } catch (e) {
    if (e instanceof DonneesAbsentes) return [];
    throw e;
  }
}

export async function evenementsDecidables(): Promise<EvenementDecidable[]> {
  const [rattrapage, croissance] = await Promise.all([evenementsOuRien(lireRattrapage), evenementsOuRien(lireCroissance)]);
  return [...rattrapage, ...croissance];
}

export async function lireConsignes(): Promise<{ connecte: boolean; consignes: Consigne[] }> {
  const redis = redisOuNull();
  if (!redis) return { connecte: false, consignes: [] };
  const [entrees, evenements] = await Promise.all([lister(redis), evenementsDecidables()]);
  return { connecte: true, consignes: consignesApprises(entrees, evenements) };
}
