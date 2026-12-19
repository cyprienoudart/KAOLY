import { Redis } from "@upstash/redis";
import { chainer, type Demande, type EntreeStockee } from "./journal-chain";

// One Redis list, append only (RPUSH). Oldest entry first, so index i holds seq i + 1.
const CLE = "recette:journal:chaine";

// Appends only if the list tail is still the link we chained on (optimistic concurrency:
// two writers can never fork the chain).
const AJOUT_SI_TETE = `
local dernier = redis.call('LINDEX', KEYS[1], -1)
local tete = '${"0".repeat(64)}'
if dernier then tete = cjson.decode(dernier)['hash'] end
if tete ~= ARGV[1] then return 0 end
redis.call('RPUSH', KEYS[1], ARGV[2])
return 1`;

// Upstash Redis credentials, under either naming (Upstash integration or legacy Vercel KV).
export function redisOuNull(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token, automaticDeserialization: false });
}

export const JOURNAL_NON_CONNECTE =
  "Journal non connecté : UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (ou KV_REST_API_URL / KV_REST_API_TOKEN) absents.";

export class ConflitChaine extends Error {}

const TENTATIVES = 5;

export type Construction = { ok: true; demande: Demande } | { ok: false; statut: number; erreur: string };

/**
 * Builds the entry from the journal as it stands (the rules see the current states), then
 * appends it only if nobody wrote in between; otherwise re-reads and re-checks.
 */
export async function ajouter(
  redis: Redis,
  construire: (entrees: EntreeStockee[]) => Construction,
): Promise<{ ok: true; entree: EntreeStockee } | { ok: false; statut: number; erreur: string }> {
  for (let i = 0; i < TENTATIVES; i++) {
    const entrees = await lister(redis);
    const c = construire(entrees);
    if (!c.ok) return c;
    const entree = chainer(entrees.at(-1) ?? null, c.demande, new Date().toISOString());
    const ok = await redis.eval<[string, string], number>(AJOUT_SI_TETE, [CLE], [entree.prev_hash, JSON.stringify(entree)]);
    if (Number(ok) === 1) return { ok: true, entree };
  }
  throw new ConflitChaine(`Journal : ${TENTATIVES} écritures concurrentes de suite, décision non enregistrée. Réessayez.`);
}

export async function lister(redis: Redis): Promise<EntreeStockee[]> {
  const brut = await redis.lrange<string>(CLE, 0, -1);
  return brut.map((e) => JSON.parse(e) as EntreeStockee);
}
