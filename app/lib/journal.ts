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

export async function ajouter(redis: Redis, demande: Demande): Promise<EntreeStockee> {
  for (let i = 0; i < TENTATIVES; i++) {
    const brut = (await redis.lindex(CLE, -1)) as string | null;
    const tete = brut ? (JSON.parse(brut) as EntreeStockee) : null;
    const entree = chainer(tete, demande, new Date().toISOString());
    const ok = await redis.eval<[string, string], number>(AJOUT_SI_TETE, [CLE], [entree.prev_hash, JSON.stringify(entree)]);
    if (Number(ok) === 1) return entree;
  }
  throw new ConflitChaine(`Journal : ${TENTATIVES} écritures concurrentes de suite, décision non enregistrée. Réessayez.`);
}

export async function lister(redis: Redis): Promise<EntreeStockee[]> {
  const brut = await redis.lrange<string>(CLE, 0, -1);
  return brut.map((e) => JSON.parse(e) as EntreeStockee);
}
