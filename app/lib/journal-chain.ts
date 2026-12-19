// Hash-chained, append-only decision journal. Pure module: no Redis, no I/O, so the
// chain rules can be tested on their own.
//
// hash = SHA-256( prev_hash ‖ canonical JSON of the entry without `hash` and `payload` )
// payload_hash = SHA-256( canonical JSON of the payload ) binds the payload to the entry.
// Canonical JSON: object keys sorted (UTF-16 order), no whitespace, undefined dropped,
// numbers as ECMAScript serialises them (JCS / RFC 8785 style).
import { createHash } from "node:crypto";

export const GENESE = "0".repeat(64);

export const DECISIONS = [
  "valider",
  "ecarter",
  "exporter",
  "encaisser_simule",
  "dictee",
  "document_envoye",
  "brouillon",
  "injonction",
  "perte",
] as const;
export type Decision = (typeof DECISIONS)[number];

export interface Entree {
  seq: number;
  horodatage: string;
  acteur: string;
  action_id: string;
  decision: Decision;
  motif?: string;
  montant: number | null;
  payload_hash: string;
  prev_hash: string;
  hash: string;
}

/** Stored form: the chained entry plus its payload (covered by payload_hash). */
export type EntreeStockee = Entree & { payload: unknown };

export interface Demande {
  acteur: string;
  action_id: string;
  decision: Decision;
  motif?: string;
  montant: number | null;
  payload?: unknown;
}

export function canonique(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("JSON canonique : nombre non fini");
    return JSON.stringify(v);
  }
  if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : canonique(x))).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const cles = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort();
    return `{${cles.map((k) => `${JSON.stringify(k)}:${canonique(o[k])}`).join(",")}}`;
  }
  throw new Error(`JSON canonique : type ${typeof v} non sérialisable`);
}

export function sha256(texte: string): string {
  return createHash("sha256").update(texte, "utf8").digest("hex");
}

export function hashEntree(e: Omit<Entree, "hash">): string {
  const corps: Omit<Entree, "hash"> = {
    seq: e.seq,
    horodatage: e.horodatage,
    acteur: e.acteur,
    action_id: e.action_id,
    decision: e.decision,
    motif: e.motif,
    montant: e.montant,
    payload_hash: e.payload_hash,
    prev_hash: e.prev_hash,
  };
  return sha256(e.prev_hash + canonique(corps));
}

/** Next link after `precedente` (null for the first entry). */
export function chainer(precedente: Pick<Entree, "seq" | "hash"> | null, d: Demande, horodatage: string): EntreeStockee {
  const payload = d.payload ?? null;
  const sansHash: Omit<Entree, "hash"> = {
    seq: precedente ? precedente.seq + 1 : 1,
    horodatage,
    acteur: d.acteur,
    action_id: d.action_id,
    decision: d.decision,
    motif: d.motif,
    montant: d.montant,
    payload_hash: sha256(canonique(payload)),
    prev_hash: precedente ? precedente.hash : GENESE,
  };
  return { ...sansHash, hash: hashEntree(sansHash), payload };
}

export type Verification =
  | { ok: true; n: number; tete: string }
  | { ok: false; n: number; seq: number; index: number; raison: string };

/** Recompute the whole chain; report the first broken link. */
export function verifier(entrees: EntreeStockee[]): Verification {
  let prev = GENESE;
  for (let i = 0; i < entrees.length; i++) {
    const e = entrees[i];
    const casse = (raison: string): Verification => ({ ok: false, n: entrees.length, seq: e.seq, index: i, raison });
    if (e.seq !== i + 1) return casse(`numéro ${e.seq} attendu ${i + 1} (entrée supprimée ou insérée)`);
    if (e.prev_hash !== prev) return casse("prev_hash ne correspond pas au hash du maillon précédent");
    if (sha256(canonique(e.payload ?? null)) !== e.payload_hash) return casse("payload modifié (payload_hash faux)");
    if (hashEntree(e) !== e.hash) return casse("contenu modifié (hash recalculé différent)");
    prev = e.hash;
  }
  return { ok: true, n: entrees.length, tete: prev };
}
