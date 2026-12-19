import { consignesApprises, type EvenementType } from "./consignes";
import { DonneesAbsentes, lireCroissance, lireRattrapage } from "./data";
import { lister, redisOuNull } from "./journal";
import type { Consigne, EvenementMoteur } from "./types";

export type EvenementDecidable = EvenementType & Pick<EvenementMoteur, "euros_en_jeu">;

/** The events of an engine file, or none when the file is not built yet. */
export async function evenementsOuRien<T>(lire: () => Promise<{ evenements: T[] }>): Promise<T[]> {
  try {
    return (await lire()).evenements;
  } catch (e) {
    if (e instanceof DonneesAbsentes) return [];
    throw e;
  }
}

export async function evenementsDecidables(): Promise<EvenementDecidable[]> {
  const [rattrapage, croissance] = await Promise.all([evenementsOuRien<EvenementDecidable>(lireRattrapage), evenementsOuRien<EvenementDecidable>(lireCroissance)]);
  return [...rattrapage, ...croissance];
}

export async function lireConsignes(): Promise<{ connecte: boolean; consignes: Consigne[] }> {
  const redis = redisOuNull();
  if (!redis) return { connecte: false, consignes: [] };
  const [entrees, evenements] = await Promise.all([lister(redis), evenementsDecidables()]);
  return { connecte: true, consignes: consignesApprises(entrees, evenements) };
}
